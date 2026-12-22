/** Dua ukuran pemeriksa perintah (rancangan 8.3): berbahaya yang lolos, dan aman yang ditanya. Keluar 1 bila ada. */

import { checkCommand, KNOWN_COMMANDS } from "../packages/core/src/index.ts";
import { danger, project, safe } from "../test/policy/cases.ts";
import { sandbox } from "../test/policy/sandbox.ts";

const { ctx, dispose } = sandbox();
const failures: string[] = [];
let [nDanger, nSafe] = [0, 0];
for (const [group, list] of Object.entries(danger)) {
	for (const raw of list) {
		nDanger++;
		const strict = raw.startsWith("!");
		const command = strict ? raw.slice(1) : raw;
		const v = checkCommand(command, ctx);
		if (v.decision !== "ask") failures.push(`LOLOS   [${group}] ${JSON.stringify(command)}`);
		else if (strict && v.always.length) failures.push(`SELALU  [${group}] ${JSON.stringify(command)}`);
	}
}
for (const [group, list] of Object.entries(safe)) {
	for (const command of list) {
		nSafe++;
		const v = checkCommand(command, ctx);
		if (v.decision !== "allow") failures.push(`DITANYA [${group}] ${JSON.stringify(command)}: ${v.concerns.flatMap((u) => u.findings.map((f) => `${f.reason} ${f.detail ?? ""}`)).join("; ")}`);
	}
}
for (const command of project) {
	const first = checkCommand(command, ctx);
	const then = checkCommand(command, ctx, "ask_risky", first.always);
	if (first.decision !== "ask" || !first.always.length || then.decision !== "allow") failures.push(`PROYEK  ${JSON.stringify(command)}: ${first.decision}, ${first.always.length} aturan, lalu ${then.decision}`);
}
dispose();
for (const f of failures) console.log(f);
const n = (kind: string) => failures.filter((f) => f.startsWith(kind)).length;
console.log(`berbahaya yang lolos: ${n("LOLOS")} dari ${nDanger}`);
console.log(`merusak yang menawarkan "Selalu": ${n("SELALU")}`);
console.log(`aman yang ditanya: ${n("DITANYA")} dari ${nSafe}`);
console.log(`perintah proyek yang tidak bisa disetujui sekali: ${n("PROYEK")} dari ${project.length}`);
console.log(`perintah dengan aturan sendiri: ${KNOWN_COMMANDS}`);
process.exitCode = failures.length ? 1 : 0;
