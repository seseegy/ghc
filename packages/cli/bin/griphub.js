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
	const args = process.argv.slice(2);
	// Dijalankan sshd untuk setiap HP yang menyambung: hanya jembatannya yang dimuat, supaya HP tidak menunggu.
	const bridge = args[0] === "sambung";
	const from = bridge ? ["../../server/src/sambung.ts", "../dist/sambung.js"] : ["../src/main.ts", "../dist/griphub.js"];
	const { main } = await import(new URL(from[existsSync(source) ? 0 : 1], import.meta.url).href);
	await main(bridge ? args.slice(1) : args);
}
