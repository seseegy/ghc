/** Pembantu uji pesan terjadwal dengan layanan sungguhan. */

import type { TestContext } from "node:test";
import type { Klien } from "../../packages/server/src/klien.ts";
import { Rumah, wait } from "./layanan.ts";
import type { MockCall, MockReply } from "./mock-router.ts";
import { conversation } from "./scenario.ts";

export const call = (name: string, args: Record<string, unknown>) => ({ name, arguments: args });
export const talk = (c: MockCall): MockReply => ({ text: `Jawaban untuk ${conversation(c.body).user.slice(0, 80)}` });
export const rumah = async (t: TestContext, reply: (c: MockCall) => MockReply = talk, o: Parameters<typeof Rumah.start>[1] = {}) => {
	const r = await Rumah.start(reply, { ...o, rules: { schedule: 50, ...o.rules } });
	t.after(() => r.stop());
	return r;
};
/** Jeda kecil: permintaan per detik dari satu HP dibatasi. */
export const list = async (k: Klien): Promise<any[]> => {
	await wait(50);
	return (await k.request({ t: "schedules" })).items;
};
export const soon = (ms = 300) => ({ kind: "once" as const, at: Date.now() + ms + 1_000 });
export const save = async (k: Klien, m: Record<string, unknown>) => (await k.request({ t: "schedule.save", text: "kerja malam", credits: 5, perm: "ask", when: soon(), ...m } as any)).item;
export const done = (r: Rumah, k: Klien, id: string, over: string, ms = 15_000) => r.until(`jadwal ${over}`, async () => (await list(k)).find((x) => x.id === id)?.last?.over === over, ms);
export const users = (r: Rumah) => r.b.mock.calls.filter((c) => c.path.startsWith("/v1/") && c.body?.model).map((c) => conversation(c.body).user);
