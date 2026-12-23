/**
 * Host tiruan: meniru agent GripHub di server (mode daemon) untuk uji Tahap 3, tanpa router dan tanpa kredit.
 *
 * Perilaku protokol mengikuti host v1.0.165 (`agent/src/transport.ts`, `host.ts`), ditulis ulang di sini:
 *   - soket unix, `hello_server` dan `ready` saat tersambung, tidak ada record sebelum `resume`;
 *   - satu klien: sambungan baru menendang yang lama (`kicked`) sebelum membaca apa pun darinya;
 *   - `seq` hanya untuk record yang bisa diputar ulang, buffer cincin, `epoch` per proses, `gap`;
 *   - ping tiap `pingMs`, klien yang diam `idleMs` diputus;
 *   - satu chat terbuka; `open_session` tidak disiarkan; `prompt` saat agent bekerja menjadi antrean;
 *   - persetujuan menunggu tanpa batas waktu dan tidak di-dismiss setelah dijawab (perilaku host lama).
 * Chat disimpan sebagai berkas pi asli di `$HOME/.pi/agent/sessions`, jadi uji bisa memeriksa isinya di disk.
 *
 * Agent tiruan: membalas "balasan untuk: <teks>" dalam beberapa potongan. Teks yang memuat "[izin]" meminta izin
 * menjalankan perintah dulu.
 *
 * Dijalankan: node host-tiruan.ts <soket>. Opsi lewat environment: HOST_CHUNK_MS, HOST_CHUNKS, HOST_PING_MS, HOST_IDLE_MS,
 * HOST_WORKSPACE, HOST_FEATURES (koma; ditulis ke ~/.griphub/host.json seperti host baru).
 */

import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";

const REPLAYED = new Set(["event", "approval", "approval_dismiss", "agent_done", "notice", "state", "error", "task", "job"]);

const sockPath = process.argv[2] ?? join(homedir(), ".griphub", "host.sock");
const chunkMs = Number(process.env.HOST_CHUNK_MS ?? 20);
const chunks = Number(process.env.HOST_CHUNKS ?? 5);
const pingMs = Number(process.env.HOST_PING_MS ?? 15000);
const idleMs = Number(process.env.HOST_IDLE_MS ?? 45000);
const workspace = process.env.HOST_WORKSPACE ?? join(homedir(), "workspace");
const epoch = randomBytes(6).toString("hex");
mkdirSync(workspace, { recursive: true });

// --- Hub ---------------------------------------------------------------------------------------------------------

interface Client {
	socket: net.Socket;
	live: boolean;
	closed: boolean;
	lastSeen: number;
}

let seq = 0;
const ring: { seq: number; line: string }[] = [];
let client: Client | null = null;

function write(c: Client, rec: object | string) {
	if (c.closed || c.socket.destroyed) return;
	c.socket.write(`${typeof rec === "string" ? rec : JSON.stringify(rec)}\n`);
}

function drop(c: Client) {
	if (c.closed) return;
	c.closed = true;
	if (client === c) client = null;
	c.socket.end();
	setTimeout(() => c.socket.destroy(), 200).unref();
}

function emit(rec: Record<string, unknown>) {
	let line: string;
	if (REPLAYED.has(String(rec.type))) {
		seq++;
		line = JSON.stringify({ ...rec, seq });
		ring.push({ seq, line });
		if (ring.length > 5000) ring.shift();
	} else line = JSON.stringify(rec);
	if (client?.live) write(client, line);
}

const firstSeq = () => (ring.length ? ring[0]!.seq : seq + 1);

setInterval(() => {
	const c = client;
	if (!c || c.closed) return;
	if (Date.now() - c.lastSeen > idleMs) return drop(c);
	write(c, { type: "ping" });
}, pingMs).unref();

function attach(socket: net.Socket) {
	if (client) {
		write(client, { type: "kicked" });
		drop(client);
	}
	const c: Client = { socket, live: false, closed: false, lastSeen: Date.now() };
	client = c;
	write(c, { type: "hello_server", protocol: 1, mode: "server", epoch, seq, firstSeq: firstSeq(), hostVersion: "1.10.0", bundleStamp: "tiruan" });
	write(c, { type: "ready", version: "1.10.0" });
	let pending = "";
	socket.setEncoding("utf8");
	socket.on("data", (chunk: string) => {
		pending += chunk;
		let nl: number;
		while ((nl = pending.indexOf("\n")) >= 0) {
			const line = pending.slice(0, nl);
			pending = pending.slice(nl + 1);
			if (line.trim()) receive(c, line);
		}
	});
	const gone = () => drop(c);
	socket.on("close", gone);
	socket.on("error", gone);
}

function receive(c: Client, line: string) {
	if (c.closed) return;
	c.lastSeen = Date.now();
	let cmd: Record<string, any>;
	try {
		cmd = JSON.parse(line);
	} catch {
		return write(c, { type: "response", ok: false, error: "Bad JSON" });
	}
	if (cmd.type === "ping") return write(c, { type: "pong" });
	if (cmd.type === "pong") return;
	if (cmd.type === "resume") {
		let gap = false;
		let replayed = 0;
		const since = cmd.since;
		if (since !== undefined && since !== null) {
			if ((cmd.epoch !== undefined && cmd.epoch !== epoch) || since > seq || since + 1 < firstSeq()) gap = true;
			else
				for (const r of ring) {
					if (r.seq <= since) continue;
					write(c, r.line);
					replayed++;
				}
		}
		c.live = true;
		return write(c, { type: "response", id: cmd.id, ok: true, data: { replayed, gap, seq, epoch } });
	}
	void handle(cmd).then(
		(data) => write(c, { type: "response", id: cmd.id, ok: true, data: data ?? null }),
		(e: Error & { code?: string }) => write(c, { type: "response", id: cmd.id, ok: false, error: e.message, code: e.code }),
	);
}

// --- Agent tiruan ------------------------------------------------------------------------------------------------

let sm: SessionManager = SessionManager.create(workspace);
let streaming = false;
let aborted = false;
const queue: string[] = [];
const approvals = new Map<string, { record: Record<string, unknown>; answer: (allow: boolean) => void }>();
let approvalNext = 1;
let restartWanted = false;

const state = () => ({
	model: { provider: "griphub", id: "tiruan" },
	isStreaming: streaming,
	sessionId: sm.getSessionId(),
	sessionFile: sm.getSessionFile() ?? null,
	sessionName: sm.getSessionName() ?? null,
	cwd: sm.getCwd(),
	chatMode: "coding",
	approvalMode: "risky",
	planMode: false,
	turnElapsedMs: null,
});

const messages = () => (sm.buildSessionContext().messages as any[]).filter((m) => m.role !== "system");
const userMessage = (text: string) => ({ role: "user", content: [{ type: "text", text }], timestamp: Date.now() });
const assistantMessage = (text: string) => ({
	role: "assistant",
	content: [{ type: "text", text }],
	api: "openai-completions",
	provider: "griphub",
	model: "tiruan",
	usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	stopReason: "stop",
	timestamp: Date.now(),
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function ask(toolName: string, summary: string): Promise<boolean> {
	const approvalId = `a${epoch}-${approvalNext++}`;
	const record = { type: "approval", approvalId, toolName, summary, reason: "Perintah ini mengubah sesuatu", key: `bash:${summary}` };
	return new Promise((resolveAnswer) => {
		approvals.set(approvalId, { record, answer: resolveAnswer });
		emit(record);
	});
}

async function turn(text: string) {
	streaming = true;
	aborted = false;
	emit({ type: "event", event: { type: "agent_start" } });
	const user = userMessage(text);
	sm.appendMessage(user as any);
	emit({ type: "event", event: { type: "message_start", message: user } });
	emit({ type: "event", event: { type: "message_end", message: user } });
	let reply = `balasan untuk: ${text}`;
	if (text.includes("[izin]")) {
		emit({ type: "event", event: { type: "tool_execution_start", toolCallId: "t1", toolName: "bash", args: { command: "touch berkas" } } });
		const allow = await ask("bash", "touch berkas");
		emit({ type: "event", event: { type: "tool_execution_end", toolCallId: "t1", toolName: "bash", isError: !allow, result: { content: [{ type: "text", text: allow ? "ok" : "ditolak" }] } } });
		reply += allow ? " (diizinkan)" : " (ditolak)";
	}
	const partial = assistantMessage("");
	emit({ type: "event", event: { type: "message_start", message: partial } });
	const size = Math.ceil(reply.length / chunks);
	let sent = "";
	for (let i = 0; i < reply.length && !aborted; i += size) {
		await sleep(chunkMs);
		const delta = reply.slice(i, i + size);
		sent += delta;
		emit({ type: "event", event: { type: "message_update", message: { ...partial, content: [{ type: "text", text: sent }] }, assistantMessageEvent: { type: "text_delta", delta } } });
	}
	const done = assistantMessage(sent);
	if (aborted) (done as any).stopReason = "aborted";
	sm.appendMessage(done as any);
	emit({ type: "event", event: { type: "message_end", message: done } });
	emit({ type: "event", event: { type: "agent_end", messages: [user, done] } });
	streaming = false;
	emit({ type: "agent_done" });
	const next = queue.shift();
	if (next !== undefined) void turn(next);
	else if (restartWanted) process.exit(0);
}

function fail(message: string, code?: string): never {
	throw Object.assign(new Error(message), { code });
}

async function handle(cmd: Record<string, any>): Promise<unknown> {
	switch (cmd.type) {
		case "hello":
			return { version: "1.10.0", workspace, mode: "server", transport: "daemon", protocol: 1, ...state() };
		case "state":
			return state();
		case "prompt":
			if (streaming) {
				queue.push(String(cmd.text));
				return { queued: `q${queue.length}` };
			}
			void turn(String(cmd.text));
			return null;
		case "abort":
			aborted = true;
			for (const [id, a] of approvals) {
				a.answer(false);
				approvals.delete(id);
				emit({ type: "approval_dismiss", approvalId: id });
			}
			return null;
		case "approval_reply": {
			const a = approvals.get(cmd.approvalId);
			if (a) {
				approvals.delete(cmd.approvalId);
				a.answer(!!cmd.allow);
			}
			return null;
		}
		case "approvals_pending":
			return [...approvals.values()].map((a) => a.record);
		case "messages":
			return messages();
		case "sessions":
			return (await SessionManager.listAll()).map((i) => ({ path: i.path, id: i.id, cwd: i.cwd, name: i.name ?? null, modified: i.modified.getTime(), messageCount: i.messageCount, firstMessage: i.firstMessage }));
		case "open_session":
			if (sm.getSessionFile() && resolve(cmd.path) === resolve(sm.getSessionFile()!)) return state();
			if (streaming) fail("The agent is working", "busy");
			sm = SessionManager.open(cmd.path);
			return state();
		case "new_session":
			if (streaming) fail("The agent is working", "busy");
			sm = SessionManager.create(cmd.cwd ?? workspace);
			return state();
		case "host_restart":
			if (cmd.whenIdle === false || !streaming) {
				setTimeout(() => process.exit(0), 50);
				return { restarting: true };
			}
			restartWanted = true;
			return { restarting: false, pending: true };
		case "_crash":
			setTimeout(() => process.exit(1), 10);
			return null;
	}
	fail(`Unknown command: ${cmd.type}`);
}

// --- Soket -------------------------------------------------------------------------------------------------------

mkdirSync(dirname(sockPath), { recursive: true, mode: 0o700 });
if (existsSync(sockPath)) rmSync(sockPath);
const server = net.createServer(attach);
const mask = process.umask(0o177);
server.listen(sockPath, () => {
	process.umask(mask);
	chmodSync(sockPath, 0o600);
	if (process.env.HOST_FEATURES !== undefined) {
		writeFileSync(join(dirname(sockPath), "host.json"), JSON.stringify({ v: 1, epoch, pid: process.pid, protocol: 1, features: process.env.HOST_FEATURES.split(",").filter(Boolean) }), { mode: 0o600 });
	}
	process.stdout.write(`ready ${epoch}\n`);
});
const bye = () => {
	try {
		rmSync(sockPath, { force: true });
	} catch {}
	process.exit(0);
};
process.on("SIGTERM", bye);
// Uji: putuskan sambungan klien dari sisi host, seolah jaringan putus.
process.on("SIGUSR2", () => client?.socket.destroy());
process.on("SIGINT", bye);
