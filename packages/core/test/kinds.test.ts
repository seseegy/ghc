/** Subagent buatan sendiri: berkasnya, yang ditolak, dan kepercayaan foldernya. */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { eraseKind, folderKindsDir, KindError, type KindDraft, makeFolderKinds, parseKind, readKinds, saveKind, setTrust, slugOf, trustContent, trustState, writeKind } from "../src/index.ts";

const draft = (d: Partial<KindDraft> = {}): KindDraft => ({ name: "Penerjemah", about: "Menerjemahkan teks", profile: "read", model: "hemat", commands: [], paths: [], credits: null, minutes: null, text: "Terjemahkan.", ...d });
const file = (head: string, body = "Arahan.") => `---\n${head}\n---\n${body}\n`;
const why = (raw: string, id = "x") => {
	try {
		parseKind(raw, id, "mine");
		return "ok";
	} catch (e) {
		assert.ok(e instanceof KindError, String(e));
		return e.problem;
	}
};
const temp = async (run: (dir: string) => unknown) => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "ghc-kinds-")));
	try {
		await run(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};

describe("berkas subagent", () => {
	test("contoh di panduan terbaca utuh", () => {
		const k = parseKind(file('description: Menjalankan tes lalu memperbaiki yang gagal\nmodel: hemat\nprofile: full # boleh mengubah\ncommands:\n  - npm test\n  - "npm run lint"\npaths: [src, docs/]\ncredits: 5\nminutes: 15'), "penjaga-tes", "folder");
		assert.deepEqual(k, { id: "penjaga-tes", from: "folder", name: "Penjaga tes", about: "Menjalankan tes lalu memperbaiki yang gagal", profile: "full", model: "hemat", commands: ["npm test", "npm run lint"], paths: ["src", "docs"], credits: 5, minutes: 15, text: "Arahan." });
	});

	test("tanpa profile berarti hanya baca", () => assert.equal(parseKind(file("description: x"), "x", "mine").profile, "read"));

	test("yang salah ketik atau kosong ditolak, bukan dianggap boleh semua", () => {
		assert.equal(why("tanpa kepala"), "head");
		assert.equal(why("---\ndescription: x\n"), "head");
		assert.equal(why(file("profile: full")), "about");
		assert.equal(why(file("description: x\nprofile: full\ncomands:\n  - npm test")), "unknown_key");
		assert.equal(why(file("description: x\nprofile: full\ncommands:")), "commands");
		assert.equal(why(file("description: x\nprofile: full\ncommands: []")), "commands");
		assert.equal(why(file("description: x\nprofile: full\npaths:")), "paths");
		assert.equal(why(file("description: x\nprofile: full\ncommands: npm test")), "head");
		assert.equal(why(file("description: x\nprofile: full\nprofile: read")), "head");
		assert.equal(why(file("description: x\nprofile: bypass")), "profile");
		assert.equal(why(file("description: x\ncredits: 0")), "credits");
		assert.equal(why(file("description: x\ncredits: banyak")), "credits");
		assert.equal(why(file("description: x\nminutes: 1.5")), "minutes");
		assert.equal(why(file("description: x\nmodel: a b")), "model");
		assert.equal(why(file("description: |\n  x")), "head");
		assert.equal(why(file("description: x"), "../x"), "id");
	});

	test("perintah dan folder yang melonggarkan ditolak", () => {
		for (const c of ["npm test && rm -rf .", "echo $(id)", "npm test > a", "a | b", "a; b"]) assert.equal(why(file(`description: x\ncommands:\n  - ${JSON.stringify(c)}`)), "commands", c);
		for (const c of ["bash *", "* test", "node *", "npm *", "sudo *"]) assert.equal(why(file(`description: x\ncommands:\n  - "${c}"`)), "broad", c);
		for (const p of ["/etc", "../luar", "~/x", "a/../../b", "src/*"]) assert.equal(why(file(`description: x\nprofile: full\npaths:\n  - ${JSON.stringify(p)}`)), "paths", p);
		assert.equal(why(file("description: x\npaths: [src]")), "paths");
	});

	test("yang ditulis terbaca lagi persis sama, termasuk tanda baca", () => {
		for (const about of ["Biasa saja", "Dengan: titik dua", "# pagar", '"kutip" dan \\ garis', "true", "- strip", "akhir:"]) {
			const d = draft({ about, name: "A: b", profile: "full", commands: ["npm run test:unit", "git diff --stat"], paths: ["docs", "src/lib"], credits: 2.5, minutes: 7, text: "# Judul\n\n---\n\nIsi" });
			const { id: _i, from: _f, ...back } = parseKind(writeKind(d), "a", "mine");
			assert.deepEqual(back, d);
		}
	});

	test("nama menjadi id", () => {
		assert.equal(slugOf("Penulis Panduan!"), "penulis-panduan");
		assert.equal(slugOf("Café  2"), "cafe-2");
		assert.equal(slugOf("???"), "");
	});
});

describe("menyimpan", () => {
	test("menyimpan, mengubah dengan id tetap, dan menghapus", () =>
		temp((dir) => {
			assert.equal(saveKind(dir, draft()), "penerjemah");
			assert.equal(statSync(join(dir, "penerjemah.md")).mode & 0o077, 0);
			assert.throws(() => saveKind(dir, draft()), (e) => e instanceof KindError && e.problem === "id");
			assert.equal(saveKind(dir, draft({ name: "Nama lain" }), "penerjemah"), "penerjemah");
			assert.equal(readKinds(dir, "mine").kinds[0]!.name, "Nama lain");
			assert.throws(() => saveKind(dir, draft({ name: "Reviewer" })), (e) => e instanceof KindError && e.problem === "name");
			assert.throws(() => saveKind(dir, draft(), "../../x"), KindError);
			assert.throws(() => eraseKind(dir, "../x"), KindError);
			assert.equal(eraseKind(dir, "penerjemah"), true);
			assert.equal(eraseKind(dir, "penerjemah"), false);
		}));

	test("symlink tidak dibaca dan tidak ditulis", () =>
		temp((dir) => {
			const [out, inside] = [join(dir, "luar.md"), join(dir, "a")];
			mkdirSync(inside);
			writeFileSync(out, writeKind(draft()));
			symlinkSync(out, join(inside, "penerjemah.md"));
			assert.deepEqual(readKinds(inside, "mine"), { kinds: [], bad: [{ id: "penerjemah", from: "mine", problem: "unreadable", detail: "" }] });
			assert.throws(() => saveKind(inside, draft({ text: "ubah" }), "penerjemah"), KindError);
			assert.ok(!readFileSync(out, "utf8").includes("ubah"));
			const project = join(dir, "proyek");
			mkdirSync(join(project, ".griphub-code"), { recursive: true });
			symlinkSync(inside, folderKindsDir(project));
			assert.equal(makeFolderKinds(project), false);
			assert.equal(trustContent(project), null);
		}));

	test("paling banyak 20, dan yang terlalu besar disebut", () =>
		temp((dir) => {
			for (let i = 0; i < 20; i++) saveKind(dir, draft({ name: `n${i}` }));
			assert.throws(() => saveKind(dir, draft()), (e) => e instanceof KindError && e.problem === "many");
			writeFileSync(join(dir, "n0.md"), "x".repeat(40_000));
			assert.deepEqual(readKinds(dir, "mine").bad.map((b) => [b.id, b.problem]), [["n0", "size"]]);
		}));
});

test("subagent dari folder ikut dipercaya menurut isinya", () =>
	temp(async (dir) => {
		const project = join(dir, "p");
		mkdirSync(project);
		assert.equal(trustContent(project), null);
		assert.ok(makeFolderKinds(project));
		saveKind(folderKindsDir(project), draft());
		const trust = join(dir, "trust.json");
		const c = trustContent(project)!;
		assert.deepEqual(c.items.map((i) => [i.kind, i.path, i.agent?.name]), [["agent", ".griphub-code/agents/penerjemah.md", "Penerjemah"]]);
		assert.notEqual(trustState(trust, project, c), "trusted");
		await setTrust(trust, project, c, true);
		assert.equal(trustState(trust, project, trustContent(project)), "trusted");
		saveKind(folderKindsDir(project), draft({ commands: ["npm test"] }), "penerjemah");
		assert.notEqual(trustState(trust, project, trustContent(project)), "trusted");
		// Berkas rusak juga disebut dan ikut dihitung, supaya tidak bisa diperbaiki diam-diam setelah disetujui.
		writeFileSync(join(folderKindsDir(project), "rusak.md"), "x");
		assert.equal(trustContent(project)!.items.find((i) => i.problem)?.problem, "head");
		assert.ok(existsSync(trust));
	}));
