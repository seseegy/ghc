/**
 * Judul dan status satu tautan, untuk ditampilkan di bawah jawaban. Diambil di server, jadi situsnya tidak pernah melihat HP.
 *
 * Alamat di jawaban ditulis model, dan bisa membawa isi yang seharusnya tidak keluar. Karena itu yang diambil sendiri hanya
 * GitHub, dengan alamat yang disusun ulang dari pemilik, repo, dan nomornya. Situs lain menunggu sampai pengguna mengetuknya.
 * Hasilnya hanya untuk layar; tidak pernah masuk ke chat atau ke model.
 */

import { execFile } from "node:child_process";
import { checkUrl, fetchPage, plainText, WebError } from "@griphub-code/core";
import { visible } from "../../cli/src/policy-check.ts";
import { Galat } from "./teks.ts";

export type Pratinjau =
	| { kind: "pr" | "issue"; title: string; ref: string; state: "open" | "draft" | "merged" | "closed" }
	| { kind: "commit" | "repo"; title: string; ref: string }
	| { kind: "site"; title: string };

export interface Sumber {
	/** Null: `gh` tidak ada, belum masuk, atau tidak bisa membacanya. */
	gh: (path: string) => Promise<any>;
	page: (url: string, known: string[]) => Promise<string>;
	now: () => number;
}

const TITLE = 200;
const MINUTE = 60_000;
/** API publik GitHub dibatasi per jam, jadi yang tidak akan berubah disimpan lebih lama. */
const KEEP = { live: 10 * MINUTE, done: 24 * 60 * MINUTE, failed: 5 * MINUTE };
const MOST = 300;

const tidy = (s: unknown): string => {
	const t = visible(plainText(String(s ?? "")).replace(/\s+/g, " ").trim());
	return t.length > TITLE ? `${t.slice(0, TITLE - 1).trimEnd()}…` : t;
};

export interface Alamat {
	kind: "pr" | "issue" | "commit" | "repo";
	owner: string;
	repo: string;
	id: string;
}

/** Bagian situs GitHub sendiri, bukan nama pemilik repo. */
const PAGES = new Set("about apps collections contact customer-stories enterprise events explore features issues login logout marketplace new notifications orgs organizations pricing pulls search security sessions settings signup site sponsors stars topics trending users".split(" "));

/** Null bila bukan repo, PR, issue, atau commit di github.com. Selain bagian yang dikenali, tidak ada yang ikut dipakai. */
export function github(raw: string): Alamat | null {
	let u: URL;
	try {
		u = new URL(raw);
	} catch {
		return null;
	}
	if (!/^https?:$/.test(u.protocol) || !/^(?:www\.)?github\.com$/i.test(u.hostname) || u.port || u.username || u.password) return null;
	const [, owner = "", name = "", what, id = ""] = u.pathname.split("/");
	const repo = name.replace(/\.git$/, "");
	if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner) || PAGES.has(owner.toLowerCase()) || !/^[\w.-]{1,100}$/.test(repo) || /^\.{1,2}$/.test(repo)) return null;
	if (!what) return { kind: "repo", owner, repo, id: "" };
	if ((what === "pull" || what === "issues") && /^[1-9]\d{0,8}$/.test(id)) return { kind: what === "pull" ? "pr" : "issue", owner, repo, id };
	if (what === "commit" && /^[0-9a-f]{7,40}$/i.test(id)) return { kind: "commit", owner, repo, id };
	return null;
}

const apiPath = (a: Alamat) => `repos/${a.owner}/${a.repo}${a.kind === "pr" ? `/pulls/${a.id}` : a.kind === "issue" ? `/issues/${a.id}` : a.kind === "commit" ? `/commits/${a.id}` : ""}`;

function read(a: Alamat, d: any): Pratinjau | null {
	const ref = `${a.owner}/${a.repo}`;
	if (a.kind === "repo") return typeof d?.full_name === "string" ? { kind: "repo", title: tidy(d.description) || ref, ref } : null;
	if (a.kind === "commit") {
		const title = tidy(String(d?.commit?.message ?? "").split("\n")[0]);
		return title ? { kind: "commit", title, ref: `${ref} ${a.id.slice(0, 7)}` } : null;
	}
	const title = tidy(d?.title);
	if (!title) return null;
	// Alamat `/issues/12` bisa menunjuk sebuah PR.
	const pr = a.kind === "pr" || d.pull_request !== undefined;
	const merged = d.merged === true || Boolean(d.merged_at ?? d.pull_request?.merged_at);
	return { kind: pr ? "pr" : "issue", title, ref: `${ref} #${a.id}`, state: merged ? "merged" : d.state === "closed" ? "closed" : d.draft === true ? "draft" : "open" };
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", middot: "·", laquo: "«", raquo: "»" };
const decode = (s: string) =>
	s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, d?: string, h?: string, n?: string) => {
		if (n) return ENTITY[n.toLowerCase()] ?? all;
		const c = d ? Number(d) : Number.parseInt(h!, 16);
		return c > 0 && c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) ? String.fromCodePoint(c) : "";
	});

/** Judul satu halaman HTML: `og:title` bila ada, karena `<title>` sering memuat nama situsnya juga. */
export function titleOf(html: string): string {
	const head = html.slice(0, 256 * 1024);
	// Ujung tag dicari sekali untuk semua `<meta` sebelum itu, jadi HTML yang tidak pernah menutup tagnya tetap cepat.
	let close = -1;
	for (const { index } of head.matchAll(/<meta\s/gi)) {
		if (close < index) close = head.indexOf(">", index);
		if (close < 0) break;
		if (close - index > 2_006) continue;
		const tag = head.slice(index, close + 1);
		if (!/\b(?:property|name)\s*=\s*["']?og:title["'\s/>]/i.test(tag)) continue;
		const c = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
		const t = tidy(decode(c?.[1] ?? c?.[2] ?? ""));
		if (t) return t;
	}
	const at = head.search(/<title[\s>]/i);
	if (at < 0) return "";
	const from = head.indexOf(">", at) + 1;
	const to = head.toLowerCase().indexOf("</title", from);
	return from > 0 && to > from ? tidy(decode(head.slice(from, to))) : "";
}

const NET: Sumber = {
	gh: (path) =>
		new Promise((done) =>
			execFile("gh", ["api", path], { timeout: 8_000, maxBuffer: 8 * 1024 * 1024, encoding: "utf8", env: { ...process.env, GH_PROMPT_DISABLED: "1", GH_HOST: "github.com" } }, (e, out) => {
				try {
					done(e ? null : JSON.parse(out));
				} catch {
					done(null);
				}
			}),
		),
	page: async (url, known) => {
		const r = await fetchPage(url, { known, timeoutMs: 10_000, maxBytes: 2 * 1024 * 1024 });
		if (r.kind === "moved") throw new WebError("redirects", "the page moved to another site");
		return r.body;
	},
	now: () => Date.now(),
};

export class Pratinjauan {
	private readonly from: Sumber;
	private readonly kept = new Map<string, { until: number; value: Pratinjau | null }>();
	private readonly going = new Map<string, Promise<Pratinjau | null>>();

	constructor(from: Sumber = NET) {
		this.from = from;
	}

	/** [tapped]: pengguna sendiri yang memintanya. Tanpa itu hanya GitHub yang diambil. */
	async look(url: string, tapped: boolean, known: string[] = []): Promise<Pratinjau> {
		const a = github(url);
		if (!a && !tapped) throw new Galat("not_allowed", "link_tap");
		const key = a ? apiPath(a).toLowerCase() : url;
		const old = this.kept.get(key);
		const now = this.from.now();
		let value: Pratinjau | null;
		if (old && old.until > now && (old.value || !tapped)) value = old.value;
		else {
			let p = this.going.get(key);
			if (!p) {
				p = (a ? this.fromGithub(a, known) : this.fromSite(url, known)).catch(() => null).finally(() => this.going.delete(key));
				this.going.set(key, p);
			}
			value = await p;
			const live = value && "state" in value && (value.state === "open" || value.state === "draft");
			this.kept.delete(key);
			this.kept.set(key, { until: now + (value ? (live ? KEEP.live : KEEP.done) : KEEP.failed), value });
			if (this.kept.size > MOST) this.kept.delete(this.kept.keys().next().value!);
		}
		if (!value) throw new Galat("no_chat", "link_none");
		return value;
	}

	private async fromGithub(a: Alamat, known: string[]): Promise<Pratinjau | null> {
		const path = apiPath(a);
		const url = `https://api.github.com/${path}`;
		// Nama pemilik dan repo juga ditulis model: yang mirip kunci tidak dikirim ke mana pun, juga tidak lewat `gh`.
		checkUrl(url, known);
		const mine = await this.from.gh(path);
		return (mine && read(a, mine)) || read(a, JSON.parse(await this.from.page(url, known)));
	}

	private async fromSite(url: string, known: string[]): Promise<Pratinjau | null> {
		const title = titleOf(await this.from.page(url, known));
		return title ? { kind: "site", title } : null;
	}
}
