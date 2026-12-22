import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// Satu berkas tanpa paket lain, supaya bisa diunduh dan dijalankan langsung di VPS. Ikut disimpan di repo.
await build({
	absWorkingDir: fileURLToPath(new URL("..", import.meta.url)),
	entryPoints: ["scripts/cek-biaya/main.ts"],
	outfile: process.argv[2] ?? "cek-biaya.mjs",
	bundle: true,
	format: "esm",
	platform: "node",
	target: "node18",
	charset: "utf8",
	banner: { js: "// Dibuat oleh `npm run build` dari scripts/cek-biaya; jangan disunting langsung.\n// Mencocokkan perkiraan biaya GripHub Code dengan log router. Jalankan: node cek-biaya.mjs" },
	logLevel: "warning",
});
