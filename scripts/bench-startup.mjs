// Kecepatan buka di mesin ini. Memakai router tiruan, jadi tidak menghubungi internet dan tidak memakai kredit.
//   node scripts/bench-startup.mjs [jumlah putaran, bawaan 15]
// Median dan p90 dari proses sungguhan; putaran pertama setiap baris (tanpa simpanan kompilasi) ditulis terpisah.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { Bench } from "../test/fixtures/griphub.ts";
import { MOCK_KEY } from "../test/fixtures/mock-router.ts";

const at = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const rounds = Number(process.argv[2] ?? 15);
const DIST = at("../packages/cli/dist/griphub.js");
const SOURCE = at("../packages/cli/bin/griphub.js");
if (!existsSync(DIST)) {
	console.error("Jalankan `npm run build` dulu.");
	process.exit(2);
}
const b = await Bench.start();
// Titik masuk seperti di paket terbit: simpanan kompilasi menyala, lalu dist.
const packaged = at("../packages/cli/dist/.bench-entry.mjs");
const { writeFileSync, rmSync } = await import("node:fs");
writeFileSync(packaged, 'import { enableCompileCache } from "node:module";\nenableCompileCache();\nconst { main } = await import("./griphub.js");\nawait main(process.argv.slice(2));\n');

const env = { PATH: process.env.PATH, HOME: b.root, LANG: "id_ID.UTF-8", TERM: "xterm-256color", GRIPHUB_CODE_HOME: b.data, GRIPHUB_API_KEY: MOCK_KEY, NODE_COMPILE_CACHE: `${b.root}/compile`, MOCK_ORIGIN: b.mock.origin };
const quote = (s) => `'${s.replaceAll("'", "'\\''")}'`;
const hasScript = spawnSync("sh", ["-c", "command -v script"]).status === 0;

async function measure(label, argv, { tty = false, extra = {}, expect = 0, until } = {}) {
	const { spawn } = await import("node:child_process");
	const times = [];
	for (let i = 0; i <= rounds; i++) {
		const [cmd, args] = !tty ? [process.execPath, argv] : process.platform === "darwin" ? ["script", ["-q", "/dev/null", process.execPath, ...argv]] : ["script", ["-qec", [process.execPath, ...argv].map(quote).join(" "), "/dev/null"]];
		const began = performance.now();
		const child = spawn(cmd, args, { cwd: b.project, env: { ...env, ...extra }, stdio: ["ignore", "pipe", "pipe"], detached: Boolean(until) });
		let out = "";
		let seen = 0;
		child.stdout.on("data", (d) => {
			out += d;
			if (until && !seen && out.includes(until)) {
				seen = performance.now();
				process.kill(-child.pid, "SIGKILL");
			}
		});
		child.stderr.on("data", (d) => (out += d));
		const code = await new Promise((done) => child.on("close", done));
		if (until ? !seen : code !== expect) throw new Error(`${label}: exit ${code}\n${out.slice(-800)}`);
		times.push((seen || performance.now()) - began);
	}
	const [first, ...rest] = times;
	rest.sort((x, y) => x - y);
	const q = (p) => Math.round(rest[Math.min(rest.length - 1, Math.floor(p * rest.length))]);
	console.log(`${label.padEnd(46)} median ${String(q(0.5)).padStart(5)} ms   p90 ${String(q(0.9)).padStart(5)} ms   pertama ${Math.round(first)} ms`);
}

console.log(`Node ${process.versions.node}, ${process.platform}-${process.arch}, ${cpus().length} CPU ${cpus()[0]?.model ?? ""}, ${rounds} putaran\n`);
try {
	const mock = ["--import", at("../test/fixtures/redirect-router.mjs")];
	await measure("Node kosong (pembanding)", ["-e", "0"]);
	await measure("griphub --version, paket", [packaged, "--version"]);
	await measure("griphub --version, dari sumber", [SOURCE, "--version"]);
	await measure("griphub policy check, paket", [packaged, "policy", "check", "git status && npm test"], { expect: 3 });
	await measure("griphub -p sampai selesai, paket", [...mock, packaged, "-p", "halo", "--model", "gpt-5.6-luna", "--no-session"]);
	if (hasScript) {
		// Kolom tulis sudah menerima ketikan sejak pertama tampil; mesin agent dimuat di belakangnya.
		await measure("layar siap diketik, paket", [...mock, packaged], { tty: true, until: "Tulis pesan" });
		await measure("jawaban pertama setelah dibuka dengan pesan", [...mock, packaged, "halo dunia"], { tty: true, until: "Halo." });
	} else console.log("Tampilan tidak diukur: perintah `script` tidak ada.");
} finally {
	rmSync(packaged, { force: true });
	await b.stop();
}
