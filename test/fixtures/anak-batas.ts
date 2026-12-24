/** Satu proses mesin yang melaporkan pemakaiannya ke induk, dan menerima pemakaian proses lain. Dipakai batas.test.ts. */

import { mesin, replies, selesai } from "./mesin.ts";

const daily = Number(process.argv[2]);
replies(() => ({ text: "ok", usage: { input: 200_000, output: 10 } }));
let asked = 0;
const b = await mesin(
	{
		budget: async (c) => {
			process.send!({ asked: ++asked, state: c.state, used: c.used });
			return { action: "stop" };
		},
		event: (e) => void (e.type === "spent" && process.send!({ spent: e.credits })),
	},
	{ limit: { daily } },
);
process.on("message", async (m: any) => {
	if (m.outside !== undefined) b.engine.budget.addOutside(m.outside);
	if (m.limit !== undefined) b.engine.budget.setLimit("daily", m.limit);
	if (m.send) {
		await b.engine.send("halo");
		process.send!({ done: true, stopped: b.engine.stopped, used: b.engine.budget.used("daily") });
	}
	if (m.bye) {
		await b.close();
		await selesai();
		process.exit(0);
	}
});
process.send!({ ready: true });
