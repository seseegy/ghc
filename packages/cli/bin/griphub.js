#!/usr/bin/env node
// JavaScript biasa, supaya Node yang terlalu lama pun mendapat penjelasan, bukan galat sintaks.
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 19)) {
	console.error(`GripHub Code perlu Node.js 22.19 atau lebih baru; yang terpasang ${process.versions.node}.`);
	process.exitCode = 2;
} else {
	const { existsSync } = await import("node:fs");
	const { enableCompileCache } = await import("node:module");
	enableCompileCache?.();
	// Di repo dijalankan langsung dari sumbernya; paket yang diterbitkan hanya memuat dist.
	const source = new URL("../src/main.ts", import.meta.url);
	const { main } = await import(existsSync(source) ? source.href : new URL("../dist/griphub.js", import.meta.url).href);
	await main(process.argv.slice(2));
}
