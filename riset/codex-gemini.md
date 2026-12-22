# Teardown sumber: OpenAI Codex CLI dan Google Gemini CLI (untuk desain GripHub Code / ghc)

**Basis bukti.** Shallow clone lokal, dibaca saja (tidak di-install, di-build, atau dijalankan).

| Repo | Commit | Tanggal commit | Versi |
|---|---|---|---|
| `src/codex` | `3f187e92b4aa` | 2026-12-22 | workspace `0.0.0` (versi rilis disuntik saat build) |
| `src/gemini-cli` | `153967b39552` | 2026-12-21 | `0.76.0-nightly.20261215` |

**Konvensi.** Path Codex relatif terhadap `codex/codex-rs/`; path Gemini relatif terhadap `gemini-cli/`; `core/src/…` di bagian Gemini = `packages/core/src/…`, `cli/src/…` = `packages/cli/src/…`.
Penanda: tanpa tanda = dilihat di kode/skema/snapshot test; **[D]** = hanya dari dokumentasi repo; **[I]** = inferensi saya; **[!]** = dokumen dan kode berbeda.
Dokumentasi pengguna Codex sudah dipindah ke situs luar (`codex/docs/*.md` hanya berisi tautan), jadi bagian Codex bersandar pada kode, skema config, dan snapshot TUI.

## Daftar isi
0. Sepuluh temuan yang paling menentukan
1. Codex CLI (1.1 arsitektur … 1.7 CLI/headless)
2. Gemini CLI (2.1 arsitektur … 2.7 CLI/headless)
3. Perbandingan
4. Apa yang membuat headless dan approval bisa dipercaya
5. Tabel verdict untuk ghc: adopt / adapt / avoid
6. Yang tidak bisa diverifikasi dan kontradiksi dokumen

---

## 0. Sepuluh temuan yang paling menentukan

1. **Codex memindahkan rasa aman dari "daftar perintah aman" ke sandbox.** Di `on-request`, perintah biasa jalan tanpa prompt *karena* dikurung OS; prompt hanya muncul saat model meminta keluar kurungan. Tidak ada lagi allowlist "safe command"; yang tersisa hanya pendeteksi kecil berisi `rm -f` (`core/src/exec_policy.rs`, `shell-command/src/command_safety/is_dangerous_command.rs`).
2. **Gemini memindahkan rasa aman ke policy engine** (aturan TOML berprioritas dan berjenjang) plus classifier perintah; sandbox tool-level ada tetapi **default mati** (`security.toolSandboxing=false`).
3. **Keduanya bisa keluar dengan exit 0 walau pekerjaan terhalang.** Codex `exec` menolak setiap permintaan approval manusia lalu membiarkan model lanjut; penolakan tidak menaikkan exit code. Gemini mengembalikan exit 0 bahkan ketika event `result` berisi `status:"error"` (`INVALID_STREAM`), dan `status:"success"` ketika loop terdeteksi atau hook menghentikan agen.
4. **`ask_user` → `deny` saat headless** (Gemini) adalah aturan tunggal yang benar dan mudah dijelaskan, tetapi tool-nya juga *hilang dari daftar tool model* sehingga hasilnya "agen tidak punya shell" tanpa pemberitahuan ke pemanggil.
5. **Allow-rule Codex melepas sandbox.** `decision="allow"` di `.rules` berarti "jalankan di luar sandbox", bukan sekadar "jangan tanya". Dua makna ini wajib dipisah di ghc.
6. **Auto-review (Guardian) Codex** mengganti manusia dengan sub-agen read-only, tanpa jaringan, timeout 90 dtk, pemutus arus 3 penolakan beruntun / 10 dari 50. Default hanya untuk provider OpenAI resmi, jadi *tidak otomatis* aktif untuk gateway kustom.
7. **Codex sudah mengenal gateway berkredit**: `GatewaySpendLimitExceeded`, `UsageAccountingFailed` ("retrying inference cannot settle its bill"), `usage_url`, dan `rollout_budget`; semua error biaya masuk `RetryPolicy::Never`. Ini preseden langsung untuk kredit GripHub.
8. **Codex sekarang hanya bicara Responses API** (`WireApi::Responses` satu-satunya varian). ghc dengan tiga endpoint tidak bisa mencontek lapisan kliennya.
9. **Hook Gemini gagal-terbuka** (stdout bukan JSON → "Allow") dan hook proyek baru hanya *diperingatkan lalu otomatis dipercaya*; Codex memberi hash per hook, melewati hook yang belum dipercaya, dan punya `onFailure: block`.
10. **Undo file**: Codex menghapus fitur undo (`undo` = `Stage::Removed`) dan `thread/revert` eksplisit tidak menyentuh file; Gemini punya `/rewind` (3 pilihan) dan checkpoint shadow-git (default mati). Ini celah yang bisa diisi ghc.

---

# 1. Codex CLI

## 1.1 Arsitektur

### Crate utama (±100 crate Rust; baris termasuk test)

| Lapisan | Crate | Baris | Peran |
|---|---|---|---|
| Antarmuka | `tui` | 676k | Ratatui; bicara ke app-server, bukan langsung ke core (`tui/src/app_server_session.rs`) |
| | `exec` | 18k | Mode non-interaktif; juga klien app-server (in-process, remote, atau Cloud) |
| | `cli` | 49k | Multitool `codex`, subcommand, `doctor` |
| Server | `app-server`, `app-server-protocol`, `-daemon`, `-transport`, `-client` | 243k + … | JSON-RPC v2 `thread/*`, `turn/*`, `item/*`, `fs/*`, `config/*`, `model/*` |
| Mesin | `core` | 604k | Loop agen, tool, approval, kompaksi, guardian |
| Keamanan | `sandboxing`, `linux-sandbox`, `windows-sandbox-rs`, `bwrap`, `network-proxy`, `execpolicy`, `shell-command`, `process-hardening`, `secrets` | – | Lihat 1.3 |
| Eksekusi jarak jauh | `exec-server`, `file-system`, `cloud-client` | 81k | "Environment" lokal/remote di belakang antarmuka yang sama |
| Persistensi | `rollout`, `thread-store`, `state`, `message-history`, `history` | – | JSONL + SQLite |
| Ekstensi | `ext/*` (guardian-v2/v3, memories, skills, goal, web-search, …), `hooks`, `core-plugins`, `codex-mcp`, `rmcp-client` | – | API ekstensi internal |

### Core vs UI
- Pola dasar **SQ/EQ**: UI mengirim `Submission{Op}`, core mengirim `Event{EventMsg}` (`docs/protocol_v1.md`). Satu Session, maksimum satu Task berjalan, satu Task = beberapa Turn (request model → tool → request berikutnya).
- Lapisan di atasnya **app-server JSON-RPC v2**. Hierarki stabil: **Thread → Turn → Item**. Item punya `item/started`, delta, `item/completed`. TUI, exec, IDE, Desktop, dan SDK memakai kontrak yang sama; daemon latar (`daemon_auto_start`, stable) membuat sesi bertahan lintas klien, `--no-daemon` mematikannya (`tui/src/cli.rs`).
- **Alasan [I]**: satu protokol mengunci perilaku approval agar sama di semua klien. Klien yang tidak mampu menjawab jenis approval tertentu harus menyatakan kemampuannya saat `initialize` (contoh `requiredHumanApproval`), dan jika tak ada klien mampu, perintah **ditolak** (`app-server/README.md`, "Managed human command checkpoints").
- Detail kontrak yang matang: kode error bertipe, `serverShuttingDown`, cursor halaman, replay item yang belum selesai saat reconnect (maks 20.000 karakter output), revisi optimistik untuk read-state.

### File sesi

| Data | Lokasi/bentuk | Bukti |
|---|---|---|
| Rollout | `$CODEX_HOME/sessions/<YYYY>/<MM>/<DD>/rollout-<ts>-<uuid>.jsonl`; arsip datar di `archived_sessions` | `rollout/src/recorder.rs:1755,1873` |
| Isi baris | `SessionMeta`, `ResponseItem`, `Compacted`, `TurnContext`, `TokenUsageRecord`, `WorldState`, `EventMsg`, … + `timestamp`, `ordinal` | `history/src/lib.rs:463` |
| Indeks | SQLite (`state`), dengan fallback scan file | `rollout/src/state_db.rs` |
| Kunci penulis | `thread-writer-locks/`, satu penulis per thread antarproses | `rollout/src/writer_lock.rs` |
| Riwayat prompt | `~/.codex/history.jsonl` global, append satu `write(2)`, `max_bytes` → dipangkas ke 80% | `message-history/src/lib.rs` |

Dua hal patut ditiru: `TurnContext` dan `TokenUsageRecord` ditulis per turn (audit izin dan biaya bisa direkonstruksi), dan penulis tunggal ditegakkan lewat file lock.

## 1.2 Loop agen

### System prompt
- Prompt dasar per keluarga model: `core/gpt_5_2_prompt.md` (±3.500 kata), `gpt-5.2-codex_prompt.md` (±1.200 kata), plus fallback `protocol/src/prompts/base_instructions/default.md`. Model yang dilatih untuk coding mendapat prompt lebih pendek.
- Bagian prompt panjang: Personality, AGENTS.md spec, Autonomy and Persistence, Responsiveness, Planning (dengan contoh rencana baik/buruk), Task execution, Validating your work, Ambition vs precision, Presenting your work, Tool guidelines.
- Blok developer disuntik terpisah dan bisa dimatikan satu per satu: `include_permissions_instructions`, `include_environment_context`, `include_collaboration_mode_instructions`, `include_apps_instructions` (`core/config.schema.json`). Teks izin disusun dari potongan per kebijakan × sandbox (`prompts/templates/permissions/`), sehingga model selalu tahu aturan yang sedang berlaku.

### Tool model

| Tool | Parameter inti | Batas / catatan | Sumber |
|---|---|---|---|
| `exec_command` | `cmd`*, `workdir`, `tty`, `yield_time_ms`, `max_output_tokens`, `shell`, `login`, `environment_id`, `sandbox_permissions`, `justification`, `prefix_rule`, (`additional_permissions`) | yield default 10.000 ms, rentang 250–30.000 (Windows min 10.000); output default 10.000 token | `core/src/tools/handlers/shell_spec.rs`, `core/src/unified_exec/mod.rs` |
| `write_stdin` | `session_id`*, `chars`, `yield_time_ms`, `max_output_tokens` | tulis: default 250 ms, maks 30 dtk; poll kosong 5–300 dtk | sda |
| `apply_patch` | freeform dengan grammar Lark (bukan JSON) | lihat bawah | `core/assets/tools/apply_patch.lark` |
| `update_plan` | `plan[]*{step,status}`, `explanation` | maksimum satu `in_progress`; ditolak di Plan mode | `plan_spec.rs`, `collaboration-mode-templates/templates/plan.md` |
| `request_permissions` | `permissions{network,file_system{read,write}}`, `reason` | belum stabil (`UnderDevelopment`) | `shell_spec.rs` |
| `request_user_input` | pertanyaan + opsi + `isOther` | tidak didukung di exec | `request_user_input_spec.rs` |
| `view_image`, `web_search`, `sleep`, `tool_search`, `get_context_remaining`, `new_context_window`, MCP resource | – | `tool_search` menunda skema MCP besar | `handlers/` |
| Multi-agent | `spawn_agent`, `send_message`/`send_input`, `followup_task`, `wait_agent`, `list_agents`, `interrupt_agent`, `stop_agent`/`close_agent`, `resume_agent` | v2 butuh `task_name` + `message` | `multi_agents_spec.rs` |

**Unified exec.** Satu primitif: jalankan → jika selesai sebelum `yield_time_ms`, kembalikan output + `exit_code`; jika belum, kembalikan `session_id`. Maks 64 proses, buffer 1 MiB per proses. Hasil terstruktur: `wall_time_seconds`, `exit_code`, `session_id`, `original_token_count`, `output`. Ini menghapus pembedaan foreground/background dan masalah "perintah menggantung sampai timeout".
Input ke terminal yang sudah jalan **ditinjau ulang** bila terminal itu diluncurkan dengan izin naik atau kebijakan sudah berubah (`unified_exec/stdin_approval.rs`, fitur `write_stdin_approval` stable). Tanpa ini, `bash` yang pernah disetujui jadi pintu belakang.

**Grammar apply_patch (utuh):**
```
start: begin_patch hunk+ end_patch
begin_patch: "*** Begin Patch" LF
end_patch: "*** End Patch" LF?
hunk: add_hunk | delete_hunk | update_hunk
add_hunk: "*** Add File: " filename LF add_line+
delete_hunk: "*** Delete File: " filename LF
update_hunk: "*** Update File: " filename LF change_move? change?
change_move: "*** Move to: " filename LF
change: (change_context | change_line)+ eof_line?
change_context: ("@@" | "@@ " /(.+)/) LF
change_line: ("+" | "-" | " ") /(.*)/ LF
eof_line: "*** End of File" LF
```
Tanpa nomor baris; penempatan memakai pencarian konteks (`apply-patch/src/seek_sequence.rs`). Satu patch bisa multi-file dan rename. Kelemahan untuk ghc: tool `custom/grammar` adalah fitur Responses API; model non-OpenAI kurang terlatih padanya **[I]**.

### Pemotongan output
- Dipotong di **tengah** (kepala dan ekor dipertahankan), diberi header `Warning: truncated output (original token count: N)` + `Total output lines: M` (`utils/output-truncation/src/lib.rs`).
- Estimasi token pendekatan byte; `tool_output_token_limit` mengatur anggaran saat disimpan ke riwayat; ada tambahan 20% untuk serialisasi. Detail error dibatasi 256 byte per item, 512 total.

### Kompaksi
- Pemicu: `min(config, 90% context window)` (`protocol/src/openai_models.rs:627`); opsional kompaksi pascaturn (`model_post_turn_compact_threshold_percent`).
- Dua jalur: **remote V2** bila provider mendukung, selain itu **lokal** (`core/src/tasks/compact.rs:40`). Gateway kustom jatuh ke jalur lokal kecuali kapabilitas dinyatakan **[I]**.
- Prompt lokal pendek: "CONTEXT CHECKPOINT COMPACTION… handoff summary for another LLM" (progres, batasan, langkah tersisa, data penting). Pesan user asli dipertahankan sampai 20.000 token (`compact.rs:71`), jadi instruksi manusia tidak hilang karena diringkas.
- Hook `PreCompact`/`PostCompact`; `/compact` manual tidak tersedia saat turn berjalan.

### Retry, loop, paralel, biaya

| Aspek | Perilaku | Sumber |
|---|---|---|
| Retry request | 4× (maks 100) | `model-provider-info/src/lib.rs:75-84` |
| Retry stream | 5×; idle timeout 300 dtk | sda |
| Putus koneksi | tak terbatas, backoff 5→60 dtk, pesan "Reconnecting... waiting for network" | `core/src/responses_retry.rs` |
| `Retry-After` | dihormati; memengaruhi waktu, bukan jumlah retry | sda |
| Tidak pernah di-retry | respons terminal, anggaran sesi, limit belanja API/gateway, `UsageAccountingFailed` | `protocol/src/error.rs:545` |
| Deteksi loop | **Tidak ditemukan detektor loop umum**; peredamnya circuit breaker guardian dan budget **[I]** | – |
| Paralel | RwLock: tool yang aman ambil read lock, lainnya write lock; exec, view_image, MCP `readOnlyHint` atau opt-in server | `core/src/tools/parallel.rs`, `handlers/mcp.rs:195` |
| Token | `input`, `cached_input`, `cache_write_input`, `output`, `reasoning_output` | `exec/src/exec_events.rs` |
| Anggaran | `rollout_budget`: unit = output×bobot + input-noncache×bobot, atau angka dari provider; satu gerbang untuk seluruh pohon sub-agen; model diberi pengingat sisa | `core/src/rollout_budget.rs` |

## 1.3 Keamanan

### Dua sumbu + satu peninjau

| Sumbu | Nilai | Makna |
|---|---|---|
| `approval_policy` | `on-request` (default), `never`, `granular{…}`, `untrusted` (internal; ditolak bila ditulis di config) | Kapan boleh bertanya (`protocol/src/protocol.rs:1167`, `core/src/config/mod.rs:4350`) |
| Sandbox | `read-only`, `workspace-write`, `danger-full-access`, `external-sandbox` → kini dipetakan ke **permission profile** `:read-only`, `:workspace`, `:danger-full-access` + profil kustom `[permissions.X] extends=…` | Apa yang secara fisik mungkin |
| `approvals_reviewer` | `user`, `auto_review` | Siapa yang menjawab |

`granular` memilah kategori prompt: `sandbox_approval`, `rules`, `skill_approval`, `request_permissions`, `mcp_elicitations`; `false` = langsung ditolak, bukan ditanya.
Default menurut trust: folder sudah diputuskan (trusted/untrusted) → `:workspace`; belum diputuskan → `:read-only` (`core/src/config/permissions.rs:73`). Untuk folder *untrusted*, setiap perintah tanpa allow-rule butuh approval.

### Alur keputusan sebuah perintah (`core/src/exec_policy.rs`, `tools/orchestrator.rs`)
```
cmd → pecah segmen (|, &&, ||, ;, subshell) lewat parser shell
    → cocokkan .rules (paling ketat menang: forbidden > prompt > allow)
    → tak ada aturan? heuristik:
         berbahaya (rm -f, termasuk di balik sudo/env/trap/bash -lc, maks 8 lapis)
              never → FORBIDDEN      lainnya → PROMPT
         never → ALLOW (sandbox yang menjaga)
         on-request → ALLOW, kecuali model minta require_escalated → PROMPT
    → approval (hook PermissionRequest → guardian atau manusia)
    → jalankan di sandbox → ditolak sandbox? kembalikan ke model / minta approval ulang
```
- Perintah dengan redirect, substitusi, variabel, atau wildcard **tidak** dicocokkan ke aturan prefix, supaya aturan yang disetujui tidak melebar (`prompts/templates/permissions/approval_policy/on_request.md`).
- Penolakan sandbox dideteksi secara heuristik lewat kata kunci output ("operation not permitted", "read-only file system", …) atau SIGSYS (`sandboxing/src/violation.rs`); kode sendiri menyebutnya heuristik.
- Eskalasi yang disetujui tidak pernah menghapus aturan *denied reads* (`sandboxing.rs`, `sandbox_permissions_preserving_denied_reads`).

### execpolicy (`.rules`, Starlark)
```starlark
prefix_rule(pattern=["git", ["push","fetch"]], decision="prompt",
            justification="…", match=[["git","push"]], not_match=["git status"])
host_executable(name="git", paths=["/usr/bin/git"])
```
- `match`/`not_match` adalah unit test yang divalidasi saat load. `codex execpolicy check --rules f cmd…` memberi JSON keputusan. File: `<layer>/rules/*.rules`; persetujuan permanen ditambahkan ke `default.rules`.
- **`BANNED_PREFIX_SUGGESTIONS`**: model tidak boleh mengusulkan prefix terlalu lebar (`bash`, `python3`, `node -e`, `git`, `env`, `npm run`, `sudo`, `rm`, …). Usulan juga hanya ditawarkan bila prefix itu memang akan menyetujui *semua* segmen perintah.
- Jenis keempat `prompt-user` (dari `requirements.toml` terkelola): wajib manusia, tidak bisa dipenuhi cache sesi maupun auto-review.

### Auto-review "Guardian" (`ext/guardian-reviewer`, `prompts/templates/guardian/`)
- Sub-agen dengan lingkungan sama tetapi read-only, tanpa jaringan; menilai `risk_level` (low/medium/high/critical) × `user_authorization` (unknown/low/medium/high) lalu menurunkan `outcome`. `critical` → selalu deny; `high` → butuh otorisasi ≥ medium dan lingkup sempit.
- Yang boleh membuktikan otorisasi: pesan user/developer, AGENTS.md, jawaban `request_user_input`. Output tool, skill, dan teks asisten = bukti tak tepercaya.
- Gagal/timeout 90 dtk → tidak dijalankan (`ReviewDecision::TimedOut`). Circuit breaker: 3 penolakan beruntun atau 10 dari 50 terakhir → turn diinterupsi (`circuit_breaker.rs`). `/approve` mengizinkan satu percobaan ulang dari aksi yang ditolak.
- Aktif otomatis hanya bila provider = OpenAI resmi, URL resmi, dan sandbox workspace-write (`core/src/config/mod.rs:4840`).

### Sandbox per OS

| OS | Mekanisme | Rincian |
|---|---|---|
| macOS | Seatbelt | Profil `(deny default)` terinspirasi Chrome + potongan jaringan/preferensi; `sandboxing/src/seatbelt*.sbpl` |
| Linux/WSL2 | bubblewrap + seccomp | `--ro-bind / /`, bind root tulis, namespace user/pid/net, `/proc` baru, `PR_SET_NO_NEW_PRIVS`, blokir `io_uring` dan `AF_VSOCK`; bwrap sistem dulu, lalu bundel. Landlock kini *deprecated* dan ditolak untuk kebijakan FS terbatas (`linux-sandbox/README.md`) |
| WSL1 | – | Ditolak, bukan dijalankan tanpa pagar |
| Windows | Restricted token atau mode *Elevated* (user khusus, ACL, WFP), service dan backend MXC masih dikembangkan | `windows-sandbox-rs/src/{token,acl,wfp,setup}.rs`. Bila sandbox mati, kebijakan FS dianggap tidak berlaku dan perintah wajib approval |

- **Metadata terlindungi** di dalam root tulis: `.git`, `.agents`, `.codex`, `.aws` tetap read-only (`protocol/src/permissions.rs:90`). Alasan: mencegah agen memasang git hook atau mengubah config-nya sendiri.
- Glob tak terbaca, misalnya `"**/*.env" = "none"`, dimasking; kegagalan ekspansi glob **membatalkan** pembuatan sandbox (gagal-tertutup).
- `codex sandbox -- <cmd>` menjalankan perintah apa pun di sandbox yang sama: sangat berguna untuk uji dan debug.

### Jaringan
- Default workspace-write: jaringan mati. Pilihan lanjut: proxy lokal (`network-proxy`) HTTP + SOCKS5 dengan allow/deny per domain, `*` global ditolak, IP privat ditolak walau hostname di-allow (anti DNS-rebinding), mode `limited` read-only lewat MITM, hook header, substitusi kredensial.
- Host yang belum dikenal → prompt: sekali / untuk percakapan ini / permanen / tolak. Penolakan jaringan membatalkan proses pemicu (`network_denial_cancellation_token`).

### Trust folder, managed policy, rahasia
- Trust disimpan di `[projects."<path>"].trust_level`. Folder untrusted: `.codex/config.toml`, hook, `.rules`, dan AGENTS.md proyek tidak dimuat (`config/src/loader/mod.rs`, `core/src/agents_md.rs`).
- Config proyek **tidak pernah** boleh menyetel tujuan kredensial atau perintah lokal walau trusted: `model_provider(s)`, `openai_base_url`, `notify`, `profile(s)`, `otel`, … (`PROJECT_LOCAL_CONFIG_DENYLIST`). Wajib ditiru ghc karena `base_url` jahat = kunci API bocor.
- `requirements.toml` admin membatasi nilai yang boleh dipilih (`allowed_approval_policies`, `allowed_sandbox_modes`, `allow_managed_hooks_only`, `rules`, `mcp_servers`, …).
- Rahasia: kredensial CLI di file (default), keyring, atau auto; redaksi regex untuk memori dan riwayat perintah (`secrets/src/sanitizer.rs`); proses mematikan core dump/ptrace dan membuang `LD_PRELOAD`/`DYLD_*` (`process-hardening`).
- **Celah default**: filter env `*KEY*`, `*SECRET*`, `*TOKEN*` ada, tetapi `ignore_default_excludes` default `true`, jadi env rahasia **diwariskan** ke perintah kecuali diaktifkan (`config/src/shell_environment_policy.rs:136`).

## 1.4 Sesi dan memori

| Fitur | Perilaku | Sumber |
|---|---|---|
| Resume | `codex resume [id|nama] [--last] [--all]`; picker; default disaring per cwd; bila cwd beda, tanya | `cli/src/main.rs`, `resume_picker.rs` |
| Fork | `codex fork`, `/fork`; thread baru, mewarisi approval | `exec/src/lib.rs:1955` |
| Side/BTW | percakapan sampingan dari fork tanpa mengotori thread utama; `Ctrl+/` | `tui/src/app/side.rs` |
| Backtrack | `Esc Esc` di composer kosong → pilih prompt lama → Enter → riwayat dipotong, prompt kembali ke composer | `tui/src/app_backtrack.rs` |
| Revert | `thread/revert`: hanya riwayat, "does not revert local file changes" | `app-server-protocol/.../thread.rs:1414` |
| Undo file | dihapus (`undo` Removed; `ghost_snapshot` hanya kompatibilitas) | `features/src/lib.rs:1354` |
| Arsip/hapus | `/archive`, `/delete` (konfirmasi), `codex delete --force` butuh UUID | `cli/src/main.rs` |
| Antrean | `codex queue` mengirim pesan ke sesi yang ada | `cli/src/queue_cmd.rs` |
| Worktree | `--worktree`, `/worktree`, worktree terkelola dengan batas jumlah | `worktree/src/lib.rs` |
| Recap | ringkasan otomatis saat terminal tak fokus; `/recap` | `tui/src/app/recap.rs` |

**AGENTS.md**: global `$CODEX_HOME/AGENTS.md`, lalu dari akar proyek (penanda `.git`) turun ke cwd, digabung; `AGENTS.override.md` lebih diutamakan; batas total 32 KiB; nama fallback bisa dikonfigurasi (`core/src/agents_md.rs`).

**Memori hasil generate** (stable, default mati): fase 1 mengekstrak tiap sesi idle jadi catatan (paralel, dengan lease di DB dan redaksi rahasia); fase 2 satu agen konsolidasi tanpa jaringan/approval menulis `MEMORY.md`, `memory_summary.md`, `skills/` di `~/.codex/memories` yang ber-git, bekerja dari *diff* (`memories/README.md`). `disable_on_external_context` menandai thread yang tersentuh konteks luar sebagai "polluted".

## 1.5 Ekstensibilitas

### Urutan config (rendah → tinggi) (`config/src/config_layer_source.rs`)
paket (−10) → MDM (0) → sistem `/etc/codex/config.toml` (10) → enterprise cloud (15) → user `~/.codex/config.toml` (20) → profil `<nama>.config.toml` (21) → proyek `.codex/config.toml` (25) → flag `-c`/CLI (30) → managed lama (40–50).

### Sorotan `config.toml`

| Kelompok | Kunci |
|---|---|
| Model | `model`, `model_provider`, `model_providers.<id>{base_url, env_key, auth(cmd), gateway_oauth, usage_url, model_catalog_url, request_max_retries, stream_*}`, `model_reasoning_effort`, `service_tier`, `review_model` |
| Izin | `approval_policy`, `approvals_reviewer`, `sandbox_mode`, `default_permissions`, `[permissions.<nama>]{extends, filesystem, network, credentials, workspace_roots}`, `shell_environment_policy` |
| Konteks | `model_auto_compact_token_limit(_scope)`, `tool_output_token_limit`, `project_doc_max_bytes`, `compact_prompt` |
| Ekstensi | `mcp_servers`, `hooks`, `skills`, `plugins`, `marketplaces`, `agents`, `features.*` |
| TUI | `tui.{theme, keymap, status_line, terminal_title, notifications, alternate_screen, animations, vim_mode_default, presets, …}` |
| Data | `history`, `memories`, `otel`, `analytics`, `feedback` |

`--strict-config` menggagalkan kunci tak dikenal. Setiap fitur punya `Stage` (UnderDevelopment/Experimental/Stable/Deprecated/Removed) sehingga flag lama tetap terbaca (`features/src/lib.rs`).

### MCP, hook, skill, plugin, agen
- **MCP**: stdio dan HTTP, OAuth, `required`, `enabled_tools`/`disabled_tools`, `default_tools_approval_mode`, timeout startup/tool, `supports_parallel_tool_calls`, `startup_readiness`; server opsional diberi tenggang 1.000 ms saat start; skema tool > 5.000 byte dipadatkan.
- **Hook** (14 event): `PreModelRequest`, `PostModelRequest`, `PreToolUse`, `PermissionRequest`, `PostToolUse`, `PreCompact`, `PostCompact`, `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `SubagentStart`, `SubagentStop`, `Stop`, `Interrupt`. Handler `command` atau `mcp_tool`; timeout default 600 dtk; exit 2 = blokir; `onFailure: continue|block`. `PermissionRequest`: deny mana pun menang. Hook tak dipercaya atau berubah hash-nya **tidak dijalankan** (`hooks/src/engine/discovery.rs:996`). Bypass eksplisit: `--dangerously-bypass-hook-trust`.
- **Skill**: `SKILL.md`, dipanggil `$nama`; katalog dibatasi 2% context window (maks 10.000 token).
- **Plugin/marketplace**: bundel skill + MCP + hook + app, `codex plugin`, `/plugins`, hash konten untuk trust.
- **Preset** `/presets`: prompt dan slash command tersimpan pada digit 0–9; folder custom prompt berbasis file tidak saya temukan lagi di `core`/`tui` (pencarian teks) **[I]**.
- **Sub-agen**: peran di `agents` (TOML per peran), v1 maks 6 thread kedalaman 1, v2 maks 4 serentak; approval anak muncul di UI induk dengan label thread dan tombol `o` untuk membuka.
- **Impor**: `/import` membawa setup dan chat dari Claude Code (`external-agent-migration`).
- **Cloud**: `--cloud --env <id>` membuka atau menjalankan sesi di Codex Cloud; opsi yang tak bisa ditegakkan cloud ditolak saat validasi (`utils/cli/src/cloud_options.rs`).

## 1.6 TUI Codex

### Region layar utama
```
┌──────────────────────────────────────────────────────────────┬───────────────┐
│  >_ OpenAI Codex (vX)                          header sesi    │ sidebar opsi  │
│     ~/proyek                                                  │ (file, sub-   │
│ • Saya cari tempat "Change Approved" dirender …   ← asisten   │  agen, side   │
│ • Explored                                        ← grup tool │  chat); lebar │
│   └ Search Change Approved                                    │  default 1/3  │
│     Read diff_render.rs                                       │               │
│ • Edited example.txt (+1 -1)                      ← patch     │               │
│     2 -line two                                               │               │
│     2 +line two changed                                       │               │
│ • Investigating rendering code (12s • esc to interrupt)       │               │
│ • Queued follow-up inputs                         ← antrean   │               │
│   ↳ jalankan test juga                                        │               │
│ › Ask Codex to do anything                        ← composer  │               │
│   GPT-5.6-Sol default · ~/proyek                  ← status    │               │
│   tab to queue message            98% context left ← hint     │               │
└──────────────────────────────────────────────────────────────┴───────────────┘
```
Sumber sketsa: snapshot `chatwidget_exec_and_status_layout`, `chatwidget_tall`, `apply_update_block`, `fresh_thread_header`; sidebar dari `app/sidebar*.rs` dan `tui.sidebar_width_percent` (posisi sidebar di sketsa ini **[I]**).

- **Dua mode transkrip**: fullscreen (alternate screen, scroll/seleksi/pencarian sendiri) atau inline (`--no-alt-screen`; scrollback milik terminal). `alternate_screen=auto` menghindari alt-screen pada SSH yang butuh scrollback native.
- Aktivitas eksplorasi (baca, cari, list) digabung jadi satu sel "Explored"; turn selesai dilipat (`collapse_turn_details`).
- Panduan gaya eksplisit (`tui/styles.md`): fg default untuk isi, accent untuk kontrol aktif, hijau = sukses/tambah, merah = gagal/hapus, magenta = Codex; hindari biru, kuning, hitam, putih; warna tema dicek kontrasnya terhadap latar yang benar-benar dilukis.

### Overlay approval (persis dari snapshot)
```
  Would you like to run the following command?
  Reason: <justifikasi dari model>
  $ echo hello world

› 1. Yes, proceed (y)
  2. Yes, and don't ask again for commands that start with `echo hello world` (p)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel
```

| Jenis | Pilihan |
|---|---|
| Perintah | `y` sekali · `p` prefix permanen (hanya bila prefix aman diusulkan) · `esc` tolak + beri arahan |
| Patch | `y` · `a` jangan tanya lagi untuk file ini (sesi) · `esc` |
| Jaringan | `y` sekali · `a` host ini untuk percakapan · `p` host ini seterusnya · `esc` |
| Izin tambahan | `y` turn ini · `r` turn ini + auto-review ketat · `a` sesi ini · `d` lanjut tanpa izin |
| Dari sub-agen | label `Thread: Robie [explorer]`, tombol `o` buka thread |
| Plan selesai | implementasi · bersihkan konteks lalu implementasi · tetap di Plan |

Kunci cache "untuk sesi ini" ketat: perintah = environment + executable + argv + cwd + tty + izin; patch = per file (`tools/runtimes/{unified_exec,apply_patch}.rs`). `activation_key_guard.rs` menahan tombol yang masih tertekan (jendela 1 dtk) saat tampilan berganti, supaya satu tekan Enter tidak memicu dua aksi.

### Composer

| Perilaku | Rincian |
|---|---|
| Enter saat agen bekerja | **Steer**: masuk ke turn berjalan pada batas tool berikutnya (`turn/steer`) |
| Tab saat agen bekerja | **Queue**: dikirim setelah turn selesai; saat idle Tab = submit |
| Pratinjau antrean | tiga jenis: pending steer, steer ditolak, antrean; `Shift+Left`/`Alt+Up` menarik kembali untuk diedit |
| Paste besar | ambang 1.000 karakter → `[Pasted Content N chars]`, diekspansi saat submit |
| Paste tanpa bracketed paste | mesin status `paste_burst.rs`: ledakan karakter = paste; Enter di dalamnya = baris baru, bukan submit |
| Gambar | `Ctrl+V` → placeholder; miniatur di fullscreen; `-i file` dari CLI |
| `@` | file + plugin + skill dengan tab `All / Filesystem / Plugins`; `$` = skill/app |
| `!` | mode shell hanya bila `!` diketik di awal; `!` hasil paste dianggap teks biasa |
| Riwayat | ↑/↓ campuran lintas sesi (teks) dan sesi ini (lengkap); `Ctrl+R` reverse search dengan pratinjau |
| Editor luar | `Ctrl+G`; undo draft bertingkat; mode Vim lengkap |
| Esc | tutup popup → batalkan pencarian → interupsi turn → `Esc Esc` backtrack |

### Slash command (daftar lengkap, urutan popup; `tui/src/slash_command.rs`)

| Kelompok | Perintah |
|---|---|
| Model & mode | `/model` `/presets` `/daybreak` `/plan` `/goal` `/persistent` `/voice` `/experimental` |
| Izin | `/permissions` `/approve` (ulang aksi yang ditolak auto-review) `/setup-default-sandbox` |
| Sesi | `/new` `/clear` `/resume` `/fork` `/side` `/btw` `/worktree` `/rename` `/archive` `/delete` `/compact` `/recap` `/export` `/copy` `/app` `/quit` `/exit` |
| Agen | `/agents` (command center) `/subagents` `/dot` `/ps` `/stop` (alias `/clean`) |
| Kode | `/review` `/diff` `/init` `/mention` `/ide` |
| Ekstensi | `/skills` `/hooks` `/mcp` `/apps` `/plugins` `/memories` `/import` |
| Info | `/status` `/usage` `/warnings` `/debug-config` `/pwd` (`/cwd`) `/cd` `/feedback` |
| Tampilan | `/config` `/keymap` `/vim` `/theme` `/statusline` `/title` `/raw` `/tui` `/pets` |
| Server | `/daemon` `/rc` (`/remote`) `/logout` |
| Hanya build debug | `/rollout` `/test-approval`; `/debug-m-drop`, `/debug-m-update` ("DO NOT USE") |

Tiap perintah punya matriks ketersediaan: saat turn berjalan, di side chat, saat server putus, saat thread tak bisa ditulis. Tidak boleh saat turn berjalan: `delete fork worktree init compact recap export setup-default-sandbox import review plan cd clear logout`.

### Key binding default (`tui/src/keymap.rs:2090-2430`)

| Konteks | Aksi → tombol |
|---|---|
| Global | transkrip `Ctrl+T` · cari `F3` · fokus aktivitas `F4` · peringatan `F2` · editor `Ctrl+G` · salin jawaban `Ctrl+O` · bersihkan layar `Ctrl+L` · mode raw `Alt+R` · side chat `Ctrl+/` · bantuan `?` · keluar `Ctrl+C` |
| Chat | interupsi `Esc` · effort turun `Alt+,`/`Shift+↓` · naik `Alt+.`/`Shift+↑` · edit antrean `Shift+←`/`Alt+↑` · balik `Shift+→`/`Alt+↓` · lewati pertanyaan `Ctrl+]` · suara `F8`, mute `F9` |
| Composer | kirim `Enter` · antre `Tab` · baris baru `Shift/Alt+Enter`, `Ctrl+J`, `Ctrl+M` · cari riwayat `Ctrl+R`, maju `Ctrl+S` · tempel gambar `Ctrl+V` |
| Editor | `Ctrl+A/E` awal/akhir · `Ctrl+B/F` · `Ctrl+P/N` · `Alt+B/F` kata · `Ctrl+W`, `Alt+Backspace` hapus kata · `Alt+D` · `Ctrl+U/K` · `Ctrl+Y` yank · `Ctrl+H`, `Ctrl+D` |
| Pager | `↑↓`/`jk` · `PgUp/PgDn`, `Space`, `Ctrl+B/F` · `Ctrl+U/D` · `Home/End` · `/` cari · `m` tandai markdown · `q` tutup |
| Daftar | `↑↓`, `jk`, `Ctrl+P/N`, `Ctrl+J/K` · `PgUp/PgDn` · `Enter` · `Esc` |
| Agents | `n` baru · `w` worktree · `o` resume · `f` fork · `r` rename · `x` stop · `a` arsip · `h` sembunyi · `p` pin · `Backspace` hapus · `/` cari · `Ctrl+G` kelompok · `Shift+↑↓` grup |
| Approval | `y` setuju · `a` sesi · `p` prefix · `d` deny · `Esc`/`n` tolak + arahan · `c` batal · `o` buka thread · `Ctrl+A` layar penuh |
| Vim | normal, operator, text object, search (`hjkl w b e 0 $ f F t T G x r . s D C Y P X S p d y c u Ctrl+R`) |

Tanpa default (bisa dipasang): buka agents, toggle vim, ganti mode izin, mode cepat, panel. Semua lewat `tui.keymap.<konteks>.<aksi>`, mendukung chord dan leader; konflik divalidasi saat load.

### Layar lain
**Resume picker**: pencarian, filter/sort dengan Tab, `Ctrl+O` tampilan padat, `Ctrl+E` perluas, `Ctrl+T` pratinjau transkrip.
**Agent command center** (`/agents`, `codex agents`):
```
  Agent command center  Group: Project  ⌃g
   All 6   Needs you 2   Working 1   Ready 2   Inactive 1        tab/⇧tab filter
  ─────────────────────────────────────────────────────────────────────────────
      Tasks                            Status       Updated  │ Task details
  Pinned  2                                                  │
  › ○ Current task                     Ready            now  │ ○ Ready
    ● Needs an answer                  Needs input   2h ago  │ Model / Reasoning
  /tmp/project  4                                            │ Project
    ● Failed task                      Error         1h ago  │ Prompt
  ? help · esc back · ↑/↓ move · enter open · n new
```
**/status**: model, direktori, permissions, AGENTS.md, akun, context window, batang limit, dan untuk provider dengan `usage_url`: `Monthly spend: [███████░░░…] 33% left … $3.35 of $5.00 used`.

### Render, streaming, notifikasi, aksesibilitas

| Aspek | Rincian | Sumber |
|---|---|---|
| Diff | nomor baris + `+/-`, latar per tema (truecolor `#213A2B`/`#4A221D` di gelap), palet 256/16, highlight per hunk, wrap keras; ANSI-16 hanya fg | `diff_render.rs` |
| Streaming | commit per newline; mode Smooth (1 baris/tick) ↔ CatchUp (kuras antrean) dengan histeresis; tabel dan fence ditahan sampai utuh | `streaming/` |
| Resize | transkrip di memori = sumber kebenaran; reflow didebounce 75 ms | `transcript_reflow.rs` |
| Transkrip | `Ctrl+T` detail penuh; `/export` markdown; `/raw` untuk seleksi terminal | – |
| Status line | 30+ item (`/statusline`): model, git-branch, PR, permissions, approval-mode, context, token, `thread-credits`, `estimated-thread-cost`, task-progress, provider; bisa juga dari tool MCP | `status_line_setup.rs` |
| Notifikasi | OSC 9 / OSC 777 / BEL, auto-deteksi; default hanya saat tak fokus; `notify` = perintah luar | `notifications/` |
| Tema | highlight sintaks `/theme` dengan deteksi terang/gelap | `theme_picker.rs` |
| Terminal kecil | footer runtuh bertahap (snapshot `footer_collapse_*`), kolom picker menyempit, tinggi 1–3 baris diuji agar tidak panic | snapshots |
| Aksesibilitas | deteksi screen reader sekali (450 ms) → animasi mati; `tui.animations`, `effects`; teks RTL diuji | `screen_reader.rs` |

## 1.7 CLI, headless, CI, review, instalasi, telemetri Codex

### Subcommand
`codex [PROMPT]`, `exec` (`e`; anak: `resume`, `fork`, `review`), `review`, `resume`, `fork`, `agents`, `queue`, `archive`, `unarchive`, `delete`, `login`, `logout`, `mcp`, `plugin`, `sandbox`, `doctor`, `update`, `completion`, `features`, `app` (mac/Win), `app-server`, `remote-control`, `exec-server`, `migrate-rollouts`, `migrate-nfs-db`, `debug {models,app-server,prompt-input}`; tersembunyi: `execpolicy`, `responses-api-proxy`, `git-credential`, `tcp-tunnel` (`cli/src/main.rs`). `debug prompt-input` mencetak persis apa yang dilihat model: murah dan sangat berguna.

### Flag

| Lingkup | Flag |
|---|---|
| Bersama | `-m/--model`, `-i/--image`, `-p/--profile`, `-s/--sandbox {read-only,workspace-write,danger-full-access}`, `--approve-for-me`, `--dangerously-bypass-approvals-and-sandbox` (`--yolo`), `--dangerously-bypass-hook-trust`, `-C/--cd`, `--worktree`, `--add-dir`, `--oss`, `--local-provider`, `-c key=val`, `--enable/--disable <fitur>`, `--cloud`, `--env` |
| TUI | `-a/--ask-for-approval {on-request,never}`, `--search`, `--no-alt-screen`, `--no-daemon`, `--strict-config` |
| exec | `--json`, `-o/--output-last-message`, `--output-schema`, `--ephemeral`, `--ignore-user-config`, `--ignore-rules`, `--skip-git-repo-check`, `--trust`, `--color`, `--subagents/--no-subagents`, `--approvals-reviewer`, `--web-search {disabled,cached,indexed,live}`, `--effort`, `--verbosity`, `--reasoning-summary`, `--service-tier`, `--read-memories/--no-read-memories`, `--remote`, `--strict-config` |

Daftar diambil dari definisi clap (`utils/cli/src/shared_options.rs`, `exec/src/{cli,launch_flags,conversation_options}.rs`), bukan dari menjalankan `--help`.

### Perilaku `codex exec`
- Prompt dari argumen atau stdin; bila keduanya ada, stdin dibungkus `<stdin>…</stdin>`. Bila stdin sebuah pipe yang tak pernah ditutup, proses menunggu, dan Codex mencetak "Close stdin to start the turn".
- Progres ke **stderr**, jawaban akhir ke **stdout**; `--json` = JSONL di stdout.
- Wajib di dalam repo git kecuali `--skip-git-repo-check` atau `--yolo`.
- **Setiap approval manusia ditolak** ("… approval is not supported in exec mode"), dan ada peringatan di awal bila konfigurasi memang akan meminta manusia (`exec/src/approval_warning.rs`).
- `-o FILE` diikat *sebelum* agen mulai, supaya aktivitas sandbox tidak bisa mengalihkan penulisan akhir (`exec/src/lib.rs`, komentar "Bind before starting the agent"); file tidak ditimpa bila turn terpotong.

**Event JSONL** (`exec/src/exec_events.rs`): `thread.started{thread_id}`, `turn.started`, `item.started|updated|completed{item}`, `turn.completed{usage}`, `turn.failed{error}`, `error`.
**Jenis item**: `agent_message`, `reasoning`, `command_execution{command, aggregated_output, exit_code, status: in_progress|completed|failed|declined}`, `file_change`, `mcp_tool_call`, `tool_call`, `collab_tool_call`, `sub_agent_activity`, `web_search`, `todo_list`, `error{severity?}`, `function_call_output`, `hook_prompt`.
Event ini adalah proyeksi stabil dan sengaja kecil dari app-server, bukan event internal.

**Exit code**: `0` = turn selesai; `1` = segala kegagalan (turn failed/interrupted, error fatal, config salah, output terpotong); clap memakai 2 untuk salah argumen **[I]**; `codex sandbox` meneruskan kode anak, 128+sinyal.
**Kelemahan**: penolakan approval tidak mengubah exit code; patch yang ditolak dipetakan ke `failed` di JSONL sehingga "ditolak kebijakan" ≠ "gagal teknis" tidak bisa dibedakan (`event_processor_with_jsonl_output.rs:228`).

### Review, SDK, instalasi, update, telemetri
- **Review**: `codex review` / `exec review` dengan `--uncommitted`, `--base B`, `--commit SHA [--title]`, atau instruksi bebas. Rubrik (`prompts/templates/review/rubric.md`): hanya bug yang dapat ditindak dan diperkenalkan perubahan itu, prioritas P0–P3, JSON dengan verdict "overall correctness", atribusi ke aturan AGENTS.md. Model terpisah lewat `review_model`.
- **SDK** TypeScript/Python membungkus proses CLI dan JSONL (`sdk/typescript/README.md`).
- **Instalasi**: npm/bun/pnpm/vite+, brew cask, skrip standalone, DotSlash. `codex update` memilih perintah sesuai cara instalasi (`tui/src/update_action.rs`); cek versi di latar maksimum tiap 20 jam, hasil dari cache.
- **`codex doctor`**: instalasi, config, auth, jaringan, sandbox, disk, terminal, git, inventaris thread.
- **Telemetri**: OTEL (log/trace/metrik) opsional; metrik default ke Statsig mengikuti `analytics.enabled`; prompt tidak dilog kecuali `log_user_prompt`.

---

# 2. Gemini CLI

## 2.1 Arsitektur

| Paket | Peran |
|---|---|
| `packages/core` | Klien model, loop, tool, scheduler, policy, sandbox, hook, sesi, telemetri |
| `packages/cli` | Ink/React UI, config, slash command, non-interaktif, ACP |
| `packages/sdk` | API `agent/session/tool/skills` untuk embedding |
| `packages/a2a-server` | Server Agent2Agent HTTP dengan persistensi |
| `packages/devtools`, `vscode-ide-companion`, `test-utils` | Inspektur, diff di VS Code, rig uji |

- Batas core/UI: `GeminiClient.sendMessageStream()` menghasilkan **async generator event** (`Content`, `Thought`, `ToolCallRequest`, `LoopDetected`, `InvalidStream`, `MaxSessionTurns`, `AgentExecutionStopped/Blocked`, `Error`, …). Konfirmasi tool lewat **message bus** (`confirmation-bus/`) sehingga UI, ACP, dan IDE bisa menjawab dari jalur berbeda. Tidak ada app-server tunggal; IDE memakai ACP (`--acp`).
- `Scheduler` (`core/src/scheduler/`): status `validating → scheduled → executing → success/error/cancelled` dengan state manager terpisah. Ada migrasi ke `AgentSession` di balik flag `experimental.adk`.
- **Sesi**: `~/.gemini/tmp/<project_hash>/chats/session-<ts>-<id>.jsonl` (format `.json` lama dibaca), dengan pesan, tool call + hasil, thought, token per pesan, `summary`, `directories`, jenis main/subagent (`services/chatRecordingTypes.ts`). Retensi otomatis 30 hari.
- **Kekuatan rekayasa**: snapshot test per ukuran terminal, `evals/`, `memory-tests/`, `perf-tests/`, `--fake-responses`/`--record-responses` untuk uji deterministik.

## 2.2 Loop agen

### System prompt (`core/src/prompts/snippets.ts`)
Rakitan fungsi `render*`: Preamble, Core Mandates (Security, Context Efficiency, Engineering Standards), Sub-Agents, Skills, Hook Context, Primary Workflows (Research → Strategy → Execution, "Validation is the only path to finality", batas 3 percobaan lalu evaluasi ulang), Operational Guidelines, Sandbox, YOLO, Git, memori user, Plan. Ada varian untuk model lama (`snippets.legacy.ts`), deskripsi tool per keluarga model (`tools/definitions/model-family-sets/`), dan prompt bisa diganti penuh dengan file [D: `docs/cli/system-prompt.md`].

### Tool

| Tool | Parameter | Batas / perilaku |
|---|---|---|
| `run_shell_command` | `command`*, `description`, `dir_path`, `is_background`, (`additional_permissions`) | `bash -c`, `GEMINI_CLI=1`; mati bila 300 dtk tanpa output (`tools.shell.inactivityTimeout`); PTY interaktif, fokus `Tab`; buffer 16 MB |
| `read_file` | `file_path`*, `start_line`, `end_line` | 2.000 baris, 2.000 kar/baris, 20 MB; teks, gambar, audio, PDF |
| `read_many_files` | `include`*, `exclude`, `recursive`, `useDefaultExcludes` | dipakai oleh `@` |
| `grep_search` | `pattern`*, `dir_path`, `include_pattern`, `exclude_pattern`, `names_only`, `fixed_strings`, `context/after/before`, `no_ignore`, `max_matches_per_file`, `total_max_matches` | default 100 hasil, 30 dtk, ripgrep |
| `glob`, `list_directory` | pola, ignore, git-aware | – |
| `replace` | `file_path`*, `instruction`, `old_string`*, `new_string`*, `allow_multiple` | strategi `exact → flexible → regex → fuzzy` (≤10% beda tertimbang) + koreksi LLM (default mati) |
| `write_file` | `file_path`*, `content`* | menolak placeholder "rest of code…" (`omissionPlaceholderDetector.ts`) |
| `web_fetch` | `prompt` berisi URL | 10 dtk, 250.000 kar, 10 request/menit/host, IP privat ditolak |
| `google_web_search` | `query` | pencarian di sisi Google |
| `ask_user` | `questions[]{question, header, type, options, multiSelect}` | `deny` saat headless |
| `write_todos`, `update_topic`, `enter/exit_plan_mode`, `activate_skill`, `get_internal_docs`, `invoke_agent`, `tracker_*`, resource MCP | – | `update_topic` mengelompokkan aktivitas untuk UI |

Setiap tool diberi parameter **`wait_for_previous`**, jadi model sendiri menyatakan ketergantungan.

### Output, konteks, kompresi

| Mekanisme | Nilai | Sumber |
|---|---|---|
| Truncation tool | > 40.000 karakter → **disimpan penuh ke file** `tool-outputs/…txt`, model diberi potongan + path | `config.ts:487`, `utils/fileUtils.ts` |
| Masking output lama | lindungi 50k token terbaru dan turn terakhir; jalan bila ≥30k token bisa dipangkas | `context/toolOutputMaskingService.ts` |
| Kompresi | pada 50% context window; sisakan 30% terakhir; anggaran 50k token untuk hasil tool | `context/chatCompressionService.ts` |
| Bentuk ringkasan | XML `<state_snapshot>`: overall_goal, active_constraints, key_knowledge, artifact_trail, file_system_state, recent_actions, task_state; prompt berisi aturan anti-injeksi | `prompts/snippets.ts:898` |
| Verifikasi | **panggilan kedua** "apakah ada yang hilang?" sebelum dipakai | `chatCompressionService.ts:836` |
| Pengaman | ringkasan kosong atau justru lebih besar → dibatalkan, riwayat lama dipakai | sda |

Kompresi verifikasi ganda mahal di gateway berbayar; pengamannya (kosong/membengkak) gratis dan wajib ditiru.

### Deteksi loop (`services/loopDetectionService.ts`)
1. Tool call identik 5× berturut; 2. potongan teks 50 karakter berulang 10×; 3. setelah 30 turn, LLM menilai tiap 5–15 turn (ambang keyakinan 0,9, dicek ulang model kedua).
Deteksi pertama → sisipkan umpan balik ke model (`_recoverFromLoop`); kedua → event `LoopDetected` dan berhenti (`core/client.ts:835`); UI menawarkan mematikan deteksi untuk sesi ini.

### Retry, model, token
- Retry 10× (backoff 5–30 dtk) untuk 429/499/5xx dan error jaringan; retry tengah-stream 3×; nudge khusus untuk respons kosong atau hanya berpikir.
- Kuota habis → kebijakan rantai fallback model (`modelChains`) atau dialog; **AI Credits** (`billing.overageStrategy`: `ask|always|never`) dengan dialog "Use AI Credits / Manage / Switch to flash / Stop".
- Router: classifier memilih Pro/Flash; Plan memakai Pro, implementasi Flash.
- Token per pesan: input, output, cached, thoughts, tool, total; `/stats model|tools|heatmap`.
- Batas 100 turn per prompt (`MAX_TURNS`, `core/client.ts:87`); `model.maxSessionTurns` default −1.

### Paralelisme
Tool berurutan yang paralelizable digabung satu batch: validasi/konfirmasi paralel, eksekusi baru mulai setelah **semua** siap. Edit tidak pernah paralel (`utils/tool-utils.ts:29`).

## 2.3 Keamanan

### Mode approval

| Mode | Perilaku | Cara |
|---|---|---|
| `default` | baca bebas; tulis, shell, fetch, skill → tanya | – |
| `autoEdit` | edit dan `web_fetch` bebas; checker `allowed-path` menjaga batas workspace | `Shift+Tab` |
| `plan` | hanya baca + tulis `.md` di folder plans; keluar lewat `exit_plan_mode` | `Shift+Tab`, `/plan` |
| `yolo` | semua boleh | `Ctrl+Y` atau flag; **tidak bisa** lewat settings; bisa dilarang admin |

Folder untrusted memaksa mode kembali ke `default` (`cli/src/config/config.ts:839`).

### Policy engine (`core/src/policy/`, `docs/reference/policy-engine.md`)
```toml
[[rule]]
toolName = "run_shell_command"
commandPrefix = ["npm test", "git status"]
decision = "allow"            # allow | deny | ask_user
priority = 100                # 0–999 dalam tier
modes = ["default","autoEdit"]
interactive = false           # hanya headless
denyMessage = "…"             # dikirim ke model & user
allowRedirection = false
```
- `final = tier + priority/1000`; tier Default 1 < Extension 2 < Workspace 3 (nonaktif) < User 4 < Admin 5. Prioritas tertinggi menang (first match), **bukan** paling ketat menang.
- Pencocok lain: `mcpName`, `toolAnnotations`, `subagent`, `argsPattern` (RE2, waktu linear, ukuran kompilasi dibatasi).
- `deny` tanpa `argsPattern` → tool disembunyikan dari model. Ekstensi tidak boleh menyumbang `allow`/`yolo`.
- Direktori admin harus milik root dan tidak world-writable, jika tidak **diabaikan** (bukan digagalkan: kelemahan).
- "Always allow" disimpan ke `~/.gemini/policies/auto-saved.toml`, berlaku pada mode saat ini dan yang lebih longgar; opsi ini default tersembunyi (`enablePermanentToolApproval=false`).

### Analisis perintah shell (`policy-engine.ts`, `sandbox/utils/commandSafety.ts`)
1. Parse AST; gagal parse → default (`ask_user`; `deny` di headless).
2. Tiap sub-perintah dan muatan di balik wrapper (`bash -c`, dsb.) dicek rekursif; kedalaman berlebih → gagal-tertutup.
3. Redirection atau command substitution menurunkan `allow` → `ask_user` kecuali aturan mengizinkan eksplisit.
4. cwd di luar workspace, `git` di folder untrusted, atau perintah berbahaya (`rm -rf`, `ln -s`, `find -exec/-delete`, `rg --pre`, subperintah git tertentu) → `ask_user`.
5. Perintah baca terkenal (`cat ls grep head wc …`) naik ke `allow` hanya bila semua path di dalam workspace dan tanpa ekspansi shell.
6. **Build File Protection**: mengedit file build selalu butuh konfirmasi, dan `deny` di headless, di luar aturan biasa.
7. Checker keselamatan (termasuk *Conseca*, LLM opsional, default mati) hanya boleh memperketat; bila melempar error → `deny`.

### Sandbox

| Jenis | Isi | Default |
|---|---|---|
| Proses penuh (`-s`, `GEMINI_SANDBOX`) | macOS Seatbelt 6 profil (`permissive-open` … `strict-proxied`), Docker/Podman, gVisor `runsc`, LXC | mati |
| Per tool (`security.toolSandboxing`) | Linux bwrap `--unshare-all --die-with-parent --new-session` + seccomp; macOS profil `(deny default)`; Windows restricted token + Job Object + integrity level Low | **mati** [!] |

- Sandbox per tool: `.gitignore`, `.geminiignore`, `.git` dilindungi; `.env` dan `.env.*` disembunyikan penuh (`services/sandboxManager.ts:198`). Kedua ide ini bagus.
- **Sandbox expansion**: penolakan atau kebutuhan proaktif (`npm install`) memunculkan dialog izin jaringan/path tertentu untuk satu kali jalan.
- Seatbelt default `permissive-open` mengizinkan jaringan. Efek samping Windows: label integritas *Low* menetap di file [D].

### Trust folder, env, rahasia
- Dialog trust memindai dulu dan **menampilkan** command, MCP, hook, skill, override setting, serta peringatan (`FolderTrustDiscoveryService.ts`). Pilihan: folder ini, folder induk, atau tidak. Disimpan di `~/.gemini/trustedFolders.json`.
- Untrusted: settings, `.env`, MCP, command, hook proyek mati; headless → keluar 55 dengan instruksi `--skip-trust`.
- Env: redaksi default mati, tetapi **mode ketat otomatis menyala di GitHub Actions** (`GITHUB_SHA`): hanya allowlist; pola nama (`TOKEN|SECRET|KEY|AUTH|…`) dan pola nilai (kunci privat, token GitHub, URL berkredensial) dibuang (`environmentSanitization.ts`). Ekstensi/MCP selalu mendapat env tersaring [D].
- Kredensial di keychain dengan fallback file terenkripsi (`keychainService.ts`, `fileKeychain.ts`).

## 2.4 Sesi dan memori

| Fitur | Perilaku | Sumber |
|---|---|---|
| Resume | `--resume [latest|indeks|UUID]`, `/resume` browser (cari `/`, sort `s`, hapus `x`), `--list-sessions`, `--delete-session`, `--session-file`, `--session-id` | `cli/src/config/config.ts`, `SessionBrowser.tsx` |
| Checkpoint obrolan | `/resume save|resume|delete|list|share <tag>` (alias `/chat`) | `chatCommand.ts` |
| Rewind | `Esc Esc` atau `/rewind`: pilih prompt, lihat jumlah file berubah, lalu **obrolan+file**, **obrolan saja**, **file saja**, atau batal | `RewindViewer.tsx`, `RewindConfirmation.tsx` |
| Batas rewind | hanya edit dari tool edit agen; tidak mencakup shell atau edit manual | [D] `docs/cli/rewind.md` |
| Checkpoint file | shadow git di `~/.gemini/history/<hash>` sebelum tool tulis; `/restore [id]` mengembalikan file + obrolan + mengusulkan ulang tool call; **default mati** | `services/gitService.ts` |
| Fork | tidak ada perintah fork eksplisit yang saya temukan; checkpoint bertag adalah penggantinya **[I]** | – |
| Worktree | `-w`, eksperimental, `.gemini/worktrees/` | [D] |
| Keluar bersih | `/quit --delete` menghapus riwayat sesi | [D] |

**GEMINI.md**: global → workspace dan induknya (sampai `.git`) → **JIT**: saat tool menyentuh folder, GEMINI.md di sana ikut dimuat (`tools/jit-context.ts`). Impor `@file.md`. `context.fileName` dapat diisi `AGENTS.md`. `/memory show|list|reload`.
**Auto Memory** (eksperimental): menambang sesi idle ≥3 jam dengan ≥10 pesan, menghasilkan `.patch` dan draft `SKILL.md` ke **inbox** yang harus disetujui (`/memory inbox`). Lebih aman daripada penulisan langsung ala Codex.

## 2.5 Ekstensibilitas

**settings.json**: sistem, user, workspace, dengan override admin; kelompok: `general`, `output`, `ui`, `ide`, `privacy`, `telemetry`, `billing`, `model`, `modelConfigs`, `agents`, `context`, `tools`, `mcp`, `security`, `advanced`, `experimental`, `extensions`, `skills`, `hooksConfig`, `hooks`, `contextManagement`, `admin` (`schemas/settings.schema.json`). Ada `/settings` dengan pencarian dan validasi; skema JSON dipublikasikan untuk editor.
Tidak ada "profile" bernama seperti Codex; padanannya alias model dan file `--policy`.

| Ekstensi | Rincian |
|---|---|
| MCP | stdio/HTTP/SSE, OAuth, `includeTools`/`excludeTools`, `trust`; prompt MCP jadi slash command; `gemini mcp add|remove|list|enable|disable` |
| Hook (11 event) | `BeforeTool`, `AfterTool`, `BeforeAgent`, `AfterAgent`, `BeforeModel`, `AfterModel`, `BeforeToolSelection`, `SessionStart`, `SessionEnd`, `Notification`, `PreCompress`. Exit 0/2/lain; timeout 60 dtk; bisa mengganti request, memberi respons sintetis, menyaring tool, `tailToolCallRequest`. `gemini hooks migrate` untuk hook Claude Code |
| Skill | `SKILL.md`; built-in < extension < user < workspace; alias `.agents/skills`; aktivasi butuh persetujuan |
| Command kustom | `.gemini/commands/**/*.toml` (`git/commit.toml` → `/git:commit`), `{{args}}` (di-escape di dalam `!{…}`), `!{shell}` dengan konfirmasi, `@{file}` |
| Extension | `gemini-extension.json`: MCP, konteks, command, hook, skill, agent, policy, tema, setting (rahasia ke keychain). Update meminta persetujuan ulang bila **isi apa pun** selain `version` berubah |
| Sub-agen | Markdown + frontmatter (`tools`, `model`, `max_turns` 30, `timeout_mins` 10, `mcpServers` terisolasi); bawaan `codebase_investigator`, `cli_help`, `generalist`, `browser_agent` (mati); tanpa rekursi; remote lewat A2A |

**Catatan trust hook [!]**: dokumen bilang hook yang berubah dianggap untrusted dan "you will be warned before it executes". Kode menampilkan peringatan "These hooks will be executed", lalu langsung menyimpannya sebagai tepercaya (`hooks/hookRegistry.ts:140-165`). Pagarnya hanya trust folder.

## 2.6 TUI Gemini

### Region layar utama
```
 ▝▜▄  GEMINI  (banner ASCII, bisa disembunyikan)
 Tips for getting started: …
 > Can you edit InputPrompt.tsx for me?              ← pesan user (blok berlatar)
 ✦ jawaban …
 ╭──────────────────────────────────────────────╮
 │ ✓ ReadFile …                                  │    ← grup tool berbingkai
 ╰──────────────────────────────────────────────╯
 [panel background shell, Ctrl+B]
 Queued (…)   Todo tray (Ctrl+T)   Toast
 Thinking … (esc to cancel, 12s)          ? for shortcuts
 ──────────────────────────────────────────────────
 Shift+Tab to accept edits               3 GEMINI.md files
 >   Type your message or @path/to/file
  workspace (/directory)   sandbox      /model        context
  ~/project                no sandbox   gemini-pro    14% used
```
Sumber: `layouts/DefaultAppLayout.tsx`, `components/Composer.tsx`, snapshot `App`, `Composer`, `Footer`; teks status di baris loading disederhanakan **[I]**.
Urutan pasti Composer: antrean → todo → bantuan shortcut → toast → StatusRow → detail error (F12) → input → footer.

- Render Ink/React. Bila UI dinamis setinggi terminal, Ink menggambar ulang semua `<Static>`; karena itu tinggi dibatasi `terminalHeight − 1` dan dipotong dari atas agar input tetap terlihat (`DefaultAppLayout.tsx`). ghc yang memakai pi TUI tidak otomatis bebas dari kelas masalah ini.
- Mode: inline (default) atau `ui.useAlternateBuffer` (scrollbar, mouse, sticky header, copy mode `F9`).
- **UI minimal vs penuh**: `Tab Tab`, pilihan diingat.

### Dialog approval
```
╭──────────────────────────────────────────────╮
│  6 - const oldLine6 = true;                   │
│  6 + const newLine6 = true;                   │
╰──────────────────────────────────────────────╯
Apply this change?
● 1. Allow once
  2. Allow for this session
  3. Allow for this file in all future sessions ~/.gemini/policies/auto-saved.toml
  4. Modify with external editor
  5. No, suggest changes (esc)
```

| Sifat | Rincian |
|---|---|
| Edit | diff penuh **di dalam dialog**, bisa diubah di editor sebelum disetujui |
| Shell | tiap sub-perintah ditampilkan terpisah, disorot sintaks |
| MCP | "tool ini" atau "semua tool server ini" untuk sesi |
| URL | bila URL sebenarnya beda dari yang tertulis, daftar URL asli ditampilkan |
| Anti-spoof | karakter BiDi dibuang dari nama tool/server |
| Untrusted | opsi "always" hilang; hanya "Allow once" |
| Fokus | composer diciutkan saat menunggu (`ui.collapseDrawerDuringApproval`) |
| **Risiko** | isi panjang dipotong **di atas** (`... 19 hidden (Ctrl+O) ...`): awal perintah justru tersembunyi. ghc harus selalu menampilkan awal dan ekor |

### Composer dan input

| Perilaku | Rincian |
|---|---|
| Enter saat bekerja | default diantre; bila `experimental.modelSteering` aktif menjadi "steering hint"; slash command yang aman-konkuren tetap jalan (`AppContainer.tsx`, `handleFinalSubmit`) |
| Tab | antre pesan / terima saran / pindah fokus ke shell interaktif |
| Antrean | semua pesan digabung dengan dua baris baru lalu dikirim sekaligus saat idle (`useMessageQueue.ts`); `popAllMessages` mengembalikannya ke composer |
| Paste | > 5 baris atau > 500 karakter → `[Pasted Text: N lines]`, buka/tutup dengan `Ctrl+O` |
| Gambar | `Ctrl+V`, seret file, `@gambar.png` |
| `@` | file, folder, resource MCP, sub-agen; git-aware, fuzzy |
| `!` | `!cmd` atau `!` untuk menahan mode shell; ada completion shell |
| Riwayat | ↑/↓, `Ctrl+P/N`, `Ctrl+R` (Tab menerima, Enter mengirim) |
| Undo | `Ctrl/Cmd/Alt+Z`, redo dengan Shift |
| `Esc Esc` | bersihkan input; bila kosong → rewind |

### Slash command (lengkap dari `BuiltinCommandLoader.ts` + `docs/reference/commands.md`)

| Kelompok | Perintah |
|---|---|
| Sesi | `/chat` `/resume` (`list save resume delete share debug`) `/clear` `/compress` `/copy` `/export-session` `/restore` `/rewind` `/quit` (`/exit`, `--delete`) |
| Mode & izin | `/plan [goal]` `/plan copy` `/policies list` `/permissions trust` |
| Model & biaya | `/model manage|set` `/stats session|model|tools|heatmap` `/upgrade` `/auth` |
| Konteks | `/memory show|list|reload|inbox` `/init` `/directory add|show` |
| Ekstensi | `/mcp` `/extensions` `/skills` `/hooks` `/agents` `/commands` `/tools [desc]` |
| Shell | `/shells` (`/bashes`, kode: `tasks`) |
| Tampilan | `/theme` `/settings` `/footer` `/editor` `/vim` `/terminal-setup` `/shortcuts` `/voice` |
| Lain | `/about` `/help` (`/?`) `/docs` `/bug` `/bug-memory` `/privacy` `/ide` `/setup-github` `/gemma`; internal: `/profile` `/oncall` `/corgi` |

### Key binding (`docs/reference/keyboard-shortcuts.md`, dibuat otomatis dari kode)

| Kelompok | Tombol |
|---|---|
| Dasar | `Enter` konfirmasi · `Esc`/`Ctrl+[` batal · `Ctrl+C` batalkan/keluar · `Ctrl+D` keluar bila kosong |
| Kursor | `Ctrl+A`/`Home`, `Ctrl+E`/`End` · panah · `Ctrl+F` · `Ctrl/Alt+←→`, `Alt+B/F` |
| Edit | `Ctrl+K/U` · `Ctrl+C` kosongkan · `Ctrl+W`, `Ctrl/Alt+Backspace` · `Alt+D` · `Ctrl+H` · `Ctrl+D` · undo/redo |
| Gulir | `Shift+↑↓` · `PgUp/PgDn` · `Ctrl/Shift+Home/End` |
| Riwayat | `Ctrl+P/N` · `Ctrl+R` · `Tab` terima |
| Saran/dialog | `↑↓`, `Ctrl+P/N`, `jk` · `Tab`/`Shift+Tab` · angka memilih langsung |
| Input | `Enter` kirim · `Tab` antre · baris baru `Ctrl/Cmd/Alt/Shift+Enter`, `Ctrl+J`, `\`+Enter · editor `Ctrl+G` · tempel `Ctrl/Cmd/Alt+V` |
| App | `F12` konsol error · `Ctrl+T` todo · `F4` konteks IDE · `Alt+M` markdown mentah · `F9` copy mode · `Ctrl+S` mouse · **`Ctrl+Y` YOLO** · `Shift+Tab` ganti mode · `Ctrl+O` buka/tutup · `Ctrl+L` bersihkan · `Ctrl+Z` suspend · `Tab`/`Shift+Tab` fokus shell · `Space` tahan untuk suara |
| Background | `Ctrl+B` tampil · `Ctrl+L` daftar · `Ctrl+K` hentikan · `Esc`, `Enter`, `Tab` |
| Debug | `F6/F7` rekam · `F8` dump frame |
| Vim | NORMAL/INSERT, count, `dd cc dw cw D C x r ~ f F t T ; , yy p P u .` |

Kustom lewat `keybindings.json` (`command`, `key`/`keys`, awalan `-` untuk melepas). `Ctrl+Y` untuk YOLO satu tekan tanpa konfirmasi adalah desain yang **harus dihindari**.

### Render dan lainnya

| Aspek | Rincian |
|---|---|
| Diff | nomor baris, `+/-`, pemisah `════` antar-hunk, highlight; file baru tampil polos |
| Streaming | markdown dipecah ke bagian statis; `incrementalRendering`; pemantau flicker (`useFlickerDetector`) |
| Output tool | mode padat default (`ui.compactToolOutput`), `Ctrl+O` membuka |
| Footer | 12 item (`workspace git-branch sandbox model-name context-used quota memory-usage session-id hostname auth code-changes token-count`), `/footer` untuk memilih; `<80` kolom → sempit |
| Notifikasi | OSC 9 → BEL, default mati; judul jendela dengan ikon ◇ siap / perlu aksi |
| Tema | 10 gelap + 7 terang + varian buta warna GitHub + no-color; ikut latar terminal; tema dari ekstensi |
| Aksesibilitas | `--screen-reader`: layout khusus (Notifications, Footer, Main, Composer tanpa bingkai), teks polos |
| Ringkasan keluar | tool call, tingkat sukses, waktu API vs tool, token per model, perintah resume |

## 2.7 CLI, headless, CI, instalasi, telemetri Gemini

**Flag** (`cli/src/config/config.ts:285-560`): `-m`, `-p/--prompt`, `-i/--prompt-interactive`, `-w/--worktree`, `-s/--sandbox`, `-y/--yolo` (deprecated), `--approval-mode {default,auto_edit,yolo,plan}`, `--policy <file…>`, `--admin-policy`, `--skip-trust`, `--allowed-tools` (deprecated), `--allowed-mcp-server-names`, `-e/--extensions`, `-l/--list-extensions`, `--list-models`, `-r/--resume`, `--session-file`, `--session-id`, `--list-sessions`, `--delete-session`, `--include-directories`, `--screen-reader`, `-o/--output-format {text,json,stream-json}`, `--raw-output`, `--accept-raw-output-risk`, `--acp`, `--fake-responses`, `--record-responses`, `-d`.
**Subcommand**: `mcp`, `extensions`, `skills`, `hooks`, `gemma`, `models`; `update` hanya terlihat di dokumen [D], tidak saya temukan di registrasi yargs.

**Pemicu headless** (`core/src/utils/headless.ts`): `CI=true`/`GITHUB_ACTIONS=true`, stdin atau stdout bukan TTY, atau `-p`.
Teks keluaran model dibersihkan dari ANSI secara default (anti-injeksi terminal); `--raw-output` memunculkan peringatan.

| Format | Isi |
|---|---|
| `json` | `{session_id, response, stats, error?, warnings?}` |
| `stream-json` | `init{session_id,model}`, `message{role,content,delta}`, `tool_use{tool_name,tool_id,parameters}`, `tool_result{status,output,error}`, `error{severity}`, `result{status,error?,stats}`; semua ber-`timestamp` |

**Exit code** (kode: `core/src/utils/errors.ts`, `exitCodes.ts`; dokumen hanya menyebut 0, 1, 42, 53 [!])

| Kode | Arti | Kode | Arti |
|---|---|---|---|
| 0 | "sukses" (lihat catatan) | 53 | batas turn |
| 1 | umum/API | 54 | tool fatal (hanya disk penuh) |
| 41 | autentikasi | 55 | workspace tidak dipercaya |
| 42 | input | 129/130/143 | SIGHUP/SIGINT/SIGTERM |
| 44 | sandbox | | |
| 52 | config (termasuk YOLO dilarang) | | |

**Catatan kejujuran** (`cli/src/nonInteractiveCli.ts:385-715`, `gemini.tsx:1063`): setelah `runNonInteractive` kembali, proses selalu keluar 0. Akibatnya:

| Kejadian | `result.status` | Exit |
|---|---|---|
| Loop terdeteksi, agen berhenti | `success` (+ event `error` severity warning) | 0 |
| Hook/kebijakan menghentikan agen | `success` | 0 |
| `MaxSessionTurns` dari dalam klien | `success` (+ event `error`) | 0 |
| Respons kosong, diblokir safety, token habis (`InvalidStream`) | `error` (tanpa field `error`) | **0** |
| Tool ditolak kebijakan | `tool_result.status=error`, lanjut | 0 |
| Batas turn di loop luar | `error` | 53 |

**CI**: `/setup-github` memasang GitHub Action untuk triase dan review PR; aturan bawaan melarang membaca `gha-creds-*.json`. Tidak ada perintah review lokal bawaan; review lewat Action atau ekstensi **[I]**.
**Instalasi/update**: npm global, npx, brew, biner SEA; auto-update default hidup dengan perintah sesuai cara instalasi; kanal nightly/preview/stable.
**Telemetri**: OpenTelemetry default mati (tapi `logPrompts` default `true` bila dinyalakan); statistik penggunaan ke Google default **hidup** (`privacy.usageStatisticsEnabled`).

---

# 3. Perbandingan

| Dimensi | Codex | Gemini | Lebih kuat |
|---|---|---|---|
| Bahasa/UI | Rust, Ratatui | TypeScript, Ink | Gemini lebih dekat ke stack ghc/pi |
| Kontrak core↔UI | JSON-RPC Thread/Turn/Item, satu untuk semua klien | generator event + message bus + ACP | Codex |
| Wire API | Responses saja | Gemini API | tidak ada yang cocok langsung untuk ghc |
| Tool edit | `apply_patch` bertata bahasa, multi-file | `replace` dengan 4 strategi | Gemini untuk model campuran; Codex untuk GPT |
| Shell | satu primitif yield + session | jalankan + background + fokus PTY | Codex |
| Output panjang | potong tengah | simpan penuh ke file, beri path | Gemini |
| Kompaksi | 90%, prompt ringkas, jaga pesan user | 50%, skema XML, verifikasi ganda, tolak bila membengkak | gabungan |
| Loop | budget + breaker | 3 detektor | Gemini |
| Biaya | budget pohon agen, error belanja terminal, tampilan spend | dialog overage, `/stats`, heatmap | Codex di mesin, Gemini di dialog |
| Sandbox | selalu aktif secara default, 3 OS, proxy domain | opsional | Codex |
| Kebijakan | Starlark prefix, paling ketat menang, unit test inline | TOML deklaratif, prioritas/tier, mode, `interactive`, `denyMessage` | format Gemini, semantik Codex |
| Parsing shell | segmen, hanya literal yang cocok aturan | AST rekursif + redirect/substitusi | setara, saling melengkapi |
| Peninjau otomatis | Guardian matang | Conseca eksperimental | Codex |
| Trust | default read-only sampai diputuskan; denylist config proyek | dialog dengan daftar temuan | gabungan |
| Hook | hash + tidak jalan sebelum dipercaya + `onFailure` | lebih banyak titik model; gagal-terbuka | Codex |
| Rewind file | tidak ada | ada, 3 pilihan | Gemini |
| Memori otomatis | otomatis, konsolidasi | inbox persetujuan | Gemini untuk kepercayaan |
| Headless | event kecil stabil, `--output-schema`, `-o`, `--ephemeral` | exit code bertingkat, `init`/`result`, `--policy` | gabungan |
| Kejujuran exit code | semua kegagalan = 1, penolakan tak terlihat | kategori rinci, tetapi banyak kasus gagal = 0 | keduanya kurang |
| Beban kompleksitas | ±260 entri flag fitur (termasuk yang Removed), ±68 slash command | ±47 file command, banyak setting eksperimental | keduanya terlalu besar untuk v1 ghc |

---

# 4. Apa yang membuat headless dan approval bisa dipercaya

## 4.1 Prinsip yang terbukti di kode

| # | Prinsip | Dari | Alasan |
|---|---|---|---|
| 1 | Pagar fisik dulu, prompt kemudian | Codex | Prompt yang sering muncul melatih user menekan "ya" |
| 2 | Tidak ada manusia → tolak, jangan tunggu, jangan luluskan | keduanya | Headless tidak boleh menggantung atau melebar |
| 3 | Tak bisa dianalisis → perketat | Gemini (parse gagal), Codex (glob gagal) | Kegagalan parser adalah jalur serangan |
| 4 | Persetujuan terikat pada aksi persis | Codex (kunci cache argv+cwd+tty+izin) | "Always allow bash" = tanpa pagar |
| 5 | Model tak boleh mengusulkan aturan terlalu lebar | Codex `BANNED_PREFIX_SUGGESTIONS` | Injeksi lewat usulan prefix |
| 6 | Isi repo tidak boleh memilih tujuan kredensial | Codex denylist | `base_url` jahat mencuri kunci |
| 7 | Agen tak bisa mengubah pagarnya sendiri | Codex metadata read-only | git hook, config, aturan |
| 8 | Proses lama tidak mewarisi persetujuan baru | Codex `stdin_approval` | Terminal interaktif = saluran samping |
| 9 | Checker tambahan hanya boleh memperketat; error → deny | Gemini | Komposisi aman |
| 10 | Peninjau LLM: bukti otorisasi hanya dari user, ada timeout dan pemutus arus | Codex | Mencegah agen "membujuk" peninjau |
| 11 | Dialog menunjukkan yang sebenarnya dieksekusi, tanpa karakter tipuan | Gemini | User menyetujui realita |
| 12 | Peringatan di awal bila config tak cocok dengan mode | Codex `approval_warning` | Gagal cepat, bukan di menit ke-20 |

## 4.2 Usulan kontrak headless ghc (rekomendasi saya, bukan temuan)

**Aturan keputusan:** `ghc exec` tidak pernah bertanya. Default `workspace` + jaringan mati + kebijakan `never-ask`. Bila butuh lebih, user memberi `--policy ci.toml` atau `--allow 'npm test'`. Tidak ada tool yang hilang diam-diam: tool yang dilarang tetap diumumkan di event awal.

| Exit | Arti | Kenapa terpisah |
|---|---|---|
| 0 | Turn selesai **dan** tidak ada aksi yang ditolak | CI boleh percaya |
| 1 | Turn gagal (model, stream, internal) | bisa di-retry |
| 2 | Salah pakai/config | jangan di-retry |
| 3 | Selesai, tetapi ada aksi ditolak kebijakan/sandbox | hasil mungkin tidak lengkap; `--allow-denials` → 0 |
| 4 | Autentikasi | perbaiki kunci |
| 5 | Kredit/limit/budget habis | isi ulang; jangan di-retry |
| 6 | Batas turn/waktu atau loop | naikkan batas atau perbaiki prompt |
| 7 | Folder belum dipercaya | `--trust` |
| 130/143 | sinyal | standar |

**Event JSONL minimal** (gabungan `init` Gemini + item Codex):
```jsonl
{"v":1,"type":"session.started","session_id":"…","model":"…","endpoint":"responses","permissions":{"sandbox":"workspace","network":false,"policy":["ci.toml#sha256"]},"tools":{"enabled":["read","bash"],"denied":["web_fetch"]}}
{"v":1,"type":"item.completed","item":{"id":"i3","type":"command","command":"npm test","status":"denied","denied_by":{"rule":"ci.toml:12","reason":"…"}}}
{"v":1,"type":"turn.completed","status":"completed_with_denials","usage":{"input":0,"cached":0,"cache_write":0,"output":0,"reasoning":0},"credits":{"spent":"0.42","source":"gateway"},"denials":1}
```
Aturan: `status` item ∈ `ok|failed|denied|cancelled` (Codex menggabungkan dua yang tengah untuk patch: hindari); **selalu** ada tepat satu event terminal; exit code diturunkan dari event terminal itu oleh satu fungsi, bukan oleh `process.exit` yang tersebar; progres ke stderr; `credits.source` membedakan angka gateway dari estimasi lokal.

## 4.3 Usulan dialog approval ghc
```
  Jalankan perintah ini DI LUAR sandbox?
  Alasan (dari model): perlu registry npm
  $ npm install zod
  Dampak: jaringan ya · tulis: seluruh disk · cwd: ~/proyek

› 1. Sekali ini (y)
  2. Izinkan jaringan ke registry.npmjs.org saja, tetap di sandbox (n)
  3. Selalu untuk `npm install` di proyek ini → .ghc/… (p)
  4. Tolak dan beri arahan (esc)
```
Yang diadopsi: bentuk 3–4 pilihan dan "tolak + arahan" (Codex), lokasi aturan yang akan ditulis (Gemini), opsi menengah izin sempit (Codex `with_additional_permissions`, Gemini *sandbox expansion*). Yang ditambah: baris **Dampak**. Teks alasan harus diberi label "dari model", karena ditulis oleh pihak yang sedang dinilai.

---

# 5. Tabel verdict untuk ghc

## 5.1 Adopt

| Fitur | Dari | Mengapa |
|---|---|---|
| Hierarki Thread/Turn/Item + event terminal | Codex | Satu model untuk TUI, JSONL, dan file sesi |
| `TurnContext` + pemakaian token per turn di file sesi | Codex | Audit izin dan kredit per turn |
| Config proyek tak boleh menyetel provider/base_url/notify/otel | Codex | Mencegah pencurian kunci GripHub |
| Folder metadata read-only di dalam workspace (`.git`, `.ghc`, `.agents`) | Codex | Agen tak bisa menonaktifkan pagarnya |
| Folder belum diputuskan = read-only | Codex | Aman tanpa dialog yang memaksa |
| Dialog trust yang mendaftar hook/MCP/command | Gemini | Keputusan terinformasi |
| `match`/`not_match` + `ghc policy check <cmd>` | Codex | Aturan bisa diuji di CI |
| `denyMessage` dikirim ke model | Gemini | Agen mencari jalan sah, tidak mencoba ulang |
| Enter = steer, Tab = queue, pratinjau antrean yang bisa diedit | Codex | UX terbaik di antara keduanya |
| Output panjang disimpan ke file + path | Gemini | Tidak ada informasi hilang; hemat token |
| Kompaksi dibatalkan bila kosong atau membengkak | Gemini | Pengaman gratis |
| Error kredit/limit tidak pernah di-retry | Codex | Retry = kredit terbuang |
| Placeholder paste, reverse search, editor luar | keduanya | Ekspektasi dasar pengguna |
| Bersihkan ANSI dan BiDi dari teks model/tool | keduanya | Anti-spoof terminal |
| `doctor`, `debug prompt-input`, `sandbox -- cmd` | Codex | Murah, menurunkan beban dukungan |
| Baca `AGENTS.md` dan `.agents/skills` | keduanya | Interoperabilitas |

## 5.2 Adapt

| Fitur | Dari | Penyesuaian untuk ghc |
|---|---|---|
| Sandbox OS | Codex | v1: bwrap (Linux/WSL2) dan Seatbelt (macOS) lewat extension yang membungkus tool bash; Windows: tandai "tanpa sandbox" dan wajib approval, seperti Codex saat sandbox mati |
| Kebijakan izin | Gemini + Codex | Format TOML Gemini, semantik **paling ketat menang** Codex, dan dua kolom terpisah: `decision` dan `sandbox = keep|bypass` |
| Auto-review | Codex | Tahap 2; opt-in, tampilkan biaya kreditnya, model murah lewat gateway; pakai skema risk × authorization, timeout, dan breaker |
| Exit code | Gemini | Ambil kategori, tambah "ditolak" dan "kredit habis", satu titik keluar |
| JSONL | Codex | Tambah `v`, `denied`, `credits`, daftar tool dan izin di awal |
| Budget | Codex | `--max-credits N` dan `--max-turns`; hitung seluruh sub-agen; gunakan angka gateway, bukan bobot token |
| Dialog kuota | Gemini | Opsi: isi ulang, ganti model lebih murah, berhenti; headless → exit 5 |
| Deteksi loop | Gemini | Hanya detektor deterministik (tool identik 5×, teks berulang) dengan satu nudge; tanpa penilai LLM berbayar secara default |
| Kompaksi | keduanya | Ambang 80–85% **[I]**, skema ringkas berbasis `state_snapshot`, simpan pesan user asli, tanpa verifikasi ganda |
| Edit tool | keduanya | `replace` sebagai default lintas model; `apply_patch` hanya untuk model yang mendukung custom tool di endpoint Responses |
| Unified exec | Codex | Yield + session id di atas bash; batasi mis. 16 proses |
| Rewind | Gemini | `Esc Esc` + 3 pilihan, dengan snapshot git bayangan yang **default hidup** dan jujur menyebut perubahan dari shell |
| Memori | Gemini | Jika dibuat, lewat inbox persetujuan; bukan v1 |
| Hook | Codex | Subset: `PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `Stop`, `SessionStart`; hash-trust; hook keamanan `onFailure=block` secara default |
| Status line | Codex | Item sedikit: model, izin, context, kredit sesi, branch |
| Protokol | Codex | JSONL/RPC di stdio dulu; tanpa daemon |

## 5.3 Avoid

| Fitur | Dari | Mengapa |
|---|---|---|
| Toggle YOLO satu tombol | Gemini | Salah tekan = tanpa pagar; cukup flag eksplisit per proses |
| Allow = keluar sandbox | Codex | Kejutan izin; pisahkan |
| Exit 0 saat gagal/terhenti/ditolak | keduanya | Merusak CI |
| Tool lenyap diam-diam di headless | Gemini | Pemanggil mengira agen "tidak mampu" |
| Hook gagal-terbuka dan trust otomatis | Gemini | Pagar palsu |
| Memotong awal perintah di dialog approval | Gemini | Bagian berbahaya bisa tersembunyi |
| Env rahasia diwariskan secara default | keduanya | `GRIPHUB_API_KEY` tidak boleh sampai ke `npm postinstall`; buang selalu |
| Bergantung pada satu wire API | Codex | GripHub punya tiga |
| Kompaksi dengan panggilan verifikasi | Gemini | Dua kali bayar |
| Menggabungkan semua antrean jadi satu pesan | Gemini | Mengaburkan urutan niat |
| Daemon, pets, voice, recap musiman, puluhan flag eksperimental | Codex | Luas permukaan tanpa nilai inti |
| Tier kebijakan yang didokumentasikan tetapi mati (Workspace) | Gemini | Aturan "tidak berefek" lebih buruk daripada tidak ada |
| Mengabaikan kebijakan admin yang izinnya salah | Gemini | Harus gagal keras |

## 5.4 Urutan bangun yang disarankan

| Tahap | Isi | Alasan |
|---|---|---|
| A | Evaluator kebijakan + parser shell + `policy check`, kontrak event + exit code, pembersih env | Fondasi bersama TUI dan headless; bisa diuji tanpa model |
| B | Sandbox Linux/macOS, dialog approval, trust folder | Mengurangi prompt sejak awal |
| C | `ghc exec`, budget kredit, error kredit terminal | Janji utama untuk CI |
| D | Steer/queue, rewind, kompaksi, status line kredit | Kenyamanan harian |
| E | Hook, skill, MCP trust, review, auto-review opt-in | Setelah pagar terbukti |

**Pemetaan ke pi [I, belum dicek di sumber pi]:** tahap A dan B tampaknya cocok sebagai extension yang mencegat tool call dan mengganti tool bash; yang perlu dibuktikan lebih dulu: apakah pencegatan berlaku juga untuk tool dari extension lain, sub-agen, dan perintah `!` dari user, serta apakah mode print/JSON pi memungkinkan exit code kustom.

---

# 6. Yang tidak bisa diverifikasi dan kontradiksi dokumen

| Hal | Status |
|---|---|
| Perilaku saat dijalankan | Tidak ada biner yang dijalankan. Semua dari kode, skema, snapshot, dan dokumen |
| Dokumentasi resmi Codex | Hanya tautan di repo; tidak dibuka. Nama produk dan nilai yang terlihat user bisa berbeda karena feature gate sisi server (Statsig) dan katalog model |
| Default efektif Codex untuk gateway kustom | Disimpulkan dari cabang `use_guardian` dan `RemoteCompactionSupport`; tidak diuji **[I]** |
| `--yolo` tetap melarang `rm -f` | Menurut alur `render_decision_for_unmatched_command` (bahaya + `never` → Forbidden) ya; tidak diuji **[I]** |
| Windows sandbox kedua produk | Hanya dilihat dari nama modul, enum, dan komentar; tidak ditelaah mendalam |
| Remote compaction, cloud, realtime, guardian v2/v3 | Dilihat permukaannya saja |
| Folder trust Gemini [!] | `docs/cli/trusted-folders.md` bilang "disabled by default"; `settingsSchema.ts:1938` default `true`. Saya mengikuti kode |
| Tool sandboxing Gemini [!] | `docs/cli/sandbox.md` menjelaskan "cara mematikan"; skema default `false`. Saya mengikuti kode |
| Exit code Gemini [!] | Dokumen 4 kode, kode sumber ≥ 10 |
| Trust hook Gemini [!] | Dokumen menyiratkan pagar; kode memperingatkan lalu memercayai |
| `codex execpolicy` README [!] | Menyebut 3 keputusan; kode punya 4 (`prompt-user`) |
| Kemampuan pi | Di luar sumber bagian ini; seluruh pemetaan ke pi adalah inferensi |
