/** `@berkas` dan gambar di pesan: isi berkas dilampirkan, supaya agent tidak perlu satu permintaan lagi untuk membacanya. */

import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isSecretPath, listFiles, plainText, realTarget } from "@griphub-code/core";
import type { Pi } from "./agent/pi.ts";

export interface Attached {
	/** Pesan dengan isi berkas di belakangnya. */
	text: string;
	images: { type: "image"; data: string; mimeType: string }[];
	files: { path: string; lines: number }[];
	problems: { path: string; why: "empty" | "missing" | "secret" | "big" | "image" | "binary" }[];
}

const MAX_TEXT = 60 * 1024;
const MAX_NAMES = 300;
const MAX_IMAGE = 20 * 1024 * 1024;
const IMAGE = /\.(?:png|jpe?g|gif|webp)$/i;

/** `@path`, `@"path dengan spasi"`, dan akhiran `#L20-45`. Alamat email dan `@param` tidak ikut. */
export function mentions(text: string): { raw: string; path: string; from?: number; to?: number }[] {
	const out: ReturnType<typeof mentions> = [];
	for (const m of text.matchAll(/(?<![\w@/.])@(?:"([^"\n]+)"|((?:[^\s"'`,;:!?()[\]{}<>]|[,;:!?)](?=\S))+))/g)) {
		let path = m[1] ?? m[2]!.replace(/[.,;:!?)]+$/, "");
		const range = /#L(\d+)(?:-L?(\d+))?$/.exec(path);
		if (range) path = path.slice(0, range.index);
		const from = range ? Number(range[1]) : undefined;
		out.push({ raw: m[0], path, ...(from !== undefined && { from, to: Number(range![2] ?? range![1]) }) });
	}
	return out;
}

/** Path gambar yang diseret atau ditempel ke terminal: utuh, dalam kutip, `file://`, atau dengan spasi berawalan `\`. */
export function droppedImages(text: string): { raw: string; path: string }[] {
	const out: { raw: string; path: string }[] = [];
	for (const m of text.matchAll(/(?<![\w@])(?:'([^'\n]+)'|"([^"\n]+)"|((?:file:\/\/|~?\/|\.{1,2}\/)(?:\\.|[^\s\\'"])+))/g)) {
		let path = m[1] ?? m[2] ?? m[3]!.replace(/\\(.)/g, "$1");
		if (path.startsWith("file://")) {
			try {
				path = fileURLToPath(path);
			} catch {
				continue;
			}
		}
		if (IMAGE.test(path)) out.push({ raw: m[0], path });
	}
	return out;
}

export async function attach(pi: Pi, project: string, dataDir: string, text: string): Promise<Attached> {
	const out: Attached = { text, images: [], files: [], problems: [] };
	const home = homedir();
	const place = (p: string) => (p === "~" || p.startsWith("~/") ? home + p.slice(1) : isAbsolute(p) ? p : resolve(project, p));
	const blocks: string[] = [];
	const seen = new Set<string>();
	let folder: Promise<string[]> | null = null;

	const image = async (path: string, shown: string) => {
		try {
			const file = place(path);
			const st = statSync(file);
			if (!st.isFile() || st.size > MAX_IMAGE) return void out.problems.push({ path: shown, why: "big" });
			const mime = await pi.detectSupportedImageMimeTypeFromFile(file);
			const small = mime ? await pi.resizeImage(readFileSync(file), mime) : null;
			if (!small) return void out.problems.push({ path: shown, why: "image" });
			out.images.push({ type: "image", data: small.data, mimeType: small.mimeType });
			out.files.push({ path: shown, lines: 0 });
		} catch {
			out.problems.push({ path: shown, why: "missing" });
		}
	};

	for (const m of mentions(text)) {
		const file = place(m.path);
		const key = `${file}#${m.from ?? ""}-${m.to ?? ""}`;
		if (seen.has(key)) continue;
		seen.add(key);
		let st: import("node:fs").Stats;
		try {
			st = statSync(file);
		} catch {
			// Bisa saja memang bukan berkas, misalnya `@nama`. Hanya yang tampak seperti path yang disebut.
			if (/[./]/.test(m.path)) out.problems.push({ path: m.path, why: "missing" });
			continue;
		}
		if (st.isDirectory()) {
			// Hanya nama berkasnya: isinya bisa berapa saja, dan agent memilih sendiri yang perlu dibaca.
			folder ??= listFiles(project).then((r) => r.files, () => []);
			const under = relative(project, file).split("\\").join("/");
			const names = under.startsWith("..") ? [] : (await folder).filter((f) => !under || f.startsWith(`${under}/`));
			if (!names.length) {
				if (/[./]/.test(m.path)) out.problems.push({ path: m.path, why: "empty" });
				continue;
			}
			const shown = names.slice(0, MAX_NAMES);
			blocks.push(`<attached-file path="${m.path}" kind="folder">\n${plainText(shown.join("\n")).replaceAll("</attached-file", "<\\/attached-file")}${names.length > shown.length ? `\n[${names.length - shown.length} more files; use find with this path]` : ""}\n</attached-file>`);
			out.files.push({ path: m.path, lines: shown.length });
			continue;
		}
		if (IMAGE.test(file)) {
			await image(m.path, m.path);
			continue;
		}
		// Berkas rahasia tidak dilampirkan diam-diam: agent harus memintanya, dan kartu izin yang bertanya.
		if (isSecretPath(realTarget(file) ?? file, { project, home, dataDir })) {
			out.problems.push({ path: m.path, why: "secret" });
			continue;
		}
		if (st.size > MAX_TEXT && m.from === undefined) {
			out.problems.push({ path: m.path, why: "big" });
			continue;
		}
		const raw = readFileSync(file);
		if (raw.subarray(0, 8192).includes(0)) {
			out.problems.push({ path: m.path, why: "binary" });
			continue;
		}
		const all = raw.toString("utf8").split("\n");
		const from = Math.max(1, m.from ?? 1);
		const lines = all.slice(from - 1, m.to ?? all.length);
		const body = plainText(lines.join("\n")).slice(0, MAX_TEXT);
		blocks.push(`<attached-file path="${m.path}"${m.from !== undefined ? ` lines="${from}-${from + lines.length - 1}"` : ""}>\n${body.replaceAll("</attached-file", "<\\/attached-file")}\n</attached-file>`);
		out.files.push({ path: m.path, lines: lines.length });
	}
	for (const d of droppedImages(text)) {
		if (seen.has(d.path)) continue;
		seen.add(d.path);
		await image(d.path, basename(d.path));
	}
	if (blocks.length) out.text = `${text}\n\n${blocks.join("\n\n")}`;
	return out;
}

export const projectFile = (project: string, p: string) => join(project, p);
