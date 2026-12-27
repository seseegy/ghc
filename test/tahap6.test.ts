import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { computeActivity } from "@griphub-code/core";
import { parseNextBlock, safeStreamPrefix, stripNextBlock } from "../packages/cli/src/agent/suggestions.ts";
import { TextBlock } from "../packages/cli/src/ui/blocks.ts";
import { copy } from "../packages/cli/src/ui/more.ts";
import { Gambar } from "../packages/server/src/tampil.ts";
import { Siaran } from "../packages/server/src/siaran.ts";

function makeTmp(prefix: string): string {
	return mkdtempSync(join(tmpdir(), prefix));
}

test("#19: hanya blok <next> terakhir di ujung jawaban yang dibuang; penyebutan di tengah dan di kode tetap utuh", () => {
	const raw = [
		"Gunakan tag <next> untuk saran lanjutan.",
		"",
		"Contoh kode:",
		"```xml",
		"<next>",
		"Jangan dibuang",
		"</next>",
		"```",
		"",
		"Paragraf penting sesudahnya.",
		"",
		"<next>",
		"Jalankan tes",
		"Perbarui dokumen",
		"</next>",
	].join("\n");

	const parsed = parseNextBlock(raw);
	assert.deepEqual(parsed.suggestions, ["Jalankan tes", "Perbarui dokumen"]);
	assert.ok(parsed.clean.includes("Gunakan tag <next> untuk saran lanjutan."));
	assert.ok(parsed.clean.includes("Jangan dibuang"));
	assert.ok(parsed.clean.includes("Paragraf penting sesudahnya."));
	assert.ok(!parsed.clean.includes("Jalankan tes"));

	// Inline code juga tetap utuh.
	const inline = "Pakai `<next>` lalu lanjut.\n\nParagraf kedua.";
	assert.equal(stripNextBlock(inline), inline);

	// Penyebutan di tengah tanpa blok penutup di ujung tidak memotong paragraf sesudahnya.
	const midOnly = "Tag <next> dijelaskan di sini.\n\nParagraf ini harus tetap ada.";
	assert.equal(stripNextBlock(midOnly), midOnly);

	// Gambar HP (tampil.ts) juga menjaga paragraf dan kode.
	const r = new Gambar("id", "/tmp/proj");
	const blocks = r.draw({
		type: "message",
		id: "m1",
		timestamp: new Date(1000).toISOString(),
		message: { role: "assistant", content: [{ type: "text", text: raw }] },
	});
	assert.equal(blocks.length, 1);
	assert.equal(blocks[0]!.k, "text");
	const md = (blocks[0] as any).md as string;
	assert.ok(md.includes("Gunakan tag <next> untuk saran lanjutan."));
	assert.ok(md.includes("Paragraf penting sesudahnya."));
	assert.ok(!md.includes("Jalankan tes"));

	// TextBlock CLI juga tidak memotong paragraf sesudahnya.
	const tb = new TextBlock({ style: () => ({} as any), open: () => false, t: () => ({} as any), touch: () => {} } as any);
	tb.set(raw);
	assert.ok((tb as any).text.includes("Paragraf penting sesudahnya."));
	assert.ok(!(tb as any).text.includes("Jalankan tes"));
});

test("#20: /copy membuang blok <next> dan siaran menahan tag terbelah tetapi melepaskan teks biasa", () => {
	// /copy
	let copied = "";
	const fakeApp: any = {
		engine: { session: { getLastAssistantText: () => "Jawaban final.\n\n<next>\nSaran rahasia\n</next>" } },
		copy: (s: string) => (copied = s),
		say: () => {},
		t: { ui: { nothingToCopy: "", noCode: "", copiedCode: "", copiedAnswer: "" } },
	};
	copy(fakeApp, "");
	assert.equal(copied, "Jawaban final.");

	// safeStreamPrefix dengan tag terbelah
	assert.equal(safeStreamPrefix("Halo <ne"), "Halo ");
	assert.equal(safeStreamPrefix("Halo <next>\nSaran"), "Halo");
	assert.equal(safeStreamPrefix("Halo <next>\nSaran\n</next>"), "Halo");

	// Siaran langsung menahan <next> yang terbelah di dua delta.
	const sent: any[] = [];
	const src = {
		queue: () => [],
		jobs: () => [],
		settings: () => ({ model: "auto", thinking: "medium" as const, mode: "ask_risky" as const, context: 0 }),
	};
	const siaran = new Siaran({ project: "/tmp/proj", from: src, send: (_lang, m) => sent.push(m) });
	const push = (delta: string) =>
		(siaran as any).session({
			type: "message_update",
			assistantMessageEvent: { type: "text_delta", delta },
		});
	push("Jawaban ");
	push("<ne");
	push("xt>\nSaran 1\n</next>");
	(siaran as any).flush();
	const streamed = sent.filter((m) => m.t === "delta" && m.k === "text").map((m) => m.add ?? m.set ?? "").join("");
	assert.ok(streamed.includes("Jawaban"));
	assert.ok(!streamed.includes("<next>"));
	assert.ok(!streamed.includes("Saran 1"));

	// Jika ternyata bukan blok penutup (ada paragraf sesudahnya), teks tetap dilepas.
	const sent2: any[] = [];
	const siaran2 = new Siaran({ project: "/tmp/proj", from: src, send: (_lang, m) => sent2.push(m) });
	const push2 = (delta: string) =>
		(siaran2 as any).session({
			type: "message_update",
			assistantMessageEvent: { type: "text_delta", delta },
		});
	push2("Pakai <next> di tengah.");
	push2("\n\nParagraf lanjutan.");
	(siaran2 as any).session({ type: "message_end", message: { role: "assistant", content: [] } });
	(siaran2 as any).flush();
	const streamed2 = sent2
		.filter((m) => m.t === "delta" && m.k === "text")
		.reduce((acc, m) => (m.set !== undefined ? m.set : acc + (m.add ?? "")), "");
	assert.ok(streamed2.includes("Pakai <next> di tengah."));
	assert.ok(streamed2.includes("Paragraf lanjutan."));
	siaran.dispose();
	siaran2.dispose();
});

test("#21: note jawaban ask dipotong maksimal 4000 karakter agar tidak memutus HP", () => {
	const r = new Gambar("id", "/tmp/proj");
	const long = "A".repeat(12_000);
	const blocks = r.draw({
		type: "custom",
		id: "e1",
		customType: "griphub.ask",
		timestamp: new Date(1000).toISOString(),
		data: { answers: [{ question: "Penjelasan?", selected: [], custom: long }] },
	});
	assert.equal(blocks.length, 1);
	assert.equal(blocks[0]!.k, "note");
	assert.ok((blocks[0] as any).text.length <= 4_000);
});

test("#24b: measureWriting tidak menghitung tok/s bila thinking tidak dialirkan", async () => {
	const { Engine } = await import("../packages/cli/src/agent/engine.ts");
	const fake: any = Object.create(Engine.prototype);
	fake.run = { writeMs: 0, outputTokens: 0 };
	fake.writing = { first: null, last: null, sawThinking: false, sawToolCall: false, sawText: false };
	const origNow = performance.now;
	let fakeNow = 1000;
	performance.now = () => fakeNow;
	try {
		// Thinking tidak dialirkan, hanya text_delta yang masuk -> harus dilewati (tidak inflating tok/s).
		fake.measureWriting({ type: "message_start", message: { role: "assistant" } });
		fakeNow = 1000;
		fake.measureWriting({ type: "message_update", message: { role: "assistant" }, assistantMessageEvent: { type: "text_delta", delta: "ok" } });
		fakeNow = 1200;
		fake.measureWriting({ type: "message_update", message: { role: "assistant" }, assistantMessageEvent: { type: "text_end" } });
		fake.measureWriting({
			type: "message_end",
			message: {
				role: "assistant",
				usage: { output: 2000 },
				content: [{ type: "thinking", thinking: "panjang" }, { type: "text", text: "ok" }],
			},
		});
		assert.equal(fake.run.outputTokens, 0);
		assert.equal(fake.run.writeMs, 0);

		// Jika thinking + text sama-sama dialirkan, seluruh rentang dihitung.
		fake.measureWriting({ type: "message_start", message: { role: "assistant" } });
		fakeNow = 2000;
		fake.measureWriting({ type: "message_update", message: { role: "assistant" }, assistantMessageEvent: { type: "thinking_delta", delta: "pikir" } });
		fakeNow = 3500;
		fake.measureWriting({ type: "message_update", message: { role: "assistant" }, assistantMessageEvent: { type: "text_delta", delta: "ok" } });
		fakeNow = 4000;
		fake.measureWriting({ type: "message_update", message: { role: "assistant" }, assistantMessageEvent: { type: "text_end" } });
		fake.measureWriting({
			type: "message_end",
			message: {
				role: "assistant",
				usage: { output: 200 },
				content: [{ type: "thinking", thinking: "pikir" }, { type: "text", text: "ok" }],
			},
		});
		assert.equal(fake.run.outputTokens, 200);
		assert.equal(fake.run.writeMs, 2000);
	} finally {
		performance.now = origNow;
	}
});

test("#22 dan #23: aktivitas dedupe per at (naik versi cache), hitung commit 3 jalur, dan berkas berubah nyata", () => {
	const dir = makeTmp("ghc-act-t6-");
	try {
		mkdirSync(join(dir, "agent/sessions/p1"), { recursive: true });
		mkdirSync(join(dir, "cache"), { recursive: true });
		// Cache versi lama (v1) berisi hitungan salah — harus diabaikan.
		writeFileSync(
			join(dir, "cache/aktivitas.json"),
			JSON.stringify({
				version: 1,
				files: {
					[join(dir, "agent/sessions/p1/s1.jsonl")]: {
						mtimeMs: Date.now() + 1_000_000,
						size: 1,
						project: "/proj/a",
						chatId: "s1",
						days: { "2026-12-27": { turns: 99, filesChanged: 99, commits: 0, credits: 999, ms: 999, models: { m1: 99 } } },
					},
				},
			}),
		);

		const t0 = Date.parse("2026-12-27T02:00:00Z"); // 09:00 WIB
		const rows = [
			JSON.stringify({ type: "session", id: "s1", cwd: "/proj/a" }),
			// Dua hasil dengan `at` sama (biaya awal lalu final) — hanya yang terakhir dihitung.
			JSON.stringify({ type: "custom", customType: "griphub.result", data: { at: t0, summary: { requests: 2, credits: 1.5, ms: 5000, changed: true, models: ["m1"] } } }),
			JSON.stringify({ type: "custom", customType: "griphub.result", data: { at: t0, summary: { requests: 2, credits: 1.2, ms: 5000, changed: true, models: ["m1"] } } }),
			// Assistant memanggil edit 2 berkas berbeda + 1 berkas sama (jadi 2 berkas unik) + 1 bash git commit.
			JSON.stringify({
				type: "message",
				timestamp: new Date(t0 + 1000).toISOString(),
				message: {
					role: "assistant",
					content: [
						{ type: "toolCall", id: "tc1", name: "edit", arguments: { path: "src/a.ts" } },
						{ type: "toolCall", id: "tc2", name: "write", arguments: { path: "src/b.ts" } },
						{ type: "toolCall", id: "tc3", name: "edit", arguments: { path: "src/a.ts" } },
						{ type: "toolCall", id: "tc4", name: "bash", arguments: { command: 'git commit -m "agent commit"' } },
						{ type: "toolCall", id: "tc5", name: "bash", arguments: { command: 'git commit -m "gagal"' } },
					],
				},
			}),
			JSON.stringify({ type: "message", timestamp: new Date(t0 + 1100).toISOString(), message: { role: "toolResult", toolCallId: "tc1", toolName: "edit", isError: false } }),
			JSON.stringify({ type: "message", timestamp: new Date(t0 + 1200).toISOString(), message: { role: "toolResult", toolCallId: "tc2", toolName: "write", isError: false } }),
			JSON.stringify({ type: "message", timestamp: new Date(t0 + 1300).toISOString(), message: { role: "toolResult", toolCallId: "tc3", toolName: "edit", isError: false } }),
			JSON.stringify({ type: "message", timestamp: new Date(t0 + 1400).toISOString(), message: { role: "toolResult", toolCallId: "tc4", toolName: "bash", isError: false } }),
			JSON.stringify({ type: "message", timestamp: new Date(t0 + 1500).toISOString(), message: { role: "toolResult", toolCallId: "tc5", toolName: "bash", isError: true } }),
			// Perintah !git commit berhasil.
			JSON.stringify({ type: "message", timestamp: new Date(t0 + 2000).toISOString(), message: { role: "bashExecution", command: 'git commit -m "shell"', exitCode: 0, timestamp: t0 + 2000 } }),
			// Commit lewat /commit atau app HP.
			JSON.stringify({ type: "custom", customType: "griphub.commit", timestamp: new Date(t0 + 3000).toISOString(), data: { v: 1, at: t0 + 3000, files: 2 } }),
		];
		writeFileSync(join(dir, "agent/sessions/p1/s1.jsonl"), `${rows.join("\n")}\n`);

		const r = computeActivity({ dir, by: "turns", now: t0 + 60_000 });
		const day = r.days.find((d) => d.date === "2026-12-27")!;
		assert.equal(day.turns, 1);
		assert.equal(day.credits, 1.2);
		assert.equal(day.filesChanged, 2);
		assert.equal(day.commits, 3);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
