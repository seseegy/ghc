/** `griphub pair`: mendaftarkan mesin ini ke agent GripHub di server, lewat terminal server di app. */

import { createInterface } from "node:readline";
import { dataDir } from "@griphub-code/core";
import { deviceName, ensureKey, forgetProfile, hasSsh, linkPaths, pairLine, parseAddress, parseCode, probe, readProfile, saveProfile, type ServerProfile, sharesConnection, sshRemote } from "@griphub-code/link";
import type { Lang } from "../text.ts";
import { appearanceFromEnv, colorDepth, makeStyle, unicodeTerminal } from "../ui/style.ts";
import { steps } from "./handoff.ts";
import { linkProblem } from "./remote.ts";
import { LINK_TEXT } from "./text.ts";

export interface PairOptions {
	lang: Lang;
	address?: string;
	code?: string;
	forget?: boolean;
	input?: NodeJS.ReadableStream;
	output?: NodeJS.WritableStream;
}

export async function pairCommand(o: PairOptions): Promise<number> {
	const t = LINK_TEXT[o.lang];
	const output = o.output ?? process.stdout;
	const tty = output === process.stdout && !!process.stdout.isTTY;
	const s = makeStyle({ depth: tty ? colorDepth() : 0, appearance: appearanceFromEnv() ?? "dark", unicode: unicodeTerminal(), animate: false, bare: !tty });
	const say = (line = "") => void output.write(`${line}\n`);
	const p = linkPaths(dataDir());

	if (o.forget) {
		if (!readProfile(p)) say(t.pair.nothing);
		else {
			forgetProfile(p);
			say(t.pair.forgot);
		}
		return 0;
	}
	if (!hasSsh()) {
		console.error(t.needSsh);
		return 1;
	}

	const rl = createInterface({ input: o.input ?? process.stdin, terminal: false });
	const lines = rl[Symbol.asyncIterator]();
	const ask = async (q: string): Promise<string | null> => {
		output.write(q);
		const r = await lines.next();
		return r.done ? null : String(r.value);
	};
	try {
		const old = readProfile(p);
		if (old) say(s.dim(t.pair.existing(`${old.user}@${old.host}`)));
		const name = deviceName();
		const pub = ensureKey(p, name);
		say(t.pair.intro(name));
		say();
		say(t.pair.step1);
		say();
		say(s.name(pairLine(pub)));
		say();
		say(t.pair.step2);
		say(s.dim(t.pair.alsoBootstrap));
		say();

		let code = o.code ? parseCode(o.code) : null;
		while (!code) {
			const answer = await ask(t.pair.askCode);
			if (answer === null) {
				say(t.pair.cancelled);
				return 1;
			}
			if (!answer.trim()) continue;
			code = parseCode(answer);
			if (!code) say(s.warn(t.pair.badCode));
		}
		let where = code.host ? { host: code.host, port: code.port ?? 22 } : o.address ? parseAddress(o.address) : null;
		if (o.address && !where) say(s.warn(t.pair.badAddress));
		while (!where) {
			const answer = await ask(t.pair.askAddress);
			if (answer === null) {
				say(t.pair.cancelled);
				return 1;
			}
			where = parseAddress(answer);
			if (!where) say(s.warn(t.pair.badAddress));
		}
		const profile: ServerProfile = { v: 1, host: where.host, port: where.port, user: code.user, hostKey: code.hostKey, remoteDir: ".griphub", addedAt: Date.now() };
		saveProfile(p, profile);
		const remote = sshRemote(p, profile);
		const step = steps(o, say, s);
		try {
			const found = await step(t.pair.checking, () => probe(remote));
			if (!found.setup) {
				say(s.warn(t.pair.notSetup));
				return 1;
			}
			say(s.ok(`${s.sym.ok} ${t.pair.done(remote.label)}`));
			say(t.pair.hostKind(sharesConnection(found.info)));
			say(t.pair.next);
			return 0;
		} catch (e) {
			say(s.bad(linkProblem(e, o.lang)));
			return 1;
		}
	} finally {
		rl.close();
	}
}
