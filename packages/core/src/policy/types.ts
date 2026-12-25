/** Kelas tindakan menurut bagian 8.3 rancangan, ditambah `network` untuk yang tidak punya baris sendiri di sana. */
export type Category =
	| "read"
	| "write"
	| "project"
	| "delete"
	| "install"
	| "publish"
	| "infra"
	| "system"
	| "outside"
	| "secret"
	| "network"
	| "unknown";

/** Alasan sebagai kode; kalimatnya disusun di tampilan, dalam bahasa pengguna. */
export type Reason =
	| "runs_project"
	| "runs_script"
	| "runs_inline"
	| "runs_stdin"
	| "deletes"
	| "discards"
	| "installs"
	| "remote_code"
	| "publishes"
	| "infra"
	| "database"
	| "system"
	| "processes"
	| "outside_write"
	| "self_running"
	| "secret_read"
	| "secret_write"
	| "secret_env"
	| "secret_search"
	| "network"
	| "upload"
	| "unknown_command"
	| "unknown_option"
	| "dynamic_command"
	| "dynamic_path"
	| "env_override"
	| "git_config"
	| "unparseable"
	| "unknown_tool";

export interface Finding {
	category: Category;
	reason: Reason;
	/** Berkas, variabel, opsi, atau nama perintah yang dimaksud. */
	detail?: string;
	/** false: tidak boleh disetujui untuk seterusnya. */
	always: boolean;
}

/** Satu perintah sederhana di dalam baris perintah. */
export interface Unit {
	source: string;
	/** Kata-kata perintah bila semuanya pasti; tanpa ini tidak ada aturan yang bisa dibuat atau dicocokkan. */
	argv?: string[];
	redirects: string[];
	env: string[];
	/** Folder kerjanya relatif ke proyek ("" = akar proyek); tidak ada bila tidak pasti atau di luar proyek. */
	at?: string;
	findings: Finding[];
	writes: boolean;
	/** Berkas proyek yang ditulis, relatif ke proyek; "*" bila perintahnya tidak menyebut berkasnya. */
	touches: string[];
	/** Di dalam perulangan atau di latar belakang, sehingga perintah yang ditulis sesudahnya bisa jalan lebih dulu. */
	repeats?: boolean;
}

export interface Analysis {
	units: Unit[];
	/** Perintah tidak bisa diurai penuh; isinya penyebabnya. */
	unparseable?: string;
	/** Hasil pencarian bisa memuat baris dari berkas rahasia: pemanggil harus menyaringnya. */
	redact: boolean;
}

export interface PolicyContext {
	/** Folder proyek. */
	project: string;
	/** Folder kerja perintah; bawaannya folder proyek. */
	cwd?: string;
	home: string;
	dataDir?: string;
	/** Environment yang diwarisi perintah; bawaannya milik proses ini. */
	env?: Record<string, string | undefined>;
	/** Untuk tes: dipanggil dengan setiap perintah yang diperkirakan akan dijalankan. */
	trace?: (argv: string[]) => void;
}
