// Menyatukan cli dan core menjadi beberapa berkas di packages/cli/dist. pi tetap paket terpisah dengan versi terkunci.
import { cpSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const cli = fileURLToPath(new URL("../packages/cli/", import.meta.url));
rmSync(`${cli}dist`, { recursive: true, force: true });
await build({
	absWorkingDir: cli,
	entryPoints: { griphub: "src/main.ts", sambung: "../server/src/sambung.ts" },
	outdir: "dist",
	bundle: true,
	splitting: true,
	format: "esm",
	platform: "node",
	target: "node22.19",
	external: ["@earendil-works/*"],
	chunkNames: "[name]-[hash]",
	legalComments: "inline",
	minifySyntax: true,
	logLevel: "warning",
});

// Dibaca agent saat ditanya tentang GripHub Code.
cpSync(fileURLToPath(new URL("../docs/panduan.md", import.meta.url)), `${cli}dist/panduan.md`);

await import("./build-cek-biaya.mjs");
