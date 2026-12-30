/**
 * Server lengkap untuk menguji app Flutter: layanan sungguhan, `sshd` sungguhan, dan router tiruan. Perintahnya satu
 * objek JSON per baris di masukan, jawabannya di keluaran. Dipakai `app/test/alat/panggung.dart`.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { userInfo } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { makeLink } from "@griphub-code/link/hp";
import { BIN } from "./griphub.ts";
import { Rumah } from "./layanan.ts";
import type { MockReply } from "./mock-router.ts";
import { png } from "./png.ts";
import { env, PRELOAD } from "./proses-chat.ts";
import { conversation } from "./scenario.ts";
import { SshdHp } from "./sshd-hp.ts";

const say = (m: unknown) => void process.stdout.write(`${JSON.stringify(m)}\n`);
/** Naskah agent: pesan yang memuat [when] dijawab berurutan; langkah berikutnya setelah hasil tool. */
let scripts: { when: string; steps: MockReply[]; /** Langkah maju di tiap permintaan, bukan di tiap hasil tool. */ each?: boolean; n?: number }[] = [];
const reply = (body: unknown): MockReply => {
	const { user, rounds } = conversation(body);
	// Papan ketik emulator kadang membesarkan huruf pertamanya.
	const hit = scripts.find((s) => user.toLowerCase().includes(s.when.toLowerCase()));
	if (hit?.each) return hit.steps[Math.min((hit.n = (hit.n ?? -1) + 1), hit.steps.length - 1)]!;
	return hit ? hit.steps[Math.min(rounds, hit.steps.length - 1)]! : { text: `Jawaban untuk ${user.slice(0, 200)}` };
};

const o = JSON.parse(process.argv[2] ?? "{}");
const r = await Rumah.start((c) => reply(c.body), { devices: [], ...o });
const s = new SshdHp(r.b);
mkdirSync(join(r.b.root, ".ssh"), { mode: 0o700, recursive: true });
writeFileSync(s.keys, "", { mode: 0o600 });
await s.start();
const [type, blob] = readFileSync(join(s.dir, "host.pub"), "utf8").trim().split(" ") as [string, string];
const print = createHash("sha256").update(Buffer.from(blob, "base64")).digest("base64").replace(/=+$/, "");
let term: Socket | null = null;

/** Gambar di satu permintaan ke model, dan apakah lokasi atau data kameranya masih ikut. */
const pictures = (body: unknown) =>
	[...JSON.stringify(body ?? null).matchAll(/data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)/g)].map(([, mime, data]) => {
		const raw = Buffer.from(data!, "base64");
		return { mime, size: raw.length, meta: raw.includes("Exif") || raw.includes("KAMERA-UJI") };
	});

const tasks: Record<string, (m: any) => unknown> = {
	/** Seperti `griphub hp` di terminal server. [port]: penerus yang dilewati HP. */
	pair: (m) =>
		new Promise((done) => {
			term?.destroy();
			const t = (term = connect(r.socket));
			let text = "";
			t.on("error", () => {});
			t.on("data", (b) => {
				text += b;
				for (let nl = text.indexOf("\n"); nl >= 0; nl = text.indexOf("\n")) {
					const v = JSON.parse(text.slice(0, nl));
					text = text.slice(nl + 1);
					if (v.t !== "admin") {
						say({ event: "pair", ...v });
						continue;
					}
					const { seed, until, nama } = v.data;
					done({ link: makeLink({ address: m.address ?? "127.0.0.1", port: m.port ?? s.port, user: userInfo().username, hostType: type, hostPrint: print, name: nama, until: Math.floor((m.until ?? until) / 1000), seed: Buffer.from(seed, "base64url") }) });
				}
			});
			t.write(`${JSON.stringify({ t: "admin", do: "pair", host: `${type} ${print}`, lang: "id" })}\n`);
		}),
	approve: (m) => void term?.write(`${JSON.stringify({ ok: m.ok })}\n`),
	scripts: (m) => void (scripts = m.list),
	/** Setelan griphub di server; berlaku untuk chat yang proses-nya mulai sesudahnya. */
	setting: (m) => void r.b.setting({ model: "gpt-5.6-luna", verify: false, sandbox: false, ...m.set }),
	mcp: (m) => void r.b.put(".mcp.json", JSON.stringify({ mcpServers: { uji: { command: process.execPath, args: [join(import.meta.dirname, "mcp-server.mjs")], env: { MCP_LOG: join(r.b.root, "mcp.log"), LAIN: m.env } } } })),
	png: (m) => void writeFileSync(join(r.b.project, m.path), png()),
	/** Seperti `griphub server atur perintah nyala|mati`. */
	shell: (m) => {
		const file = join(r.b.data, "server", "atur.json");
		const now = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
		writeFileSync(file, JSON.stringify({ ...now, shell: m.on === true }), { mode: 0o600 });
	},
	/** `griphub server atur bypass nyala|mati`, dengan perintah aslinya. */
	bypass: (m) => {
		const x = spawnSync(process.execPath, [...PRELOAD, BIN, "server", "atur", "bypass", m.on === true ? "nyala" : "mati"], { cwd: r.b.root, env: env(r.b), encoding: "utf8" });
		if (x.status !== 0) throw new Error(x.stderr);
	},
	exists: (m) => ({ ok: existsSync(join(r.b.project, m.path)) }),
	put: (m) => void r.b.put(m.path, m.text),
	read: (m) => ({ text: readFileSync(join(r.b.project, m.path), "utf8") }),
	devices: () => ({ list: JSON.parse(readFileSync(join(r.b.data, "server", "perangkat.json"), "utf8")).data.devices.filter((d: any) => !d.gone) }),
	revoke: (m) =>
		new Promise((done) => {
			const a = connect(r.socket);
			a.on("error", () => {});
			a.on("data", (b) => done(JSON.parse(String(b).split("\n")[0]!)));
			a.write(`${JSON.stringify({ t: "admin", do: "revoke", device: m.device })}\n`);
		}),
	/** `griphub schedule`: daftar, atau dengan `save` mengubah [sched]. */
	schedules: (m) =>
		new Promise((done) => {
			const a = connect(r.socket);
			a.on("error", () => {});
			a.on("data", (b) => {
				const v = JSON.parse(String(b).split("\n")[0]!);
				done(v.ok ? { data: v.data } : { error: v.text });
			});
			a.write(`${JSON.stringify({ t: "admin", do: "schedules", lang: "id", save: m.save, sched: m.sched })}\n`);
		}),
	down: async (m) => void (await r.down(m.signal)),
	up: async () => void (await r.up()),
	/** Server yang jamnya beberapa hari di depan. */
	clock: async (m) => {
		await r.down();
		r.shift = m.days * 86_400_000;
		await r.up();
	},
	calls: () => ({ n: r.b.mock.calls.length, users: r.b.mock.calls.map((c) => conversation(c.body).user), images: r.b.mock.calls.map((c) => JSON.stringify(c.body ?? null).split("data:image/").length - 1), pictures: pictures(r.b.mock.calls.findLast((c) => JSON.stringify(c.body ?? null).includes("data:image/"))?.body) }),
	log: () => ({ text: r.log() }),
};

createInterface({ input: process.stdin }).on("line", async (line) => {
	const m = JSON.parse(line);
	try {
		say({ re: m.n, ...((await tasks[m.do]!(m)) as object | undefined) });
	} catch (e) {
		say({ re: m.n, error: String(e) });
	}
}).on("close", async () => {
	s.stop();
	await r.stop();
	process.exit(0);
});
say({ event: "ready", port: s.port, user: userInfo().username, host: `${type} ${print}`, project: r.b.project, root: r.b.root });
