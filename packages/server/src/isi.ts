/**
 * Isi chat dan proyek yang diminta HP satu per satu: gambar, berkas, info, subagent, dan ekspor. Semuanya hanya membaca.
 */

import { closeSync, existsSync, openSync, readFileSync, readSync, realpathSync, statSync, utimesSync } from "node:fs";
import { copyFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isSecretPath, listFiles, plainText } from "@griphub-code/core";
import { LIMITS } from "@griphub-code/link/hp";
import { outputDir } from "../../cli/src/agent/engine.ts";
import type { AgentRecord } from "../../cli/src/agent/subagents.ts";
import { sessionRows } from "../../cli/src/info.ts";
import { date } from "../../cli/src/format.ts";
import { exportItems, toMarkdown } from "../../cli/src/export.ts";
import { visible } from "../../cli/src/policy-check.ts";
import { type Lang, TEXT } from "../../cli/src/text.ts";
import type { Gambar } from "./tampil.ts";
import { typed } from "./tampil.ts";
import { Galat, TEKS } from "./teks.ts";
import { hashOf } from "./unggahan.ts";

export type Foto = { type: "image"; data: string; mimeType: string };

const TEXT_PIECE = 128 * 1024;
/** Isi berkas kiriman yang ikut di pesannya; yang lebih besar cukup disebut letaknya. */
const INLINE = 60 * 1024;
/** Gambar proyek yang ditampilkan di HP. */
const PICTURE_MAX = 10 * 1024 * 1024;
const PICTURES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** Sepotong isi base64. Panjangnya kelipatan empat huruf, jadi setiap potongan bisa dibaca sendiri. */
export function piece(mime: string, data: string, from = 0): { mime: string; data: string; from: number; size: number } {
	return { mime, data: data.slice(from, from + LIMITS.piece), from, size: data.length };
}

const pictures = (content: unknown): any[] => (Array.isArray(content) ? content.filter((c: any) => c?.type === "image") : []);

/** Entri yang memuat gambar yang diminta, menurut id entrinya atau panggilan tool-nya. */
export function holder(branch: any[], at: { e?: string | undefined; call?: string | undefined }): any {
	return at.call !== undefined ? branch.findLast((e) => e.type === "message" && e.message.role === "toolResult" && e.message.toolCallId === at.call) : branch.find((e) => e.id === at.e && e.type === "message");
}

/** Isi gambar dibuang saat berkas chat dibaca ringan, jadi yang diminta diambil lagi langsung dari berkasnya. */
export function picture(entry: any, i: number, file: string | null): Foto {
	const take = (e: any): any => pictures(e?.message?.content)[i];
	const have = take(entry);
	if (!have) throw new Galat("no_chat", "no_picture");
	if (have.data) return have;
	const whole = file ? take(rawEntry(file, entry.id)) : null;
	if (!whole?.data) throw new Galat("no_chat", "no_picture");
	return whole;
}

/** Satu entri utuh dari berkas chat. Hanya baris yang memuat id-nya yang diurai. */
function rawEntry(file: string, id: string): any {
	const b = readFileSync(file);
	const mark = Buffer.from(`"id":${JSON.stringify(id)}`);
	for (let i = b.indexOf(mark); i >= 0; ) {
		const to = b.indexOf(10, i) < 0 ? b.length : b.indexOf(10, i);
		try {
			const e = JSON.parse(b.toString("utf8", b.lastIndexOf(10, i) + 1, to));
			if (e?.id === id) return e;
		} catch {}
		i = b.indexOf(mark, to);
	}
	return null;
}

// --- berkas proyek ----------------------------------------------------------------------------------------------------

/** Berkas yang dimaksud [raw]: alamat relatif, alamat utuh di dalam proyek, atau bagian belakang yang hanya cocok dengan satu berkas. */
async function locate(project: string, raw: string): Promise<string> {
	const path = raw.replace(/^\.\//, "").replace(/(?:#L\d+(?:-L?\d+)?|:\d+(?::\d+)?(?:-\d+)?)$/, "");
	const root = realpathSync(project);
	const inside = (p: string): string | null => {
		try {
			const real = realpathSync(p);
			return (real === root || real.startsWith(`${root}${sep}`)) && statSync(real).isFile() ? real : null;
		} catch {
			return null;
		}
	};
	const own = path.startsWith("~/") ? join(homedir(), path.slice(2)) : isAbsolute(path) ? path : resolve(project, path);
	const direct = inside(own);
	if (direct) return direct;
	if (isAbsolute(path) || path.startsWith("~") || path.split("/").includes("..")) throw new Galat("no_folder", existsSync(own) ? "file_outside" : "no_file");
	const { files } = await listFiles(project);
	const hits = files.filter((f) => f === path || f.endsWith(`/${path}`));
	const one = hits.length === 1 ? inside(join(project, hits[0]!)) : null;
	if (one) return one;
	throw hits.length > 1 ? new Galat("no_folder", "many_files", { paths: hits.slice(0, 20) }) : new Galat("no_folder", "no_file");
}

export async function readProject(project: string, dataDir: string, raw: string, from = 0): Promise<unknown> {
	const file = await locate(project, raw);
	const home = homedir();
	if (isSecretPath(file, { project, home, dataDir })) throw new Galat("not_allowed", "file_secret");
	const path = relative(realpathSync(project), file);
	const { size } = statSync(file);
	const mime = PICTURES[/\.(\w+)$/.exec(file)?.[1]?.toLowerCase() ?? ""];
	if (mime && size <= PICTURE_MAX) return { path, bytes: size, ...piece(mime, readFileSync(file).toString("base64"), from) };
	const fd = openSync(file, "r");
	try {
		const b = Buffer.alloc(Math.min(TEXT_PIECE, Math.max(0, size - from)));
		const n = readSync(fd, b, 0, b.length, from);
		if (from === 0 && b.subarray(0, 8_192).includes(0)) return { path, bytes: size, binary: true };
		// Potongan berakhir di batas baris, atau setidaknya tidak membelah satu huruf.
		let end = n;
		if (from + n < size) {
			const nl = b.lastIndexOf(10, n - 1);
			if (nl > n / 2) end = nl + 1;
			else {
				while (end > 1 && (b[end - 1]! & 0xc0) === 0x80) end--;
				if (end > 1 && b[end - 1]! >= 0xc0) end--;
			}
		}
		return { path, bytes: size, text: plainText(b.toString("utf8", 0, end)), from, next: from + end };
	} finally {
		closeSync(fd);
	}
}

// --- berkas kiriman HP ------------------------------------------------------------------------------------------------

export interface Kiriman {
	sha: string;
	name: string;
	size: number;
}

/** Nama tanpa folder dan tanpa huruf yang bisa disalahartikan shell atau penanda di pesannya. */
export const safeName = (name: string): string => plainText(basename(name.replaceAll("\\", "/"))).replace(/[^\p{L}\p{N}._ -]+/gu, "_").replace(/\s+/g, "-").replace(/^[.-]+/, "").slice(-120) || "berkas";

/**
 * Berkas dari HP disalin ke folder keluaran griphub (dibersihkan setelah tujuh hari), yang boleh dibaca agent. Tulisan
 * pendek ikut di pesannya supaya agent tidak perlu satu permintaan lagi.
 */
export async function receive(images: string, x: Kiriman): Promise<{ path: string; block: string }> {
	const from = join(images, x.sha);
	if (!existsSync(from) || (await hashOf(from)) !== x.sha) throw new Galat("bad_message", "file");
	const { size } = statSync(from);
	const name = safeName(x.name);
	const path = join(outputDir(), `hp-${x.sha.slice(0, 8)}-${name}`);
	if (existsSync(path) && statSync(path).size === size) utimesSync(path, new Date(), new Date());
	else await copyFile(from, path);
	const small = size <= INLINE;
	const fd = openSync(from, "r");
	const head = Buffer.alloc(Math.min(size, small ? INLINE : 8_192));
	try {
		readSync(fd, head, 0, head.length, 0);
	} finally {
		closeSync(fd);
	}
	const binary = head.subarray(0, 8_192).includes(0);
	const about = binary || !small ? `[${binary ? "Binary file" : "Large text file"}, ${size} bytes. The user sent it from their phone; read it at the path above.]` : plainText(head.toString("utf8")).replaceAll("</attached-file", "<\\/attached-file");
	return { path, block: `<attached-file path="${path}" kind="upload" size="${size}">\n${about}\n</attached-file>` };
}

const SENT = /<attached-file path="[^"]*\/hp-[0-9a-f]{8}-([^"/]+)" kind="upload" size="(\d+)">/g;

/** Berkas kiriman yang disebut di satu pesan, untuk ditampilkan lagi. */
export function sent(content: unknown): { name: string; size: number }[] {
	const text = typeof content === "string" ? content : Array.isArray(content) ? content.filter((c: any) => c?.type === "text").map((c: any) => String(c.text)).join("\n") : "";
	return text.includes('kind="upload"') ? [...text.matchAll(SENT)].map((m) => ({ name: m[1]!, size: Number(m[2]) })) : [];
}

// --- subagent ---------------------------------------------------------------------------------------------------------

/** Dibaca ulang HP setiap dua detik selagi bekerja, jadi hanya langkah terbaru yang dikirim. */
const PAGE_STEPS = 150;

export function agentPage(a: AgentRecord, g: Gambar): unknown {
	const { view: v } = a;
	const early = v.steps.length - PAGE_STEPS;
	return {
		id: v.id, title: visible(v.title), profile: v.profile, state: v.state, ...(v.model && { model: v.model }), ms: Math.max(0, Math.round(v.ms)), credits: Math.max(0, v.credits), calls: v.calls,
		...(v.why && { why: v.why }), ...(v.no !== undefined && { no: v.no }), ...(v.back && { back: true }), ...(v.as && { as: visible(v.as) }), task: a.task, report: a.report,
		steps: [...(early > 0 ? [{ text: TEKS[g.lang].say.early_steps(early) }] : []), ...v.steps.slice(-PAGE_STEPS).map((x) =>
			x.kind === "text"
				? { text: x.text, ...(x.by && { by: x.by }), ...(x.follow && { follow: true }), ...(x.report && { report: true }), ...(x.read !== undefined && { read: x.read }) }
				: {
						title: g.title(x.name, x.args, x.details), tool: x.name, state: x.state, ...(x.ms !== undefined && { ms: Math.max(0, Math.round(x.ms)) }),
						...(x.state !== "running" && { side: g.side(x.name, x.args, x.details, x.state === "done") }), ...((x.why ?? a.outputs.get(x)) && { out: x.why ?? a.outputs.get(x) }),
					},
		)],
	};
}

// --- info dan ekspor --------------------------------------------------------------------------------------------------

export function costs(branch: any[], floorOf: (model: string) => number | undefined, keep: number, lang: Lang): unknown {
	const { rows, estimated, purposes } = sessionRows(branch, floorOf, keep);
	const names = TEXT[lang].costs.purpose as Record<string, string>;
	return {
		total: rows.reduce((n, r) => n + r.credits, 0), estimated,
		rows: rows.map((r) => ({ model: r.model, requests: r.requests, floored: r.floored, tokens: Math.round(r.tokens), credits: r.credits })),
		purposes: [...purposes].filter(([, c]) => c > 0).map(([p, c]) => ({ name: names[p] ?? p, credits: c })),
	};
}

export function exportText(branch: any[], o: { project: string; lang: Lang; name: string | null }): { name: string; text: string; hidden: number } {
	const t = TEXT[o.lang];
	const first = branch.find((e) => e.type === "message" && e.message.role === "user");
	if (!first) throw new Galat("no_chat", "empty_chat");
	const { items, hidden } = exportItems(branch, { project: o.project, t, lang: o.lang });
	const title = o.name ?? (typed(first.message).replace(/\s+/g, " ").slice(0, 80) || basename(o.project));
	const text = toMarkdown(items, { title, facts: [basename(o.project), date(Date.parse(first.timestamp) || Date.now(), o.lang), t.export.by] }, t);
	return { name: `${safeName(title).toLowerCase().slice(0, 60).replace(/[-.]+$/, "") || "chat"}.md`, text, hidden };
}

