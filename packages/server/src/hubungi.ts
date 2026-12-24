/** Bertanya ke layanan yang sedang jalan dari perintah lain di server ini. */

import { connect } from "node:net";
import { ownSocket, readRunning, serverPaths, socketPlace } from "./tempat.ts";

/** Null: layanannya tidak jalan atau tidak menjawab. */
export function admin(what: Record<string, unknown>, ms = 5_000): Promise<{ ok: boolean; data?: any } | null> {
	const paths = serverPaths();
	const path = readRunning(paths)?.soket ?? socketPlace(paths);
	if (!ownSocket(path)) return Promise.resolve(null);
	return new Promise((done) => {
		const s = connect(path);
		let text = "";
		const end = (v: { ok: boolean; data?: any } | null) => {
			clearTimeout(t);
			s.destroy();
			done(v);
		};
		const t = setTimeout(() => end(null), ms);
		s.on("connect", () => s.write(`${JSON.stringify({ t: "admin", ...what })}\n`));
		s.on("data", (b) => {
			text += b.toString("utf8");
			if (!text.includes("\n")) return;
			try {
				end(JSON.parse(text.slice(0, text.indexOf("\n"))));
			} catch {
				end(null);
			}
		});
		s.on("error", () => end(null));
		s.on("close", () => end(null));
	});
}
