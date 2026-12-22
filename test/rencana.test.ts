import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("setiap fitur P1 di rancangan bagian 4 ada tepat sekali di daftar periksa", () => {
	const design = read("projectghc.md").split("\n## 4.")[1]!.split("\n## 5.")[0]!;
	const cells = (line: string) => line.split("|").map((c) => c.trim());
	const wanted = design.split("\n").map(cells).filter((c) => c.length >= 5 && c.at(-2)!.startsWith("P1")).map((c) => c[1]!);
	const list = read("docs/rencana-tahap-1.md").split("## Daftar periksa P1")[1]!.split("### P1 di luar")[0]!;
	const listed = list.split("\n").map(cells).filter((c) => /^\[[ x]\]$/.test(c[1] ?? "")).map((c) => c[3]!);
	assert.equal(wanted.length, 51);
	assert.deepEqual([...listed].sort(), [...wanted].sort());
});
