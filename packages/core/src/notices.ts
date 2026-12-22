/** Pengumuman dari router dan pemeriksaan versi baru. Keduanya hanya memberi tahu; gagal berarti diam. */

import type { RouterClient } from "./client.ts";
import { isObject, readStore, type StoreSpec, updateStore } from "./storage.ts";

export interface NoticeState {
	announcements: { id: string; textId: string; textEn: string; urgent: boolean }[];
	announcementsAt: number | null;
	/** Id pengumuman yang sudah ditutup. */
	dismissed: string[];
	latest: string | null;
	latestAt: number | null;
	/** Versi terakhir yang pernah dibuka di perangkat ini. */
	seen?: string;
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.replace(/<[^>]*>/g, " ").replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 300) : undefined);

/** Teks satu bahasa dari bentuk yang lazim: `{id,en}`, `titleId`, `title_id`, atau satu teks untuk keduanya. */
function inLanguage(m: any, lang: "id" | "en"): string | undefined {
	const suffix = lang === "id" ? ["Id", "_id", "ID"] : ["En", "_en", "EN"];
	const field = (name: string) => text(m?.[name]?.[lang]) ?? suffix.map((s) => text(m?.[name + s])).find(Boolean) ?? text(m?.[name]);
	const parts = [field("title"), field("message") ?? field("body") ?? field("text") ?? field("content") ?? text(m?.[lang])].filter(Boolean);
	return parts.length ? [...new Set(parts)].join(": ") : undefined;
}

/**
 * Bentuk `/api/public/messages` belum pernah dilihat berisi (docs/temuan.md), jadi yang tidak dikenali dilewati tanpa
 * galat.
 */
export function parseAnnouncements(body: any, now: number): NoticeState["announcements"] {
	const items: any[] = Array.isArray(body) ? body : Array.isArray(body?.messages) ? body.messages : [];
	const out: NoticeState["announcements"] = [];
	for (const m of items) {
		if (!isObject(m)) continue;
		const row: any = m;
		if (row.active === false || row.enabled === false || row.resolved === true || row.status === "resolved") continue;
		const ends = Date.parse(String(row.endsAt ?? row.expiresAt ?? ""));
		if (Number.isFinite(ends) && ends <= now) continue;
		const textId = inLanguage(row, "id");
		const textEn = inLanguage(row, "en") ?? textId;
		if (!textId && !textEn) continue;
		const id = String(row.id ?? row.key ?? `${textId ?? textEn}`).slice(0, 80);
		out.push({ id, textId: textId ?? textEn!, textEn: textEn!, urgent: /incident|outage|critical|danger|error|urgent/i.test(String(row.type ?? row.level ?? row.severity ?? row.kind ?? "")) });
	}
	return out.slice(0, 20);
}

const HOUR = 3_600_000;

export class Notices {
	private readonly client: RouterClient;
	private readonly spec: StoreSpec<NoticeState>;
	private state: NoticeState;

	constructor(client: RouterClient, file: string) {
		this.client = client;
		this.spec = {
			file,
			version: 1,
			empty: () => ({ announcements: [], announcementsAt: null, dismissed: [], latest: null, latestAt: null }),
			valid: (v) => isObject(v) && Array.isArray(v.announcements) && Array.isArray(v.dismissed),
		};
		this.state = readStore(this.spec);
	}

	/** Yang belum ditutup, yang mendesak lebih dulu. */
	open(): NoticeState["announcements"] {
		return this.state.announcements.filter((a) => !this.state.dismissed.includes(a.id)).sort((a, b) => Number(b.urgent) - Number(a.urgent));
	}

	async refresh(maxAgeMs = HOUR): Promise<void> {
		const now = this.client.now();
		if (this.state.announcementsAt !== null && now - this.state.announcementsAt < maxAgeMs) return;
		const announcements = parseAnnouncements(await this.client.get("/api/public/messages", false), now);
		this.state = await updateStore(this.spec, (s) => ({ ...s, announcements, announcementsAt: now }));
	}

	async dismiss(ids: string[]): Promise<void> {
		this.state = await updateStore(this.spec, (s) => ({ ...s, dismissed: [...new Set([...s.dismissed, ...ids])].slice(-200) }));
	}

	/** Versi yang dibuka sebelum ini, lalu mencatat [version]. Undefined bila belum pernah tercatat. */
	async opened(version: string): Promise<string | undefined> {
		const before = this.state.seen;
		if (before !== version) this.state = await updateStore(this.spec, (s) => ({ ...s, seen: version }));
		return before;
	}

	latest(): string | null {
		return this.state.latest;
	}

	/** Versi terbaru menurut [ask], paling sering sekali sehari. */
	async checkLatest(ask: () => Promise<string | null>, maxAgeMs = 24 * HOUR): Promise<string | null> {
		const now = this.client.now();
		if (this.state.latestAt !== null && now - this.state.latestAt < maxAgeMs) return this.state.latest;
		const latest = await ask();
		this.state = await updateStore(this.spec, (s) => ({ ...s, latest: latest ?? s.latest, latestAt: now }));
		return this.state.latest;
	}
}
