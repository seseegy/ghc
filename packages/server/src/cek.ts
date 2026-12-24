/**
 * `griphub server cek`: apakah layanan versi ini bisa jalan di mesin ini. Dijalankan layanan lama terhadap versi baru
 * sebelum berganti, jadi tidak menulis apa pun ke simpanan dan tidak menyentuh layanan yang sedang jalan.
 */

import { fork } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { connect, createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { isObject } from "@griphub-code/core";
import type { Lang } from "../../cli/src/text.ts";
import type { DariChat, KeChat } from "./antar.ts";
import { KATA } from "./kata.ts";
import { privateDir, readLimits, serverPaths } from "./tempat.ts";

type Hasil = [name: "modules" | "stores" | "socket" | "chat", error: string | null];

/** Semua yang dimuat layanan dan proses chat. Berkas yang hilang atau rusak ketahuan di sini, bukan di tengah jalan. */
const modules = async (): Promise<void> => {
	await Promise.all([import("./jalan.ts"), import("./layanan.ts"), import("./chat-proses.ts"), import("./sambung.ts"), import("./nyala.ts"), import("./unit.ts"), import("./hp-perintah.ts"), import("./perangkat-perintah.ts"), import("../../cli/src/agent/engine.ts")]);
};

/** Simpanan yang ada harus bisa dibaca versi ini. Yang belum ada bukan masalah. */
async function stores(): Promise<void> {
	const p = serverPaths();
	const { deviceStore } = await import("./perangkat.ts");
	const { readStore } = await import("@griphub-code/core");
	readStore(deviceStore(p.devices));
	readLimits(p);
	let ids: string[] = [];
	try {
		ids = readdirSync(p.chats);
	} catch {}
	for (const id of ids) {
		const file = join(p.chats, id, "hidup.json");
		if (existsSync(file) && !isObject(JSON.parse(readFileSync(file, "utf8")))) throw new Error("hidup.json");
	}
	const { openServices } = await import("../../cli/src/services.ts");
	openServices("id");
}

async function socket(): Promise<void> {
	// Di folder sementara milik akun ini, jadi soket layanan yang sedang jalan tidak tersentuh.
	const dir = mkdtempSync(join(tmpdir(), "griphub-cek-"));
	const path = join(dir, "s");
	try {
		privateDir(serverPaths().run);
		await new Promise<void>((done, fail) => {
			const server = createServer((s) => s.end("ya"));
			server.once("error", fail);
			server.listen(path, () => {
				const s = connect(path);
				s.once("error", fail);
				s.once("data", () => {
					s.destroy();
					server.close(() => done());
				});
			});
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Satu proses chat dinyalakan sampai siap, lalu ditutup. Tidak ada chat yang dibuat. */
function chat(lang: Lang): Promise<void> {
	return new Promise((done, fail) => {
		const child = fork(process.argv[1]!, ["server", "chat"], { cwd: homedir(), stdio: ["ignore", "ignore", "ignore", "ipc"], serialization: "json" });
		const late = setTimeout(() => {
			child.kill("SIGKILL");
			fail(new Error("timeout"));
		}, 20_000);
		let ready = false;
		child.on("message", (m: DariChat) => {
			if (m.t !== "ready") return;
			ready = true;
			child.send({ t: "quit" } satisfies KeChat);
		});
		child.on("error", fail);
		child.on("exit", (code, signal) => {
			clearTimeout(late);
			if (ready) done();
			else fail(new Error(`exit ${signal ?? code}`));
		});
		child.send({ t: "start", chat: "cek", folder: homedir(), file: null, pick: {}, left: [], cut: null, mark: "c", lang, images: serverPaths().images, daily: null } satisfies KeChat, () => {});
	});
}

export async function checkCommand(lang: Lang): Promise<number> {
	const t = KATA[lang].check;
	const all: Hasil[] = [];
	for (const [name, f] of [["modules", modules], ["stores", stores], ["socket", socket], ["chat", () => chat(lang)]] as const) {
		try {
			await f();
			all.push([name, null]);
		} catch (e) {
			all.push([name, (e as Error)?.message?.split("\n")[0] ?? "?"]);
		}
	}
	for (const [name, error] of all) (error === null ? console.log : console.error)(error === null ? `${t.ok}  ${t[name]}` : `${t.bad}  ${t[name]}: ${error}`);
	const ok = all.every(([, e]) => e === null);
	if (ok) console.log(t.fine);
	return ok ? 0 : 1;
}
