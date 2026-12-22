import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { allowMcpTool, describeMcp, editMcpFile, expandVariables, mcpAllowed, mcpEnv, mcpToolKey, mcpVariables, readMcpFile, trustContent } from "../src/index.ts";

const temp = () => mkdtempSync(join(tmpdir(), "ghc-mcp-"));

test("environment server: hanya daftar izin dan yang ditulis; kunci GripHub tidak pernah", () => {
	const env = { PATH: "/bin", HOME: "/h", LC_ALL: "C", GRIPHUB_API_KEY: "rahasia", AWS_SECRET_ACCESS_KEY: "aws", GITHUB_TOKEN: "gh", DOCS_TOKEN: "d" };
	const r = mcpEnv({ env: { TOKEN: "${DOCS_TOKEN}", X: "${GRIPHUB_API_KEY}", GRIPHUB_API_KEY: "${GRIPHUB_API_KEY}", Y: "${KOSONG:-bawaan}" } }, env);
	assert.deepEqual(r.env, { PATH: "/bin", HOME: "/h", LC_ALL: "C", TOKEN: "d", X: "", Y: "bawaan" });
	assert.deepEqual(r.missing, ["GRIPHUB_API_KEY"]);
	assert.deepEqual(expandVariables("a${B}c", {}), { value: "ac", missing: ["B"] });
	assert.deepEqual(mcpVariables({ command: "x", args: ["${A}"], env: { T: "${B:-1}" }, headers: { H: "Bearer ${A}" } }).sort(), ["A", "B"]);
	assert.equal(describeMcp({ command: "npx", args: ["-y", "foo bar"] }), 'npx -y "foo bar"');
});

test("berkas konfigurasi: dibaca longgar, ditulis tanpa menghilangkan yang lain, yang rusak tidak ditimpa", () => {
	const file = join(temp(), "a", "mcp.json");
	assert.deepEqual(readMcpFile(file, "user"), { entries: [], problem: null });
	editMcpFile(file, "satu", { command: "x" });
	const raw = JSON.parse(readFileSync(file, "utf8"));
	writeFileSync(file, JSON.stringify({ ...raw, lain: 1 }));
	editMcpFile(file, "dua", { url: "https://example.com" });
	editMcpFile(file, "satu", null);
	assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { mcpServers: { dua: { url: "https://example.com" } }, lain: 1 });
	assert.throws(() => editMcpFile(file, "nama buruk", {}));
	writeFileSync(file, "{rusak");
	assert.equal(readMcpFile(file, "user").problem, "not valid JSON");
	assert.throws(() => editMcpFile(file, "x", {}));
	assert.equal(readFileSync(file, "utf8"), "{rusak");
	writeFileSync(file, JSON.stringify({ mcpServers: { "a b": {}, baik: { command: "x" } } }));
	const r = readMcpFile(file, "user");
	assert.deepEqual(r.entries.map((e) => e.name), ["baik"]);
	assert.match(r.problem!, /a b/);
});

test("'Selalu' gugur bila konfigurasi atau penjelasan tool berubah", async () => {
	const store = join(temp(), "izin.json");
	const entry = (command: string) => ({ name: "s", origin: "user" as const, file: "", raw: { command }, hash: command });
	const key = mcpToolKey(entry("a"), { name: "t", description: "x" });
	await allowMcpTool(store, "/p", key);
	assert.ok(mcpAllowed(store, "/p").has(key));
	assert.ok(!mcpAllowed(store, "/q").has(key));
	for (const other of [mcpToolKey(entry("b"), { name: "t", description: "x" }), mcpToolKey(entry("a"), { name: "t", description: "y" }), mcpToolKey(entry("a"), { name: "t", description: "x", inputSchema: {} })]) assert.ok(!mcpAllowed(store, "/p").has(other));
	const newer = mcpToolKey(entry("b"), { name: "t", description: "x" });
	await allowMcpTool(store, "/p", newer);
	assert.deepEqual([...mcpAllowed(store, "/p")], [newer]);
});

test("server MCP proyek ikut dipercaya dan ditanyakan lagi bila isinya berubah", () => {
	const dir = temp();
	const put = (args: string[]) => writeFileSync(join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { uji: { command: "node", args, env: { T: "${TOKEN}" } } } }));
	put(["a.js"]);
	const one = trustContent(dir)!;
	assert.deepEqual(one.items, [{ kind: "mcp", path: ".mcp.json: uji", detail: "node a.js", variables: ["TOKEN"] }]);
	assert.deepEqual(one.mcpFiles, [join(dir, ".mcp.json")]);
	put(["b.js"]);
	assert.notEqual(trustContent(dir)!.hash, one.hash);
	const none = temp();
	mkdirSync(join(none, ".griphub-code"));
	writeFileSync(join(none, ".mcp.json"), "{}");
	assert.equal(trustContent(none), null);
});
