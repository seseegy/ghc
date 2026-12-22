# Teardown OpenCode untuk desain GripHub Code (ghc)

> Sumber: shallow clone lokal, commit `3e1fc6144d` (23 Des 2026), versi `2.6.7`. Tidak dijalankan; semua dari membaca kode dan dokumen resmi yang ada di repo (`services/site/src/docs/content/`).
> Path relatif ke root repo OpenCode. Singkatan: `core/` = `packages/core/src/`, `tui/` = `packages/tui/src/`, `cli/` = `packages/cli/src/`, `docs/` = `services/site/src/docs/content/`.
> Penanda: **[I]** = inferensi saya, bukan sesuatu yang tertulis/terlihat langsung. **[D]** = hanya dari dokumen repo, kodenya tidak saya telusuri.

## 0. Yang harus diketahui dulu

Ini **OpenCode V2**, hasil penulisan ulang. Banyak pengetahuan umum tentang OpenCode (V1) sudah tidak berlaku:

| Fitur V1 yang sering dikutip | Status di V2 | Bukti |
|---|---|---|
| LSP + diagnostics sesudah edit | **Tidak ada.** Config `lsp` diterima tetapi diabaikan; di `edit.ts` hanya tersisa TODO | `docs/migrate-v1.mdx`, `core/tool/plugin/edit.ts` |
| `/share`, `/unshare` | **Dihapus.** Keybind disimpan sebagai "Deprecated: session sharing was removed"; field config `share` masih ada di schema | `tui/config/keybind.ts`, `packages/schema/src/config.ts` |
| `doom_loop` permission | **Tidak ada** di core V2; hanya sisa di schema V1 dan util tampilan | `docs/permissions.mdx`, `core/v1/config/permission.ts` |
| Tool `bash`, `task`, `todowrite` | Jadi `shell`, `subagent`; todo mati secara default (`experimental.todo`) | `docs/migrate-v1.mdx`, `packages/schema/src/config/flag.ts` |
| Tanya sebelum akses luar proyek | Default V2 **allow** untuk `external_directory` | `docs/permissions.mdx`, `packages/schema/src/agent.ts` |
| `opencode attach`, `opencode web`, `opencode github`, `opencode pr` | Tidak ada di pohon command; diganti `--server`, `pair`, `service` | `cli/commands/commands.ts` |
| TUI Go / `packages/opencode` monolit | Tidak ada; TUI = SolidJS di atas OpenTUI, kode dipecah ke 31 paket | `packages/` |

## 1. Arsitektur

### 1.1 Peta paket (yang relevan)
| Paket | Isi | ±LOC TS (termasuk test) |
|---|---|---:|
| `schema` | Bentuk data publik + event durable (Effect Schema) | 10,8k |
| `core` | Runtime: sesi, runner, tool, permission, config, MCP, plugin, snapshot, DB | 351k (`src/` saja 129k) |
| `protocol` | Definisi endpoint HTTP (`HttpApi`) + `openapi.json` | 6,7k |
| `server` | Handler HTTP, event feed SSE, auth, pairing | 27k |
| `client` | Client hasil generate (Promise, Effect, Solid) + discovery service | 31k |
| `sdk` | Host in-process: router server dijalankan di memori, tanpa listener | 5,4k |
| `cli` | Pohon command, `run`, `acp`, updater, service lokal | 31k |
| `tui` | TUI penuh + `mini` | 134k (`src/` saja 73k) |
| `ai` | Library LLM sendiri: protokol OpenAI Chat, Responses, Anthropic Messages, Gemini, Bedrock, dst. | 116k |
| `codemode` | Interpreter JS terkurung untuk tool `execute` | 12k |
| `plugin` | Kontrak plugin server, TUI, RPC | 4,7k |
| `theme` | Schema, resolver, dan migrasi theme | 2,2k |
| `process-daemon` | Daemon PTY Rust (portable-pty + libghostty-vt) | Rust |
| `cli-rs`, `ai-rs` | Port native Rust dari CLI/TUI dan library AI; "does not ship yet" | Rust |
| `desktop` | Aplikasi desktop/WebGPU berbasis Rune | Rust |
| `simulation` | Server/terminal simulasi untuk uji TUI | 4,4k |
| `latex`, `merman`, `plugin-browser`, `plugins/*` | Render LaTeX/Mermaid, browser tool, integrasi Figma/artifact | – |

Aturan arah dependensi ditulis eksplisit: Schema → Core & Protocol → Server; client tidak boleh bergantung pada Core/Server (`AGENTS.md`).

### 1.2 Model proses
```text
 opencode (TUI)   opencode run   opencode acp   desktop / web
      │                │              │              │
      └──── HTTP + SSE (Basic auth, 127.0.0.1) ──────┘
                         │
           ┌─────────────▼──────────────┐
           │ background service tunggal │  `opencode serve --service`
           │ per user (elected)         │  registrasi: service.json (0600)
           │  Core global               │  {url,pid,version,password}
           │   ├─ Location A (cwd)      │
           │   ├─ Location B            │──► daemon PTY (Rust, unix socket)
           │   └─ SessionExecution      │──► proses MCP stdio, git, rg, formatter
           └─────────────┬──────────────┘
                     SQLite WAL
```

| Sub-fitur | Cara kerja | State/logika | Bukti |
|---|---|---|---|
| Service bersama | Client membaca file registrasi, health check, lalu memakai ulang, mengganti, atau men-spawn "contender" sampai ada yang sehat | Keputusan `reuse/replace/fail`; timeout 3× → server lama dihentikan | `packages/client/src/effect/service.ts` |
| Beda versi | `mismatch` = `replace` / `ignore` / `error` | Koneksi implisit bisa mengganti server; `--server` hanya memberi peringatan | `cli/services/server-connection.ts` |
| Standalone | Spawn `serve --stdio --port 0`, password acak 32 byte lewat env | EOF pada stdin = lease habis, jadi server mati walau TUI di-kill | `cli/services/standalone.ts` |
| Location | Layanan (config, tool, permission, MCP, plugin) hidup per direktori; dibongkar setelah idle 60 menit | `experimental.location_idle_timeout` | `core/location-*.ts`, `docs/config.mdx` |
| Handoff PTY | Terminal tetap hidup saat service di-restart; tiket 120 detik | Daemon hanya punya satu owner | `packages/process-daemon/README.md` |
| Embedding | SDK menjalankan router HTTP di memori, tanpa hop jaringan | cocok untuk uji/host lain | `packages/sdk/README.md` |

### 1.3 Event bus dan stream
- `core/bus.ts` (945 baris): publish event **durable** (punya `seq` per agregat, ditulis transaksional bersama projector) dan **ephemeral** (delta teks, permission).
- Server membuat satu feed ter-encode; tiap koneksi SSE punya `Queue.dropping` berkapasitas **4.096 frame**. Client yang lambat diputus sendiri dan tidak pernah menahan publisher (`specs/v2/event-stream-architecture.md`, `packages/server/src/event-feed.ts`).
- Delta teks tidak pernah di-replay. Saat reconnect, client mengambil ulang proyeksi pesan (`tui/routes/session/rows.ts`, efek `connection.status`).
- `sessions.log({after, follow})` memberi replay event durable dengan penanda sinkronisasi (`specs/v2/session.md`).

### 1.4 Penyimpanan
| Hal | Detail | Bukti |
|---|---|---|
| DB | `~/.local/share/opencode/opencode.db`; channel lain `opencode-<channel>.db`; override `OPENCODE_DB` | `cli/database-path.ts` |
| Pragma | WAL, `synchronous=NORMAL`, `busy_timeout=5000`, cache 64 MB, FK on; file dipaksa mode `0600` termasuk `-wal/-shm` | `core/database/database.ts` |
| Tabel inti | `session_v2`, `session_message`, `session_part`, `session_inbox`, `instruction_state/blob/entry`, `event`, `event_sequence`, `permission`, `credential`, `project`, `kv`, `blob_v2`, `session_asset`, `worktree`, `automation` | `core/session/sql.ts`, `core/*/sql.ts` |
| Migrasi | Hanya aditif, supaya user bisa downgrade; SQL dibatasi ke fitur SQLite 3.39.4 karena Bun di macOS memakai SQLite sistem (v2.4.0 pernah merusak semua sesi di macOS 12) | `packages/core/AGENTS.md` |
| File lain | `tool-output/` (retensi 7 hari), `snapshot/<project>/<hash worktree>`, `log/opencode.log`, `repos/` | `core/tool-output.ts`, `core/snapshot.ts`, `packages/util/src/global.ts` |

### 1.5 Plugin
| Aspek | Detail | Bukti |
|---|---|---|
| Semua adalah plugin | Agent bawaan, command, tiap tool, prompt per model, warming, goal, provider: semuanya `InternalPlugin` di daftar yang sama dengan plugin user | `core/plugin/internal.ts` |
| Transform | `ctx.agent/tool/command/model/skill/mcp….transform(editor => …)`; state dibangun ulang dengan me-replay transform secara berurutan; `dispose` memunculkan lagi definisi yang tertimpa | `core/state.ts`, `core/tool/AGENTS.md` |
| Hook | `session`: `prompt, context, compaction, generate, title, model.request, http.request/response, retry, fork, experimental.step/idle/model.resolve/ws.*`; `tool`: `execute.before/after`; `permission.evaluate`; `shell`; `push`; `aisdk` | `core/plugin/hooks.ts`, `packages/plugin/src/effect/session.ts` |
| Kegagalan hook | Hanya `tool.execute.before` yang boleh gagal (menolak panggilan) | `core/plugin/hooks.ts` |
| Sumber | npm, git, folder lokal; auto-load `.ts/.js` dari `.opencode/plugins/` di tiap level sampai root filesystem | `core/plugin/source-directory.ts`, `docs/plugins.mdx` |
| Kontrol | `"-id"`, `"*"`, `"opencode.provider.*"`; dua plugin policy tidak bisa dimatikan | `docs/plugins.mdx` |
| Plugin TUI | Pohon slot: `app`, `home.footer(.status)`, `prompt.footer(.status/.file)`, `session.composer.top`, `session.panel`, `sidebar.content`, `sidebar.footer`; plus route, dialog, toast, keymap, storage, attention | `packages/plugin/src/tui/context.ts` |

Sidebar, footer, notifikasi, dan diff viewer bawaan juga ditulis sebagai plugin TUI (`tui/plugin/builtins.ts`). Ini bukti API slot mereka cukup kuat untuk UI produksi.

## 2. Loop agent

### 2.1 Alur satu giliran
```text
prompt → session_inbox (durable, idempoten per ID)
  → wake(session) → SessionRunner.drain
     loop:
       batas aman: ambil "control" (compact/move) atau steer/queue
       sinkronkan instruksi (delta) → baca ulang history dari DB
       cek kompaksi otomatis → susun request
       step: stream LLM + jalankan tool secara eager & paralel
       settle: tool, snapshot, usage, event Step.Ended
       lanjut bila ada tool call / steer baru; selesai bila tidak
```

| Sub-fitur | Logika | Bukti |
|---|---|---|
| Durable dulu, eksekusi kemudian | Prompt ditulis ke inbox sebelum model dipanggil; ID sama = idempoten | `specs/v2/session.md`, `core/session/inbox.ts` |
| Steer vs queue | `steer` masuk di batas step berikutnya; `queue` menunggu sesi idle | idem |
| Tidak ada loop di memori | Tiap step membaca ulang history dari proyeksi DB | `core/session/runner/llm.ts` |
| Tool eager | Tool jalan begitu call lengkap, saat stream masih berjalan; snapshot awal diambil paralel dengan request | `core/session/runner/step.ts` |
| Stop kooperatif | Esc memberi tool 5 detik untuk menutup diri sebelum di-interrupt | `COOPERATIVE_STOP`, `step.ts` |
| Crash recovery | Klaim eksekusi write-ahead; saat start, sesi yang terputus dilanjutkan, maks 10 percobaan; tool yang menggantung ditandai gagal, tidak diulang | `core/session/execution/restart.ts`, `settleStaleToolCalls` |
| Batas step | `agent.steps`; di step terakhir tool ditolak dan disisipkan "This is your last step…". **Default tanpa batas** | `llm.ts` (`MAX_STEPS_PROMPT`) |
| `finish=length` | Menyisipkan instruksi lanjut; gagal setelah 3 respons terpotong beruntun | `llm.ts` (`OutputLimit`) |
| Respons kosong | Sama: 2 kali lanjut lalu error `empty-response` | `llm.ts` (`EmptyResponse`) |
| Doom loop | **Tidak ada** deteksi panggilan tool identik berulang. Pengaman yang ada hanya `steps` (opsional) | grep `doom` pada `core/`, `tui/`, `cli/` |

### 2.2 Prompt per model
Prompt dasar sangat pendek (±15 baris): `core/session/runner/prompt/system.txt`. Aturan tool disuntikkan lewat `${OPENCODE_TOOL_GUIDANCE}` hanya untuk tool yang benar-benar ada (`core/session/system-prompt.ts`).

| Model (cocok dari ID) | Mode | File di `core/plugin/system-prompt/` |
|---|---|---|
| `gpt` umum | mengganti | `gpt.txt` (kanal commentary vs final, delegasi, tindakan destruktif) |
| GPT-6.2 | mengganti | `gpt-6.2.txt` |
| `gpt-*-astra` < 6.3 / ≥ 6.3 | mengganti | `gpt-astra.txt` / `gpt-astra-6.3.txt` |
| `claude` | menambah | `anthropic.txt` (2 baris, soal komentar kode) |
| `kimi` (berdasar family) | menambah | `kimi.txt` |
| `muse` / `muse-ember` | menambah / sesudah baris pertama | `meta.txt` / `meta-ember.txt` |
| `trinity` | mengganti | `trinity.txt` |

- Pemetaan ada di `core/plugin/optimize.ts`. Bila agent punya `system` sendiri, prompt model tidak diterapkan.
- GPT-5/6 mendapat `textVerbosity: "low"` otomatis, termasuk lewat gateway tertentu (`core/plugin/verbosity.ts`).
- Instruksi bersifat **delta bernilai hash**: perubahan AGENTS.md, daftar skill, atau katalog tool dikirim sebagai pesan `<system-update>` kronologis, bukan dengan mengubah system prompt. Tujuannya menjaga prefix cache (`core/session/instruction-state.ts`, `specs/v2/session.md`).

### 2.3 Daftar tool
| Tool | Parameter | Batas/default | Catatan |
|---|---|---|---|
| `read` | `path, offset?, limit?` | 2.000 baris, 50 KiB/halaman, baris dipotong 2.000 karakter; media ≤20 MiB [D] | Juga melistkan direktori; memicu muat AGENTS.md bertingkat |
| `glob` | `pattern, path?, hidden?, limit?` | 100 file, timeout 30 dtk [D] | ripgrep |
| `grep` | `pattern, path?, include?, literal?, caseSensitive?, limit?` | 100 baris cocok, 2.000 karakter/baris | – |
| `edit` | `path, oldString, newString, replaceAll?` | harus unik | Disembunyikan untuk GPT |
| `write` | `path, content` | – | Disembunyikan untuk GPT |
| `patch` | `patchText` (add/update/move/delete) | – | Hanya model `gpt-*` selain `gpt-4*` dan `oss` (`core/tool/model-policy.ts`) |
| `shell` | `command, workdir?, timeout?, background?` | foreground 2 menit, maks 10 menit, lalu **pindah ke background**, tidak dibunuh | Ada `OPENCODE_SESSION_ID` di env |
| `subagent` | `agent, description, prompt, model?, sessionID?` | kedalaman 2 | Selalu background |
| `cancel` | `ids[]` | – | Batalkan kerja background |
| `cd` | `path \| null` | – | Mengubah cwd sesi |
| `question` | `questions[{question, header≤30, options[{label,description}], multiple?}]` | – | Jawaban bebas selalu tersedia |
| `skill` | `id` | – | Memuat isi SKILL.md |
| `webfetch` | `url, format, timeout?` | 30 dtk, maks 120; 5 MiB; 10 redirect | Tidak saya temukan filter alamat privat |
| `websearch` | `query` | provider: Exa, Parallel, Firecrawl, Perplexity, Tavily, TinyFish | `core/plugin/websearch/` |
| `execute` | `code` (Code Mode) | lihat §7 | Jalur default untuk tool MCP dan plugin |
| `generate_image`, `generate_video` | prompt, model, path… | background | Muncul bila provider punya modelnya |
| `todowrite` | `todos[]` | – | Mati default |
| Lain (via Code Mode/flag) | `opencode.session.rename/move/search`, `worktree_*`, automation, artifact, machines, `browser.*` | – | `core/tool/plugin/` |

**Perbaikan input** (`core/plugin/tool-input-repair.ts`): objek/array yang ter-stringify, angka/boolean sebagai string, `null` pada field opsional, alias `bash`→`shell`, `cwd`→`workdir`. Perbaikan hanya dilakukan bila schema tidak ambigu, dan model diberi catatan `<tool-repair>` agar benar di panggilan berikutnya.

### 2.4 Pemotongan output
- Batas umum **2.000 baris atau 50 KiB**; bisa diatur via `tool_output.max_lines/max_bytes` (`core/tool-output.ts`).
- Yang disimpan adalah **setengah awal + setengah akhir**, dengan catatan jumlah yang dipotong dan path file lengkap. Karakter UTF-8 tidak terbelah.
- Output penuh ditulis ke `tool-output/tool_<id>`, dihapus setelah 7 hari oleh sweeper per jam.
- Pesan error tool juga dipotong (`step.ts`, `truncateText`).

### 2.5 Strategi edit
Urutan pencocokan di `core/tool/plugin/edit.ts`, berhenti pada tingkat pertama yang berhasil:

1. Persis (dalam tampilan LF, jadi CRLF tidak menghalangi).
2. Normalisasi Unicode: kutip keriting, berbagai dash, spasi non-breaking.
3. Per baris dengan mengabaikan whitespace di **akhir** baris.

Tidak ada pencocokan fuzzy/Levenshtein seperti V1. Sebagai gantinya:

| Mekanisme | Detail |
|---|---|
| Petunjuk saat gagal | Voting baris menemukan lokasi terdekat (≥50% baris cocok), menampilkan maks 12 baris bernomor, 200 karakter/baris; atau "newString is already in the file". Hanya bila izin `read` sudah allow |
| Line ending | LCS per baris mempertahankan CRLF/LF campuran; edit yang hanya beda `\r` diperlakukan sebagai permintaan mengubah line ending |
| Konkurensi | `fileMutation.withLock([path])` |
| Urutan izin | Preview diff dihitung dulu, izin `edit` diminta dengan diff itu, baru ditulis |
| Formatter | Dijalankan setelah tulis; diff yang disimpan memakai hasil akhir |

### 2.6 Retry dan pemulihan
`core/model-retry.ts`, `core/session/runner/step.ts`:

| Kondisi | Perilaku |
|---|---|
| Rate limit, 5xx, stream terputus | Eksponensial 2→4→8→10 dtk, **10 retry** (±84 dtk), jitter; `retry-after` dihormati sampai 15 menit |
| Timeout | Maks 3 retry |
| Tidak ada jaringan (`ENOTFOUND`, `ENETUNREACH`, …) | Anggaran terpisah: sampai **1 jam**, jeda maks 30 dtk |
| Error sertifikat | Tidak di-retry |
| Panggilan sekali jalan (judul, gambar) | Hanya bila provider jelas belum menjalankan, maks 3 |
| Stream putus setelah ada output | Assistant parsial disimpan, lanjut dengan pesan assistant baru |
| Context overflow / 413 | Kompaksi sekali lalu ulang; kedua kali = error |
| Terlalu banyak media | Pangkas media lama, maks 4 kali |
| Signature thinking ditolak | Buang thinking tanpa signature, ulang sekali |
| Hook plugin `session.retry` | Bisa mengubah atau membatalkan keputusan |

Catatan: `specs/v2/session.md` masih menulis "at most four retries"; kode memakai 10.

### 2.7 Kompaksi
`core/session/compaction.ts` (1.355 baris):

| Hal | Nilai/logika |
|---|---|
| Pemicu | Token terukur dari respons terakhir + estimasi (`karakter/4`) teks sesudahnya ≥ window − cadangan |
| Cadangan | 15% window, minimal 16k; `buffer` bisa `"20%"` atau angka |
| Dipertahankan | ±15.000 token percakapan terbaru |
| Background | Ringkasan mulai ditulis 60k token sebelum ambang lalu ditukar saat perlu; batal bila ekor >40%; berhenti setelah 2 kegagalan |
| Hemat cache | Ringkasan dikirim dengan **seluruh** percakapan supaya kena prompt cache |
| Jika terlalu panjang | Target dikecilkan 85/70/50/35%, transkrip diturunkan level: output tool dipotong → dibuang → hanya teks user → dihilangkan |
| Template | Objective, Requirements, Decisions, Work State (Completed/Active/Blocked), Next Move, Relevant Files (≤15), Important Context |
| Native | `settings.compaction.type: "native"` untuk OpenAI Responses (checkpoint terenkripsi) |
| Model | `agents.compaction.model`, fallback ke model sesi |

### 2.8 Judul, token, biaya
- Judul: agent tersembunyi `title`, dijalankan paralel, model kecil dari provider yang sama → fallback varian lebih rendah → model utama. Maks 100 karakter. Rename manual selalu menang (`core/session/title.ts`, `session/context.ts#selectTitle`).
- Biaya: **`usage.cost` yang dilaporkan endpoint mengalahkan harga katalog**, dan nol yang dilaporkan dianggap sah. Fallback memakai harga katalog termasuk tier konteks (`core/session/usage.ts`). Ini tepat untuk gateway yang menagih kredit.
- Agregat per sesi (`cost`, `tokens_*`) disimpan di tabel sesi; judul dan kompaksi dicatat sebagai `UsageRecorded` dengan `source` masing-masing.
- Warming (mati default): ping sebelum cache kedaluwarsa, berhenti sendiri bila cache meleset (`core/plugin/warming.ts`).

## 3. Agent, subagent, command, skill

### 3.1 Agent bawaan (`core/plugin/agent.ts`, `core/plugin/plan.ts`)
| ID | Mode | Izin tambahan | Prompt |
|---|---|---|---|
| `build` | primary (default) | question: allow | prompt model |
| `plan` | primary | edit: deny kecuali `~/.opencode/plan/*` | Instruksi "selected/unselected" dikirim saat masuk/keluar mode |
| `general` | subagent | question: deny | prompt model |
| `explore` | subagent | deny semua, lalu allow shell/grep/glob/web/read | `PROMPT_EXPLORE` (read-only) |
| `title`, `summary` | tersembunyi | deny semua | khusus |
| `compaction` | tersembunyi | dasar | khusus |

- Kelemahan `plan` dan `explore`: `shell` tetap diizinkan, jadi "read-only" hanya ditegakkan oleh prompt, bukan izin.
- Dokumen (`docs/agents.mdx`, tabel izin) menyebut `general` tidak bisa meluncurkan subagent; kode hanya menolak `question`. `docs/tools.mdx` menyebut kedalaman default 1, kode memakai 2 (`core/session/subagent-depth.ts`).

### 3.2 Subagent
| Aspek | Perilaku | Bukti |
|---|---|---|
| Bentuk | Sesi anak dengan `parentID`, konteks baru | `core/tool/plugin/subagent.ts` |
| Selalu async | Tool langsung mengembalikan `sessionID`; hasil datang sebagai pesan `<background-result kind="subagent">` yang membangunkan induk | idem |
| Lanjutan | Panggil lagi dengan `sessionID`; boleh ganti agent/model | idem |
| Model | parameter eksplisit → model agent → model induk (tanpa varian `persistent`) | idem |
| Izin | Memakai izin agent anak sendiri, **bukan irisan** dengan induk | `docs/permissions.mdx` |
| Permintaan izin anak | Ditampilkan di layar induk (`family`) | `tui/routes/session/index.tsx` |

### 3.3 Agent kustom
`~/.config/opencode/agents/*.md` atau `.opencode/agents/**/*.md`. Path menjadi ID (`team/reviewer`), body menjadi `system`. Field: `description, mode, model ("prov/model#variant"), system, permissions, steps, hidden, color, disabled, request`. `request` disimpan tetapi **belum dikirim ke model** (`docs/agents.mdx`).

### 3.4 Command kustom
- `.opencode/commands/**/*.md` atau config `commands`; field `description, agent, model, subagent`.
- `$ARGUMENTS`, `$1..$n` (posisi terakhir menelan sisa), dan `` !`cmd` `` untuk menyisipkan output shell. Shell ini berjalan **di luar sistem izin**, dan argumen diekspansi lebih dulu sehingga rawan injeksi (`core/config/plugin/command.ts`, peringatan di `docs/commands.mdx`).
- Bawaan server: `/init`, `/review`, `/goal`; prompt MCP menjadi `/<server>:<prompt>` (`core/plugin/command.ts`).

### 3.5 Skill
- Sumber dari rendah ke tinggi: bawaan → `.claude/skills` → `.agents/skills` → `~/.config/opencode/skills` → `.opencode/skills` → config `skills` (path/URL katalog `index.json`).
- Hanya ID, nama, dan deskripsi yang diiklankan; body dimuat lewat tool `skill` atau `@skill-id`. Contoh maks 10 file pendukung dilampirkan.
- `disable-model-invocation: true` menyembunyikan dari model tetapi tetap bisa dipanggil manual (`docs/skills.mdx`).

### 3.6 Goal
`/goal <objective> | pause | resume | clear` (`core/plugin/goal.ts`): setiap kali sesi akan idle, "reviewer" menilai dengan JSON `done/continue/blocked/paused/wait` berdasarkan bukti di percakapan. Batas 50 ronde, 3 stall, 30 menit tunggu. Goal dari proses lama kembali dalam keadaan paused. Pola yang bagus untuk kerja otonom dengan rem yang jelas.

## 4. Permission

### 4.1 Format dan pencocokan
```jsonc
"permissions": [
  { "action": "shell", "resource": "*", "effect": "ask" },
  { "action": "shell", "resource": "git status *", "effect": "allow" }
]
```

| Aturan | Detail | Bukti |
|---|---|---|
| Presedensi | Aturan **terakhir** yang cocok menang; config lemah → kuat, global → agent → sesi | `core/permission/policy.ts` |
| Banyak resource | `deny > ask > allow` | `evaluateAll` |
| Tidak ada yang cocok | `ask` | `evaluate` |
| Wildcard | `*` (termasuk `/`), `?`; akhiran ` *` juga cocok tanpa argumen; `\` jadi `/` | `core/util/wildcard.ts` |
| Huruf besar/kecil | Diabaikan untuk path di macOS/Windows | `ignoresCase` |
| Tool tersembunyi | Tool dengan deny total tidak dikirim ke model | `isActionDenied` |
| Policy | Lapisan `policies` hanya bisa memperketat; managed config menang | `docs/policies.mdx`, `core/managed-policy.ts` |

### 4.2 Default
`* → allow`; `read *.env`, `*.env.*` → ask; `*.env.example` → allow (`packages/schema/src/agent.ts`). Artinya instalasi baru menjalankan shell, menulis file, dan mengakses luar proyek **tanpa bertanya**.

### 4.3 Shell scanner
- Parser sendiri (`core/shell/scan.ts` 2.585 baris + `parse.ts`) untuk bash/zsh/sh/PowerShell. Perintah majemuk dipecah; tiap subperintah menjadi resource, dan direktori yang disentuh diperiksa sebagai `external_directory`.
- Pola "always" memakai prefix cerdas: satu kata secara default, dua kata untuk `git`, `docker`, `cargo`, `kubectl`, dst. (`TWO_WORD`).
- Perintah yang tidak bisa dianalisis (`eval`): bila ada aturan deny shell → gagal; jika tidak → minta izin seluruh perintah + `external_directory *`, tidak bisa disimpan (`core/shell/permissions.ts`).

### 4.4 Dialog dan ingatan
| Jawaban | Efek |
|---|---|
| Allow once | Hanya permintaan ini |
| Always allow | Disimpan di tabel `permission` per **project** (`action`,`resource`); permintaan tertunda lain yang kini cocok ikut lolos |
| Reject | Tanpa pesan: giliran berhenti. Dengan pesan: model menerima feedback dan lanjut |

- Izin tersimpan hanya mengubah `ask` jadi `allow`, tidak pernah menembus `deny` (`fallback`).
- Kode menolak permintaan lain dari **pesan assistant yang sama**, bukan seluruh sesi seperti tertulis di dokumen (`core/permission.ts#reply`).
- Form alasan penolakan hanya muncul untuk **sesi anak**; di sesi utama, Reject langsung menghentikan giliran (`tui/routes/session/permission.tsx`).
- `webfetch` "always" menyimpan origin situs, bukan satu URL (`site()`).
- `--auto` / `session.permissions: autoaccept` dilakukan **di client**: komponen Session membalas `once`. Permintaan tertunda hanya ada di memori server. Akibatnya tab latar yang tidak terbuka kemungkinan tidak ter-approve **[I]**.
- Permintaan dengan `metadata.required` (dari policy "ask") tidak pernah di-auto-approve.

## 5. Sesi

| Fitur | Cara kerja | Bukti |
|---|---|---|
| ID dan urutan | `ses_…`, pesan `msg_…`; urutan memakai `seq`, bukan ID | `core/session/sql.ts` |
| Resume | `-c` (terakhir), `-s <id>` (buat bila belum ada), `/sessions`, `ctrl+o` | `cli/commands/commands.ts` |
| Fork | Dari pesan mana pun atau penuh; pesan disalin sampai batas, instruksi terbaru jadi baseline; model diberi "fork notice" | `core/session.ts#fork`, `core/plugin/fork-notice.ts` |
| Share | Dihapus (lihat §0) | – |
| Export | TUI: Markdown/JSON, ke clipboard/file; CLI: JSON, `--sanitize` mengganti isi dengan `[redacted:…]` | `core/session/transfer.ts`, `tui/ui/dialog-export-options.tsx` |
| Import | File JSON atau URL, `--directory`; bentrok ID ditolak | `core/session/transfer.ts` |
| Pindah direktori | `/cd`, `/worktrees`, item `move` di inbox pada batas aman | `core/session/move.ts` |
| Sesi anak | `parent_id`, navigasi panah, biaya dijumlahkan ke induk | `tui/routes/session/composer/` |
| Arsip dan pin | `time_archived`; pin di TUI | `tui/component/dialog-session-list.tsx` |
| Pencarian | FTS SQLite di balik flag `sqlite_fts` | `core/session/search*.ts` |
| Side question | `/btw` memakai konteks sesi tanpa masuk history | `tui/feature-plugins/prompt/btw.tsx` |

### 5.1 Snapshot dan undo (mekanika git)
`core/snapshot.ts`, `core/git.ts`, `core/session/revert.ts`:

1. Repo git internal terpisah di `data/snapshot/<projectID>/<hash worktree>`, berbagi objek dengan repo user lewat `objects/info/alternates`. Repo, index, dan branch user tidak disentuh.
2. Tiap step: `capture()` sebelum dan sesudah → `write-tree` menghasilkan tree ID. Memakai index sementara (`index.opencode-*`) agar tidak berebut `index.lock`.
3. File yang berubah dicatat di pesan assistant (`snapshot.start`, `snapshot.files`).
4. File untracked >2 MiB, file ignored, dan luar direktori sesi tidak ikut. Dimatikan untuk home, root, atau folder data OpenCode.
5. Pack berkala: dicek tiap 10 menit bila >2.048 objek lepas atau >16 pack.

```text
/undo → stage: simpan snapshot saat ini, pulihkan tiap file ke snapshot sebelum
        step pertama yang dibatalkan, prompt kembali ke composer
/redo → clear: pulihkan dari snapshot yang disimpan
prompt baru → commit: pesan sesudah batas dihapus dari tampilan aktif
```

Batasan: perubahan dari shell di luar worktree tidak pulih; edit manual user pada file yang sama bisa tertimpa; tanpa git hanya percakapan yang mundur.

## 6. Config, provider, model

### 6.1 File dan presedensi
`core/config/discovery.ts`, `core/config.ts`; rendah → tinggi:

| # | Sumber |
|---:|---|
| 1 | Dokumen integrasi/`.well-known/opencode` (Console, organisasi) |
| 2 | `~/.config/opencode/opencode.json(c)` |
| 3 | `OPENCODE_CONFIG` (file eksplisit); jadi **kalah** dari config proyek |
| 4 | `opencode.json(c)` dari root filesystem ke cwd |
| 5 | `.opencode/opencode.json(c)` dari root ke cwd (semua mengalahkan nomor 4) |
| 6 | `OPENCODE_CONFIG_CONTENT` (inline) |
| 7 | Managed: `/etc/opencode`, plist MDM, registry Windows |

- Substitusi `{env:X}` dan `{file:path}`; nilai yang hilang menjadi string kosong tanpa error (`core/config/variable.ts`).
- Reload langsung saat file berubah; `/reload` atau `opencode reload` untuk paksa.
- Config TUI terpisah dan **hanya global**: `~/.config/opencode/cli.json` (§8.10).

### 6.2 Schema utama (`packages/schema/src/config.ts`)
`shell, model, default_agent, update, username, timezone, automations, permissions, policies, agents, snapshots, watcher, formatter, lsp (diabaikan), media, tool_output, mcp, compaction, skills, commands, instructions, references, websearch, plugins, worktree, warming, providers, identities, experimental`.

### 6.3 Instruksi
- AGENTS.md: global, lalu dari cwd naik ke home/root proyek. `CLAUDE.md` hanya fallback per direktori.
- AGENTS.md di bawah cwd dimuat saat agent membaca area itu, dan bisa dimuat lagi setelah kompaksi.
- `instructions[]`: file, glob, atau URL (timeout 5 dtk) (`docs/instructions.mdx`, `core/instruction-discovery.ts`).

### 6.4 Environment variable penting
| Variabel | Guna |
|---|---|
| `OPENCODE_CONFIG`, `OPENCODE_CONFIG_DIR`, `OPENCODE_CONFIG_CONTENT`, `OPENCODE_CLI_CONFIG_CONTENT` | Override config |
| `OPENCODE_DB`, `OPENCODE_LOG_LEVEL`, `OPENCODE_PRINT_LOGS` | Penyimpanan, log |
| `OPENCODE_PASSWORD` (`OPENCODE_SERVER_PASSWORD` lama) | Auth server |
| `OPENCODE_API_KEY`, `OPENCODE_DISABLE_FREE_MODELS` | Provider OpenCode |
| `OPENCODE_DISABLE_PROJECT_CONFIG`, `OPENCODE_DISABLE_CLAUDE_CODE(_PROMPT/_SKILLS)` | Lewati config proyek / CLAUDE.md |
| `OPENCODE_DISABLE_AUTOUPDATE`, `OPENCODE_DISABLE_MODELS_FETCH`, `OPENCODE_MODELS_URL` | Update dan katalog |
| `OPENCODE_FLAGS` | Feature flag, mis. `all,-media_blob` |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Trace/log OTLP [D] |

### 6.5 Provider dan auth
| Hal | Detail | Bukti |
|---|---|---|
| Kredensial | Tabel `credential` di SQLite sebagai **JSON biasa** (tidak terenkripsi, tidak di keychain); proteksi hanya mode file `0600` | `core/credential/sql.ts`, `core/database/database.ts` |
| Multi-akun | Beberapa kredensial per integrasi, satu `active`; `auth switch/export/import` | `cli/commands/commands.ts` |
| Provider kustom | `package` (`@opencode/ai/providers/openai-compatible` atau `aisdk:…`), `settings.baseURL`, `env`, `headers`, `body`, `models`, `compatibility` | `docs/providers.mdx` |
| Penemuan model gateway | `discovery: { format: "openai" \| "openrouter" \| "litellm", path? }`: membaca `/v1/models` dengan auth yang sama seperti chat, metadata dilengkapi dari models.dev | `specs/v2/gateway-model-discovery.md`, `core/plugin/provider/discovery.ts` |
| Afinitas cache | Header `x-session-affinity` = ID sesi induk/asal fork | `core/session/affinity.ts`, `core/session/model-request.ts` |
| WebSocket | `settings.transport: "websocket"` | `docs/config.mdx` |

**Compatibility flags** yang langsung relevan bagi ghc (`docs/models.mdx`): `reasoningField`, `requireReasoning`, `maxTokensField`, `requireFinishReason`, `requireAssistantAfterTool`, `supportsPromptCacheKey`, `streamUsage`, `cacheFormat` (`anthropic`/`alibaba`), `requireSignature`, `supportsEffortUpdates`, `supportsSystemUpdates`. Ini daftar keanehan nyata yang akan muncul ketika satu gateway menyajikan banyak model lewat tiga protokol.

### 6.6 Pemilihan model dan varian
- Referensi `provider/model#variant`. Urutan: model sesi → config → terbaru dipakai/tersedia. `model` di root config membuang `#variant` (keterbatasan yang diakui).
- Varian = `{id, settings, headers, body}`; dibuat otomatis dari `capabilities.reasoning` (`toggle`, `effort[]`, `budget{min,max}`).
- `ctrl+t` memutar varian, `f2` memutar model terakhir, `ctrl+f` menandai favorit di dialog.
- Model tak dikenal diasumsikan 200k konteks dan 32k output.

## 7. MCP, Code Mode, formatter, watcher, worktree, dan lain-lain

| Area | Perilaku | Bukti |
|---|---|---|
| MCP lokal | stdio; `command[]`, `cwd`, `environment`; satu proses per direktori kecuali `pool: true` | `docs/mcp-servers.mdx`, `core/mcp/` |
| MCP remote | Streamable HTTP; koneksi dibagi antar direktori bila setelan identik | `core/mcp/pool.ts` |
| Versi protokol | `auto` mem-probe revisi 2026-07-28 lalu mundur ke `initialize` | `docs/mcp-servers.mdx` |
| OAuth | PKCE; urutan klien: pre-registered → CIMD → DCR; bila browser di mesin lain, user menempel URL callback | `core/mcp/oauth.ts` |
| Timeout | startup 30 dtk, katalog 30 dtk, eksekusi **12 jam**; request model menunggu MCP maks 2 dtk | `docs/mcp-servers.mdx` |
| Status | `connected, pending, failed, disabled, needs_auth` | `tui/feature-plugins/sidebar/mcp.tsx` |
| Elicitation | Form atau tautan di TUI | idem |
| Code Mode | Tool `execute` menjalankan JS di interpreter sendiri (tanpa FS, timer, import); tool MCP dipanggil `tools.<server>.<tool>()` dan dicari lewat `search()`. Hanya nama namespace yang masuk prompt | `packages/codemode/README.md`, `core/codemode/` |
| Kontrol Code Mode | `codemode: false` per server; `execute` deny → tool didaftarkan langsung | `docs/tools.mdx` |
| Formatter | Mati default; `formatter: true` mengaktifkan ±26 bawaan (prettier, biome, ruff, gofmt, …) dengan deteksi dependensi | `docs/formatters.mdx`, `core/formatter/` |
| Watcher | `@parcel/watcher`, `watcher.ignore`; dipakai untuk config, plugin, instruksi | `core/filesystem/watcher.ts` |
| Worktree | `git worktree add --detach`; `run --worktree [nama]`, dialog Workspaces, tool `worktree_*`; strategi bisa diganti plugin | `core/worktree/git.ts` |
| References | Folder/repo git bernama sebagai konteks, dipanggil dengan `@nama` | `docs/references.mdx` |
| Automation | Prompt/shell/Code Mode dengan timer, cron, atau event MCP (default aktif) | `packages/schema/src/config.ts`, `core/automation/` |
| Eksperimental | `machines` (tool path `gpu:/…`), `home_memory`, `codemode_agents`, `artifacts`, `rich_media`, `compaction_jobs`, `model_speeds` | `packages/schema/src/config/flag.ts` |
| Claude Agent | Memakai CLI Claude Code lokal sebagai provider | `docs/claude-agent.mdx` |
| Persistent | Varian yang menyuruh model GPT bekerja terus dengan anggaran 24 jam; ditandai `HACK` di kode | `core/plugin/persistent.ts` |

## 8. TUI

Stack: SolidJS + `@opentui/core` 0.9 (renderer native, alternate screen), bukan Ink. Layout flexbox, z-index, overlay absolut, gambar terminal, `scrollbox` dengan `layoutMode: "list"`.

### 8.1 Home
`tui/routes/home.tsx`, `tui/component/logo.tsx`, `tui/feature-plugins/home/footer.tsx`

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [tab strip, bila ada tab]                                                    │
│                                                                              │
│                        █▀▀█ █▀▀█ █▀▀█ █▀▀▄ █▀▀▀ █▀▀█ █▀▀█ █▀▀█               │
│                        (kiri muted, kanan terang)                            │
│                          /update to install v2.6.8                           │
│                                                                              │
│       ┃                                                                      │
│       ┃  Ask anything… "Fix broken tests"                    (maks 75 kolom) │
│       ┃                                                                      │
│       ┃  Build · Claude Sonnet 5.5 Anthropic · high                          │
│       ╹▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀        │
│       ~/code/app:main                     shift+tab agents  ctrl+p commands  │
│                                                                              │
│  ⊙ 3 MCP /mcps                                                        2.6.7  │
└──────────────────────────────────────────────────────────────────────────────┘
```

- Isi sengaja sedikit: logo, notifikasi update satu baris yang bisa diklik, prompt, footer. Tidak ada tips atau daftar sesi.
- Placeholder acak dari 3 contoh; mode shell punya contoh sendiri (`ls -la`, `git status`, `pwd`).
- Sorotan rilis muncul sekali sesudah update, hanya bila home benar-benar idle (`tui/app.tsx`, `tui/component/dialog-highlights.tsx`).
- `--prompt` menunggu model, katalog, dan agent siap sebelum auto-submit.

### 8.2 Sesi
`tui/component/session-frame.tsx`, `tui/routes/session/index.tsx` (4.387 baris), `tui/ui/layout.ts`

```text
┌ • Fix auth ┬ ⠹ Refactor DB ┬ + ┐              tab: lebar 8–32, scope per cwd
├────────────────────────────────────────────────────┬─────────────────────────┤
│ ┃ Perbaiki test login                              │ Fix login tests  (bold) │
│ ┃  file  src/auth.ts                               │                         │
│                                                    │ Context                 │
│   + 3 commands, 1 edit, 2 thoughts, 4 reads        │ 48,213 tokens           │
│                                                    │ 24% used                │
│   Masalahnya ada di pengecekan token…              │ 91% cached              │
│                                                    │ $0.42 spent             │
│ ┃ ← Edit src/auth.ts                               │ $0.08 subagents         │
│ ┃  12 - if (a)                                     │                         │
│ ┃  12 + if (a && b)                                │ Limit                   │
│                                                    │ $12.40 remaining        │
│   Build · Claude Sonnet 5.5 · 42s · 61.3 tok/s     │                         │
│                                   Jump to latest ↓ │ ▼ MCP                   │
│ ┃ 2 queued · lalu jalankan lint                    │ • github     Connected  │
│ ┃ Ask anything…                                    │ • sentry     Sign in    │
│ ┃ Build auto · Claude Sonnet 5.5 Anthropic · high  │                         │
│ ╹▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀   │                         │
│  ⬝⬝■■ esc interrupt     ↓ 1 subagent · 48K (24%) · $0.42  │ ~/code/app:main  │
└────────────────────────────────────────────────────┴─────────────────────────┘
```

| Region | Aturan | Bukti |
|---|---|---|
| Sidebar | 42 kolom; otomatis bila lebar >120; di bawah itu menjadi overlay yang ditutup `esc` | `session-frame.tsx`, `ui/layout.ts` |
| Panel kanan | Salah satu: sidebar, terminal, atau panel plugin (diff). Bisa di-resize dengan mouse; konten minimal 44 kolom; butuh ≥108 kolom untuk split, selain itu layar penuh | `ui/layout.ts` |
| Isi sidebar | Judul (shimmer saat sedang dibuat), Context, Limit, MCP, Todo, lalu footer lokasi:branch dan kartu "Getting started" bila belum ada provider | `tui/feature-plugins/sidebar/` |
| Bar tab | Horizontal/vertikal; ikon status: spinner, unread `•`, permission/error; klik kanan = menu, klik tengah = tutup; 25 tab terakhir bisa dibuka lagi | `component/session-tabs.tsx`, `context/session-tabs-model.ts` |

### 8.3 Kotak prompt
`tui/component/prompt/index.tsx` (2.247 baris), `metadata.tsx`, `autocomplete.tsx`

| Hal | Perilaku |
|---|---|
| Tinggi | 1 baris sampai `max(6, tinggi/3)` |
| Garis kiri `┃` | Berwarna sesuai agent aktif, atau warna shell mode |
| Baris metadata | `Agent [auto] · Model Provider · varian  sisa-limit`. Bila sempit dibuang berurutan: `auto`, provider, lalu nama model dipotong; di <44 kolom agent hilang |
| Baris footer kiri | Idle: direktori:branch. Jalan: spinner + `esc interrupt` |
| Baris footer kanan | Kerja latar (`↓ 1 subagent · 2 shells`), goal, `48K (24%) · $0.42 · 91% cache`, lalu hint. Yang prioritas rendah dibuang dulu |
| Interrupt | `esc` pertama → "again to interrupt" berwarna warning, `esc` kedua dalam 5 detik → stop |
| `@` | File (fuzzy × frecency, `#L20-45` untuk rentang), agent, skill, reference; maks 10 item |
| `/` | Slash command, mencocokkan deskripsi juga |
| `!` | Di prompt kosong masuk shell mode; `esc`/backspace keluar |
| Paste | ≥3 baris atau >150 karakter menjadi `[Pasted ~N lines]`; klik untuk membuka |
| Gambar | Paste, drag path (≤32 file, 20 MiB total); preview opsional |
| Enter saat jalan | **Steer**; `<leader>enter` = queue. Enter di prompt kosong mengirim antrean teratas |
| Riwayat | 50 entri, `↑/↓`; stash 50 entri; draft disimpan per tab |
| Editor | `<leader>e` membuka `$VISUAL/$EDITOR`; konteks seleksi dari VS Code/Zed ikut dikirim |
| IME | Submit ditunda dua tick agar karakter komposisi terakhir ikut |

### 8.4 Rendering pesan dan tool
| Elemen | Bentuk |
|---|---|
| Pesan user | Blok `┃` warna agent, latar raised; badge ` file `, ` dir `, ` skill `; klik → dialog Jump/Revert/Copy/Fork |
| Teks assistant | Markdown streaming, indent 3 |
| Thinking | Default satu baris: `+ Thought: <judul> · 4s`; klik untuk membuka |
| Footer giliran | `Agent · Model · 42s · 61.3 tok/s · interrupted` |
| Retry | `⚠ Retrying in 8s · attempt 3 · <pesan>` dengan hitung mundur |
| Kompaksi | Baris "Compaction" + ringkasan; `◇ Compaction queued` |
| Revert | Jumlah pesan, daftar file `+n -m`, dan "`<leader>r` or /redo to restore" |

| Tool | Ikon/gaya | Catatan |
|---|---|---|
| read | `→ Read path:1-80`, sub-baris `↳ Loaded AGENTS.md` | inline |
| glob, grep | `✱` | inline |
| webfetch / websearch | `%` / `◈` | inline |
| write | `←` | inline, blok bila ada isi |
| edit, patch | Blok `← Edit`, `# Created`, `# Deleted`, `← Patched` | diff split bila lebar konten >120, selain itu unified |
| shell | Blok `$ cmd` | command 2 baris, total 10 baris, **ekor** output yang ditampilkan; klik = buka; badge "Background" |
| subagent | `│` jalan, `✓` selesai, `↳` lanjutan | klik masuk ke sesi anak |
| execute | `✓/✗/│` + daftar panggilan bersarang | – |
| gagal | Merah, klik memunculkan pesan; ditolak seharusnya dicoret | Deteksi `denied` di `InlineTool` mencari string V1 ("rejected permission", "specified a rule"); core V2 mengirim "The user declined this tool call" dan "Permission denied: …", jadi penolakan izin tampil sebagai error merah. Hanya pertanyaan yang ditutup yang cocok |

**Verbosity** (`tui/routes/session/grouping/`, `activity-summary.ts`): default `low` meringkas deretan tool dan thinking menjadi satu baris "3 commands, 1 edit, 2 thoughts, 4 reads" yang bisa dibuka. `medium` mengelompokkan eksplorasi saja, `high` membuka semuanya. Tool yang menunggu izin selalu dikeluarkan dari grup.

### 8.5 Diff viewer (`/diff`)
`tui/feature-plugins/system/diff-viewer.tsx`

```text
┌ All changes · main ───────────────────────────────────────────────── 2/7 ┐
│ ▾ src            │  src/auth.ts                              +12 -4       │
│   ● auth.ts      │  10   const t = …        │ 10   const t = …            │
│   ○ login.ts     │  11 - if (t)             │ 11 + if (t && valid(t))     │
│ ▸ test           │  ─────────────────────────────────────────────────     │
│                  │  test/auth.test.ts                        +30 -0       │
├──────────────────┴────────────────────────────────────────────────────────┤
│ escape close                                                   ? see all  │
└───────────────────────────────────────────────────────────────────────────┘
```

- Sumber: branch+lokal, committed, working, giliran terakhir; base branch bisa diganti.
- Split butuh ≥100 kolom; pohon file 30–40 kolom, hanya bisa dipakai dengan mouse (navigasi keyboard pohon sudah dihapus).
- Tanda "reviewed" per file dan penghitung `2/7`: fitur review kecil yang sangat berguna.

### 8.6 Dialog izin dan pertanyaan
```text
┃ △ Permission required
┃   ← Edit src/auth.ts
┃   [diff; seluruh dialog maks 15 baris, ctrl+f layar penuh]
┃
┃  [Allow once]  Always allow  Reject          ctrl+f fullscreen  ⇆ select  enter confirm
```

- **Menggantikan** kotak prompt, bukan modal di atasnya. Permintaan yang sedang tampil tidak bergeser saat permintaan baru datang.
- Menyorot "Always allow" mengganti body menjadi daftar pola yang akan disimpan sebelum dikonfirmasi.
- `esc` = Reject. Fokus awal di "Allow once" dan `enter` langsung mengonfirmasi; saya tidak menemukan jeda anti salah tekan bila user sedang mengetik saat dialog muncul **[I]**.
- `question`/elicitation: form bertab per pertanyaan, opsi bernomor, jawaban bebas, tab konfirmasi (`tui/routes/session/form.tsx`).

### 8.7 Dialog lain, palette, toast
| Komponen | Detail | Bukti |
|---|---|---|
| Ukuran dialog | medium, large 88, xlarge 116 kolom; maks lebar layar −2; layout sempit <60 | `tui/ui/dialog.tsx` |
| Palette `ctrl+p` | Fuzzy atas judul, ID, deskripsi, dan setting; grup "suggested"; keybind di kanan; bisa menempel ID sesi | `tui/component/command-palette.tsx` |
| Open `ctrl+o` | Sesi + proyek terbaru; `→` daftar worktree, `ctrl+n` worktree baru | `dialog-open.tsx` |
| Sessions `<leader>l` | `ctrl+a` semua proyek, `ctrl+f` pin, `ctrl+d` 2× hapus, `ctrl+r` rename | `dialog-session-list.tsx` |
| Models `<leader>m` | Favorit, Recent, per provider, Free; `ctrl+f` favorit, `ctrl+a` provider | `dialog-model.tsx` |
| Connect | Popular/Services; API key, OAuth (salin link/kode), perintah eksternal; multi-akun | `dialog-integration.tsx` |
| Settings | ±30 setting dalam kategori Session, Tabs, Diffs, Input, Alerts, Terminal, Debug; `←/→` mengubah langsung | `dialog-config.tsx` |
| Experiments | Registry eksperimen dengan aturan lulus/mati | `dialog-experiments.tsx`, `packages/tui/AGENTS.md` |
| Lain | Agent, Variant, MCP, Skills, Stash, Themes, Status, Usage, Stats, Pair (QR), Update, Timeline, Fork, Export, Plugins, Debug | `tui/component/dialog-*.tsx` |
| Composer latar (`↓`) | Tab Subagents, Jobs, Shell, Terminals dengan stop/kill per item | `tui/routes/session/composer/` |
| Toast | Kanan atas, maks 60 kolom, garis kiri-kanan berwarna, 5 dtk, antre `+n more`, jeda saat hover, bisa punya aksi | `tui/ui/toast.tsx` |

### 8.8 Slash command (lengkap)
| Command (alias) | Fungsi | Command (alias) | Fungsi |
|---|---|---|---|
| `/new` | Sesi baru | `/models` | Pilih model |
| `/clear` | Tutup tab dan mulai baru | `/variants` (`/thinking`, `/effort`) | Varian/reasoning |
| `/sessions` (`/resume`, `/continue`) | Daftar sesi | `/agents` | Pilih agent |
| `/open` (`/projects`, `/project`) | Sesi dan proyek | `/connect` (`/login`, `/auth`) | Hubungkan provider |
| `/rename [judul]` | Rename; kosong = dibuat ulang/dialog | `/usage` | Batas pemakaian |
| `/timeline` | Lompat ke pesan | `/stats` | Statistik |
| `/find` | Cari dalam sesi (eksperimen) | `/mcps` | Server MCP |
| `/fork` | Fork dari pesan | `/plugins` | Kelola plugin |
| `/compact` | Kompaksi | `/skills` | Pilih skill |
| `/undo`, `/redo` | Mundur/maju | `/themes` | Tema |
| `/copy` | Salin jawaban terakhir | `/settings` | Setting |
| `/export` | Ekspor transkrip | `/status`, `/debug` | Status/debug |
| `/diff` | Diff viewer | `/reload` | Muat ulang config |
| `/btw <tanya>` | Tanya sampingan | `/restart` | Restart service |
| `/cd <dir>` | Ganti direktori | `/update` | Update |
| `/worktrees` | Kelola worktree | `/pair` (`/web`) | QR/link perangkat |
| `/editor` | Editor eksternal | `/highlights` | Sorotan rilis |
| `/terminal` | Pane terminal | `/help` | Bantuan |
| `/init`, `/review`, `/goal` | Dari server | `/exit` (`/quit`, `/q`) | Keluar |

Ditambah command kustom dan `/<server>:<prompt>` dari MCP. Bukti: `slash: {…}` di `tui/app.tsx`, `tui/routes/session/index.tsx`, `tui/component/prompt/index.tsx`, `tui/feature-plugins/`, serta `core/plugin/command.ts`, `core/plugin/goal.ts`.

### 8.9 Keybind (lengkap, dihasilkan dari `tui/config/keybind.ts`)
Leader `ctrl+x`, timeout 2.000 ms. Nilai bisa string, array, objek `{key,event,preventDefault,fallthrough}`, atau `"none"`/`false`. ID tak dikenal ditolak dengan error.

| ID | Default | Fungsi | ID | Default | Fungsi |
|---|---|---|---|---|---|
| `leader` | `ctrl+x` | Leader key for keybind combinations | `variant.cycle` | `ctrl+t` | Cycle model variants |
| `app.exit` | `ctrl+c,ctrl+d,<leader>q` | Exit the application | `session.page.up` | `pageup,ctrl+alt+b,kppageup` | Scroll messages up by one page |
| `app.clear` | `ctrl+l` | Clear the screen in mini | `session.page.down` | `pagedown,ctrl+alt+f,kppagedown` | Scroll messages down by one page |
| `command.palette.show` | `ctrl+p,ctrl+shift+p,super+k` | List available commands | `session.line.up` | `ctrl+alt+y` | Scroll messages up by one line |
| `diff.close` | `escape,q` | Close diff viewer | `session.line.down` | `ctrl+alt+e` | Scroll messages down by one line |
| `diff.down` | `j,down` | Move diff viewer down | `session.half.page.up` | `ctrl+alt+u` | Scroll messages up by half page |
| `diff.up` | `k,up` | Move diff viewer up | `session.half.page.down` | `ctrl+alt+d` | Scroll messages down by half page |
| `diff.page.down` | `pagedown,ctrl+f` | Page diff viewer down | `session.first` | `ctrl+g,home,alt+home,kphome` | Navigate to first message |
| `diff.page.up` | `pageup,ctrl+b` | Page diff viewer up | `session.last` | `ctrl+alt+g,end,kpend` | Navigate to last message |
| `diff.half_page.down` | `ctrl+d` | Scroll diff viewer down half a page | `session.message.user.next` | `super+alt+]` | Navigate to next user message |
| `diff.half_page.up` | `ctrl+u` | Scroll diff viewer up half a page | `session.message.user.previous` | `super+alt+[` | Navigate to previous user message |
| `diff.first` | `gg,home` | Go to the start of the diff | `session.messages_last_user` | `alt+end` | Navigate to last user message |
| `diff.last` | `shift+g,end` | Go to the end of the diff | `messages.copy` | `<leader>y` | Copy message |
| `diff.next_hunk` | `]` | Jump to next diff hunk | `session.undo` | `<leader>u` | Undo message |
| `diff.previous_hunk` | `[` | Jump to previous diff hunk | `session.redo` | `<leader>r` | Redo message |
| `diff.next_file` | `n,alt+down` | Jump to next diff file | `prompt.queue` | `<leader>return` | Queue prompt |
| `diff.previous_file` | `p,alt+up` | Jump to previous diff file | `prompt.images.view` | `<leader>i` | View image attachments |
| `diff.toggle_file_tree` | `b` | Toggle diff viewer file tree | `prompt.clear` | `ctrl+c` | Clear input field |
| `diff.single_patch` | `s` | Toggle single patch view | `prompt.paste` | `ctrl+v` (preventDefault:false) | Paste from clipboard |
| `diff.switch_source` | `d` | Switch diff viewer source | `prompt.history.previous` | `up` | Previous history item |
| `diff.toggle_view` | `v` | Toggle diff viewer split or unified view | `prompt.history.next` | `down` | Next history item |
| `diff.toggle_fullscreen` | `f` | Toggle diff viewer full screen | `composer.subagent.up` | `up` | Previous subagent |
| `diff.mark_reviewed` | `m` | Toggle selected diff file reviewed | `composer.subagent.down` | `down` | Next subagent |
| `diff.help` | `?,shift+?,shift+/` | Show more diff viewer shortcuts | `composer.subagent.select` | `return` | Navigate to subagent |
| `prompt.editor` | `<leader>e` | Open external editor | `composer.subagent.interrupt` | `ctrl+d` | Interrupt subagent |
| `session.sidebar.toggle` | `<leader>b` | Toggle sidebar | `composer.shell.up` | `up` | Previous shell |
| `pane.focus.left` | `<leader>left` | Focus session pane | `composer.shell.down` | `down` | Next shell |
| `pane.focus.right` | `<leader>right` | Focus right pane | `composer.shell.select` | `return` | View shell output |
| `terminal.select` | `<leader>down` | Select terminal | `composer.shell.kill` | `ctrl+d` | Kill shell command |
| `terminal.toggle` | `<leader>t` | Toggle terminal pane | `composer.script.up` | `up` | Previous script |
| `terminal.close` | `<leader>up` | Close terminal pane | `composer.script.down` | `down` | Next script |
| `opencode.status` | `<leader>s` | View status | `composer.script.cancel` | `ctrl+d` | Cancel script |
| `session.export` | `<leader>x` | Export session to editor | `composer.terminal.up` | `up,k` | Previous terminal |
| `session.new` | `<leader>n` | Create a new session | `composer.terminal.down` | `down,j` | Next terminal |
| `session.list` | `<leader>l` | List all sessions | `composer.terminal.select` | `return` | Select terminal |
| `open.menu` | `ctrl+o` | Open recent sessions and projects | `dialog.select.prev` | `up,ctrl+p` | Move to previous dialog item |
| `session.tab.next` | `ctrl+tab,alt+down` | Switch to next open session tab | `dialog.select.next` | `down,ctrl+n` | Move to next dialog item |
| `session.tab.previous` | `ctrl+shift+tab,alt+up` | Switch to previous open session tab | `dialog.select.page_up` | `pageup` | Move up one page in dialog |
| `session.tab.history.forward` | `ctrl+i` | Go forward in session tab history | `dialog.select.page_down` | `pagedown` | Move down one page in dialog |
| `session.tab.next_unread` | `alt+shift+down` | Switch to next unread session tab | `dialog.select.home` | `home` | Move to first dialog item |
| `session.tab.previous_unread` | `alt+shift+up` | Switch to previous unread session tab | `dialog.select.end` | `end` | Move to last dialog item |
| `session.tab.close` | `<leader>w` | Close current session tab | `dialog.select.submit` | `return` | Submit selected dialog item |
| `session.tab.reopen` | `ctrl+shift+t` | Reopen last closed session tab | `dialog.prompt.submit` | `return` | Submit dialog prompt |
| `session.timeline` | `<leader>g` | Show session timeline | `dialog.integration.rename` | `ctrl+r` | Rename integration account |
| `session.find` | `<leader>f,super+f` | Find in session | `dialog.integration.delete` | `ctrl+d` | Delete integration account |
| `session.media.view` | `<leader>i` | View session media | `dialog.integration.copy` | `tab` | Copy authorization link |
| `session.rename` | `ctrl+r` | Rename session | `dialog.worktree.generate` | `tab` | Generate worktree name |
| `session.delete` | `ctrl+d` | Delete session | `dialog.move_session.new` | `ctrl+a` | New worktree |
| `session.interrupt` | `escape` | Interrupt current session | `dialog.move_session.move` | `ctrl+m` | Move session to worktree |
| `session.background` | `ctrl+b` | Background blocking session tools | `dialog.move_session.delete` | `ctrl+d` | Delete worktree |
| `session.compact` | `<leader>c` | Compact the session | `dialog.move_session.refresh` | `ctrl+r` | Refresh worktrees |
| `session.queued_prompts` | `<leader>q` | Manage queued prompts | `prompt.autocomplete.prev` | `up,ctrl+p` | Move to previous autocomplete item |
| `queued_prompt.undo` | `ctrl+u` | Undo queued prompt | `prompt.autocomplete.next` | `down,ctrl+n` | Move to next autocomplete item |
| `queued_prompt.delete` | `ctrl+d` | Delete queued prompt | `prompt.autocomplete.hide` | `escape` | Hide autocomplete |
| `session.child.first` | `down` | Toggle subagent picker | `prompt.autocomplete.select` | `return` | Select autocomplete item |
| `session.child.next` | `right` | Go to next child session | `prompt.autocomplete.complete` | `tab` | Complete autocomplete item |
| `session.child.previous` | `left` | Go to previous child session | `permission.prompt.fullscreen` | `ctrl+f` | Toggle permission prompt fullscreen |
| `session.parent` | `up` | Go to parent session | `plugins.toggle` | `return` | Toggle plugin |
| `session.pin.toggle` | `ctrl+f` | Pin or unpin session in the session list | `dialog.mcp.toggle` | `space` | Toggle MCP server |
| `stash.delete` | `ctrl+d` | Delete stash entry | `dialog.plugins.error` | `space` | View plugin error |
| `model.dialog.provider` | `ctrl+a` | Open provider list from model dialog | `dialog.plugins.update` | `ctrl+u` | Update plugin from plugin dialog |
| `model.dialog.favorite` | `ctrl+f` | Toggle model favorite status | `dialog.plugins.check` | `ctrl+r` | Check for plugin updates from plugin dialog |
| `model.list` | `<leader>m` | List available models | `terminal.suspend` | `ctrl+z` | Suspend terminal |
| `model.cycle_recent` | `f2` | Next recently used model | `media.pip.toggle` | `<leader>p` | Play or pause the picture-in-picture video |
| `model.cycle_recent_reverse` | `shift+f2` | Previous recently used model | `media.pip.expand` | `<leader>o` | Open the picture-in-picture video in the media viewer |
| `agent.list` | `<leader>a` | List agents | `session.quick_switch.1..9` | `<leader>1..9` | Quick slot (hanya saat tabs mati) |
| `agent.cycle` | `shift+tab` | Next agent | `session.tab.select.1..10` | `<leader>1..9,0` / `ctrl+1..9,0` | Pilih tab ke-n |

**Editing input** (`input.*`): `submit`=`return`; `newline`=`shift+return,ctrl+return,alt+return,ctrl+j`; `move.left`=`left,ctrl+b`; `move.right`=`right,ctrl+f`; `move.up`=`up`; `move.down`=`down`; `select.left`=`shift+left`; `select.right`=`shift+right`; `select.up`=`shift+up`; `select.down`=`shift+down`; `line.home`=`ctrl+a`; `line.end`=`ctrl+e`; `select.line.home`=`ctrl+shift+a`; `select.line.end`=`ctrl+shift+e`; `visual.line.home`=`alt+a`; `visual.line.end`=`alt+e`; `select.visual.line.home`=`alt+shift+a`; `select.visual.line.end`=`alt+shift+e`; `select.buffer.home`=`shift+home`; `select.buffer.end`=`shift+end`; `delete.line`=`ctrl+shift+d`; `delete.to.line.end`=`ctrl+k`; `delete.to.line.start`=`ctrl+u`; `backspace`=`backspace,shift+backspace`; `delete`=`ctrl+d,delete,shift+delete`; `undo`=`ctrl+-,super+z`; `redo`=`ctrl+.,super+shift+z`; `word.forward`=`alt+f,alt+right,ctrl+right`; `word.backward`=`alt+b,alt+left,ctrl+left`; `select.word.forward`=`alt+shift+f,alt+shift+right`; `select.word.backward`=`alt+shift+b,alt+shift+left`; `delete.word.forward`=`alt+d,alt+delete,ctrl+delete`; `delete.word.backward`=`ctrl+w,ctrl+backspace,alt+backspace`; `select.all`=`super+a`.

**Which-key**: `toggle`=`ctrl+alt+k`; `layout.toggle`=`ctrl+alt+shift+k`; `pending.toggle`=`ctrl+alt+shift+p`; `group.previous`=`ctrl+alt+left,ctrl+alt+[`; `group.next`=`ctrl+alt+right,ctrl+alt+]`; `scroll.up`=`ctrl+alt+up,ctrl+alt+p`; `scroll.down`=`ctrl+alt+down,ctrl+alt+n`; `page.up`=`ctrl+alt+pageup`; `page.down`=`ctrl+alt+pagedown`; `home`=`ctrl+alt+home`; `end`=`ctrl+alt+end`.

**Ada ID tetapi default `none`** (harus di-bind sendiri atau lewat palette): `app.debug`, `app.console`, `app.scrap`, `app.toggle.animations`, `app.toggle.file_context`, `app.toggle.diffwrap`, `app.toggle.paste_summary`, `help.show`, `docs.open`, `opencode.settings`, `server.pair`, `service.restart`, `location.reload`, `diff.open`, `theme.switch`, `theme.switch_mode`, `theme.mode.lock`, `session.toggle.scrollbar`, `opencode.debug`, `session.copy`, `session.copy.id`, `session.move`, `session.tab.history.back`, `session.fork`, `session.aside`, `session.cd`, `session.toggle.exploration_grouping`, `session.verbosity.cycle`, `model.cycle_favorite`, `model.cycle_favorite_reverse`, `mcp.list`, `usage.show`, `provider.connect`, `agent.cycle.reverse`, `variant.list`, `session.message.next`, `session.message.previous`, `session.toggle.thinking`, `prompt.submit`, `prompt.editor_context.clear`, `prompt.skills`, `prompt.stash`, `prompt.stash.pop`, `prompt.stash.list`, `input.buffer.home`, `input.buffer.end`, `terminal.title.toggle`, `plugins.list`, `media.pip.close`.

**Deprecated, disimpan agar config lama tidak error**: `diff.toggle`, `diff.expand`, `diff.expand_all`, `diff.collapse`, `diff.switch_focus`, `session.share`, `session.unshare`, `model.dialog.usage`.

**Catatan masalah keybind**

- Tidak ada kode TUI yang mendaftarkan command `which-key.*`; pencarian di `tui/` hanya menemukan definisinya. Kemungkinan sisa plugin yang sudah dihapus **[I]**.
- `ctrl+i` (maju di riwayat tab) identik dengan Tab di terminal tanpa protokol keyboard Kitty; `ctrl+1..9`, `ctrl+tab`, dan `super+…` juga bergantung pada terminal **[I]**.
- `<leader>q` dipakai untuk keluar dan antrean; `<leader>i` untuk media sesi dan lampiran; `ctrl+d` untuk keluar, hapus karakter, hapus sesi, dan kill. Konflik diselesaikan lewat mode/konteks, tetapi menyulitkan belajar.
- `ctrl+b` memindahkan tool ke background sekaligus gerak kursor kiri di input.

### 8.10 Tema dan token
| Aspek | Detail |
|---|---|
| Bawaan | 33 file v1 di `tui/theme/assets/` + `opencode` dan `opencode-classic` v2; `system` diturunkan dari palet terminal |
| Mode | `system/dark/light`; bisa dikunci |
| Struktur v2 | `base` (token) + `light`/`dark` (hue + override) |
| Hue | 8 hue × 9 langkah (100–900) + alias `accent`, `interactive`, `neutral`; langkah mengikuti arah kontras |
| Token semantik | `text.{base,muted,faint,selection,action,formfield,feedback}`, `background.{base,raised.{base,high,max},action,formfield,feedback,selection}`, `border`, `scrollbar`, `diff`, `syntax` (9), `markdown` (14), `categorical` (warna agent) |
| State | `$hovered, $focused, $pressed, $selected, $disabled` untuk `primary/secondary/destructive` |
| Konteks | `@dialog`, `dialog.footer` meresolusi ulang referensi di permukaan dialog |
| Kustom | JSON di `~/.config/opencode/themes/` atau `.opencode/themes/`; perlu restart [D] |

Bukti: `packages/theme/src/tui/schema.ts`, `docs/cli/theme.mdx`. Kedisiplinan tokennya dijaga di `AGENTS.md`: dilarang memakai hue mentah atau meminjam token yang salah makna.

### 8.11 Mouse, scroll, notifikasi
| Hal | Perilaku | Bukti |
|---|---|---|
| Mouse | Aktif default; hampir semua elemen bisa diklik; seleksi teks disalin otomatis (`terminal.copy`: `both` Linux, `select` macOS, `manual` Windows) | `tui/config/index.tsx` |
| Scroll | Menempel ke bawah selama user di bawah; bila naik, muncul "Jump to latest ↓". Kirim prompt melompat ke bawah kecuali `submit_scroll: keep` | `tui/routes/session/index.tsx` |
| Virtualisasi | Mulai dengan ±40 baris terakhir, menambah per 60 baris saat scroll | `TRANSCRIPT_TAIL_ROWS`, `TRANSCRIPT_BACKFILL_CHUNK` |
| Notifikasi | **Mati default** (OS dan suara). Suara per kejadian: question, permission, error, done, subagent_done; OS hanya bila terminal blur; "done" ditahan selama subagent masih jalan | `tui/attention.ts`, `tui/feature-plugins/system/notifications.ts` |
| Status program | Mengirim status (working/blocked/done/error) ke terminal yang mendukung (OSC 7501) | `tui/context/program-status.ts` |
| Judul terminal | Diperbarui, bisa dimatikan | `terminal.title` |

### 8.12 Terminal kecil dan aksesibilitas
| Ambang | Efek |
|---|---|
| lebar <28 / <36 | Footer giliran membuang model / durasi |
| lebar <44 | Padding 1; agent dan provider hilang dari prompt; logo ditumpuk; footer home hilang |
| lebar <60 / <80 | Dialog / dialog izin menjadi kolom |
| lebar ≤120 | Sidebar jadi overlay; diff inline unified |
| tinggi <12 / <14 | Logo / footer home hilang |

- `animations: false` mengganti spinner dengan `[⋯]` dan mematikan shimmer.
- **Tidak ada mode screen reader di TUI.** Fitur itu hanya untuk desktop (`CHANGELOG.md` 2.6.7). `SimulationSemantics` (role/label) di TUI hanya dipakai harness uji. Alternatif terdekat: `opencode mini`.

### 8.13 `opencode mini`
UI kedua yang menulis ke **scrollback terminal biasa** dengan footer kecil (prompt, izin, form, menu, subagent), opsi `mono` ASCII, 14 spinner, dan replay 200 pesan saat resume/resize (`tui/mini/`, `docs/cli/config.mdx`). Karena pi juga berbasis scrollback **[I, pengetahuan umum tentang pi]**, `mini` adalah pembanding yang lebih dekat bagi ghc daripada TUI penuhnya.

## 9. CLI

### 9.1 Command dan flag (dari `cli/commands/commands.ts`)
Global: `--server <url>`, `--standalone`, `--print-logs`.

| Command | Argumen/flag |
|---|---|
| `opencode [dir]` | `-c/--continue`, `-s/--session`, `-p/--prompt`, `--auto` (tersembunyi: `--yolo`, `--dangerously-skip-permissions`) |
| `run [message..]` | `-c`, `-s`, `--fork`, `-w/--worktree[=nama]`, `-m/--model prov/model#varian`, `--agent`, `--format default\|json`, `-f/--file` (≤100), `--title`, `--archived`, `--thinking`, `--auto` |
| `mini` | `-c`, `-s`, `--fork`, `--replay/--no-replay`, `--replay-limit`, `-m`, `--agent`, `-p` |
| `serve` | `--hostname`, `--port`, `--cors` (berulang), `--service`, `--stdio` |
| `service` | `start`, `restart`, `status`, `stop`, `get/set/unset` (`hostname, port, password, cors, env, remote, disabled`) |
| `pair` | `--url`, `--remote`, `-y/--yes` |
| `session` | `list [-n] [--format table\|json]`, `delete <id>`, `export [id] [--sanitize]`, `import <file\|url> [--directory]` |
| `auth` | `list [--format]`, `login [target] [--method] [--answer k=v]`, `logout`, `switch`, `export`, `import` |
| `mcp` | `list`, `add <name> [--url] [--header] [--env] [--global] [-- cmd..]`, `auth [name]`, `logout <name>` |
| `plugin` | `list [--builtin]`, `add`, `check`, `update`, `remove` |
| `models` | – |
| `stats` | `--days`, `--year`, `--all`, `--project`, `--models`, `--tools`, `--cost`, `--full`, `--limit`, `--json` |
| `api <op \| METHOD path>` | `-d/--data`, `-H/--header`, `--param` |
| `machine` | `add [--url] [--replace]`, `list`, `remove`, `update [--all] [--to] [--force] [--wait]` |
| `acp` | `--login` |
| `reload` | – |
| `debug` | `agents`, `config`, `heap-dump [--directory]`, `paths [nama]` |
| `upgrade` (`update`) | `[versi]`, `-m/--method curl\|npm\|pnpm\|bun\|yarn\|vp\|brew\|winget` |
| `uninstall` | `--dry-run`, `-f/--force` |

### 9.2 Headless `run`
`cli/run/noninteractive.ts`:

- stdin digabung setelah argumen; `--file` ≤10 MiB, teks dibungkus `<file name>`.
- Permintaan izin **ditolak dengan feedback** ("cannot ask the user… Continue without this action"), bukan menggantung; `--auto` membalas `once` kecuali yang `required`. Pertanyaan dibatalkan dengan instruksi membuat asumsi.
- Izin subagent milik run ini ikut ditangani; sesi lain di server yang sama tidak disentuh.
- Menunggu subagent dan shell latar yang dimulai run ini. SIGINT membatalkan seluruh pohon.
- Exit code 1 bila giliran gagal atau diinterupsi. `--format json` = NDJSON `{type,timestamp,sessionID,…}`.

### 9.3 Server, web, remote
- `serve` selalu ber-password: dari `OPENCODE_PASSWORD` atau acak dan dicetak (`cli/server-process.ts`). `SECURITY.md` masih menyebut server bisa tanpa auth; tampaknya dokumen lama.
- Web UI ikut dilayani server yang sama. `pair` membuat link sekali pakai 5 menit + QR; `--remote` lewat OpenTunnel dengan konfirmasi eksplisit (`docs/cli/web.mdx`).
- Pengganti `attach`: `opencode --server <url>`.

### 9.4 ACP, editor, GitHub
- `opencode acp`: stdio; `session/load`, `resume`, `fork`, `list`, `close`, `delete`; opsi config (model, mode, effort), izin, pertanyaan, usage, sesi anak, status retry (`cli/acp/`, `docs/cli/acp.mdx`).
- Ekstensi VS Code ada di `sdks/vscode`.
- **GitHub Action: tidak ditemukan** di repo ini (tidak ada `action.yml` publik, command, maupun halaman dokumen). Untuk CI, dokumen menganjurkan `opencode run`.

### 9.5 Instalasi dan update
- Script `install` ke `~/.opencode/bin`, mendeteksi OS/arch/musl, mengunduh paket npm per platform, mengubah PATH di shell rc; npm, brew, winget juga tersedia.
- Update: `update: "notify"` (default), `auto`, `disable`; metode instalasi dideteksi; endpoint versi `opencode.ai/update/api/<channel>/…` (`cli/services/updater.ts`). Setiap versi yang **berbeda** dari yang terpasang dianggap update, jadi rollback server juga menurunkan versi (`updater-action.ts`).
- Server yang sedang jalan tidak otomatis di-restart sesudah update.

## 10. Verdict untuk ghc

Asumsi: ghc dibangun di atas pi (TypeScript, satu proses), untuk satu gateway. Kolom "Di pi" adalah pengetahuan umum tentang pi, **tidak diverifikasi** di riset ini.

### 10.1 Adopsi
| Apa | Kenapa | Di pi [I] |
|---|---|---|
| Verbosity `low`: satu baris "3 commands, 1 edit, 4 reads" | Transkrip panjang tetap terbaca; satu keputusan UX dengan dampak terbesar | Renderer pesan/tool kustom |
| Biaya dari `usage.cost` respons mengalahkan katalog | GripHub menagih kredit; harga klien pasti melenceng dari routing dan promo | Ambil dari usage provider, tampilkan kredit, bukan USD |
| Bagian "Limit … remaining" + baris prompt saat menipis | Pengguna kredit perlu melihat sisa sebelum habis | Footer/widget extension |
| Potong output awal+akhir, simpan penuh ke file | Error build ada di akhir; model bisa `read` sisanya | Hook hasil tool |
| Petunjuk kegagalan `edit` | Mengurangi satu putaran baca ulang per kegagalan | Ganti/bungkus tool edit |
| Kebijakan retry bertingkat (transient, timeout, offline 1 jam, sertifikat) | Satu gateway = satu titik gagal; laptop pindah jaringan tidak mematikan tugas | Lapisan provider |
| Steer (Enter) vs queue, dengan dock antrean | Model mental jelas saat agent bekerja | Pi punya konsep serupa [I] |
| Dialog izin menggantikan prompt, menampilkan pola "always" sebelum disimpan | Tidak ada modal bertumpuk; user tahu apa yang dia setujui | Extension + UI kustom |
| Penolakan dengan feedback, dan auto-reject berpesan di mode headless | CI tidak menggantung; model bisa cari jalan lain | – |
| `/btw`, diff viewer dengan tanda reviewed, `esc` dua kali | Murah dibuat, terasa premium | Extension |
| Penemuan model dari `/v1/models` + compatibility flags | Tepat untuk GripHub: katalog hidup di gateway, bukan di rilis klien | Registry provider |

### 10.2 Adaptasi
| Apa | Ubah menjadi | Alasan |
|---|---|---|
| Format permission array `{action,resource,effect}` | Pertahankan format, **ubah default**: shell ask dengan allowlist baca, `external_directory` ask | Default OpenCode praktis yolo |
| Shell scanner 3.200+ baris | tree-sitter-bash + pecah subperintah + fallback "tidak bisa dianalisis → ask, jangan simpan" | Parser sendiri sulit dirawat; prinsip fallback-nya yang bernilai |
| Izin subagent | Irisan dengan izin induk | Di OpenCode anak bisa lebih longgar dari induk |
| Plan mode | Tolak edit **dan** shell yang menulis; sediakan tombol "jalankan rencana" | Plan saat ini bisa mengubah file lewat shell |
| Subagent selalu background | Default menunggu untuk tugas pendek, opsi background | Pola notifikasi menambah giliran dan biaya kredit [I] |
| Kompaksi background | Aktifkan hanya bila gateway melaporkan cache hit | Ringkasan yang tidak terpakai tetap ditagih |
| Snapshot git terpisah | Ambil mekanisme (gitdir terpisah, alternates, index sementara, batas 2 MiB), tetapi catat snapshot hanya di step yang memakai tool penulis | Lebih ringan di repo besar |
| Prompt per model | Prompt dasar pendek + tambahan per keluarga, simpan di gateway/remote config | Bisa diperbaiki tanpa rilis klien |
| Tema v2 | Token semantik + state, tetapi mulai 2–3 tema dan `system` | 33 tema adalah beban QA |
| Command palette yang juga mencari setting | Ambil, dengan jumlah command jauh lebih sedikit | – |
| Goal dengan reviewer | Tambahkan **batas kredit**, bukan hanya 50 ronde | Produk berbayar per pemakaian |

### 10.3 Hindari
| Apa | Kelemahan nyata di sumber |
|---|---|
| Daemon bersama + HTTP + SSE untuk semua | Butuh election, contender, handoff PTY, version mismatch, password, dan tiga cara koneksi. Env dan CA lama "menempel" di daemon; ada pesan error khusus untuk itu (`core/session/to-session-error.ts`). ghc satu proses tidak membutuhkannya |
| Tanpa penjaga doom loop | Tidak ada deteksi panggilan identik, `steps` default tak terbatas. Untuk ghc: berhenti/tanya setelah ±3 panggilan tool identik dan setelah ambang kredit per giliran |
| Auto-load kode proyek tanpa trust | `.opencode/plugins/*.ts` dieksekusi dan config proyek (termasuk `{file:…}`, `{env:…}`, `baseURL`, MCP lokal) dimuat dari cwd sampai root. Saya tidak menemukan gerbang trust di `core/`, `tui/`, `cli/`; `SECURITY.md` menyatakannya di luar cakupan. **ghc harus punya dialog "trust this folder"** |
| Kredensial JSON polos di DB yang sama dengan transkrip | Menyalin `opencode.db` untuk laporan bug berarti membocorkan kunci. Pakai keychain OS, fallback file terpisah `0600` |
| Shell di command template tanpa izin | `` !`…$1` `` rawan injeksi |
| `{env:X}` yang hilang jadi string kosong | Kunci API kosong gagal jauh dari penyebabnya; sebaiknya error saat memuat config |
| Auto-approve di client | Perilaku bergantung tampilan yang terbuka; tegakkan di inti |
| File raksasa | `tui/routes/session/index.tsx` 4.387 baris, `component/prompt/index.tsx` 2.247 baris |
| Permukaan terlalu luas | 253 ID keybind, ±45 slash command dan alias, dua TUI plus port Rust, mesin remote, video, automation. Jadikan ini daftar "tidak di v1" |
| Status dikenali dari teks error | Penolakan izin tampil sebagai error karena UI mencocokkan string V1 (§8.4). Kirim jenis error terstruktur dari inti |
| Dokumen melenceng dari kode | Retry (4 vs 10), kedalaman subagent (1 vs 2), izin `general`, cakupan reject, auth server. Hasilkan tabel dokumen ghc dari kode |
| Notifikasi mati default | User tidak tahu agent menunggu izin. ghc: bell/OSC aktif default untuk "butuh input" |
| LSP dihapus tanpa pengganti otomatis | Kode UI diagnostics masih ada tetapi tidak pernah terisi. ghc: sediakan hook "jalankan typecheck/lint setelah edit" |

### 10.4 Urutan prioritas yang saya sarankan
1. Trust folder, default izin aman, scanner dengan fallback, izin ditegakkan di inti.
2. Tampilan kredit (terpakai, sisa, per subagent) dari usage gateway, plus rem kredit dan doom loop.
3. Transkrip ringkas, footer giliran, dialog izin gaya OpenCode.
4. Retry bertingkat, pemotongan output, petunjuk edit.
5. Undo/redo berbasis snapshot, lalu `/diff`.
6. Baru sesudah itu: subagent, goal, MCP lewat pencarian tool.

## 11. Yang tidak diverifikasi

- Tidak ada yang dijalankan: sketsa layar disusun dari kode komponen, jadi jarak dan ikon persis bisa berbeda.
- Kemampuan pi tidak diperiksa di riset ini.
- Isi `core/shell/scan.ts`, `core/mcp/*`, `core/codemode/tool.ts`, `cli/acp/*`, dan `packages/cli-rs` hanya dibaca sebagian; banyak detail MCP/ACP/web berasal dari dokumen repo.
- Klaim "tidak ada" (trust gate, doom loop, GitHub Action, filter alamat privat di `webfetch`) berdasar pencarian teks, bukan bukti formal.
- Situs opencode.ai tidak dibuka; dokumen dibaca dari repo dan bisa berbeda dari versi terbit.
