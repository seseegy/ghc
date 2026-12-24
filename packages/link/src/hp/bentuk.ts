/**
 * Pemeriksa bentuk pesan. Satu uraian menghasilkan tipe TypeScript dan pemeriksanya sekaligus, jadi keduanya tidak bisa
 * berbeda. Kolom yang tidak dikenal dibuang: versi lama dan baru tetap bisa berbicara.
 */

export class BadShape extends Error {
	/** Letak kolom yang salah, tanpa isinya. */
	readonly at: string;
	constructor(at: string, want: string) {
		super(`${at || "message"}: ${want}`);
		this.name = "BadShape";
		this.at = at;
	}
}

export type Shape<T> = (v: unknown, at: string) => T;
export type Of<S> = S extends Shape<infer T> ? T : never;

/** Penanda kolom yang boleh tidak ada. */
export interface Optional<T> {
	optional: Shape<T>;
}
export const opt = <T>(shape: Shape<T>): Optional<T> => ({ optional: shape });

type Fields = Record<string, Shape<any> | Optional<any>>;
type Needed<F extends Fields> = { [K in keyof F as F[K] extends Optional<any> ? never : K]: F[K] extends Shape<infer T> ? T : never };
type Maybe<F extends Fields> = { [K in keyof F as F[K] extends Optional<any> ? K : never]?: F[K] extends Optional<infer T> ? T : never };
type Flat<T> = { [K in keyof T]: T[K] } & {};
export type OfFields<F extends Fields> = Flat<Needed<F> & Maybe<F>>;

export const str = (max: number, min = 0): Shape<string> => (v, at) => {
	if (typeof v !== "string") throw new BadShape(at, "text expected");
	if (v.length < min || v.length > max) throw new BadShape(at, `length must be ${min} to ${max}`);
	return v;
};

/** Id: tidak pernah memuat pemisah path, jadi aman dipakai sebagai nama berkas. */
export const id = (max = 80): Shape<string> => (v, at) => {
	if (typeof v !== "string" || v.length > max || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(v)) throw new BadShape(at, "id expected");
	return v;
};

export const num = (min = -Number.MAX_SAFE_INTEGER, max: number = Number.MAX_SAFE_INTEGER): Shape<number> => (v, at) => {
	if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new BadShape(at, `number ${min} to ${max} expected`);
	return v;
};

export const int = (min = 0, max: number = Number.MAX_SAFE_INTEGER): Shape<number> => (v, at) => {
	if (!Number.isInteger(v)) throw new BadShape(at, "whole number expected");
	return num(min, max)(v, at);
};

export const bool: Shape<boolean> = (v, at) => {
	if (typeof v !== "boolean") throw new BadShape(at, "true or false expected");
	return v;
};

export const one = <const T extends readonly (string | number)[]>(...all: T): Shape<T[number]> => (v, at) => {
	if (!all.includes(v as any)) throw new BadShape(at, `one of ${all.join(", ")} expected`);
	return v as T[number];
};

export const nullable = <T>(shape: Shape<T>): Shape<T | null> => (v, at) => (v === null ? null : shape(v, at));

export const list = <T>(shape: Shape<T>, max = 100_000): Shape<T[]> => (v, at) => {
	if (!Array.isArray(v)) throw new BadShape(at, "list expected");
	if (v.length > max) throw new BadShape(at, `at most ${max} items`);
	return v.map((x, i) => shape(x, `${at}[${i}]`));
};

export const pair = <A, B>(a: Shape<A>, b: Shape<B>): Shape<[A, B]> => (v, at) => {
	if (!Array.isArray(v) || v.length !== 2) throw new BadShape(at, "pair expected");
	return [a(v[0], `${at}[0]`), b(v[1], `${at}[1]`)];
};

/** Isi bebas, misalnya jawaban sebuah permintaan. */
export const any: Shape<any> = (v) => v;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export const obj = <F extends Fields>(fields: F): Shape<OfFields<F>> => {
	const all = Object.entries(fields);
	return (v, at) => {
		if (!isObject(v)) throw new BadShape(at, "object expected");
		const out: Record<string, unknown> = {};
		for (const [k, f] of all) {
			const here = at ? `${at}.${k}` : k;
			const has = Object.hasOwn(v, k) && v[k] !== undefined;
			if (typeof f === "function") {
				if (!has) throw new BadShape(here, "missing");
				out[k] = f(v[k], here);
			} else if (has) out[k] = f.optional(v[k], here);
		}
		return out as any;
	};
};

type Table = Record<string, Fields>;
export type OfTable<K extends string, T extends Table> = { [N in keyof T]: Flat<{ [k in K]: N } & OfFields<T[N]>> }[keyof T];

/** Pesan yang jenisnya ditentukan satu kolom, `t` atau `k`. */
export function kinds<const K extends string, T extends Table>(key: K, table: T): Shape<OfTable<K, T>> & { names: (keyof T & string)[] } {
	const shapes = new Map(Object.entries(table).map(([name, fields]) => [name, obj(fields)]));
	const check = (v: unknown, at: string) => {
		if (!isObject(v)) throw new BadShape(at, "object expected");
		const name = v[key];
		const shape = typeof name === "string" ? shapes.get(name) : undefined;
		if (!shape) throw new BadShape(at ? `${at}.${key}` : key, "unknown kind");
		return { [key]: name, ...shape(v, at) } as any;
	};
	return Object.assign(check, { names: [...shapes.keys()] as (keyof T & string)[] });
}
