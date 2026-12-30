/** Sebab cadangan ditolak. Kalimatnya dibuat di lapisan tampilan, menurut bahasa pengguna. */
export type BackupProblem = "damaged" | "newer" | "passphrase" | "needs_passphrase" | "changing" | "too_large";

export class BackupError extends Error {
	readonly kind: BackupProblem;
	constructor(kind: BackupProblem, detail = "") {
		super(detail ? `${kind}: ${detail}` : kind);
		this.name = "BackupError";
		this.kind = kind;
	}
}
