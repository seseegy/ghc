// Membandingkan Router Pintar dengan satu model tetap pada tugas coding kecil yang sama.
//   node banding.mjs            enam tugas, masing-masing dua kali: Router Pintar dan model tetap
//   node banding.mjs --help     pilihan lain
// Memakai perintah `griphub` yang terpasang beserta login-nya, jadi skrip ini tidak pernah memegang kunci.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const HELP = `Membandingkan Router Pintar dengan satu model tetap pada tugas coding kecil yang sama.

  node banding.mjs                  enam tugas, model tetap dipilihkan
  node banding.mjs --model <id>     tentukan model tetapnya
  node banding.mjs --batas 1        berhenti di 1 kredit (bawaan 2)
  node banding.mjs --tugas 3        tiga tugas pertama saja
  node banding.mjs --ya             tanpa bertanya, untuk dijalankan di latar

Perlu griphub 0.2 atau lebih baru yang sudah login. Semua dikerjakan di folder sementara yang dihapus sesudahnya.`;

const PKG = (test) => JSON.stringify({ name: "tugas", private: true, type: "module", ...(test && { scripts: { test: "node --test" } }) }, null, 2);

/** `check` jalan di proses terpisah setelah agent selesai, dan tidak pernah ditunjukkan kepadanya. */
const TASKS = [
	{
		name: "Cari letak kode",
		prompt: "Di mana ongkos kirim dihitung di proyek ini? Sebutkan nama fungsi dan berkasnya saja.",
		files: {
			"package.json": PKG(),
			"src/cart.js": "import { shippingFee } from './rules/delivery.js';\nexport const total = (items, km) => items.reduce((n, i) => n + i.price * i.qty, 0) + shippingFee(km);\n",
			"src/rules/delivery.js": "const PER_KM = 2500;\nexport function shippingFee(km) {\n  return km <= 3 ? 0 : (km - 3) * PER_KM;\n}\n",
			"src/rules/discount.js": "export const discount = (total) => (total > 500000 ? total * 0.05 : 0);\n",
		},
		answer: (text) => /shippingFee/.test(text) && /delivery\.js/.test(text),
	},
	{
		name: "Perbaiki halaman",
		prompt: "Tes di proyek ini gagal. Perbaiki kodenya, jangan ubah tesnya.",
		files: {
			"package.json": PKG(true),
			"page.js": "/** Halaman dimulai dari 1. */\nexport function page(items, number, size) {\n  const start = number * size;\n  return { items: items.slice(start, start + size - 1), pages: Math.floor(items.length / size) };\n}\n",
			"page.test.js": "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { page } from './page.js';\ntest('halaman pertama', () => assert.deepEqual(page([1, 2, 3, 4, 5], 1, 2), { items: [1, 2], pages: 3 }));\n",
		},
		check: "const { page } = await at('page.js'); eq(page([1,2,3,4,5],3,2),{items:[5],pages:3}); eq(page([1,2,3,4],2,2),{items:[3,4],pages:2}); eq(page([],1,2),{items:[],pages:0});",
	},
	{
		name: "Tambah fungsi",
		prompt: "Tambahkan fungsi parseDuration(teks) di time.js dan ekspor. Ia mengubah teks seperti 1h30m, 45s, atau 2d menjadi jumlah detik. Satuannya d, h, m, s, boleh digabung dari besar ke kecil. Teks kosong atau yang tidak dikenali melempar RangeError.",
		files: { "package.json": PKG(), "time.js": "export const MINUTE = 60;\nexport const HOUR = 60 * MINUTE;\nexport const DAY = 24 * HOUR;\n" },
		check: "const { parseDuration: p } = await at('time.js'); eq([p('1h30m'),p('45s'),p('2d'),p('1d2h3m4s')],[5400,45,172800,93784]); for (const x of ['','abc','10','1x','5m!']) bad(() => p(x), RangeError);",
	},
	{
		name: "Baca CSV",
		prompt: "Fungsi parse di csv.js memecah baris dengan split, jadi salah untuk nilai di dalam tanda kutip. Perbaiki supaya nilai berkutip boleh berisi koma, baris baru, dan tanda kutip ganda yang ditulis dua kali. Akhir baris boleh \\n atau \\r\\n, dan baris kosong di akhir diabaikan. Tetap tanpa paket tambahan.",
		files: { "package.json": PKG(), "csv.js": "/** Mengembalikan larik baris; setiap baris larik teks. */\nexport function parse(text) {\n  return text.split('\\n').map((line) => line.split(','));\n}\n" },
		check: "const { parse } = await at('csv.js'); eq(parse('a,b\\n1,2'),[['a','b'],['1','2']]); eq(parse('\"x, y\",\"dia bilang \"\"ya\"\"\"\\r\\n\"dua\\nbaris\",\\r\\n'),[['x, y','dia bilang \"ya\"'],['dua\\nbaris','']]);",
	},
	{
		name: "Rapikan kode kembar",
		prompt: "Refaktor report.js: ketiga fungsinya mengulang cara menghitung yang sama. Pindahkan ke satu fungsi bernama summarize yang juga diekspor, tanpa mengubah hasil ketiganya.",
		files: {
			"package.json": PKG(),
			"report.js": ["daily", "weekly", "monthly"].map((n, i) => `export function ${n}(sales) {\n  let total = 0;\n  let best = null;\n  for (const s of sales) {\n    if (s.day >= ${[1, 7, 30][i]}) continue;\n    total += s.amount;\n    if (!best || s.amount > best.amount) best = s;\n  }\n  return { label: '${n}', total, best: best ? best.name : null };\n}\n`).join("\n"),
		},
		check: "const m = await at('report.js'); const s=[{name:'a',day:0,amount:5},{name:'b',day:3,amount:9},{name:'c',day:20,amount:7},{name:'d',day:40,amount:99}]; eq([m.daily(s),m.weekly(s),m.monthly(s),m.daily([])],[{label:'daily',total:5,best:'a'},{label:'weekly',total:14,best:'b'},{label:'monthly',total:21,best:'b'},{label:'daily',total:0,best:null}]); eq(typeof m.summarize,'function'); eq((text('report.js').match(/\\b(?:for|reduce|filter)\\b/g)??[]).length<=3,true);",
	},
	{
		name: "Cari penyebab balapan",
		prompt: "Debug cache.js: saat dua permintaan untuk kunci yang sama datang bersamaan, load dipanggil dua kali. Seharusnya sekali saja. Kalau load gagal, permintaan berikutnya harus mencoba lagi, dan nilai undefined tetap dianggap sudah tersimpan.",
		files: { "package.json": PKG(), "cache.js": "export function createCache(load) {\n  const values = new Map();\n  return {\n    async get(key) {\n      if (values.get(key)) return values.get(key);\n      const value = await load(key);\n      values.set(key, value);\n      return value;\n    },\n  };\n}\n" },
		check: "const { createCache } = await at('cache.js'); let n=0; const wait=()=>new Promise(r=>setTimeout(r,20)); const c=createCache(async k=>{n++;await wait();if(k==='gagal'&&n<3)throw new Error('x');return k==='kosong'?undefined:k+n}); const [a,b]=await Promise.all([c.get('a'),c.get('a')]); eq([a,b,n],['a1','a1',1]); let f=0; await c.get('gagal').catch(()=>f++); eq(f,1); eq(await c.get('gagal'),'gagal3'); await c.get('kosong'); await c.get('kosong'); eq(n,4);",
	},
];

const num = (v) => v.toLocaleString("id-ID", { maximumFractionDigits: v < 1 ? 4 : 2 });
const say = (line = "") => process.stdout.write(`${line}\n`);

let stopping = false;
let running = null;

/** Perintah griphub: yang ada di PATH, atau tempat pasang.sh menaruhnya. */
function findGriphub() {
	for (const cmd of ["griphub", join(homedir(), ".local/bin/griphub")]) {
		const r = spawnSync(cmd, ["--version"], { encoding: "utf8" });
		const v = /griphub (\d+)\.(\d+)/.exec(r.stdout ?? "");
		if (v) return { cmd, version: r.stdout.trim(), ok: Number(v[1]) > 0 || Number(v[2]) >= 2 };
	}
	return null;
}

function readJson(cmd, args) {
	const r = spawnSync(cmd, [...args, "--json"], { encoding: "utf8", timeout: 60_000 });
	if (r.status !== 0) return { error: (r.stderr || "").trim().split("\n")[0] || `kode ${r.status}`, code: r.status };
	return JSON.parse(r.stdout);
}

/** Perkiraan kasar satu tugas: beberapa permintaan, masing-masing membawa sekitar 9.000 token. */
const guess = (m) => 5 * Math.max(m.minimum, (m.credits_per_million * 9_000) / 1e6);

/**
 * Model yang wajar dipakai orang untuk semua tugas: sepertiga harga teratas, sehat, dan bisa berpikir. Diambil yang
 * termurah, jadi pembandingnya tidak menguntungkan Router Pintar.
 */
function fixedModel(models) {
	const priced = models.filter((m) => m.credits_per_million !== null && m.minimum !== null).sort((a, b) => a.credits_per_million - b.credits_per_million);
	const line = priced[Math.floor((priced.length * 2) / 3)]?.credits_per_million ?? 0;
	// Tagihan token model Claude di router pernah jauh di atas yang dikirim, jadi bukan pembanding yang adil.
	return priced.filter((m) => m.credits_per_million >= line && m.health === "up" && m.reasoning && !m.id.startsWith("claude")).sort((a, b) => guess(a) - guess(b))[0];
}

async function attempt(cmd, root, task, model, limit) {
	const dir = mkdtempSync(join(root, "tugas-"));
	for (const [path, text] of Object.entries(task.files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	spawnSync("git", ["init", "-q"], { cwd: dir });
	const began = Date.now();
	const child = spawn(cmd, ["-p", task.prompt, "--json", "--no-session", "--model", model, "--max-credits", String(limit), "--max-turns", "25", "--allow", "npm test", "--allow", "node --test"], { cwd: dir, stdio: ["ignore", "pipe", "ignore"] });
	running = child;
	let out = "";
	child.stdout.setEncoding("utf8").on("data", (d) => (out += d));
	const timer = setTimeout(() => child.kill("SIGTERM"), 10 * 60_000);
	await new Promise((done) => {
		child.on("close", done);
		child.on("error", done);
	});
	clearTimeout(timer);
	running = null;
	const events = out.split("\n").flatMap((l) => {
		try {
			return [JSON.parse(l)];
		} catch {
			return [];
		}
	});
	const end = events.findLast((e) => e.type === "turn.completed") ?? {};
	const answer = events.findLast((e) => e.type === "message.completed")?.text ?? "";
	const used = [...new Set(events.filter((e) => e.type === "model.selected" || e.type === "model.switched").map((e) => e.model ?? e.to))];
	return {
		pass: task.answer ? task.answer(answer) : verify(root, dir, task.check),
		status: end.status ?? "terputus",
		error: end.error,
		credits: typeof end.credits === "number" && end.credits_source !== "unknown" ? end.credits : null,
		requests: end.requests ?? 0,
		// Perintah yang ditulis model untuk proyek contoh, jadi aman disalin.
		denied: events.filter((e) => e.type === "tool.completed" && e.status === "denied").map((e) => String(e.command ?? e.path ?? e.tool).replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").slice(0, 70)),
		seconds: Math.round((Date.now() - began) / 1000),
		models: used.length ? used : [model],
	};
}

function verify(root, dir, check) {
	const file = join(root, "periksa.mjs");
	writeFileSync(file, `import assert from "node:assert/strict";\nimport { readFileSync } from "node:fs";\nconst base = ${JSON.stringify(pathToFileURL(`${dir}/`).href)};\nconst at = (p) => import(new URL(p, base).href);\nconst text = (p) => readFileSync(new URL(p, base), "utf8");\nconst eq = assert.deepEqual;\nconst bad = assert.throws;\n${check}\nconsole.log("LULUS");\nprocess.exit(0);\n`);
	const r = spawnSync(process.execPath, [file], { encoding: "utf8", timeout: 10_000, env: { PATH: process.env.PATH, HOME: root } });
	return r.status === 0 && /^LULUS$/m.test(r.stdout);
}

const ask = (question) =>
	new Promise((done) => {
		const rl = createInterface({ input: process.stdin, output: process.stdout });
		rl.on("SIGINT", () => rl.close());
		rl.on("close", () => done(""));
		rl.question(question, (a) => {
			done(a.trim());
			rl.close();
		});
	});

function report(rows, fixed, version, spent, stop) {
	const both = rows.filter((r) => r.auto && r.fixed);
	say();
	say("--- hasil, boleh disalin ---");
	say(`${version}, Node ${process.versions.node}`);
	say(`Router Pintar dibanding ${fixed}`);
	for (const r of rows) {
		const cell = (x) => (x ? `${x.pass ? "lulus" : "gagal"} ${x.credits === null ? "?" : num(x.credits)} (${x.requests}x, ${x.seconds} dtk${x.denied.length ? `, ${x.denied.length} ditolak` : ""}${["completed", "completed_with_denials"].includes(x.status) ? "" : `, ${x.status}`})` : "tidak dijalankan");
		say(`${r.task.name}`);
		say(`  pintar  ${cell(r.auto)} ${r.auto ? r.auto.models.join(" > ") : ""}`);
		say(`  tetap   ${cell(r.fixed)}`);
		for (const c of new Set([...(r.auto?.denied ?? []), ...(r.fixed?.denied ?? [])])) say(`  ditolak: ${c}`);
	}
	const sum = (k) => both.reduce((n, r) => n + (r[k].credits ?? 0), 0);
	const passed = (k) => both.filter((r) => r[k].pass).length;
	if (stop) say(`Berhenti: ${stop}`);
	say(`Terpakai: ${num(spent)} kredit (sekitar Rp ${num(Math.ceil(spent * 300))})`);
	if (!both.length || both.some((r) => r.auto.credits === null || r.fixed.credits === null)) {
		say("Kesimpulan: belum bisa dibandingkan.");
		return 1;
	}
	const [a, f] = [sum("auto"), sum("fixed")];
	say(`Router Pintar: ${passed("auto")} dari ${both.length} lulus, ${num(a)} kredit`);
	say(`Model tetap:   ${passed("fixed")} dari ${both.length} lulus, ${num(f)} kredit`);
	// Selisih di bawah satu persen bisa berasal dari jawaban yang panjangnya berbeda.
	const same = Math.abs(a - f) <= f / 100;
	const cheaper = a < f && !same;
	const equal = passed("auto") >= passed("fixed");
	const diff = f > 0 ? Math.round((Math.abs(f - a) / f) * 100) : 0;
	say(`Kesimpulan: Router Pintar ${same ? "sama biayanya" : cheaper ? `${diff}% lebih murah` : `${diff}% lebih mahal`}, ${equal ? "dengan tingkat berhasil yang setara atau lebih baik" : "tetapi lebih sering gagal"}.`);
	return cheaper && equal ? 0 : 1;
}

async function main() {
	const args = process.argv.slice(2);
	let [cap, count, model, yes] = [2, TASKS.length, null, false];
	for (let i = 0; i < args.length; i++) {
		const next = args[i + 1];
		if (args[i] === "--batas" && Number(next?.replace(",", ".")) > 0) (cap = Number(next.replace(",", "."))), i++;
		else if (args[i] === "--tugas" && Number.isInteger(Number(next)) && Number(next) > 0) (count = Math.min(TASKS.length, Number(next))), i++;
		else if (args[i] === "--model" && next && !next.startsWith("-")) (model = next), i++;
		else if (args[i] === "--ya") yes = true;
		else {
			say(HELP);
			return args[i] === "--help" ? 0 : 2;
		}
	}
	if (!yes && !(process.stdin.isTTY && process.stdout.isTTY)) {
		say("Jalankan langsung di terminal, karena skrip ini bertanya sebelum memakai kredit. Untuk di latar, tambahkan --ya.");
		return 2;
	}
	const g = findGriphub();
	if (!g?.ok) {
		say(g ? `${g.version} terlalu lama. Pasang versi 0.2 dulu.` : "Perintah griphub tidak ditemukan. Pasang dulu, lalu jalankan griphub login.");
		return 2;
	}
	const before = readJson(g.cmd, ["balance"]);
	if (before.error) {
		say(before.code === 4 ? "griphub belum login atau kuncinya ditolak. Jalankan: griphub login" : `Router tidak bisa dibaca: ${before.error}`);
		return 1;
	}
	const list = readJson(g.cmd, ["models"]);
	if (list.error) {
		say(`Daftar model tidak bisa dibaca: ${list.error}`);
		return 1;
	}
	const fixed = model ? list.models.find((m) => m.id === model) : fixedModel(list.models);
	if (!fixed || fixed.credits_per_million === null || fixed.minimum === null) {
		say(model ? `Model ${model} tidak ada atau belum punya tarif.` : "Tidak ada model yang cocok sebagai pembanding. Tentukan sendiri dengan --model <id>.");
		return 1;
	}
	const tasks = TASKS.slice(0, count);
	const likely = guess(fixed) * tasks.length * 2;
	say(`${tasks.length} tugas kecil, masing-masing dikerjakan dua kali: dengan Router Pintar dan dengan ${fixed.id}.`);
	if (!model) say("Itu model kelas atas yang termurah saat ini. Untuk yang lain: --model <id>.");
	say(`Perkiraan paling banyak ${num(Math.min(likely, cap))} kredit (sekitar Rp ${num(Math.ceil(Math.min(likely, cap) * 300))}). Skrip berhenti di ${num(cap)} kredit menurut pemakaian nyata.`);
	say("Batas itu bisa terlewati oleh satu permintaan yang sudah terkirim. Folder proyekmu tidak disentuh.");
	if (before.suspended || before.balance < Math.min(likely, cap)) {
		say(before.suspended ? "Akun sedang ditangguhkan." : "Saldomu kurang dari perkiraan itu. Kurangi dengan --tugas 2, atau isi saldo dulu.");
		return 1;
	}
	if (!yes && !/^(?:y|ya|yes)$/i.test(await ask("Lanjut? Ketik y lalu Enter: "))) {
		say("Dibatalkan. Tidak ada kredit yang terpakai.");
		return 0;
	}
	process.on("SIGINT", () => {
		if (stopping) running?.kill("SIGKILL");
		stopping = true;
		say("\nBerhenti setelah hasil yang ada dihitung.");
	});
	const root = mkdtempSync(join(tmpdir(), "griphub-banding-"));
	const rows = tasks.map((task) => ({ task }));
	const each = cap / 4;
	let spent = 0;
	let stop = "";
	try {
		for (const [i, row] of rows.entries()) {
			// Bergantian siapa yang duluan, supaya keadaan router yang berubah tidak menguntungkan salah satu.
			for (const arm of i % 2 ? ["fixed", "auto"] : ["auto", "fixed"]) {
				const left = cap - spent;
				if (stopping) stop = "dihentikan olehmu";
				else if (left < guess(fixed)) stop = "batas kredit tercapai";
				if (stop) break;
				say(`${i + 1}/${rows.length} ${row.task.name}, ${arm === "auto" ? "Router Pintar" : fixed.id} (terpakai ${num(spent)})`);
				const limit = Math.min(left, each);
				const r = await attempt(g.cmd, root, row.task, arm === "auto" ? "auto" : fixed.id, Number(limit.toFixed(6)));
				spent += r.credits ?? 0;
				if (stopping) stop = "dihentikan olehmu";
				else if (r.status === "invalid_key") stop = "kunci ditolak";
				else if (r.error === "credits_exhausted") stop = "saldo habis";
				else if (r.credits === null) stop = "biaya tidak diketahui";
				// Yang terpotong oleh sisa batas bukan kegagalan modelnya, jadi pasangan ini tidak dihitung.
				else if (r.status === "credits_exhausted" && limit < each) stop = "batas kredit tercapai";
				if (stop) break;
				row[arm] = r;
			}
			if (stop) break;
		}
	} finally {
		if (existsSync(root)) rmSync(root, { recursive: true, force: true });
	}
	return report(rows, fixed.id, g.version, spent, stop);
}

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 19)) {
	say(`Perlu Node.js 22.19 atau lebih baru; yang terpasang ${process.versions.node}.`);
	process.exitCode = 2;
} else process.exitCode = await main();
