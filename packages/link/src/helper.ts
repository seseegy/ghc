/**
 * Pembantu serah terima yang dijalankan dengan `node -e` di server (lewat SSH) maupun di mesin ini.
 *
 * Satu fungsi tanpa rujukan ke luar dirinya, jadi teksnya (`Function.prototype.toString`) bisa dikirim apa adanya.
 * Masukan: satu argumen JSON berbasis64; isi berkas lewat stdin. Keluaran: satu baris JSON di stdout.
 *
 * Yang dikerjakan: daftar dan baca chat pi, keterangan git proyek, potret kerja (commit sementara dari indeks terpisah,
 * termasuk berkas baru, tanpa berkas rahasia), bundle git, menerapkan bundle tanpa menimpa (folder kotor: worktree
 * baru), dan menulis berkas chat secara atomik tanpa pernah menimpa.
 */

/* eslint-disable */
export function handoffHelper() {
	// `require` diambil dari lingkungan `node -e`, bukan dari modul ini: penggabung kode akan menggantinya dengan pembungkus
	// yang tidak ikut terkirim bersama teks fungsi ini.
	const load: (id: string) => any = (globalThis as any).require;
	const fs = load("node:fs");
	const path = load("node:path");
	const os = load("node:os");
	const cp = load("node:child_process");
	const crypto = load("node:crypto");

	const out = (v: unknown) => process.stdout.write(`${JSON.stringify(v)}\n`);
	const fail = (code: string, message: string) => {
		out({ ok: false, code, message });
		process.exit(0);
	};
	const sha = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");
	const home = os.homedir();
	const expand = (p: string) => (p === "~" ? home : p.startsWith("~/") ? path.join(home, p.slice(2)) : p);
	const git = (cwd: string, args: string[], opts: any = {}) => {
		const r = cp.spawnSync("git", args, { cwd, encoding: opts.encoding ?? "utf8", input: opts.input, env: { ...process.env, ...opts.env, GIT_TERMINAL_PROMPT: "0" }, maxBuffer: 512 * 1024 * 1024 });
		return { ok: r.status === 0, out: r.stdout, err: String(r.stderr ?? "") };
	};
	const SECRET =
		/^(?:\.env(?:\..*)?|.+\.env|.*\.(?:pem|key|p12|pfx|jks|keystore|ppk|kdbx|tfstate|tfstate\.backup)|id_(?:rsa|dsa|ecdsa|ed25519)(?:_.*)?|credentials(?:\.(?:json|ya?ml|toml|ini|txt|csv))?|(?:client_secret|service[-_]?account).*\.json|secrets?\.(?:json|ya?ml|toml|env|ini|txt)|\.npmrc|\.pypirc|\.netrc|\.pgpass|\.git-credentials|\.htpasswd|\.envrc|auth\.json|\.dev\.vars)$/i;
	const TEMPLATE = /\.(?:example|sample|template|dist|defaults?|schema)$/i;
	const isSecret = (file: string) => {
		const name = file.split("/").pop() ?? "";
		return SECRET.test(name) && !TEMPLATE.test(name) && !/\.pub$/i.test(name);
	};
	const keyFromRemote = (url: string): string | null => {
		const u = String(url).trim();
		let m = /^[\w.-]+@([\w.-]+):(?!\/)(.+)$/.exec(u);
		let host: string | undefined;
		let p: string | undefined;
		if (m) [host, p] = [m[1], m[2]];
		else {
			m = /^(?:ssh|https?|git):\/\/(?:[^@/]+@)?([\w.-]+)(?::\d+)?\/(.+)$/.exec(u);
			if (m) [host, p] = [m[1], m[2]];
		}
		if (!host || !p) return null;
		p = p.replace(/\/+$/, "").replace(/\.git$/i, "").replace(/^\/+/, "");
		return !p || p.includes("..") ? null : `git:${host.toLowerCase()}/${p.toLowerCase()}`;
	};
	const insideSessions = (agentDir: string, file: string) => {
		const root = fs.realpathSync(path.join(expand(agentDir), "sessions"));
		const real = fs.realpathSync(expand(file));
		return real.startsWith(root + path.sep) && real.endsWith(".jsonl") ? real : null;
	};

	const arg = JSON.parse(Buffer.from(process.argv[process.argv.length - 1] ?? "", "base64").toString("utf8"));
	const readStdin = () => {
		const chunks: Buffer[] = [];
		const buf = Buffer.alloc(1 << 16);
		for (;;) {
			let n = 0;
			try {
				n = fs.readSync(0, buf, 0, buf.length, null);
			} catch (e: any) {
				if (e.code === "EAGAIN") continue;
				if (e.code === "EOF") break;
				throw e;
			}
			if (!n) break;
			chunks.push(Buffer.from(buf.subarray(0, n)));
		}
		return Buffer.concat(chunks);
	};

	switch (arg.op) {
		case "list": {
			const dir = path.join(expand(arg.agentDir), "sessions");
			const found: any[] = [];
			for (const folder of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
				const sub = path.join(dir, folder);
				let names: string[] = [];
				try {
					names = fs.readdirSync(sub).filter((n: string) => n.endsWith(".jsonl"));
				} catch {
					continue;
				}
				for (const n of names) {
					const file = path.join(sub, n);
					try {
						const st = fs.lstatSync(file);
						if (!st.isFile()) continue;
						found.push({ file, mtime: st.mtimeMs, size: st.size });
					} catch {}
				}
			}
			found.sort((a, b) => b.mtime - a.mtime);
			const chats = found.slice(0, arg.limit ?? 100).map((f) => {
				const text: string = fs.readFileSync(f.file, "utf8");
				const lines = text.split("\n").filter((l) => l.trim());
				let header: any = {};
				try {
					header = JSON.parse(lines[0] ?? "{}");
				} catch {}
				let messages = 0;
				let name: string | null = null;
				let first: string | null = null;
				for (const l of lines.slice(1)) {
					let e: any;
					try {
						e = JSON.parse(l);
					} catch {
						continue;
					}
					if (e.type === "message") {
						messages++;
						if (!first && e.message?.role === "user") {
							const c = e.message.content;
							first = (typeof c === "string" ? c : Array.isArray(c) ? c.filter((x: any) => x?.type === "text").map((x: any) => x.text).join(" ") : "").slice(0, 80);
						}
					} else if (e.type === "session_info") name = e.name || null;
				}
				return { path: f.file, id: header.id ?? null, cwd: header.cwd ?? null, version: header.version ?? 1, name, first, messages, modified: f.mtime, size: f.size };
			});
			return out({ ok: true, chats, now: Date.now() });
		}
		case "read": {
			let real: string | null = null;
			try {
				real = insideSessions(arg.agentDir, arg.path);
			} catch {
				return fail("missing", "chat not found");
			}
			if (!real) return fail("forbidden", "not a chat file of this agent");
			const data = fs.readFileSync(real);
			return out({ ok: true, sha256: sha(data), data: data.toString("base64") });
		}
		case "info": {
			const dir = expand(arg.dir);
			if (!fs.existsSync(dir)) return out({ ok: true, exists: false });
			const top = git(dir, ["rev-parse", "--show-toplevel"]);
			if (!top.ok) return out({ ok: true, exists: true, git: false });
			const root = top.out.trim();
			const remote = git(root, ["remote", "get-url", "origin"]);
			const head = git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]);
			const branch = git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
			const status = git(root, ["status", "--porcelain", "--untracked-files=normal"]);
			return out({
				ok: true,
				exists: true,
				git: true,
				top: root,
				rel: path.relative(root, dir).split(path.sep).join("/"),
				remote: remote.ok ? remote.out.trim().replace(/^(https?:\/\/)[^@/]+@/, "$1") : null,
				key: remote.ok ? keyFromRemote(remote.out.trim()) : null,
				head: head.ok ? head.out.trim() : null,
				branch: branch.ok ? branch.out.trim() : null,
				dirty: status.ok ? status.out.trim().length > 0 : true,
			});
		}
		case "find": {
			// Proyek dengan kunci yang sama di workspace (rancangan sinkron 9.2 langkah 2).
			const ws = expand(arg.workspace);
			const hits: string[] = [];
			for (const n of fs.existsSync(ws) ? fs.readdirSync(ws) : []) {
				const d = path.join(ws, n);
				try {
					if (!fs.statSync(d).isDirectory() || n.startsWith(".")) continue;
				} catch {
					continue;
				}
				const r = git(d, ["remote", "get-url", "origin"]);
				const key = r.ok ? keyFromRemote(r.out.trim()) : null;
				if ((key && key === arg.key) || (!key && arg.key === `name:${n}`)) hits.push(d);
			}
			return out({ ok: true, hits, workspace: ws });
		}
		case "snapshot": {
			// Commit sementara berisi keadaan kerja: indeks terpisah, jadi indeks dan cabang pengguna tidak berubah.
			const root = expand(arg.dir);
			const head = git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]);
			if (!head.ok) return fail("no_commit", "the repository has no commit yet");
			const gitIndex = git(root, ["rev-parse", "--git-path", "index"]).out.trim();
			const tmpIndex = path.join(os.tmpdir(), `griphub-index-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
			try {
				if (fs.existsSync(path.resolve(root, gitIndex))) fs.copyFileSync(path.resolve(root, gitIndex), tmpIndex);
				const env = { GIT_INDEX_FILE: tmpIndex };
				const add = git(root, ["add", "-A", "--", "."], { env });
				if (!add.ok) return fail("git", add.err.trim());
				const listed = git(root, ["ls-files", "-z"], { env }).out.split("\0").filter(Boolean);
				const secrets = listed.filter(isSecret);
				if (secrets.length) git(root, ["rm", "-q", "--cached", "--ignore-unmatch", "--", ...secrets], { env });
				const tree = git(root, ["write-tree"], { env });
				if (!tree.ok) return fail("git", tree.err.trim());
				const headTree = git(root, ["rev-parse", "HEAD^{tree}"]).out.trim();
				const ref = `refs/griphub/handoff/${arg.id}`;
				let work = head.out.trim();
				if (tree.out.trim() !== headTree) {
					const commit = git(root, ["-c", "user.name=GripHub", "-c", "user.email=griphub@local", "commit-tree", tree.out.trim(), "-p", work, "-m", `griphub: serah terima ${arg.id}`]);
					if (!commit.ok) return fail("git", commit.err.trim());
					work = commit.out.trim();
				}
				git(root, ["update-ref", ref, work]);
				const bundle = path.join(os.tmpdir(), `griphub-${arg.id}.bundle`);
				const have = arg.base && git(root, ["merge-base", "--is-ancestor", arg.base, work]).ok;
				const b = git(root, ["bundle", "create", "-q", bundle, ref, ...(have ? [`^${arg.base}`] : [])]);
				git(root, ["update-ref", "-d", ref]);
				if (!b.ok) return fail("git", b.err.trim());
				const data = fs.readFileSync(bundle);
				fs.rmSync(bundle, { force: true });
				const committedSecrets = git(root, ["ls-files", "-z", "--", ...(secrets.length ? secrets : ["__none__"])]).out.split("\0").filter(Boolean);
				return out({ ok: true, head: head.out.trim(), work, changed: work !== head.out.trim(), secrets: secrets.filter((s: string) => !committedSecrets.includes(s)), bundle: data.toString("base64"), sha256: sha(data), full: !have });
			} finally {
				fs.rmSync(tmpIndex, { force: true });
			}
		}
		case "apply": {
			// Menerapkan potret kerja dari bundle. Folder bersih di commit dasar yang sama: diterapkan di tempat.
			// Selain itu: worktree baru di sebelahnya, tidak pernah menimpa (rancangan sinkron 9.6 B langkah 3, G13).
			const data = readStdin();
			if (sha(data) !== arg.sha256) return fail("corrupt", "the bundle arrived damaged");
			const root = expand(arg.dir);
			if (!fs.existsSync(root)) return fail("project_missing", "the project folder does not exist");
			const bundle = path.join(os.tmpdir(), `griphub-in-${arg.id}-${crypto.randomBytes(3).toString("hex")}.bundle`);
			fs.writeFileSync(bundle, data, { mode: 0o600 });
			try {
				const ref = `refs/griphub/handoff/${arg.id}`;
				const fetched = git(root, ["fetch", "-q", "--no-tags", bundle, `+${ref}:${ref}`]);
				if (!fetched.ok) return fail("git", fetched.err.trim() || "fetch from bundle failed");
				const work = git(root, ["rev-parse", ref]).out.trim();
				const head = git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]);
				const status = git(root, ["status", "--porcelain", "--untracked-files=normal"]);
				const clean = status.ok && !status.out.trim();
				if (clean && head.ok && head.out.trim() === arg.base) {
					if (work !== arg.base) {
						const diff = git(root, ["diff", "--binary", "--full-index", arg.base, work], { encoding: "buffer" });
						const applied = git(root, ["apply", "--whitespace=nowarn", "-"], { input: diff.out });
						if (!applied.ok) return fail("git", applied.err.trim());
					}
					git(root, ["update-ref", "-d", ref]);
					return out({ ok: true, mode: work === arg.base ? "same" : "applied", dir: root });
				}
				const short = String(arg.id).slice(-8);
				let target = `${root.replace(/\/+$/, "")}-${short}`;
				for (let i = 2; fs.existsSync(target); i++) target = `${root.replace(/\/+$/, "")}-${short}-${i}`;
				const branch = `griphub/serah-${short}`;
				const wt = git(root, ["worktree", "add", "-q", "-b", branch, target, work]);
				if (!wt.ok) {
					const again = git(root, ["worktree", "add", "-q", "--detach", target, work]);
					if (!again.ok) return fail("git", again.err.trim());
				}
				git(root, ["update-ref", "-d", ref]);
				return out({ ok: true, mode: "worktree", dir: target, branch, reason: clean ? "other_commit" : "dirty" });
			} finally {
				fs.rmSync(bundle, { force: true });
			}
		}
		case "clone": {
			const target = expand(arg.dir);
			if (fs.existsSync(target)) return fail("exists", "the folder already exists");
			fs.mkdirSync(path.dirname(target), { recursive: true });
			const r = git(path.dirname(target), ["clone", "-q", ...(arg.branch ? ["-b", arg.branch] : []), "--", arg.url, target]);
			if (!r.ok) return fail("clone", r.err.trim().split("\n").slice(-2).join(" "));
			return out({ ok: true, dir: target });
		}
		case "cloneBundle": {
			// Proyek tanpa remote: seluruh riwayat dibawa dalam bundle, lalu diklon di tujuan.
			const data = readStdin();
			if (sha(data) !== arg.sha256) return fail("corrupt", "the bundle arrived damaged");
			const target = expand(arg.dir);
			if (fs.existsSync(target)) return fail("exists", "the folder already exists");
			fs.mkdirSync(path.dirname(target), { recursive: true });
			const bundle = path.join(os.tmpdir(), `griphub-in-${arg.id}-${crypto.randomBytes(3).toString("hex")}.bundle`);
			fs.writeFileSync(bundle, data, { mode: 0o600 });
			try {
				const ref = `refs/griphub/handoff/${arg.id}`;
				const init = git(path.dirname(target), ["init", "-q", target]);
				if (!init.ok) return fail("git", init.err.trim());
				const fetched = git(target, ["fetch", "-q", "--no-tags", bundle, `+${ref}:${ref}`]);
				if (!fetched.ok) return fail("git", fetched.err.trim());
				const short = String(arg.id).slice(-8);
				const co = git(target, ["checkout", "-q", "-b", `griphub/serah-${short}`, ref]);
				if (!co.ok) return fail("git", co.err.trim());
				git(target, ["update-ref", "-d", ref]);
				return out({ ok: true, dir: target });
			} finally {
				fs.rmSync(bundle, { force: true });
			}
		}
		case "write": {
			// Berkas chat baru: nama sementara, fsync, periksa sidik jari, lalu nama akhir. Yang sudah ada tidak ditimpa.
			const data = readStdin();
			if (sha(data) !== arg.sha256) return fail("corrupt", "the chat arrived damaged");
			const sessions = path.join(expand(arg.agentDir), "sessions");
			const folder = String(arg.folder);
			const name = String(arg.name);
			if (!/^--[^/\\]*--$/.test(folder) || !/^[\w.-]+\.jsonl$/.test(name)) return fail("forbidden", "bad chat file name");
			const dir = path.join(sessions, folder);
			fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
			const file = path.join(dir, name);
			if (fs.existsSync(file)) return fail("exists", "a chat with this id is already there");
			const tmp = `${file}.${crypto.randomBytes(4).toString("hex")}.tmp`;
			const fd = fs.openSync(tmp, "wx", 0o600);
			try {
				fs.writeSync(fd, data);
				fs.fsyncSync(fd);
			} finally {
				fs.closeSync(fd);
			}
			if (sha(fs.readFileSync(tmp)) !== arg.sha256) {
				fs.rmSync(tmp, { force: true });
				return fail("corrupt", "the chat was damaged while writing");
			}
			try {
				fs.linkSync(tmp, file);
			} catch (e: any) {
				fs.rmSync(tmp, { force: true });
				return fail(e.code === "EEXIST" ? "exists" : "write", String(e.message));
			}
			fs.rmSync(tmp, { force: true });
			return out({ ok: true, path: file });
		}
		case "exists": {
			const ids: string[] = arg.ids;
			const dir = path.join(expand(arg.agentDir), "sessions");
			const found: string[] = [];
			for (const folder of fs.existsSync(dir) ? fs.readdirSync(dir) : [])
				for (const n of fs.readdirSync(path.join(dir, folder))) for (const id of ids) if (n.endsWith(`_${id}.jsonl`)) found.push(id);
			return out({ ok: true, found });
		}
	}
	fail("unknown", `unknown op ${arg.op}`);
}

/** Skrip `sh` yang menjalankan pembantu dengan Node di mesin tujuan. */
export function helperScript(op: object): string {
	const js = `(${handoffHelper.toString()})()`;
	const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
	const arg = Buffer.from(JSON.stringify(op)).toString("base64");
	return `N=$(command -v node || echo /usr/local/bin/node); exec "$N" -e ${q(js)} -- ${arg}`;
}
