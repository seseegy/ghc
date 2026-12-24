import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// Masing-masing satu berkas tanpa paket lain, supaya bisa diunduh dan dijalankan langsung di VPS. Ikut disimpan di repo.
const skrip = {
	"cek-biaya": "Mencocokkan perkiraan biaya GripHub Code dengan log router.",
	"cek-alir": "Mengukur apakah jawaban router mengalir atau datang sekaligus.",
};
const tujuan = process.argv[2] ?? ".";
for (const [nama, guna] of Object.entries(skrip)) {
	await build({
		absWorkingDir: fileURLToPath(new URL("..", import.meta.url)),
		entryPoints: [`scripts/${nama}/main.ts`],
		outfile: `${tujuan}/${nama}.mjs`,
		bundle: true,
		format: "esm",
		platform: "node",
		target: "node18",
		charset: "utf8",
		banner: { js: `// Dibuat oleh \`npm run build\` dari scripts/${nama}; jangan disunting langsung.\n// ${guna} Jalankan: node ${nama}.mjs` },
		logLevel: "warning",
	});
}
