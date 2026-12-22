# GripHub Code (ghc): produk pembanding lain, bedah pi, dan praktik desain TUI

Tanggal riset: 2026-12-22 (UTC). Cakupan: semua agen terminal selain OpenCode, Codex CLI, dan Gemini CLI (ditangani laporan lain), ditambah panduan desain TUI dan matriks fitur.

## 0. Cara membaca laporan ini

| Tanda | Arti |
|---|---|
| **[K]** | Dibaca langsung dari kode atau dokumen yang ada di disk (pi 1.10.0, atau repo yang di-*shallow clone*) |
| **[D]** | Dibaca langsung dari dokumen resmi di web pada 2026-12-22 |
| **[R]** | Hanya dari ringkasan mesin pencari atau media; halaman aslinya tidak saya buka |
| **[H]** | Komentar pengguna di Hacker News (anekdot, bukan statistik) |
| **[S]** | Simpulan saya dari bukti di atas; belum diuji dengan menjalankan program |
| **[?]** | Tidak bisa diverifikasi |

Tidak ada produk yang dipasang, dibangun, atau dijalankan. Karena itu semua klaim soal *rasa* (kecepatan, kedip) berasal dari dokumen atau pengguna, bukan pengukuran saya.

Snapshot repo yang dibaca:

| Repo | Commit | Tanggal commit | Lisensi (file LICENSE) |
|---|---|---|---|
| `@earendil-works/pi-coding-agent` (paket npm di disk) | 1.10.0 | 2026-12-11 | MIT |
| [Aider-AI/aider](https://github.com/Aider-AI/aider) | 5dc9490 | **2026-05-22** | Apache-2.0 |
| [charmbracelet/crush](https://github.com/charmbracelet/crush) | 2a52915 | 2026-12-22 | **FSL-1.1-MIT** (bukan OSS penuh) |
| [block/goose](https://github.com/block/goose) | 5e5728c, v1.64.0 | 2026-12-22 | Apache-2.0 |
| [cline/cline](https://github.com/cline/cline) | 9989d14, CLI 3.0.77 | 2026-12-16 | Apache-2.0 |
| [QwenLM/qwen-code](https://github.com/QwenLM/qwen-code) | 0532bfef, v0.31.0 | 2026-12-23 | Apache-2.0 |
| [Kilo-Org/kilocode](https://github.com/Kilo-Org/kilocode) | ad34562, v7.10.0 | 2026-12-22 | MIT |
| [github/copilot-cli](https://github.com/github/copilot-cli) | 49a60cb, v1.0.129 | 2026-12-18 | Proprietari (repo berisi README, changelog, installer) |
| [can1357/oh-my-pi](https://github.com/can1357/oh-my-pi) | 40bf7d5, v19.8.9 | 2026-12-22 | MIT |
| [MoonshotAI/kimi-code](https://github.com/MoonshotAI/kimi-code) | cdcac54 | 2026-12-23 | MIT |
| [xai-org/grok-build](https://github.com/xai-org/grok-build) | 2bdd1d6 | 2026-09-29 | Apache-2.0 |
| [mistralai/mistral-vibe](https://github.com/mistralai/mistral-vibe) | c3b1461 | 2026-12-18 | Apache-2.0 |

Jumlah bintang GitHub tidak dicantumkan: API GitHub tidak bisa diakses saat riset.

## 1. Temuan utama

1. **pi bisa di-*rebrand* secara resmi, tetapi hanya sebagian.** `piConfig.name` dan `piConfig.configDir` mengganti nama, folder, judul terminal, dan nama env. Logo, prompt sistem, `/bug`, `/share`, dan pemeriksaan versi tetap mengarah ke pi sampai diganti satu per satu (bagian 2.12). [K]
2. **Perintah bawaan pi tidak bisa dihapus lewat API ekstensi.** Editor memeriksa `/share`, `/bug`, `/login`, dan kawan-kawan *sebelum* event `input` sampai ke ekstensi. Butuh akal-akalan di editor, atau *fork*. [K]
3. **pi sengaja tidak punya** persetujuan per alat, *undo* file, mode rencana, sub-agen, atau todo. Semua ini wajib dibuat ghc, dan contohnya sudah tersedia di `examples/extensions/`. [K]
4. **Dua produk besar sudah membuktikan jalur "berbasis pi":** Oh My Pi (*fork* penuh pi, MIT) dan Kimi Code (membawa salinan `pi-tui` sendiri di monorepo). Keduanya memilih *fork* atau *vendoring*, bukan pembungkus tipis. [K]
5. **Cursor CLI tidak lagi berdiri sendiri.** URL dokumen Cursor CLI kini dialihkan ke dokumen Grok Build. [D]
6. **Cline sedang ditutup sebagai penyedia kredit:** pendaftaran akun baru dan pembelian kredit berhenti 2026-12-16, kredit habis masa pakainya 2027-01-15. Kliennya tetap hidup. [K]
7. **Kejutan biaya adalah keluhan terbesar 2026.** Copilot dihujani protes setelah pindah ke penagihan per pemakaian; Claude Code dikeluhkan karena angka dolar tampak seperti tagihan. Untuk gateway berkredit prabayar, tampilan saldo yang jujur adalah pembeda utama. [R]
8. **Pola uang terbaik yang sudah ada:** saldo di *sidebar* Crush, batas lunak `/limits` di Copilot CLI, dan peringatan `/cost-alert` di Kilo. Belum ada satu produk yang menggabungkan ketiganya. [K][D][S]
9. **Default industri bergeser ke layar penuh dan mode persetujuan "auto" berbasis pengklasifikasi.** Claude Code, Qwen Code, dan Grok Build kini memulai di mode auto. pi memakai *fullscreen* sebagai default. [K][D]
10. **pi tidak punya mode pembaca layar, tidak menangani `NO_COLOR`, dan tidak punya terjemahan antarmuka.** Tiga celah ini relevan untuk pengguna Indonesia, ponsel, dan aksesibilitas. [K]

---

# BAGIAN A: PRODUK

## 2. pi (kandidat kuat sebagai basis)

Sumber utama: `node_modules/@earendil-works/pi-coding-agent/{docs,examples,dist,CHANGELOG.md}` versi 1.10.0. Situs: [pi.dev](https://pi.dev), repo [earendil-works/pi](https://github.com/earendil-works/pi).

### 2.1 Ringkasan

| Aspek | Isi |
|---|---|
| Apa | "Minimal, extensible agent harness". CLI/TUI + SDK + RPC |
| Pembuat | Mario Zechner, kini di bawah Earendil; layanan pendamping bernama Radius |
| Lisensi, bahasa | MIT, TypeScript. Butuh Node ≥ 22.19 (atau biner Bun) |
| Rilis | 1.0.0 pada 2026-10-01; 1.10.0 pada 2026-12-11. Sepuluh rilis minor dalam ±10 minggu, jadi versi perlu dikunci |
| Paket | `pi-ai` (penyedia), `pi-agent-core` (loop), `pi-tui` (UI), `pi-coding-agent` (CLI), `pi-mcp`, `pi-codemode`, `pi-schema` |
| Alat default | `read`, `bash`, `edit`, `write`. Tersedia tetapi mati: `grep`, `find`, `ls`, `powershell`, `codemode`, `tool_search` |
| Filosofi | "Skips features like sub-agents and plan mode" (README). Rancangan awal dijelaskan di [blog penulisnya](https://www.mariozechner.at/posts/2025-11-30-pi-coding-agent/) |
| Kontribusi | Isu dan PR dari kontributor baru **ditutup otomatis**, lalu ditinjau harian. Jangan mengandalkan perbaikan hulu yang cepat |

### 2.2 Perintah garis miring bawaan (lengkap) [K]

| Kelompok | Perintah |
|---|---|
| Model & setelan | `/settings`, `/model [provider/model]`, `/thinking [level]`, `/scoped-models`, `/login [provider]`, `/logout`, `/llama` |
| Sesi & konteks | `/new`, `/resume`, `/name [nama]`, `/session`, `/tree`, `/fork`, `/clone`, `/compact [instruksi]`, `/import <path>` |
| Ekspor | `/copy`, `/export [path]` (HTML/JSONL), `/share` (Radius atau GitHub gist), `/bug [deskripsi]` |
| Runtime | `/trust`, `/mcp`, `/reload`, `/hotkeys`, `/changelog`, `/quit` |
| Tidak tercantum di menu | `/debug` (tulis log layar + pesan), dua *easter egg* `/arminsayshi` dan `/dementedelves` |
| Dari sumber daya | `/<nama-template>`, `/skill:<nama>`, perintah ekstensi |
| Awalan lain | `!cmd` (jalankan dan masukkan ke konteks), `!!cmd` (jalankan tanpa konteks), `@file` |

### 2.3 Subperintah dan flag CLI (lengkap) [K]

| Subperintah | Fungsi |
|---|---|
| `pi install / remove / uninstall / list / config` | Kelola paket ekstensi; `-l` untuk lingkup proyek |
| `pi update [target]` | `--extensions`, `--models`, `--all`, `--force`, `--self` |
| `pi auth login / logout / check / print-api-key / print-bearer-token` | Kredensial tanpa membuka sesi |
| `pi mcp add / remove / list / login / logout` | Server MCP stdio dan HTTP, OAuth |

| Kelompok flag | Flag |
|---|---|
| Mode | `-p/--print`, `--mode text\|json\|rpc`, `--export <in> [out]`, `--tui-mode fullscreen\|regular` |
| Model | `--provider`, `--model pola[:thinking]`, `--api-key`, `--thinking`, `--models`, `--list-models [cari]` |
| Sesi | `-c/--continue`, `-r/--resume`, `--session`, `--session-id`, `--fork`, `--session-dir`, `--agent-dir`, `--no-session`, `-n/--name` |
| Alat | `-t/--tools`, `-xt/--exclude-tools`, `-nbt/--no-builtin-tools`, `-nt/--no-tools`, `--no-mcp` |
| Sumber daya | `-e/--extension`, `-ne`, `--skill`, `-ns`, `--prompt-template`, `-np`, `--theme`, `--use-theme`, `--no-themes`, `-nc/--no-context-files` |
| Prompt & proses | `--system-prompt`, `--append-system-prompt`, `--verbose`, `-a/--approve`, `-na/--no-approve`, `--offline`, `-h`, `-v` |

Catatan: `--approve` di pi berarti **percaya proyek**, bukan menyetujui alat. Nama ini mudah disalahpahami pengguna yang datang dari produk lain. [S]

### 2.4 Tombol default penting [K]

| Aksi | Default | Catatan |
|---|---|---|
| Kirim / baris baru | `Enter` / `Shift+Enter`, `Ctrl+J` | `Ctrl+J` aman di semua terminal |
| Batalkan | `Esc` | `Esc` dua kali dengan editor kosong membuka `/tree` (bisa jadi `fork` atau `none`) |
| Bersihkan / keluar | `Ctrl+C` (kedua kali keluar), `Ctrl+D` | |
| Suspend | `Ctrl+Z` | Tidak ada di Windows |
| Antre setelah selesai | `Alt+Enter` (`Ctrl+Q` di Windows/WSL) | `Enter` saat bekerja = mengarahkan (*steer*) |
| Tarik antrean | `Alt+Up` | |
| Pilih / putar model | `Ctrl+L` / `Ctrl+P`, `Shift+Ctrl+P` | |
| Tingkat berpikir | `Shift+Tab` putar, `Ctrl+T` tampil/sembunyi | Banyak produk lain memakai `Shift+Tab` untuk mode izin |
| Bentangkan alat | `Ctrl+O` | |
| Editor luar / salin / tempel gambar | `Ctrl+G` / `Ctrl+X` / `Ctrl+V` | |
| Gulir transkrip | `PgUp`, `PgDn`, `Ctrl+Home`, `Ctrl+End` | Hanya *fullscreen* |
| Lompat antar prompt, cari | `Ctrl+↑/↓`, `Ctrl+Shift+F` | |
| Edit baris | Gaya Emacs: `Ctrl+A/E/B/F/K/U/W/Y`, `Alt+B/F/D/Y`, undo `Ctrl+-` | |

Semua aksi punya ID (`app.*`, `tui.*`) dan bisa diubah di `<agent-dir>/keybindings.json`. Daftar kosong mematikan tombol. Format mendukung `super` bila terminal melaporkannya.

**Batas untuk ekstensi:** 18 aksi berstatus *reserved* sehingga `registerShortcut()` pada tombol itu ditolak: interrupt, clear, exit, suspend, thinking.cycle, model cycle maju/mundur, model.select, tools.expand, thinking.toggle, editor.external, message.copy, message.followUp, input.submit, select.confirm, select.cancel, input.copy, deleteToLineEnd. Untuk memakai `Shift+Tab` sebagai mode izin, ghc harus lebih dulu memindahkan `app.thinking.cycle` di `keybindings.json` bawaannya. (`dist/core/extensions/runner.js`) [K][S]

### 2.5 Setelan [K]

| Kelompok | Kunci |
|---|---|
| Model | `defaultProvider`, `defaultModel`, `defaultThinkingLevel`, `modelThinkingLevels`, `thinkingBudgets`, `enabledModels`, `hideThinkingBlock`, `cacheWarming` (`off\|streaming\|idle`, default `idle`) |
| Pemberitahuan biaya | `notices.cacheMisses`, `notices.cacheWarming`, `notices.compactionCosts`, `notices.reasoningDrops` (semua default `false`) |
| Interaksi | `steeringMode`, `followUpMode`, `externalEditor`, `doubleEscapeAction`, `treeFilterMode`, `defaultProjectTrust` |
| Alat | `defaultTools` (mendukung `+nama`/`-nama`), `codemode.mode`, `codemode.inlineBudget` |
| Sesi | `sessionDir`, `sessionShareDestination`, `compaction.{enabled,reserveTokens=16384,keepRecentTokens=20000,modelOverrides}`, `branchSummary.*` |
| Tampilan | `theme=system`, `quietStartup`, `tuiMode=fullscreen`, `fullscreenExitOutput`, `fullscreenScrollbar`, `fullscreenCopyOnSelect`, `fullscreenWheelScrollLines`, `editorPaddingX`, `outputPad`, `autocompleteMaxVisible`, `showHardwareCursor`, `terminal.*`, `images.*`, `markdown.*` |
| Jaringan | `transport`, `httpProxy`, `httpIdleTimeoutMs=300000`, `retry.{enabled,maxRetries=3,baseDelayMs=2000,maxAgentDelayMs}`, `retry.provider.*` |
| Shell & paket | `shellPath`, `shellCommandPrefix`, `npmCommand`, `selfUpdateCommand`, `packages`, `extensions`, `skills`, `prompts`, `themes`, `enableSkillCommands` |
| Lain | `collapseChangelog`, `enableAnalytics=false`, `warnings.anthropicExtraUsage` |

Perhatian untuk gateway berbayar: `cacheWarming` **default-nya `idle`**. pi mengirim permintaan penyegar cache sampai 30 menit di antara prompt bila model mendeklarasikan `promptCache` dan pi menaksir penghematan minimal $0,05. Itu memakan kredit saat pengguna diam. ghc sebaiknya memulai dengan `off` atau `streaming`, dan menyalakan `notices.*`. [K][S]

### 2.6 Event ekstensi (lengkap) [K]

| Kelompok | Event | Bisa mengubah/menahan? |
|---|---|---|
| Awal | `project_trust` | Ya, memutuskan kepercayaan |
| Sumber daya | `resources_discover`, `mcp_servers_change` | Menambah path skill/prompt/tema |
| Sesi | `session_start`, `session_info_changed`, `session_before_switch`, `session_before_fork`, `session_before_compact`, `session_compact`, `session_compact_failed`, `session_before_tree`, `session_tree`, `session_shutdown` | Yang `before_*` bisa batal/ubah |
| Agen | `before_agent_start`, `agent_start`, `agent_end`, `agent_before_settle`, `agent_settled`, `turn_start`, `turn_end` | `before_agent_start`: prompt sistem & pesan; `turn_end`/`agent_before_settle`: tambah entri, minta lanjut |
| Pesan | `message_start`, `message_update`, `message_end` | `message_end` bisa mengganti pesan |
| UI | `ui_prompt_start`, `ui_prompt_end` | Notifikasi |
| Konteks & penyedia | `context`, `context_with_system`, `before_provider_headers`, `before_provider_request`, `after_provider_response`, `provider_stream_event`, `cache_warming_decision` | Header, isi permintaan, pesan bisa diubah; dua event respons hanya notifikasi |
| Model | `model_select`, `thinking_level_select` | Notifikasi |
| Alat | `tool_execution_start/update/end`, `tool_call`, `tool_result` | `tool_call` bisa **blokir** atau mengubah input; `tool_result` mengubah hasil |
| Pengguna | `user_bash`, `input` | Mencegat |

Sifat penting:

- `tool_call` yang melempar galat **memblokir** alat (gagal-tertutup). Cocok untuk gerbang izin.
- Panggilan MCP dan panggilan dari `codemode` ikut lewat `tool_call`, jadi satu gerbang mencakup semuanya. `pi.getAllTools()` membawa `readOnlyHint`/`destructiveHint` dari server MCP.
- `agent_end` **bukan** tanda selesai; pakai `agent_settled`.
- `after_provider_response` memberi status dan header HTTP untuk tiap respons, termasuk galat. Tidak menyala untuk WebSocket atau galat di tengah SSE.
- `message_end` boleh mengembalikan pesan pengganti dengan `role` sama. Artinya biaya riil dari gateway bisa ditulis ke `usage.cost`, sehingga footer, `/session`, dan ekspor ikut benar. Ini jalur paling rapi untuk angka tagihan yang jujur. [S]

### 2.7 API ekstensi dan kait UI [K]

| Area | API |
|---|---|
| Daftar | `registerTool`, `registerCommand`, `registerShortcut`, `registerFlag`, `registerProvider`, `registerVirtualModel`, `registerMcpServer`, `registerPendingNamespace` |
| Perender | `registerMessageRenderer`, `registerEntryRenderer`, `registerToolRenderer`, `registerMarkdownTransformer` |
| Aksi | `sendMessage`, `sendUserMessage`, `appendEntry`, `appendUsage`, `setSessionName`, `setLabel`, `exec`, `setActiveTools`, `setModel`, `setThinkingLevel`, `getSettings`, `events` |
| Konteks | `ctx.ui`, `ctx.mode`, `ctx.hasUI`, `ctx.cwd`, `ctx.sessionManager`, `ctx.modelRegistry`, `ctx.getContextUsage()`, `ctx.compact()`, `ctx.abort()`, `ctx.shutdown()` |
| Konteks perintah | `newSession`, `fork`, `navigateTree`, `switchSession`, `reload`, `waitForIdle` |
| Dialog | `select`, `confirm`, `input`, `editor`, `notify` (dialog mendukung `timeout` dan `signal`) |
| Bidang tetap | `setHeader`, `setFooter`, `setStatus`, `setWidget` (atas/bawah editor; versi larik string maksimal 10 baris), `setTitle` |
| Indikator | `setWorkingMessage`, `setWorkingVisible`, `setWorkingIndicator`, `setHiddenThinkingLabel` |
| Editor | `setEditorComponent`, `setEditorText`, `getEditorText`, `pasteToEditor`, `addAutocompleteProvider`, `onTerminalInput` |
| Layar sendiri | `custom()` dengan opsi `overlay` (**ditandai eksperimental**), posisi jangkar, ukuran persen |
| Tema | `setTheme`, `getAllThemes`, `theme.fg/bg/style`, `theme.colors`, `theme.appearance` |

Contoh siap tiru di `examples/extensions/`:

| Kebutuhan ghc | Contoh |
|---|---|
| Gerbang izin | `permission-gate.ts`, `protected-paths.ts`, `confirm-destructive.ts` |
| Mode rencana | `plan-mode/` (daftar bash baca-saja, ekstraksi langkah, widget progres) |
| Sub-agen | `subagent/` (proses `pi` terpisah, maks 8 tugas, 4 bersamaan, biaya per sub-agen) |
| Undo | `git-checkpoint.ts` (git stash tiap giliran) |
| Todo, tanya pengguna | `todo.ts`, `question.ts`, `questionnaire.ts` |
| Footer, header, status | `custom-footer.ts`, `custom-header.ts`, `status-line.ts`, `border-status-editor.ts` |
| Router model | `jev-router.ts` |
| Preset, notifikasi, serah terima | `preset.ts`, `notify.ts`, `handoff.ts` |
| Hasil terstruktur untuk CI | `structured-output.ts` |

### 2.8 Format sesi [K]

- JSONL di `~/.pi/agent/sessions/--<path>--/<timestamp>_<id>.jsonl`, versi 3, versi lama dimigrasi otomatis.
- Baris pertama `session` (id, cwd, `parentSession`). Entri lain membentuk **pohon** lewat `id`/`parentId`.
- Jenis entri: `message`, `model_change`, `thinking_level_change`, `usage`, `compaction`, `context_edit`, `branch_summary`, `custom`, `custom_message`, `label`, `session_info`.
- `custom` tidak masuk konteks LLM (cocok untuk menyimpan ID permintaan gateway dan kredit). `custom_message` masuk konteks.
- `usage` dihitung ke total sesi walau bukan jawaban, misalnya `kind: "cache_warm"`.
- Kompaksi tidak menghapus riwayat; ia menambah ringkasan dan `firstKeptEntryId`.
- `/tree` memindahkan posisi di file yang sama; `/fork` dan `/clone` membuat file baru. **Tidak satu pun mengembalikan isi file proyek.**

### 2.9 Tema [K]

- Bawaan: `system` (default), `dark`, `light`. `system` menanyai warna latar, teks, dan 16 warna ANSI terminal, lalu menyetel terang-gelap agar teks minimal kontras 4,5:1.
- Menunggu jawaban terminal paling lama 100 ms; jika terlambat memakai indeks ANSI lalu memperbaiki diri.
- Format JSON ketat: `name`, `appearance`, `vars`, `colors`, `export`. Warna boleh hex, OKLCH, OKHSL, indeks 256, atau `""`.
- Pasangan terang/gelap otomatis: `"theme": "light/dark"`.
- *Hot reload* hanya untuk `<agent-dir>/themes/<nama>.json`.
- Mode warna yang dikenal: truecolor dan 256. Tidak ada mode 16 warna eksplisit selain jalur cadangan tema `system`.
- **`NO_COLOR` tidak ditemukan** di `pi-tui/dist` maupun `pi-coding-agent/dist/{core,modes,utils}`.

### 2.10 Paket, RPC, SDK [K]

| Jalur | Kapan dipakai | Batas |
|---|---|---|
| Paket pi (npm/git/lokal) | Menyebar ekstensi, skill, prompt, tema. Manifest `pi` di `package.json` | Pustaka pi harus di `peerDependencies`; ekstensi berjalan di dalam proses dengan izin penuh |
| `main(args, { extensionFactories })` | Pembungkus tipis: seluruh CLI pi plus ekstensi yang ditanam | `MainOptions` **hanya** punya `extensionFactories` |
| `InteractiveMode` + `createAgentSessionRuntime` | Kendali penuh atas `ModelRuntime`, `SettingsManager`, `ResourceLoader` tetapi tetap memakai TUI pi | Harus menyalin logika `main.js` (kepercayaan, resume, diagnostik) |
| `createAgentSession` | Aplikasi sendiri tanpa TUI pi | MCP, codemode, tool_search harus ditambahkan sendiri |
| `--mode rpc` | UI dalam bahasa lain, IDE, jembatan ponsel | `custom()`, footer, header, tema, editor tidak berlaku |
| `--mode json`, `-p` | CI | Mode JSON **tetap keluar 0** walau jawaban gagal; harus periksa event |

Perintah RPC: `prompt`, `steer`, `follow_up`, `abort`, `clear_queue`, `new_session`, `get_state`, `get_messages`, `set_model`, `cycle_model`, `get_available_models`, `set_thinking_level`, `cycle_thinking_level`, `get_available_thinking_levels`, `set_steering_mode`, `set_follow_up_mode`, `compact`, `set_auto_compaction`, `set_auto_retry`, `abort_retry`, `bash`, `abort_bash`, `get_session_stats`, `export_html`, `switch_session`, `fork`, `clone`, `get_fork_messages`, `get_entries`, `get_tree`, `get_last_assistant_text`, `set_session_name`, `get_commands`.

Pembingkaian JSONL hanya memisah pada LF; `readline` Node salah karena ikut memisah pada U+2028/2029.

### 2.11 Penyedia khusus dan model virtual [K]

- `pi.registerProvider()` menerima `openai-completions`, `openai-responses`, dan `anthropic-messages`. Ketiganya cocok dengan tiga endpoint GripHub Router; `api` dan `baseUrl` boleh berbeda **per model**.
- `refreshModels` memungkinkan katalog hidup dari `/v1/models`. Model mendukung `cost` per juta token (termasuk harga bertingkat), `contextWindow`, `thinkingLevelMap`, `promptCache`, `label`, `rank`.
- Login: kunci API lewat `/login`, atau alur OAuth/kode perangkat buatan sendiri (`oauth.login`).
- **Model virtual**: satu entri di `/model` yang memilih model fisik per permintaan. `route(request, ctx)` menerima alasan `user | continuation | retry | direct`, model sebelumnya, model yang gagal, dan `state` yang mengikuti cabang sesi.
  - Footer menampilkan `auto • high → gpt-… • medium`; `/session` merinci biaya per model fisik.
  - Batas: tidak boleh merutekan ke model virtual lain; ganti model di tengah giliran membuang cache prompt; galat di `route()` mengakhiri permintaan.
  - Bila router ada di **server** gateway, model virtual tidak diperlukan. Cukup baca model yang melayani dari respons lalu tampilkan. [S]
- Kesalahan saldo: daftar "jangan diulang" pi mencocokkan teks seperti `insufficient_quota`, `quota exceeded`, `billing`, `out of budget`, `available balance`. HTTP 402 tidak ada di daftar yang boleh diulang. Agar pasti, badan galat gateway sebaiknya memuat `insufficient_quota`. (`pi-ai/dist/utils/retry.js`)

### 2.12 Apa yang bisa dan tidak bisa di-*rebrand* atau dimatikan

Dasar: `docs/cli-integration.md` bagian "Fork and rebrand Pi" dan `dist/config.js`. Baris bertanda [S] belum dijalankan.

| Bagian | Tanpa fork? | Cara |
|---|---|---|
| Nama di `--help`, pesan crash, "Quit …", judul terminal | Ya | `piConfig.name`. Tanpa nama ini judulnya `π` |
| Folder `~/.pi` dan `.pi` proyek | Ya | `piConfig.configDir`, atau hanya global lewat `--agent-dir` |
| Env `PI_CODING_AGENT_DIR`, `…_SESSION_DIR` | Berubah otomatis | Menjadi `GHC_CODING_AGENT_DIR` dan seterusnya |
| Env lain (`PI_OFFLINE`, `PI_SKIP_VERSION_CHECK`, `PI_TRUE_COLOR`, …) | **Tidak** | Nama `PI_*` tertulis tetap |
| Letak `piConfig` | Lihat catatan 1 | Dibaca dari `package.json` di direktori paket pi |
| Logo dan header awal | Ya | `ctx.ui.setHeader()`, atau `quietStartup: true` |
| Footer | Ya | `ctx.ui.setFooter()` mengganti seluruhnya |
| Tema | Ya | Tanam tema + setelan `theme` |
| Prompt sistem ("running inside pi…") dan bagian `docs` | Ya | `SYSTEM.md`, `--system-prompt`, atau `before_agent_start` |
| `User-Agent: pi/<versi>` ke gateway | Ya | `before_provider_headers` |
| `AI_AGENT=pi` untuk proses anak | Ya | Hanya diset oleh `dist/cli.js`; titik masuk sendiri yang memanggil `main()` bisa memberi nilai lain [S] |
| `PI_SESSION_ID`, `PI_MODEL`, … di shell alat | Bisa dimatikan | `exposeSessionEnvironment: false` pada alat bash buatan sendiri |
| Pemeriksaan versi ke pi.dev | Ya | `PI_SKIP_VERSION_CHECK=1` |
| Segarkan katalog model dari pi.dev | Hanya lewat `PI_OFFLINE=1` | Lihat catatan 2 |
| `pi update` | Ya | `selfUpdateCommand` atau `PI_SELF_UPDATE_COMMAND`; versi pembandingnya tetap dari pi.dev |
| `/share` | Sebagian | `sessionShareDestination: gist`, `PI_SHARE_VIEWER_URL`. Perintahnya tetap ada |
| `/bug` (kirim laporan ke Earendil) | **Tidak** lewat setelan | Lihat catatan 3 |
| `/login` menampilkan puluhan penyedia lain dan tombol Radius | **Tidak** | `ModelRuntime.create()` selalu memuat semua penyedia bawaan |
| `/changelog` menaut ke pi.dev | **Tidak** | Tulisan tetap |
| MCP OAuth memakai identitas klien di pi.dev | Bisa per server | `--oauth-client-id` atau pendaftaran dinamis |
| MCP, codemode, tool_search, llama.cpp bawaan | Ya | `"extensions": ["-builtin:mcp", "-builtin:llama.cpp", …]` |
| Teks antarmuka (menu, dialog, petunjuk) ke bahasa Indonesia | **Tidak** | Tidak ada lapisan i18n; hanya teks milik ghc yang bisa diterjemahkan |
| Login Google AI Ultra | Wajib dibuang/diganti bila fork | Klien OAuth itu disetujui Google hanya untuk pi (README) |

**Catatan 1: *rebrand* tanpa fork kode.** pi membaca `package.json` dari `PI_PACKAGE_DIR` bila env itu diset. Direktori kecil berisi `package.json` milik ghc (dengan `piConfig`) serta tautan ke `dist`, `docs`, `examples`, `README.md`, `CHANGELOG.md` milik pi seharusnya cukup. Env harus diset **sebelum** modul pi dimuat. Risiko: (a) env ini didokumentasikan untuk Nix/Guix, bukan rebrand; (b) `VERSION` ikut berubah, padahal pi.dev memakainya untuk memilih katalog dan pemeriksaan versi. [S]

**Catatan 2: jangan pakai `PI_OFFLINE=1` begitu saja.** Env itu juga mematikan unduhan `fd`/`rg`, pemasangan paket, dan akses jaringan saat `refreshModels`, termasuk untuk penyedia ghc sendiri. [K]

**Catatan 3: menonaktifkan perintah bawaan.** Tiga lapis yang tersedia, dari ringan ke berat:

1. Sembunyikan dari pelengkapan otomatis: bungkus penyedia lewat `addAutocompleteProvider()` dan saring butirnya. Perintah tetap jalan bila diketik penuh.
2. Cegat `Enter` lewat `onTerminalInput()` atau editor turunan `CustomEditor`, lalu belokkan `/bug` dan `/share` ke versi ghc. [S]
3. *Fork* dan ubah `dist/core/slash-commands.js` + `interactive-mode.js`.

Mendaftarkan perintah ekstensi bernama sama tidak membantu: pi memperingatkan konflik dan tetap menjalankan bawaannya.

**Catatan 4: kunci API bocor ke penyedia lain.** Bila pengguna punya `OPENAI_API_KEY` di shell, `/model` ikut menampilkan model OpenAI langsung, di luar gateway dan di luar saldo. `enabledModels: ["griphub/*"]` membatasi pilihan awal dan putaran `Ctrl+P`; pemilih `/model` terbuka di daftar terbatas itu, tetapi pengguna tetap bisa beralih ke lingkup "all". [K]

### 2.13 Batas pi yang harus ditutup ghc

| Celah | Bukti | Dampak |
|---|---|---|
| Tidak bertanya sebelum menjalankan alat | `docs/security.md` | Tidak layak untuk pemula tanpa gerbang izin |
| Tidak ada sandbox | `docs/security.md`, `containerization.md` | Hanya panduan Docker, OpenShell, Gondolin |
| Tidak ada undo file | `docs/sessions.md` | `/tree` hanya percakapan |
| Tidak ada plan, sub-agen, todo, tanya-pengguna | README | Tersedia sebagai contoh, bukan fitur |
| Tidak ada memori otomatis | tidak ada di dokumen | Hanya `AGENTS.md`/`CLAUDE.md` |
| Tidak ada kelanjutan dari ponsel | tidak ada di dokumen | RPC bisa menjadi fondasi |
| Tidak ada pencarian web bawaan | daftar alat | Lewat MCP atau alat sendiri |
| Footer dua baris, terpotong dari kanan bila sempit | `components/footer.js` | Nama model hilang lebih dulu di layar sempit |
| Biaya = token × harga katalog dalam USD | `models-configuration.md` | Bukan tagihan riil gateway |
| Tanpa pembaca layar, `NO_COLOR`, i18n | pencarian kode | Lihat bagian 14 |

### 2.14 Suara pengguna pi

- Dipuji karena kecil, bisa dibentuk, dan tahu dokumennya sendiri sehingga bisa menulis ekstensi sendiri: [H](https://news.ycombinator.com/item?id=49931158), [H](https://news.ycombinator.com/item?id=49937796).
- Dikeluhkan karena mutu ekstensi tidak merata: "most feel more like personal vibe-coding projects than seriously maintained tools" [H](https://news.ycombinator.com/item?id=49932676). Pindah dari Claude Code terasa menakutkan karena bingung memilih ekstensi [H](https://news.ycombinator.com/item?id=49932743).
- Keamanan: "What does everyone do about security with this tool?" [H](https://news.ycombinator.com/item?id=49930434).
- Ukuran pasang: satu pengguna melaporkan ±500 MB di kontainer Debian kosong [H](https://news.ycombinator.com/item?id=49928010). Paket `pi-coding-agent` di disk ini 38 MB, di luar dependensi bersama.
- Sebagian menolak fitur seperti penghangat cache masuk ke inti [H](https://news.ycombinator.com/item?id=49930660).
- Utas utamanya [Pi 1.0](https://news.ycombinator.com/item?id=49926069), 2026-10-01, ±1.690 poin.

**Pelajaran:** nilai jual ghc di atas pi adalah *kurasi*, yaitu izin, undo, rencana, saldo, dan bahasa yang sudah jadi. Pengguna tidak perlu berbelanja ekstensi. [S]

---

## 3. Claude Code (hanya dokumen publik)

| Aspek | Isi |
|---|---|
| Apa, lisensi | Agen terminal Anthropic; proprietari. Versi terbaru di changelog: 2.1.355 [D](https://code.claude.com/docs/en/changelog) |
| Fitur menonjol | Mode auto dengan pengklasifikasi, `/rewind`, agen latar, tim agen, skill, plugin, *mods*, workflow, Remote Control, goal, sesi cloud |
| Perintah | 100+; inti: `/clear`, `/compact`, `/context`, `/diff`, `/model`, `/effort`, `/permissions`, `/plan`, `/rewind` (alias `/undo`), `/resume`, `/usage` (alias `/cost`), `/btw`, `/goal`, `/tasks`, `/statusline`, `/theme`, `/tui`, `/terminal-setup`, `/doctor`, `/import` [D](https://code.claude.com/docs/en/commands) |
| Persetujuan | Enam mode: `default`, `acceptEdits`, `plan`, `auto`, `dontAsk`, `bypassPermissions`; putar dengan `Shift+Tab`. Sejak 2.1.283 sesi interaktif **mulai di `auto`**. Aturan *deny* berlaku di semua mode; penghapusan jalur kritis tetap bertanya bahkan di *bypass* [D](https://code.claude.com/docs/en/permission-modes) |
| Undo | Checkpoint per prompt (100 terakhir, ±30 hari). `Esc Esc` membuka menu: pulihkan kode + percakapan, percakapan saja, kode saja, atau ringkas dari/sampai titik itu. Hanya melacak edit lewat alat file [D](https://code.claude.com/docs/en/checkpointing) |
| Memori | `CLAUDE.md`/`AGENTS.md` ditulis pengguna; *auto memory* ditulis Claude per repo, dimuat maksimal 200 baris atau 25 KB [D](https://code.claude.com/docs/en/memory) |
| Biaya | `/usage`: taksiran sesi, token per model, statistik cache prompt (rasio kena, jumlah gagal, hangat/dingin, dugaan sebab), rincian pemakaian per skill/MCP, dan tombol `f` untuk menerapkan saran hemat. Dokumen menegaskan angka itu **taksiran, bukan tagihan** [D](https://code.claude.com/docs/en/costs) |
| Status line | Skrip pengguna menerima JSON (model, konteks, biaya, cache, git, PR); *debounce* 300 ms [D](https://code.claude.com/docs/en/statusline) |
| Tanpa kepala | `claude -p`, `--output-format json` memuat `total_cost_usd`; `--max-budget-usd` sebagai pagu [D](https://code.claude.com/docs/en/headless) |
| Ponsel | Remote Control: sesi tetap di mesin sendiri, dikendalikan dari web/iOS/Android. **Tidak tersedia** dengan kunci API atau bila `ANTHROPIC_BASE_URL` mengarah ke gateway [D](https://code.claude.com/docs/en/remote-control) |
| Gateway | Dokumen khusus untuk menyambung ke gateway LLM [D](https://code.claude.com/docs/en/llm-gateway-connect) |
| Keluhan | Bug gulungan layar yang memutar ulang riwayat [H](https://news.ycombinator.com/item?id=46597748); permintaan berulang agar sisa kuota tampil permanen [R](https://claudeissues.com/issue/51669-add-persistent-usage-credit-display-to-claude-code); angka dolar di paket langganan "looks like a bill" [R](https://claudeissues.com/issue/56980-status-total-cost-is-confusing-for-max-plan-users-looks-like-a-bill) |

**Untuk ghc:** tiru bentuk `/rewind` dan statistik cache. Peluang jelas: pengguna Claude Code yang memakai gateway kehilangan Remote Control, dan ghc bisa mengisi celah itu. [S]

## 4. Aider

| Aspek | Isi |
|---|---|
| Apa | Pasangan pemrogram berbasis chat, Python, Apache-2.0. Versi rilis terakhir di `HISTORY.md`: 0.86.1; commit terakhir 2026-05-22, jadi pengembangan tampak **melambat** [K] |
| Menonjol | Integrasi git paling rapi, *repo map* (peta simbol tree-sitter), mode architect/editor dua model, `/voice`, `/watch` komentar `AI!` di kode, salin-tempel ke chat web |
| Perintah | ±43: `/add`, `/drop`, `/read-only`, `/ask`, `/code`, `/architect`, `/diff`, `/undo`, `/commit`, `/tokens`, `/lint`, `/test`, `/run`, `/model`, `/editor-model`, `/weak-model`, `/think-tokens`, `/web`, `/load`, `/save`, … |
| Undo | Setiap edit langsung menjadi commit; `/undo` membatalkan commit aider terakhir. Perubahan kotor milik pengguna di-commit dulu secara terpisah |
| Persetujuan | Berbasis git: edit diterapkan, lalu mudah dibatalkan |
| Model | Tiga peran: utama, editor, lemah (untuk pesan commit) |
| Tanpa kepala | `--message`, skrip Python |
| Tidak ada | Sub-agen, ponsel, TUI layar penuh |

Sumber: [perintah](https://aider.chat/docs/usage/commands.html), [git](https://aider.chat/docs/git.html), [mode](https://aider.chat/docs/usage/modes.html). [K]

**Untuk ghc:** tiga peran model (utama, murah, editor) adalah cara termurah menghemat kredit. Commit otomatis cocok sebagai opsi, bukan default, karena mengotori riwayat. [S]

## 5. Crush (Charm)

| Aspek | Isi |
|---|---|
| Apa | TUI Go (Bubble Tea/Lip Gloss). Lisensi **FSL-1.1-MIT**: sumber terbuka terbatas, menjadi MIT kemudian. Kodenya jangan disalin ke produk pesaing tanpa telaah hukum [K][S] |
| Menonjol | LSP, sesi banyak per proyek, server/klien (`crush server`, API HTTP + SSE), ACP, 13 event hook kompatibel Claude Code, *channels*, tema dengan pratinjau langsung dan editor tema |
| Persetujuan | Bertanya sebelum alat jalan. Bash baca-saja lolos hanya bila seluruh perintah terbukti lembam (tanpa pipa, redireksi, substitusi). `--yolo` tetap memblokir perintah berbahaya; `-yy`/`--sysadmin` membuka semuanya. `permissions safe/block/unblock` untuk aturan |
| Rahasia | **Redaksi otomatis**: kunci API, JWT, sandi di `.env` diganti `[REDACTED:jenis#id]` sebelum sampai ke model, lalu dikembalikan saat menulis file |
| Undo | Tidak ditemukan *rewind* file di dokumen |
| Memori | File konteks lewat `crush init`; opsi `observe-memory` mencatat keputusan tiap giliran (default mati) |
| Biaya & saldo | *Sidebar* menampilkan persen konteks, token, `$0.00`, dan **saldo "Hypercredits"** bila memakai penyedia Hyper milik mereka. Setelah jawaban ada label "◆ 13 Saved" untuk penghematan router |
| Tata letak | Mode ringkas otomatis bila lebar < 120 **atau** tinggi < 30; detail pindah ke satu baris header |
| Terminal | Glyph Nerd Font terdeteksi otomatis dan bisa dimatikan; mouse bisa dimatikan; `transparent` memakai latar terminal |
| Notifikasi | Hanya bila jendela tidak fokus: native, OSC (lewat SSH), atau bel |
| Tanpa kepala | `crush run` |

Sumber: [docs di repo](https://github.com/charmbracelet/crush/tree/main/docs), `internal/ui/common/elements.go`, `internal/ui/model/ui.go`. [K]

Suara pengguna: jalan nyaman di VPS 512 MB [H](https://news.ycombinator.com/item?id=47539597); disukai karena bukan Node [H](https://news.ycombinator.com/item?id=50527127).

**Untuk ghc:** Crush + Hyper adalah kembaran bisnis terdekat (klien + gateway berkredit). Tiru redaksi rahasia, tangga `yolo`, dan letak saldo. [S]

## 6. Goose

| Aspek | Isi |
|---|---|
| Apa | Agen umum dari Block; Rust + desktop; Apache-2.0 [K] |
| Menonjol | *Recipes* (alur kerja YAML berparameter, bisa dijadwalkan), ekstensi MCP, sub-agen, ACP, integrasi shell (`goose term`, `@goose`), panduan resmi distribusi *white label* |
| Perintah sesi | `/mode`, `/model`, `/compact`, `/skills`, `/status`, `/prompts`, `/t` (tema light/dark/ansi), `/r` (keluaran penuh), `/clear`, `/exit` |
| Persetujuan | `auto` (**default**), `approve`, `smart_approve`, `chat` |
| Undo | Tidak ada; ada `--edit` untuk menyunting percakapan sebagai YAML dan `--fork` |
| Biaya | Mati secara default di CLI; nyalakan `GOOSE_CLI_SHOW_COST`. Dokumen menyebutnya taksiran harga publik, dan biaya dari penyedia didahulukan bila ada |
| Pagar | `--max-turns` (default 1000), `--max-tool-repetitions` |
| Tanpa kepala | `goose run -t/-i/--recipe`, `--output-format text\|json\|stream-json` |
| Jarak jauh | Gateway Telegram (eksperimental), `goose serve` (ACP), *roaming agents* |

Sumber: [perintah CLI](https://github.com/block/goose/blob/main/documentation/docs/guides/goose-cli-commands.md), [izin](https://github.com/block/goose/blob/main/documentation/docs/guides/managing-tools/goose-permissions.md), [CUSTOM_DISTROS.md](https://github.com/block/goose/blob/main/CUSTOM_DISTROS.md). [K]

**Untuk ghc:** satu-satunya produk dengan dokumen rebrand yang ramah. Layak menjadi rencana cadangan bila pi ternyata menghambat. [S]

## 7. Cline CLI

| Aspek | Isi |
|---|---|
| Apa | CLI/TUI di atas OpenTUI, inti sama dengan ekstensi VS Code; TypeScript; Apache-2.0 [K] |
| Status bisnis | **Bergabung ke Replit.** 2026-12-16 berhenti jual kredit dan akun baru; 2027-01-15 kredit dan ClinePass berakhir; data akun dihapus paling lambat 2027-02-12 [K](https://github.com/cline/cline/blob/main/docs/joining-replit.mdx) |
| Menonjol | Plan/Act, checkpoint (`/undo`), tim agen, jadwal cron, *hub* latar, konektor Telegram/Slack/Discord/WhatsApp/Google Chat/Linear, papan kanban |
| Persetujuan | `--auto-approve` **default `true`** di CLI; sekali jalan memakai mode *yolo* |
| Undo | Checkpoint di repo git bayangan. Sejak 3.0.x menolak memulihkan bila ada commit baru setelahnya |
| Biaya | Menampilkan biaya yang benar-benar ditagih gateway; model gratis tampil nol; biaya disembunyikan bila tercakup langganan (changelog) |
| Tanpa kepala | `cline "prompt"`, `--json`, `--timeout` |
| Insiden | `cline@2.3.0` di npm disusupi lewat token publikasi yang bocor pada 2026-02-17, selama ±8 jam [R](https://cline.bot/blog/post-mortem-unauthorized-cline-cli-npm) |

**Untuk ghc:** (a) pengguna berkredit Cline sedang mencari rumah baru, sehingga ada momentum sampai pertengahan Januari 2027; (b) publikasikan npm lewat OIDC/provenance, bukan token berumur panjang. [S]

## 8. Qwen Code

| Aspek | Isi |
|---|---|
| Apa | Turunan Gemini CLI yang sudah jauh berkembang; TypeScript; Apache-2.0 [K] |
| Menonjol | `/arena` (beberapa model beradu), `/goal`, `/loop`, `/review` multi-agen, `/autofix-pr`, memori otomatis (`/remember`, `/forget`, `/dream`), skill yang belajar (`/learn`), suara, 10+ kanal chat |
| Persetujuan | plan → ask → auto-edit → **auto (default)** → yolo |
| Undo | `/restore` (file, per panggilan alat) terpisah dari `/rewind` (percakapan) |
| Biaya | `/stats` dengan tab sesi/aktivitas/efisiensi, per model, harian, bulanan, ekspor CSV/JSON. `/context detail` merinci tiap alat dan skill |
| Konsep bagus | "Biaya diam": token masuk untuk satu pertanyaan tanpa alat. Lebih bermakna daripada persen jendela konteks [K](https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/context-cost.md) |
| Peran model | `/model --fast`, `--vision`, `--compaction`, `--image`, `--voice` |
| **Bahasa** | `/language ui <kode>` dan `/language output <bahasa>` **dipisah** |
| Ponsel | `qwen serve --local-control`: QR pairing di Wi-Fi, PWA, HTTPS dengan `mkcert` |
| Aksesibilitas | `ui.accessibility.screenReader`, `NO_COLOR` |

**Untuk ghc:** pemisahan bahasa UI dan bahasa jawaban adalah pola terbaik untuk pengguna Indonesia. [S]

## 9. Amp

| Aspek | Isi |
|---|---|
| Apa | Agen komersial proprietari; CLI, web, desktop, ponsel, mesin awan ("orbs") [D](https://ampcode.com/manual.md) |
| Menonjol | *Threads* yang hidup di server dan bisa dibagikan; satu utas bisa dilanjutkan dari terminal, web, atau ponsel; palet perintah `Ctrl+O`; tiap model punya prompt dan alat sendiri |
| Persetujuan | "By default, Amp does not ask for approval before running tools" [D](https://ampcode.com/docs/markdown/tools) |
| Sub-agen | Alat Task dan Read Thread; model murah dari keluarga yang sama dipakai otomatis |
| Model | Pemilih menampilkan **siapa yang membayar** tiap model; "Staff Pick" bagi yang tak mau memilih [D](https://ampcode.com/docs/markdown/model-selector) |
| Harga | Gratis + beli kredit tanpa markup untuk pengguna non-enterprise; $20/50/100/200 per bulan; kredit berlaku 12 bulan; saldo lewat `amp usage` [D](https://ampcode.com/docs/markdown/pricing) |
| Tombol | `Esc Esc` membatalkan giliran, `Ctrl+S` pemilih model, `Ctrl+J` atau `\`+Enter baris baru [D](https://ampcode.com/docs/markdown/cli/keybindings) |
| Tanpa kepala | `amp -x`, keluaran JSON mengalir, SDK TypeScript dan Python |
| Keluhan | Data pengguna yang saya temukan tipis; sebagian besar ulasan adalah blog SEO [?] |

**Untuk ghc:** tiru "Staff Pick" (satu default yang dikurasi) dan label pembayar di pemilih model. [S]

## 10. Kilo Code CLI

| Aspek | Isi |
|---|---|
| Apa | Turunan OpenCode (hak cipta ganda di LICENSE), MIT; klien resmi Kilo Gateway [K] |
| Menonjol | `/undo` + `/redo`, `/timeline`, `/review`, `/goal`, impor sesi `/resume-claude` dan `/resume-codex`, `/caffeinate`, `/privacy`, semantic search |
| Routing | `kilo-auto/frontier`, `/efficient`, `/free`; mode "best accuracy per dollar"; router kustom berisi 1–20 model [K](https://github.com/Kilo-Org/kilocode/blob/main/packages/kilo-docs/pages/code-with-ai/agents/auto-model.md) |
| Uang | Akurasi mikrodolar; saldo dicek sebelum permintaan; 402 berisi `buyCreditsUrl` dan saran model gratis; `/cost-alert <jumlah>`; peringatan lonjakan per jam; ambang 24 jam/7 hari/30 hari [K](https://github.com/Kilo-Org/kilocode/blob/main/packages/kilo-docs/pages/gateway/usage-and-billing.md) |
| Anti-boros | Izin `doom_loop`: berhenti dan bertanya bila agen mengulang aksi gagal |
| Memori | Mati secara default, per proyek, tiga file Markdown + ringkasan sesi |
| Ponsel | Aplikasi iOS/Android menyambung ke `kilo remote` di mesin pengguna: kirim pesan, lihat diff, jawab sesi |

**Untuk ghc:** ini pesaing langsung (gateway + CLI + kredit). Badan galat 402 mereka adalah contoh yang layak ditiru persis bentuknya. [S]

## 11. GitHub Copilot CLI

| Aspek | Isi |
|---|---|
| Apa | Proprietari; hanya boleh disebar ulang tanpa modifikasi dan sebagai bagian produk lain [K] |
| Menonjol | `/fleet` (sub-agen paralel), autopilot, Copilot Fusion (router model), `/chronicle` (riwayat, tips hemat), `/worktree`, sandbox lokal/awan, jadwal `/every` dan `/after`, ACP |
| Persetujuan | Manual; "assisted" (model menilai); `--allow-all`. Menolak bisa disertai **umpan balik singkat** ke agen. Menyetujui satu aturan menutup prompt lain yang tercakup |
| Undo | `/undo` = `/rewind`: percakapan saja, atau percakapan + file; tidak butuh git; melewati file yang isinya sudah diubah pengguna |
| Batas kredit | `/limits set max-ai-credits N`, minimal 30. Di 90% batas, panggilan berikutnya menjadi jawaban akhir tanpa alat, dan pengguna ditanya dulu. Batasnya **lunak** [D](https://docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/set-session-limit) |
| Aksesibilitas | `--screen-reader`, tema `high-contrast` dan `colorblind`, `NO_COLOR` |
| Ponsel | `/remote on` |
| Keluhan | Peralihan ke AI Credits 2026-06-01 memicu protes: satu pengguna Pro+ memakai ±8% jatah dalam dua jam [R](https://www.theregister.com/ai-and-ml/2026/06/02/github-copilot-users-threaten-exit-as-metered-billing-kicks-in/5249826); keluhan masih berlanjut Agustus [R](https://visualstudiomagazine.com/articles/2026/08/07/copilot-credit-complaints-keep-coming-too-expensive-to-use.aspx) |
| Pujian | Mudah ganti model di tengah sesi, "switching cost between model providers is zero" [H](https://news.ycombinator.com/item?id=50971414) |

[Changelog Copilot CLI](https://github.com/github/copilot-cli/blob/main/changelog.md) memuat lebih dari 120 butir tentang layar sempit, pembaca layar, `NO_COLOR`, dan kedip. Itu daftar uji regresi gratis untuk ghc.

## 12. Cursor CLI, kini Grok Build

- URL dokumen Cursor CLI (`cursor.com/docs/cli/...`) dialihkan ke [docs.grok.com/build](https://docs.grok.com/build/overview). [D]
- Media melaporkan SpaceX membeli Cursor dan menamai ulang produknya menjadi Grok Build sekitar 30 November–1 Desember 2026; TUI Grok Build menjadi pendamping aplikasi desktopnya [R](https://thenewstack.io/spacex-cursor-grok-build/). Nasib biner `cursor-agent` lama tidak dinyatakan jelas. [?]
- Klien TUI-nya Rust, Apache-2.0, sumbernya di [xai-org/grok-build](https://github.com/xai-org/grok-build) (disinkron berkala; snapshot terakhir yang saya lihat 2026-09-29). [K]

| Aspek | Isi [D] |
|---|---|
| Mode | Agent → Plan → Ask → Auto → Always-approve lewat `Shift+Tab`; default Auto bila tersedia |
| Izin | Aturan allow/deny berpola; `deny` selalu menang. "Selalu izinkan" tetap bertanya untuk `rm` dan `git push` |
| Undo | `/rewind` atau `Esc Esc`: **hanya percakapan**, file tidak dikembalikan ([dokumen](https://docs.grok.com/build/features/sessions)) |
| Memori | `/remember`, `/memory`, `/dream`; perlu diaktifkan |
| Sub-agen | Ya, plus workflow JavaScript dan dasbor agen |
| Migrasi | `/import-claude`, `/resume-claude`, `/resume-codex` |
| Tampilan | `/density` lima tingkat: Detailed, Diff focus, Balanced, Grouped, Compact |
| Terminal | `/terminal-setup` dan `/doctor` mendiagnosis warna, clipboard, dan jeda `Esc` tmux; `grok wrap ssh …` meneruskan clipboard OSC 52 |
| Biaya | `/usage` untuk kredit |
| Privasi | Media melaporkan keluhan Juli 2026 tentang unggahan repo ke server [R]; tidak saya verifikasi |

## 13. Pemain baru lain

| Produk | Mengapa penting |
|---|---|
| **Oh My Pi (`omp`)** | *Fork* pi, MIT, oleh Stencil Labs. 31 alat bawaan, LSP, debugger, sub-agen dengan worktree, memori, model "advisor" pendamping, inti Rust ±80 ribu baris. Mode izin `always-ask`, `always-ask-cached`, `write`, `yolo` (default). Baris biaya per giliran dapat diatur. Dipuji sebagai "batteries-included Pi distribution" [H](https://news.ycombinator.com/item?id=49928374). Bukti bahwa pi + kurasi punya pasar, sekaligus bukti bahwa pada skala itu orang memilih *fork* [K] |
| **Kimi Code** | MIT, TypeScript, biner tunggal tanpa Node. Memuat salinan `pi-tui` di `packages/pi-tui`. Menggantikan `kimi-cli` yang Python. Fitur unik: masukan video [K] |
| **Mistral Vibe** | Apache-2.0, Python; "asking before it does anything risky" [K] |
| **OpenClaw** | Disebut README pi sebagai contoh integrasi SDK dunia nyata [K] |
| Lainnya | Antigravity CLI, Factory Droid, Warp, Junie, Command Code sering disebut pengguna; tidak saya telaah [?] |

---

# BAGIAN B: DESAIN TUI

Setiap subbagian memisahkan **fakta bersumber** dari **anjuran untuk ghc**. Semua anjuran bertanda [S] secara implisit.

## 14. Celah pi terhadap panduan ini

| Topik | Sudah ada di pi 1.10 | Harus ditambah ghc |
|---|---|---|
| Kedip | Mode 2026, render selisih, jeda minimal 16 ms antar-frame | – |
| Layar | *Fullscreen* dan *regular* | Aturan pilih otomatis (15.6) |
| Warna | truecolor, 256, deteksi terang/gelap, kontras 4,5:1 | `NO_COLOR`, 16 warna, tema buta warna |
| Lebar karakter | `visibleWidth()`, `truncateToWidth()`, `wrapTextWithAnsi()` | Glyph cadangan ASCII |
| Aksesibilitas | Kursor perangkat keras untuk IME | Mode linear untuk pembaca layar |
| Bahasa | – | Teks ghc dwibahasa |
| Termux | Panduan resmi; mode *regular* tidak menggambar ulang penuh saat papan ketik muncul | Uji manual, petunjuk tombol tanpa `Shift` |
| Status terminal | OSC 7501, 7577, 9;4, judul | – |

## 15. Panduan konkret

### 15.1 Tata letak dan hierarki informasi

Fakta:

- Tata letak yang konvergen: transkrip di atas, editor tetap di bawah, satu–dua baris status di bawah editor (pi, Claude Code *fullscreen*, Qwen Code). [K][D]
- Crush memakai *sidebar* hanya bila lebar ≥ 120 dan tinggi ≥ 30. [K]
- Grok Build memberi lima tingkat kepadatan transkrip; Claude Code punya `/focus` yang hanya menampilkan prompt terakhir, ringkasan alat satu baris, dan jawaban akhir. [D]
- Warna tidak boleh menjadi satu-satunya pembawa makna ([WCAG 1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)). [D]

Anjuran, dari yang paling menonjol ke yang paling redup:

| Tingkat | Isi | Gaya |
|---|---|---|
| 1 | Yang butuh keputusan sekarang: izin, pertanyaan, saldo habis | Kotak berbatas, warna `warning`, fokus tombol |
| 2 | Jawaban model | Teks biasa, kontras penuh |
| 3 | Prompt pengguna | Latar tipis atau garis kiri |
| 4 | Panggilan alat | **Satu baris**: ikon + kata kerja + sasaran + hasil, misalnya `✓ edit src/app.ts +12 −3` |
| 5 | Penalaran | Redup, terlipat, tampilkan durasi saja |
| 6 | Status tetap: folder, model, konteks, saldo | Redup, satu baris |

Aturan pelengkap:

- Satu layar hanya boleh punya **satu** elemen berkotak yang aktif.
- Keluaran alat terlipat ke ≤ 5 baris, dengan jumlah baris tersisa: `… 214 baris lagi (Ctrl+O)`.
- Diff selalu tampil; keluaran perintah sukses tidak.
- Galat alat terbuka otomatis, sukses terlipat.

### 15.2 Warna

Fakta:

- `NO_COLOR` yang ada dan tidak kosong mematikan warna, apa pun nilainya ([no-color.org](https://no-color.org/)). Matikan juga bila bukan TTY, `TERM=dumb`, atau `--no-color` ([clig.dev](https://clig.dev/)). [D]
- Copilot CLI tetap mempertahankan tebal, miring, dan garis bawah saat `NO_COLOR` aktif, serta memakai cara tanpa warna untuk menandai pilihan. [K]
- 16 warna ANSI adalah satu-satunya warna yang bisa diatur ulang di sebagian besar terminal; GitHub CLI menyelaraskan paletnya ke sana demi aksesibilitas ([blog GitHub](https://github.blog/engineering/user-experience/building-a-more-accessible-github-cli/)). [D]
- Latar terminal bisa ditanya lewat OSC 11. Mode 2031 memberi kabar saat tema terang/gelap berubah, dan `CSI ? 996 n` menanyakannya sekali ([spesifikasi Contour](https://contour-terminal.org/vt-extensions/color-palette-update-notifications/)). tmux mendukung 2031 sejak 3.6 ([CHANGES](https://raw.githubusercontent.com/tmux/tmux/master/CHANGES)). [D]
- Kontras teks minimal 4,5:1; teks besar 3:1 ([WCAG 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)). [D]

Anjuran urutan keputusan:

1. `--no-color`, `NO_COLOR`, atau `TERM=dumb` → tanpa warna; pertahankan tebal dan balik (*reverse*).
2. Setelan pengguna (`terminal.trueColor`).
3. `COLORTERM=truecolor|24bit` atau terminal dikenal → truecolor.
4. `TERM` memuat `256color` → 256.
5. Selain itu → 16 warna ANSI, tanpa latar panel.

Palet peran cukup delapan: `text`, `muted`, `accent`, `success`, `warning`, `error`, `diffAdd`, `diffDel`. Pasangkan selalu dengan simbol: `✓ ✗ ! + −`. Pertahankan tema `system` pi sebagai default, lalu tambah `ghc-dark`, `ghc-light`, dan satu tema biru–oranye untuk buta warna merah–hijau. Warna merek cukup di satu tempat, yaitu logo dan garis editor.

### 15.3 Unicode dan lebar sel

Fakta:

- Satu emoji ZWJ bisa berlebar 2, 4, 5, atau 6 sel tergantung terminal. tmux sering berbeda dengan terminal di luarnya. Anjuran Mitchell Hashimoto: tanyakan mode 2027 (`CSI ? 2027 $ p`), jangan berasumsi ([tulisan](https://mitchellh.com/writing/grapheme-clusters-in-terminals)). [D]
- Karakter "Ambiguous" bisa sempit atau lebar tergantung konteks Asia Timur ([UAX #11](https://www.unicode.org/reports/tr11/)). [D]
- `WcWidth` Termux memakai tabel Unicode 15, sehingga emoji lebih baru bisa meleset. [K]
- pi mensyaratkan tiap baris tidak melebihi lebar yang diberikan dan menyediakan fungsi pengukurnya. [K]

Anjuran:

- Antarmuka ghc **tidak memakai emoji**. Pakai simbol satu sel: `✓ ✗ • → ↑ ↓ … │ ─`.
- Sediakan `glyphs: "unicode" | "ascii"`; jatuh ke ASCII bila locale bukan UTF-8. Jangan mewajibkan Nerd Font.
- Jangan memakai `string.length`; jangan memotong di tengah grafem atau urutan ANSI.
- Hindari bingkai kanan (`│` di ujung). Satu salah hitung lebar langsung terlihat; garis kiri saja lebih tahan.
- Uji dengan: `👩‍🌾`, `é` gabungan, `日本語`, tautan OSC 8, dan path 200 karakter.

### 15.4 Mengalirkan teks tanpa kedip

Fakta:

- Mode 2026 membungkus satu frame agar digambar sekaligus; dukungan ditanya lewat DECRQM ([spesifikasi](https://github.com/contour-terminal/vt-extensions/blob/master/synchronized-output.md)). [D]
- **tmux mendukung 2026 sejak 3.7**, bukan 3.4 seperti ditulis sebagian issue ([CHANGES](https://raw.githubusercontent.com/tmux/tmux/master/CHANGES), bagian 3.6b→3.7). [D]
- Emulator Termux di cabang `master` tidak mengenali 2026, 2027, maupun 2031, tetapi mendukung 1049, mouse 1000/1002/1006, tempel berkurung 2004, warna 24-bit, OSC 11, dan OSC 52. [K](https://github.com/termux/termux-app/blob/master/terminal-emulator/src/main/java/com/termux/terminal/TerminalEmulator.java)
- pi menghapus layar **dan scrollback** saat harus menggambar ulang penuh di mode *regular*, misalnya ketika lebar berubah. [K]

Anjuran:

- Batasi render ke ≤ 30 frame per detik saat mengalir, ≤ 10 lewat SSH.
- Satu frame = satu `write()`. Sembunyikan kursor selama menulis.
- Kunci tinggi area dinamis. Indikator kerja **selalu** menempati satu baris, supaya editor tidak naik-turun.
- Bekukan blok Markdown yang sudah selesai; render ulang hanya blok terakhir.
- Tabel dan blok kode yang belum tutup ditampilkan sebagai teks polos dulu.
- Animasi maksimal satu di layar, 80–120 ms per bingkai, mati bila `reducedMotion`.

### 15.5 Gerak dan latensi

Fakta: 0,1 detik terasa seketika; 1 detik menjaga alur pikir; 10 detik batas perhatian ([NN/g](https://www.nngroup.com/articles/response-times-3-important-limits/)). Cetak sesuatu dalam < 100 ms ([clig.dev](https://clig.dev/)). pi menunggu warna terminal paling lama 100 ms. [D][K]

| Momen | Target ghc (anjuran) |
|---|---|
| `ghc --version` | < 100 ms |
| Prompt bisa diketik (start dingin, laptop) | < 500 ms; ideal < 300 ms |
| Prompt bisa diketik (Termux) | < 1,5 s |
| Gema ketikan | < 50 ms, termasuk saat model mengalir |
| `Esc` sampai status "dibatalkan" | < 100 ms |
| Umpan balik setelah `Enter` | < 100 ms, sebelum ada jaringan |
| Token pertama terlambat | > 1 s: tampilkan detik berjalan; > 10 s: tampilkan model, percobaan ke-n, cara batal |

Cara mencapainya: jangan menunggu jaringan saat start (model dari cache, saldo menyusul), muat MCP belakangan, aktifkan *compile cache* Node seperti `bundle/cli.js` milik pi. Titik masuk `import` paket pi menunjuk ke `dist/index.js` yang tidak dibundel, jadi pembungkus perlu membundel sendiri. pi menyediakan `PI_STARTUP_BENCHMARK` dan `PI_TIMING` untuk mengukur. [K]

### 15.6 Scrollback atau layar alternatif

| | Scrollback asli (*regular*) | Layar alternatif (*fullscreen*) |
|---|---|---|
| Untung | Cari, salin, dan gulir memakai terminal; ramah pembaca layar; riwayat tetap ada | Editor diam, mouse, memori tetap, tanpa lompatan |
| Rugi | Resize mengacak riwayat; risiko kedip | `Cmd+F` dan cari tmux tidak melihat isi; salin perlu ditangani sendiri |
| Dipakai default oleh | Aider, Goose, mode pembaca layar | pi, Claude Code (pengguna baru sejak 2026-05-06), Grok Build |

Fakta: Grok Build sengaja memakai mode *inline* di Zellij dan `tmux -CC`; Claude Code memakai renderer klasik di `tmux -CC`. [D] pi mencetak ulang transkrip ke layar utama saat keluar (`fullscreenExitOutput: "transcript"`). [K]

Anjuran: default *fullscreen* seperti pi, dengan pengecualian otomatis ke *regular* untuk pembaca layar, `tmux -CC`, Zellij, `TERM=dumb`, dan tinggi < 15 baris. Beri satu perintah pindah, `/tampilan`. Untuk Termux, uji keduanya sebelum memutuskan. [?]

### 15.7 Peta tombol yang aman

Fakta bentrokan:

| Tombol | Direbut oleh | Akibat |
|---|---|---|
| `Ctrl+B` | Prefix default tmux ([man](https://man.openbsd.org/tmux.1)) | pi memakainya untuk kursor kiri; tidak fatal |
| `Ctrl+A` | Prefix GNU screen | Awal baris tidak sampai |
| Banyak `Ctrl+huruf` | Zellij ([dokumen Grok Build](https://docs.grok.com/build/cli/terminal-support)) | `Ctrl+P/T/O/G/S` pi terancam |
| `Shift+Enter` | Tak terbedakan di IntelliJ, xfce4-terminal, tmux tanpa `extended-keys` | Prompt terkirim tanpa sengaja |
| `Alt+Enter` | Layar penuh di Windows Terminal, WezTerm macOS | Antrean gagal |
| `Ctrl+V` | Tempel di Windows Terminal | Tempel gambar gagal |
| `Esc` | tmux menahan selama `escape-time` | `Esc Esc` bisa terbaca satu |
| `Shift+Tab`, `Shift+Enter` | Baris tombol ekstra Termux default tidak punya `SHIFT` | Tidak ada jalan mudah |

Baris ekstra bawaan Termux: `ESC / - HOME ↑ END PGUP` dan `TAB CTRL ALT ← ↓ → PGDN`. [K](https://github.com/termux/termux-app/blob/master/termux-shared/src/main/java/com/termux/shared/termux/settings/properties/TermuxPropertyConstants.java)

Anjuran:

1. **Setiap aksi punya perintah `/`.** Tombol hanya jalan pintas.
2. Aksi inti hanya memakai tombol yang selalu sampai: `Enter`, `Ctrl+J`, `Esc`, `Ctrl+C`, `Ctrl+D`, `Tab`, panah, `/`, `@`, `!`, `?`.
3. Dialog izin memakai angka dan huruf (`1`, `2`, `3`, `y`, `n`), bukan kombinasi.
4. Minta protokol keyboard Kitty bila ada ([spesifikasi](https://sw.kovidgoyal.net/kitty/keyboard-protocol/)), tetapi jangan bergantung padanya.
5. Jangan pernah mengikat `Ctrl+S`, `Ctrl+Q`, `Ctrl+Z`, `Ctrl+B`, `Ctrl+A` untuk hal penting.
6. `/doctor` memeriksa tmux `extended-keys`, `escape-time` (> 50 ms diberi saran), `COLORTERM`, clipboard, dan locale.

Usulan peta ghc di atas pi:

| Aksi | Tombol | Cadangan |
|---|---|---|
| Putar mode izin (rencana → tanya → edit otomatis → auto) | `Shift+Tab` (pindahkan `app.thinking.cycle`) | `/mode` |
| Tingkat berpikir | `Alt+T` | `/thinking` |
| Undo | `Esc Esc` saat kosong | `/undo` |
| Biaya | – | `/biaya`, `/cost` |
| Model | `Ctrl+L` | `/model` |
| Bentangkan | `Ctrl+O` | `/detail` |

### 15.8 Mouse

- Mouse hanya tambahan: gulir, pilih teks, klik butir daftar, klik tautan. Semua harus punya jalan keyboard (anjuran resmi pi juga begitu). [K]
- Sediakan sakelar mati; Crush, Claude Code, Copilot, dan Kilo semuanya punya. [K][D]
- Menangkap mouse mematikan seleksi asli terminal. Beri tahu sekali: tahan `Shift` (atau `Option` di iTerm2) untuk seleksi asli. [?] untuk daftar lengkap per terminal.
- Salin lewat SSH memakai OSC 52. Apple Terminal mengabaikannya, dan iTerm2 perlu diizinkan ([dokumen Grok Build](https://docs.grok.com/build/cli/terminal-support)). [D]

### 15.9 Lebar 60 kolom dan seterusnya

Fakta: Copilot CLI menumpuk status line ke beberapa baris saat sempit, dan memotong folder serta cabang **lebih dulu** agar mode izin tetap utuh; pemilih model tetap menampilkan harga di bawah 64 kolom. Claude Code menyetel `/model` agar muat di ±40 kolom. [K][D]

| Lebar | Tata letak |
|---|---|
| ≥ 120 | Boleh ada panel samping: tugas, sub-agen, saldo |
| 80–119 | Satu kolom, footer satu baris penuh |
| 60–79 | Satu kolom, footer dipadatkan, diff *unified*, tabel jadi daftar |
| 40–59 | Footer dua baris, petunjuk tombol disembunyikan, dialog selebar layar |
| < 40 | Tanpa kotak, teks polos, tetap tidak boleh macet |

Urutan membuang isi footer saat menyempit (paling dulu dibuang di kiri):

`petunjuk tombol → cabang git → folder (sisakan nama terakhir) → token → penyedia → persen konteks → model → saldo → mode izin`

Contoh footer:

```text
120  ~/proyek/toko (main)   auto   sonnet · sedang   konteks 34%   sesi 12,4 kr   saldo 1.250 kr   ? bantuan
 80  toko (main)  auto  sonnet · sedang  34%  −12,4 kr  saldo 1.250 kr
 60  auto  sonnet  34%  −12,4  saldo 1.250
 40  auto · sonnet
     34% · saldo 1.250
```

("kr" hanyalah penanda; satuan kredit asli perlu mengikuti gateway.)

Contoh dialog izin pada 60 kolom:

```text
! Jalankan perintah?
  npm install zod
  Alasan: validasi input formulir
  Dampak: mengubah package.json, akses jaringan

  1 Ya, sekali
  2 Ya, untuk `npm install` di sesi ini
  3 Tidak, beri arahan…
```

Uji wajib: 40×15, 60×20, 80×24, 120×40, 200×60; ubah ukuran saat mengalir; buka dan tutup papan ketik Termux.

### 15.10 Pembaca layar

Claude Code punya rancangan paling lengkap ([dokumen](https://code.claude.com/docs/en/accessibility)); GitHub CLI mengganti spinner braille dengan teks statis karena tidak terbaca ([blog](https://github.blog/engineering/user-experience/building-a-more-accessible-github-cli/)). [D]

Anjuran untuk `ghc --pembaca-layar` / `GHC_SCREEN_READER=1`:

- Mode linear: tanpa kotak, tanpa menggambar ulang, tanpa animasi, memakai scrollback.
- Setiap blok berlabel: `Anda:`, `ghc:`, `alat:`, `galat:`, `Perlu izin:`, `Biaya:`.
- Menu menjadi daftar bernomor yang dijawab dengan angka + Enter.
- Tabel dibaca sebagai `Kolom: nilai`; diff memakai `+` dan `-` di awal baris.
- Bel terminal saat selesai atau butuh jawaban.
- Baris pertama menyatakan mode aktif dan sumbernya.

Karena pi tidak punya mode ini, jalan termurah adalah antarmuka baris sederhana di atas SDK atau RPC, bukan mengubah TUI-nya. [S]

### 15.11 Orientasi pertama kali

Fakta: Crush langsung membuka pemilih model; Grok Build membuka browser, dengan kode perangkat untuk SSH dan kunci API untuk CI; Kimi cukup `/login`; penyiapan awal pi hanya berjalan di distribusi resmi dengan `PI_EXPERIMENTAL=1`, jadi **ghc tidak mewarisi apa pun**. [K][D]

Alur ghc, sasaran di bawah 60 detik dan paling banyak empat layar:

1. **Bahasa** (Indonesia / English), ditebak dari `LANG`, satu Enter.
2. **Masuk**: browser → kode perangkat bila SSH atau tanpa layar → tempel kunci. Tampilkan saldo begitu berhasil.
3. **Cara kerja**: "Tanya dulu" (disarankan) / "Edit otomatis" / "Auto". Satu kalimat tiap pilihan.
4. **Percaya folder ini?** hanya bila ada konfigurasi proyek.
5. Layar siap dengan tiga contoh prompt yang bisa langsung dijalankan, misalnya "Jelaskan proyek ini".

Aturan: tidak meminta memilih model (pakai satu default terkurasi), tidak meminta telemetri di tengah alur, semua pilihan bisa diulang di `/setelan`. `ghc -p` tanpa kredensial keluar dengan kode jelas dan satu kalimat cara memperbaiki.

### 15.12 Keadaan galat

Susunan tetap: **apa yang terjadi → apa yang tetap aman → apa yang bisa dilakukan**.

| Keadaan | Teks contoh | Aksi |
|---|---|---|
| Saldo habis (402) | `Saldo habis. Pekerjaan tersimpan di sesi ini.` | `1` isi saldo (tautan/QR) · `2` ganti model lebih murah · `3` berhenti |
| Saldo tipis | `Sisa ±3 giliran dengan sonnet.` | Sekali per ambang, tidak memblokir |
| Batas laju (429) | `Terlalu ramai. Coba lagi dalam 12 dtk (2/3).` | Hitung mundur, `Esc` batal |
| Model sibuk (5xx) | `Model tidak merespons. Mencoba ulang.` | Tawarkan model lain setelah gagal kedua |
| Kunci salah (401) | `Kunci ditolak. Jalankan /login.` | Jangan mencetak kunci |
| Jaringan putus | `Tidak ada koneksi. Prompt Anda tidak hilang.` | Kembalikan prompt ke editor |
| Konteks penuh | `Konteks hampir penuh. Meringkas…` | Tampilkan biaya ringkasan |
| Agen berputar-putar | `Perintah yang sama gagal 3 kali.` | Berhenti dan tanya (pola `doom_loop` Kilo) |

Sertakan ID permintaan gateway di baris redup agar dukungan pelanggan bisa melacak. Jangan mencetak jejak tumpukan; simpan di log dan sebutkan path-nya.

### 15.13 Uang dan token tanpa kebisingan

Fakta:

- Angka taksiran yang tampak seperti tagihan membuat orang bingung; Claude Code sendiri menulis bahwa angkanya "isn't your bill" untuk pelanggan. [D][R]
- Cline mengubah tampilannya agar memakai biaya yang ditagih gateway. Goose mendahulukan biaya dari penyedia. [K]
- Qwen menganjurkan menghitung "biaya diam", bukan persen konteks. [K]
- Copilot memakai batas lunak dan pertanyaan di 90%. Kilo memberi peringatan sesi yang tidak memblokir. [D][K]

Anjuran:

1. **Satu satuan.** Tampilkan kredit saja. Rupiah atau dolar hanya di `/biaya`, dengan kurs dan tanggalnya.
2. **Angka dari gateway, bukan taksiran.** Bila terpaksa menaksir, awali `±` dan ganti begitu angka asli tiba.
3. **Tiga tempat, tiga peran:** footer = saldo dan total sesi; akhir giliran = satu baris redup `4 alat · 38 dtk · 2,1 kr`; `/biaya` = rincian per model, cache, sub-agen, dan hari.
4. **Diam saat normal.** Saldo berwarna redup; kuning di bawah ±10 giliran rata-rata; merah di bawah ±3. Hitung ambang dari pemakaian pengguna, bukan angka tetap.
5. **Jangan berkedip.** Perbarui saldo di akhir giliran, bukan per token.
6. **Batas sebelum kejutan.** `/batas 50` per sesi, bersifat lunak, bertanya di 90%. Untuk `-p`: `--maks-kredit`, dengan kode keluar khusus.
7. **Tampilkan biaya tersembunyi:** ringkasan konteks, penghangat cache, sub-agen, percobaan ulang.
8. **Harga di pemilih model:** `sonnet  ≈ 2 kr/giliran` dari riwayat pengguna sendiri lebih berguna daripada harga per juta token.
9. **Token hanya di `/konteks`.** Pengguna membayar kredit, bukan token.
10. **Format angka mengikuti bahasa:** `1.250,5` (id) dan `1,250.5` (en). Selalu sertakan satuan, karena `1.250` ambigu bagi pembaca dwibahasa.

---

# BAGIAN C: MATRIKS DAN PRIORITAS

## 16. Matriks fitur

Legenda: ● bawaan · ◐ sebagian/eksperimental/lewat contoh · ○ tidak ada atau tidak ditemukan di dokumen · ? tidak diperiksa.
Kolom: **CC** Claude Code · **pi** · **omp** Oh My Pi · **Aid** Aider · **Cru** Crush · **Goo** Goose · **Cli** Cline CLI · **Qw** Qwen Code · **Amp** · **Kilo** · **Cop** Copilot CLI · **Grok** Grok Build. OpenCode, Codex, dan Gemini ada di laporan lain.

| Fitur | CC | pi | omp | Aid | Cru | Goo | Cli | Qw | Amp | Kilo | Cop | Grok |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Klien open source | ○ | ● | ● | ● | ◐ | ● | ● | ● | ○ | ● | ○ | ● |
| Banyak penyedia/model | ◐ | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ◐ |
| Gateway berkredit milik sendiri | ○ | ◐ | ? | ○ | ● | ○ | ◐ | ◐ | ● | ● | ● | ● |
| Izin per alat | ● | ◐ | ● | ◐ | ● | ● | ● | ● | ○ | ● | ● | ● |
| Mode auto berpengklasifikasi | ● | ○ | ○ | ○ | ○ | ◐ | ? | ● | ? | ? | ● | ● |
| Mode rencana | ● | ◐ | ● | ◐ | ● | ? | ● | ● | ? | ● | ● | ● |
| Sandbox OS bawaan | ● | ○ | ? | ○ | ○ | ? | ○ | ● | ◐ | ● | ● | ● |
| Undo file | ● | ◐ | ? | ● | ○ | ○ | ● | ● | ? | ● | ● | ○ |
| Undo percakapan | ● | ● | ● | ◐ | ○ | ◐ | ● | ● | ? | ● | ● | ● |
| Cabang/pohon sesi | ● | ● | ● | ○ | ○ | ◐ | ? | ● | ? | ● | ● | ● |
| Kompaksi otomatis | ● | ● | ● | ◐ | ● | ● | ● | ● | ● | ● | ● | ● |
| Memori otomatis | ● | ○ | ● | ○ | ◐ | ◐ | ? | ● | ? | ◐ | ● | ◐ |
| `AGENTS.md` | ● | ● | ● | ◐ | ● | ● | ● | ● | ● | ● | ● | ? |
| Sub-agen | ● | ◐ | ● | ○ | ● | ● | ● | ● | ● | ● | ● | ● |
| Skill | ● | ● | ● | ○ | ● | ● | ● | ● | ● | ● | ● | ● |
| Hook/ekstensi | ● | ● | ● | ○ | ● | ● | ● | ● | ● | ● | ● | ● |
| MCP | ● | ● | ● | ○ | ● | ● | ● | ● | ● | ● | ● | ● |
| LSP | ● | ○ | ● | ○ | ● | ○ | ◐ | ● | ? | ● | ● | ? |
| Biaya sesi terlihat | ● | ● | ● | ● | ● | ◐ | ● | ● | ● | ● | ● | ● |
| Saldo di layar utama | ○ | ○ | ◐ | ○ | ● | ○ | ? | ○ | ? | ? | ◐ | ? |
| Pagu/peringatan biaya | ◐ | ○ | ? | ○ | ○ | ◐ | ○ | ◐ | ◐ | ● | ● | ? |
| Router model otomatis | ○ | ◐ | ◐ | ○ | ◐ | ○ | ○ | ○ | ? | ● | ● | ● |
| Peran model (murah/utama) | ◐ | ○ | ● | ● | ● | ● | ? | ● | ● | ● | ● | ? |
| Tanpa kepala + JSON | ● | ● | ● | ◐ | ◐ | ● | ● | ● | ● | ● | ● | ● |
| ACP (editor) | ? | ○ | ● | ○ | ● | ● | ● | ● | ? | ● | ● | ● |
| Lanjut dari ponsel | ● | ○ | ◐ | ○ | ○ | ◐ | ◐ | ● | ● | ● | ● | ? |
| Antarmuka multibahasa | ? | ○ | ? | ○ | ○ | ? | ? | ● | ? | ? | ? | ? |
| Redaksi rahasia | ? | ○ | ◐ | ○ | ● | ? | ? | ? | ? | ? | ◐ | ? |
| `NO_COLOR` | ? | ○ | ? | ● | ? | ? | ? | ● | ? | ? | ● | ? |
| Pembaca layar | ● | ○ | ? | ○ | ○ | ○ | ? | ● | ? | ? | ● | ? |
| Tema buta warna | ● | ○ | ● | ○ | ○ | ○ | ? | ? | ? | ? | ● | ? |
| Impor sesi produk lain | ◐ | ○ | ? | ○ | ○ | ○ | ○ | ◐ | ? | ● | ? | ● |
| Diagnosis terminal | ● | ◐ | ? | ○ | ○ | ○ | ◐ | ● | ? | ? | ◐ | ● |

Catatan pagu biaya: Claude Code dan Amp hanya untuk mode `-p` atau level workspace; Goose membatasi giliran, bukan uang; Qwen Code membatasi waktu dan giliran. Matriks ini dirangkum dari dokumen, bukan dari uji coba. Tanda ○ berarti "tidak saya temukan", dan produk ini berubah tiap minggu.

## 17. Prioritas fitur ghc

### 17.1 Wajib (rilis pertama)

| # | Fitur | Alasan | Terbaik saat ini | Jalan di pi |
|---|---|---|---|---|
| 1 | Masuk + saldo tampil dalam satu menit | Tanpa ini tidak ada pengguna | Grok Build | `registerProvider` + `oauth.login` |
| 2 | Saldo dan biaya sesi asli dari gateway | Keluhan terbesar 2026 | Crush | `setFooter` + `message_end` |
| 3 | Gerbang izin tiga pilihan dengan jawaban "tidak, begini saja" | pi menjalankan semuanya tanpa bertanya | Claude Code, Copilot | `tool_call` + `ui.select` |
| 4 | Aturan izin tersimpan; perintah berbahaya tetap ditahan di mode bebas | Mengurangi lelah menyetujui tanpa membuka celah | Crush | `tool_call` |
| 5 | `/undo` file **dan** percakapan, tanpa butuh git | Menurunkan rasa takut mencoba | Copilot, Claude Code | Snapshot sendiri di `tool_call` |
| 6 | Mode rencana | Dicari hampir semua pengguna; pi hanya punya contoh | Claude Code | Contoh `plan-mode/` |
| 7 | Satu model default terkurasi + pemilih berharga | Pemula tidak boleh dipaksa memilih | Amp | `registerProvider`, `label`, `rank` |
| 8 | Batas kredit per sesi, lunak, bertanya di 90% | Mencegah kejutan | Copilot | `tool_call`/`turn_end` + header |
| 9 | Layar saldo habis yang bisa ditindaklanjuti | Titik kritis pendapatan dan kepercayaan | Kilo | `after_provider_response` |
| 10 | Bahasa Indonesia dan Inggris; UI terpisah dari jawaban | Pasar utama | Qwen Code | Teks ghc sendiri + prompt sistem |
| 11 | Layak di 60 kolom dan Termux | Banyak pengguna memakai ponsel [S] | Copilot, Claude Code | `setFooter` |
| 12 | `NO_COLOR`, 16 warna, tanpa emoji | Standar dasar yang absen di pi | Copilot | Tema + pembungkus |
| 13 | `/bug`, `/share`, `/login` diarahkan ke ghc | Data pengguna bisa terkirim ke pihak lain | – | Lihat 2.12 catatan 3 |
| 14 | Mode `-p` dengan JSON dan kode keluar jelas | CI dan skrip; mode JSON pi selalu keluar 0 | Claude Code | `--mode json` dibungkus |

### 17.2 Sebaiknya (setelah inti stabil)

| # | Fitur | Alasan | Terbaik saat ini |
|---|---|---|---|
| 15 | Redaksi rahasia sebelum ke model | Kode melewati gateway; menambah kepercayaan | Crush |
| 16 | `/doctor` terminal, kredensial, jaringan | Memangkas dukungan pelanggan | Grok Build |
| 17 | Sub-agen murah untuk mencari dan membaca | Hemat kredit dan konteks | Amp |
| 18 | Pagar putaran gagal | Agen macet membakar kredit | Kilo (`doom_loop`) |
| 19 | Statistik cache dan sebab gagalnya | Cache adalah pengungkit biaya terbesar | Claude Code |
| 20 | `/konteks` dengan "biaya diam" | Membuat MCP dan skill boros terlihat | Qwen Code |
| 21 | Router otomatis yang memperlihatkan pilihannya | Hemat tanpa kotak hitam | Kilo |
| 22 | Baris ringkas per giliran: waktu, alat, kredit | Belajar biaya sambil jalan | omp |
| 23 | Notifikasi hanya saat jendela tak fokus | Tugas panjang tanpa menunggui | Crush |
| 24 | `/diff` untuk meninjau semua perubahan | Kepercayaan sebelum commit | Claude Code, Qwen Code |
| 25 | Impor sesi dan setelan Claude Code/Codex | Biaya pindah turun drastis | Kilo, Grok Build |
| 26 | Mode pembaca layar | Kewajiban etis; belum ada di pi | Claude Code |
| 27 | Rilis npm dengan provenance dan versi pi terkunci | Insiden Cline 2026-02 | – |

### 17.3 Boleh (bila ada permintaan)

| # | Fitur | Alasan | Terbaik saat ini |
|---|---|---|---|
| 28 | Lanjut dari ponsel lewat QR dan PWA lokal | Pembeda bagi pengguna gateway, tetapi berisiko keamanan | Qwen Code (lokal), Kilo (awan) |
| 29 | Memori proyek, mati secara default, berkas terbuka | Berguna, tetapi rawan basi | Kilo |
| 30 | Mode auto berpengklasifikasi | Nyaman, tetapi tiap penilaian memakan kredit | Claude Code |
| 31 | LSP | Mutu suntingan naik; beban dukungan besar | omp, Crush |
| 32 | Goal: bekerja sampai syarat terbukti | Kuat, berbahaya tanpa pagu kredit | Claude Code, Qwen Code |
| 33 | Bot Telegram | Populer, murah dibuat lewat RPC | Cline, Goose |
| 34 | ACP untuk Zed dan JetBrains | Jangkauan editor tanpa membuat plugin | Goose, Crush |
| 35 | Tema dengan pratinjau langsung | Menyenangkan, bukan penentu | Crush |

### 17.4 Hindari

| # | Hal | Alasan | Contoh pelajaran |
|---|---|---|---|
| 36 | Default menyetujui semua | Pemula menanggung risikonya | pi, Amp, Goose, Cline |
| 37 | Penghangat cache saat diam menyala diam-diam | Kredit berkurang ketika pengguna tidak bekerja | pi (default `idle`) |
| 38 | Dolar taksiran di samping kredit | Dua angka uang yang tidak cocok | Keluhan Claude Code |
| 39 | Seratus perintah garis miring | Tak ada yang menemukan apa pun; mulai dari ±20 | Claude Code |
| 40 | Animasi, maskot, dan musik sejak awal | Menambah kedip dan ukuran, tidak menambah hasil | Claude Code `/buddy`, *easter egg* pi |

## 18. Pembungkus tipis, runtime sendiri, atau fork?

| Opsi | Isi | Untung | Rugi |
|---|---|---|---|
| A. `main()` + ekstensi tertanam | Titik masuk ghc memanggil `main(args, { extensionFactories })` | Hari, bukan minggu; pembaruan pi mudah | Sisa merek pi (2.12), `/login` ramai, bergantung pada `PI_PACKAGE_DIR` |
| B. `InteractiveMode` + runtime sendiri | ghc merakit `ModelRuntime`, setelan, sumber daya | Bisa mengganti penyedia, setelan bawaan, alur masuk | Menyalin logika `main.js`; perintah bawaan tetap tertulis tetap |
| C. *Fork* terpilih | Ubah `slash-commands`, header, katalog penyedia, i18n | Kendali penuh; dipilih omp dan Kimi (untuk `pi-tui`) | Menanggung penggabungan: ±10 rilis minor dalam 10 minggu |

**Saran:** mulai dari A untuk membuktikan pengalaman inti, simpan semua fitur ghc sebagai ekstensi, dan tetapkan pemicu pindah ke C: kebutuhan menerjemahkan menu bawaan, atau menghapus `/bug` dan `/share` sepenuhnya. Fitur yang sudah berupa ekstensi tidak perlu ditulis ulang saat pindah. [S]

## 19. Yang tidak bisa diverifikasi

1. Semua perilaku nyata (kecepatan start, kedip, tampilan 60 kolom): tidak ada program yang dijalankan.
2. *Rebrand* lewat `PI_PACKAGE_DIR` dan pencegatan perintah bawaan: disimpulkan dari kode, belum diuji.
3. Nasib biner Cursor CLI lama setelah menjadi Grok Build; pengalihan dokumen adalah satu-satunya bukti langsung.
4. Jumlah bintang dan pengguna tiap repo: API GitHub tidak bisa diakses saat riset.
5. Keluhan pengguna Amp, Goose, Qwen, dan Kilo: bukti terlalu sedikit untuk disimpulkan.
6. Dokumen Termux di wiki resminya tertutup halaman anti-bot; fakta Termux diambil dari kode sumbernya.
7. Kutipan yang bertanda [R], termasuk laporan media soal Cursor, Copilot, dan issue Claude Code, belum dibaca di sumber aslinya.
8. Kolom `?` pada matriks.
9. Satuan, kurs, dan bentuk API saldo GripHub Router tidak dibahas di sini; lihat laporan gateway.
