/** `griphub hp`: menampilkan kode QR, lalu empat kata yang harus disetujui di terminal ini. */

import { connect } from "node:net";
import { userInfo } from "node:os";
import { createInterface } from "node:readline/promises";
import { makeLink } from "@griphub-code/link/hp";
import { visible } from "../../cli/src/policy-check.ts";
import type { Lang } from "../../cli/src/text.ts";
import { qrLines } from "../../cli/src/ui/qr.ts";
import { colorDepth, unicodeTerminal } from "../../cli/src/ui/style.ts";
import { type Alamat, fromSession, hostKey, isInternal, parseAddress, publicIp, showAddress, sshdPort } from "./alamat.ts";
import { KATA } from "./kata.ts";
import { looseModes } from "./kunci.ts";
import { makeQr } from "./qr.ts";
import { readRunning, serverPaths, socketPlace } from "./tempat.ts";
import type { Kabar } from "./pairing.ts";
import { ensureRunning } from "./unit.ts";

/** Jeda sebelum tombol diterima, supaya huruf yang sedang diketik saat katanya muncul tidak menjadi jawaban. */
const SETTLE_MS = 700;

async function whichAddress(args: string[], lang: Lang): Promise<Alamat | null> {
	const t = KATA[lang].hp;
	const session = fromSession();
	const port = session?.port ?? sshdPort();
	const at = args.indexOf("--alamat");
	const given = at >= 0 ? (args[at + 1] ?? "") : args.find((a) => a.startsWith("--alamat="))?.slice(9);
	if (given !== undefined) {
		const a = parseAddress(given, port);
		if (!a) console.error(t.badAddress(visible(given)));
		return a;
	}
	if (session && !isInternal(session.address)) return session;
	const ip = await publicIp();
	if (ip) return { address: ip, port };
	console.log(t.noAddress);
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	try {
		for (let i = 0; i < 3; i++) {
			const text = (await rl.question(t.askAddress)).trim();
			if (!text) return null;
			const a = parseAddress(text, port);
			if (a) return a;
			console.log(t.badAddress(visible(text)));
		}
		return null;
	} finally {
		rl.close();
	}
}

export async function phoneCommand(args: string[], lang: Lang): Promise<number> {
	const t = KATA[lang].hp;
	// Persetujuannya harus dari orang di depan terminal, bukan dari masukan yang disalurkan.
	if (!process.stdin.isTTY || !process.stdout.isTTY) {
		console.error(t.needsTerminal);
		return 2;
	}
	const odd = args.find((a, i) => a !== "--alamat" && !a.startsWith("--alamat=") && args[i - 1] !== "--alamat");
	if (odd !== undefined) {
		console.error(t.usage);
		return 2;
	}
	if (!(await ensureRunning(lang))) return 1;
	const address = await whichAddress(args, lang);
	if (!address) return 1;
	const session = fromSession();
	const local = session?.port ?? sshdPort();
	const host = hostKey(local, ["127.0.0.1", ...(session ? [session.address] : [])]);
	if (!host) {
		console.error(t.noSshd(local));
		return 1;
	}
	for (const p of looseModes()) console.log(t.loose(visible(p)));

	const paths = serverPaths();
	const socket = connect(readRunning(paths)?.soket ?? socketPlace(paths));
	const inbox: any[] = [];
	let wake = () => {};
	let gone = false;
	let text = "";
	socket.on("connect", () => socket.write(`${JSON.stringify({ t: "admin", do: "pair", host, lang })}\n`));
	socket.on("data", (b) => {
		text += b.toString("utf8");
		for (let nl = text.indexOf("\n"); nl >= 0; nl = text.indexOf("\n")) {
			inbox.push(JSON.parse(text.slice(0, nl)));
			text = text.slice(nl + 1);
		}
		wake();
	});
	socket.on("error", () => {});
	socket.on("close", () => {
		gone = true;
		wake();
	});
	const next = async (): Promise<any> => {
		while (!inbox.length && !gone) await new Promise<void>((r) => (wake = r));
		return inbox.shift() ?? null;
	};
	const first = await next();
	if (!first?.ok) {
		console.error(first?.text ?? KATA[lang].down);
		socket.destroy();
		return 1;
	}
	const { seed, until, nama } = first.data;
	const [hostType, hostPrint] = host.split(" ") as [string, string];
	const link = makeLink({ address: address.address, port: address.port, user: userInfo().username, hostType, hostPrint, name: nama, until: Math.floor(until / 1000), seed: Buffer.from(seed, "base64url") });
	const qr = qrLines({ unicode: unicodeTerminal(), depth: colorDepth() }, makeQr(link));
	const wide = qr ? qr[0]!.replace(/\x1b\[[\d;]*m/g, "").length : 0;
	const fits = qr !== null && wide <= (process.stdout.columns || 80);
	// Sebelum kodenya tampil, supaya Ctrl+C sejak saat itu selalu membatalkan dengan rapi.
	process.stdin.setRawMode(true);
	process.stdin.resume();
	const clock = new Date(until).toLocaleTimeString(lang === "id" ? "id-ID" : "en-GB", { hour: "2-digit", minute: "2-digit" });
	console.log([
		"", ...(fits ? [t.scan, "", ...qr!, ""] : [t.narrow(wide), ""]), t.orLink, "", link, "", t.where(showAddress(address), clock), ...(isInternal(address.address) ? [t.internal(address.address)] : []), t.change, "", t.waiting,
	].join("\n"));

	const finish = (code: number) => {
		process.stdin.setRawMode(false);
		process.stdin.pause();
		socket.destroy();
		return code;
	};
	/** Diisi selama empat katanya menunggu jawaban. */
	let asking: number | null = null;
	const cancelled = new Promise<"cancel">((done) =>
		process.stdin.on("data", (b: Buffer) => {
			for (const c of b.toString("latin1").toLowerCase()) {
				if (c === "\x03" || c === "\x04") return done("cancel");
				if (asking === null || Date.now() - asking < SETTLE_MS || !(t.yes + t.no).includes(c)) continue;
				asking = null;
				const ok = t.yes.includes(c);
				console.log(c.toUpperCase());
				socket.write(`${JSON.stringify({ ok })}\n`);
				if (ok && !there) console.log(t.pressed);
				return;
			}
		}),
	);
	let there = false;
	for (;;) {
		const m = (await Promise.race([next(), cancelled])) as (Kabar & { t: "pair" }) | "cancel" | null;
		if (m === "cancel") {
			console.log(`\n${t.over.cancelled}`);
			return finish(130);
		}
		if (!m) {
			console.error(KATA[lang].down);
			return finish(1);
		}
		if (m.stage === "phone") console.log(t.phone(visible(m.name)));
		else if (m.stage === "same") {
			there = true;
			if (asking === null) console.log(t.sameThere);
			else process.stdout.write(`\n${t.sameThere}\n${t.ask}`);
		}
		else if (m.stage === "over") {
			if (m.why === "ok") console.log(`\n${t.done(visible(m.name ?? "HP"))}`);
			else console.error(`\n${t.over[m.why]}`);
			return finish(m.why === "ok" ? 0 : 1);
		} else if (m.stage === "ask") {
			console.log(["", t.words(visible(m.name)), "", `    ${m.words.map((w, i) => `${i + 1}. ${visible(w)}`).join("   ")}`, "", t.compare].join("\n"));
			process.stdout.write(t.ask);
			asking = Date.now();
		}
	}
}
