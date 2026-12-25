/**
 * Opsi yang sudah ditinjau untuk perintah yang boleh jalan tanpa ditanya. Yang tidak tertulis di sini ditanyakan, termasuk
 * opsi baru dan opsi panjang yang disingkat. Sebelum menambah: pastikan opsinya tidak menjalankan program, tidak menulis
 * berkas, dan tidak membaca berkas lain. Yang membaca atau menulis berkas boleh ada hanya bila aturan perintahnya memeriksa
 * nilainya.
 *
 * Bentuknya: `x` tanpa nilai, `x:` dengan nilai, `x?` dengan nilai yang hanya boleh menempel (`-M50`, `--color=auto`).
 */

export interface Options {
	short: string;
	long: string[];
}
const o = (short: string, long = ""): Options => ({ short: short.replaceAll(" ", ""), long: long.split(/\s+/).filter(Boolean) });
const join = (...all: Options[]): Options => ({ short: all.map((x) => x.short).join(""), long: all.flatMap((x) => x.long) });
const each = (names: string, options: Options): Record<string, Options> => Object.fromEntries(names.split(" ").map((n) => [n, options]));
const DIGITS = "0123456789";

/** Hanya menampilkan keadaan atau mengolah teks argumennya; argumen selain opsi tidak dibuka sebagai berkas. */
export const SHOWS: Record<string, Options> = {
	pwd: o("LP"),
	...each("ls dir", o(`aAbBcCdDfFgGhHiIklLmnNopqQrRsStTuUvwWxXyZ1@%eO`, "all almost-all author escape block-size: ignore-backups color? classify? file-type format: full-time group-directories-first no-group human-readable si dereference dereference-command-line dereference-command-line-symlink-to-dir hide: hyperlink? indicator-style: inode ignore: kibibytes numeric-uid-gid literal hide-control-chars show-control-chars quote-name quoting-style: reverse recursive size sort: time: time-style: tabsize: width: context zero")),
	dirname: o("z", "zero"),
	basename: o("as:z", "multiple suffix: zero"),
	realpath: o("eELPmqsz", "canonicalize canonicalize-existing canonicalize-missing logical physical quiet relative-to: relative-base: strip no-symlinks zero"),
	readlink: o("femnqsvz", "canonicalize canonicalize-existing canonicalize-missing no-newline quiet silent verbose zero"),
	df: o("aB:hHiklmPt:Tx:gnYbcI", "all block-size: direct total human-readable si inodes local no-sync output? portability print-type type: exclude-type: sync"),
	which: o("as", "all"),
	whereis: o("bmsulgfB:M:S:"),
	type: o("aftpP"),
	whoami: o(""),
	id: o("aGgnruzpPFA", "group groups name real user zero context"),
	groups: o(""),
	uname: o("asnrvmpio", "all kernel-name nodename kernel-release kernel-version machine processor hardware-platform operating-system"),
	uptime: o("ps", "pretty since"),
	free: o("bkmghtlvwLs:c:", "bytes kilo mega giga tera kibi mebi gibi tebi human si total lohi committed line wide seconds: count:"),
	nproc: o("", "all ignore:"),
	seq: o(`f:s:w.${DIGITS}`, "format: separator: equal-width"),
	sleep: o(""),
	cal: o(`13smjyYnAhNJeopBHw`, "one three sunday monday julian year twelve week? months: span"),
	tty: o("s", "silent quiet"),
	locale: o("akcmv", "all-locales charmaps category-name keyword-name verbose"),
	lscpu: o("aebcpxyBCJnr", "all online offline bytes caches? extended? parse? json hex physical output-all raw"),
	lsblk: o("abdDzfiJlMmnOpPrsStTe:I:o:x:w:E:", "all bytes nodeps discard exclude: fs include: ascii json list merge perms noheadings output: output-all paths pairs raw inverse topology scsi tree? sort: width: dedup: zoned"),
	// Tanpa `-F`: isi berkasnya muncul di pesan galat.
	pgrep: o("acd:lnofixvwu:U:g:G:P:s:t:r:Aq", "list-name list-full full newest oldest exact count inverse parent: euid: uid: group: pgroup: session: terminal: delimiter: ignore-case older: runstates: lightweight"),
	stat: o("Lfc:txnqrsFl", "dereference file-system format: printf: terse cached:"),
	clear: o("x"),
	// Tanpa `-K` (memutus), `-D` (menulis berkas), dan `-F` (membaca berkas).
	ss: o("hHVnraloempiTtuwxSs460bZzEOMQBf:A:", "no-header version numeric resolve all listening options extended memory processes threads info tos cgroup tcpinfo tcp udp raw unix sctp dccp mptcp packet vsock xdp summary ipv4 ipv6 bpf context contexts events oneline family: query: socket: inet-sockopt no-queues"),
	netstat: o("rnaltupWeNocgisSCxw64ZjmbdfFTqvRALpI", "route interfaces groups statistics tcp udp udplite sctp raw unix listening all numeric numeric-hosts numeric-ports numeric-users extend extended programs timers wide verbose continuous inet inet6 symbolic"),
	top: o("bcHisSd:n:p:u:U:o:w:e:E:l:O:R1", "batch"),
};

const HASH = o("a:bctUwzrql:p0s", "binary check text tag untagged zero ignore-missing quiet status strict warn algorithm: length: base64 raw UNIVERSAL portable");
const CODED = o("dDiw:b:", "decode ignore-garbage wrap: break: input:");
const UNPACKED = o("cdfkqv", "stdout to-stdout decompress uncompress force keep quiet verbose");
const DUMP = o("bcCdovxXs:n:e:f:", "one-byte-octal one-byte-hex one-byte-char canonical two-bytes-decimal two-bytes-octal two-bytes-hex length: skip: no-squeezing format: format-file:");
const TABS = o(`aft:i${DIGITS}`, "all first-only initial tabs:");
/** Membaca berkas yang disebut dan mencetak isinya; semua argumen dan nilai opsinya diperiksa sebagai path. */
export const READERS: Record<string, Options> = {
	cat: o("AbeEnstTuvl", "show-all number-nonblank show-ends number squeeze-blank show-tabs show-nonprinting"),
	head: o(`n:c:qvz${DIGITS}`, "lines: bytes: quiet silent verbose zero-terminated"),
	tail: o(`n:c:b:qvzfFrs:${DIGITS}`, "lines: bytes: quiet silent verbose zero-terminated follow? retry pid: sleep-interval: max-unchanged-stats:"),
	nl: o("b:d:f:h:i:l:n:ps:v:w:", "body-numbering: section-delimiter: footer-numbering: header-numbering: line-increment: join-blank-lines: number-format: no-renumber number-separator: starting-line-number: number-width:"),
	tac: o("brs:", "before regex separator:"),
	rev: o(""),
	cut: o("b:c:d:f:nswzO:", "bytes: characters: delimiter: fields: complement only-delimited output-delimiter: zero-terminated"),
	paste: o("d:sz", "delimiters: serial zero-terminated"),
	join: o("a:e:1:2:j:o:t:v:iz", "ignore-case check-order nocheck-order header zero-terminated"),
	comm: o("123iz", "check-order nocheck-order output-delimiter: total zero-terminated"),
	cmp: o("bi:ln:sxhz", "print-bytes ignore-initial: verbose bytes: quiet silent"),
	fold: o(`bcsw:${DIGITS}`, "bytes characters spaces width:"),
	fmt: o(`cp:stuw:g:mnl:d:${DIGITS}`, "crown-margin prefix: split-only tagged-paragraph uniform-spacing width: goal:"),
	pr: o(`acde?fFh:i?Jl:mn?N:o:rs?S?tTvw:W:${DIGITS}`, "columns: across show-control-chars double-space date-format: expand-tabs? form-feed header: output-tabs? join-lines length: merge number-lines? first-line-number: indent: no-file-warnings separator? sep-string? omit-header omit-pagination show-nonprinting width: page-width: pages:"),
	expand: TABS,
	unexpand: TABS,
	od: o("A:j:N:S:t:vw?abcdfhiloxsBDHIOXeFL", "address-radix: skip-bytes: read-bytes: strings? format: output-duplicates width? traditional endian:"),
	...each("hexdump hd", DUMP),
	strings: o(`an:t:ofe:ws:T:dU:${DIGITS}`, "all data print-file-name bytes: radix: encoding: include-all-whitespace output-separator: unicode:"),
	column: o("ts:o:c:N:R:H:O:T:W:n:JxeLdl:E:r:i:p:", "table separator: output-separator: output-width: table-columns: table-right: table-hide: table-order: table-truncate: table-wrap: table-name: table-noheadings table-noextreme: table-empty-lines table-columns-limit: json fillrows keep-empty-lines tree: tree-id: tree-parent:"),
	...each("md5 md5sum sha1sum sha224sum sha256sum sha384sum sha512sum shasum b2sum cksum sum", HASH),
	// Tanpa `-o`: di macOS itu berkas tujuan.
	...each("base64 base32", CODED),
	...each("zcat gzcat bzcat xzcat zstdcat", UNPACKED),
	tr: o("cCdstu", "complement delete squeeze-repeats truncate-set1"),
	look: o("adfbt:", "alternative alphanum ignore-case terminate:"),
	tsort: o(""),
	numfmt: o("d:z", "delimiter: field: format: from: from-unit: grouping header? invalid: padding: round: suffix: to: to-unit: unit-separator: zero-terminated debug"),
	zipinfo: o("12smlvhMtTzZC"),
	diff: o(`qsucC:U:eynrNaitbwBdpTlPW:x:X:F:I:D:S:L:ZEh${DIGITS}`, "brief report-identical-files normal context? unified? ed rcs side-by-side width: left-column suppress-common-lines show-c-function show-function-line: label: expand-tabs initial-tab tabsize: suppress-blank-empty paginate recursive no-dereference new-file unidirectional-new-file ignore-file-name-case no-ignore-file-name-case exclude: exclude-from: starting-file: from-file: to-file: ignore-case ignore-tab-expansion ignore-trailing-space ignore-space-change ignore-all-space ignore-blank-lines ignore-matching-lines: text strip-trailing-cr ifdef: old-group-format: new-group-format: unchanged-group-format: changed-group-format: line-format: old-line-format: new-line-format: unchanged-line-format: minimal horizon-lines: speed-large-files color? palette:"),
	bat: o("pAdnPfl:H:r:m:", "plain number show-all decorations: color: style: theme: theme-light: theme-dark: language: line-range: highlight-line: wrap: tabs: terminal-width: paging: file-name: italic-text: map-syntax: squeeze-blank squeeze-limit: strip-ansi: nonprintable-notation: list-themes list-languages force-colorization chop-long-lines binary:"),
};

/** Opsi yang nilainya nama berkas diperiksa di aturan masing-masing. */
export const TIME = o("Rud:f:I?r:s:jnv:z:", "date: debug file: iso-8601? resolution rfc-email rfc-2822 rfc-822 rfc-3339: reference: set: utc universal uct");
/** Tanpa `-C`/`--compile`, yang menulis berkas `.mgc`. */
export const FILE = o("bcdEhiIkLlNnprsSvzZ0e:F:m:P:f:", "brief checking-printout debug exclude: exclude-quiet: extension apple mime mime-type mime-encoding keep-going list files-from: separator: magic-file: no-dereference dereference no-buffer no-pad no-sandbox preserve-date parameter: print0 raw special-files uncompress uncompress-noreport");
export const DU = o(`0aAbB:cd:DhHI:kLlmnPSst:xX:gr`, "null all apparent-size block-size: bytes total dereference-args max-depth: files0-from: human-readable inodes dereference count-links no-dereference separate-dirs si summarize threshold: time? time-style: exclude-from: exclude: one-file-system");
export const WC = o("clmLw", "bytes chars lines max-line-length words total:");
export const UNIQ = o(`cduDizf:s:w:${DIGITS}`, "count repeated all-repeated? group? unique ignore-case zero-terminated skip-fields: skip-chars: check-chars:");
/** Tanpa `-o`, `-R`, `--fromfile`, `--infofile`, `--gitfile`, `--hintro`, `--houtro`: menulis atau mencetak isi berkas. */
export const TREE = o("adflxpugshDFqNQrtcUvACSniJXL:P:I:H:T:", "noreport dirsfirst filesfirst prune filelimit: timefmt: inodes device du si gitignore ignore-case matchdirs metafirst charset: nolinks sort: hyperlink compress:");
export const FD = o("HIsiglaLpu0qh1Fe:t:d:E:c:S:j:", "hidden no-ignore no-ignore-vcs no-ignore-parent no-global-ignore-file unrestricted case-sensitive ignore-case glob regex fixed-strings and: absolute-path relative-path list-details follow full-path print0 max-depth: min-depth: exact-depth: exclude: prune type: extension: size: changed-within: changed-before: newer: older: change-newer-than: change-older-than: owner: format: max-results: quiet show-errors base-directory: path-separator: search-path: strip-cwd-prefix? one-file-system color: threads: hyperlink?");
/** Tanpa `-f`: isi program jq di berkas tidak diperiksa, dan bisa mencetak environment. */
export const JQ = o("nrjascCMSeRhVb", "null-input raw-input slurp compact-output raw-output raw-output0 join-output ascii-output sort-keys color-output monochrome-output tab indent: unbuffered stream stream-errors seq exit-status binary args jsonargs");
// Tanpa `-s`: di yq itu membagi hasilnya ke banyak berkas.
export const YQ = join({ ...JQ, short: JQ.short.replace("s", "") , long: JQ.long.filter((l) => l !== "slurp") }, o("PNo:p:I:yY", "prettyPrint no-doc output-format: input-format: yaml-output yaml-roundtrip unwrapScalar? no-colors colors expression: front-matter: null-input yaml-fix-merge-anchor-to-spec string-interpolation? header-preprocess? width: indentless-lists explicit-start explicit-end"));
export const TEE = o("aip", "append ignore-interrupts output-error?");
export const TRUNCATE = o("s:cor:", "size: no-create io-blocks reference:");

export const SYSTEMCTL = o("lan:o:t:q", "user system no-pager all failed plain full lines: output: state: type: no-legend legend: quiet recursive reverse after before with-dependencies show-types no-ask-password");
/** Tanpa berkas, folder, mesin lain, dan yang membuang atau memindahkan log. */
export const JOURNALCTL = o("fu:n:S:U:p:b?ko:exrg:qat:lmNF:c:", "follow unit: user-unit: lines? since: until: priority: boot? dmesg output: pager-end catalog reverse grep: case-sensitive? quiet all full no-full identifier: exclude-identifier: no-pager user system utc no-hostname no-tail merge list-boots disk-usage output-fields: facility: field: fields cursor: after-cursor: show-cursor truncate-newline header list-catalog list-namespaces");
/** Tanpa `--post-renderer` (menjalankan program), `--kubeconfig` (bisa memuat program), dan `--output-dir` (menulis). */
export const HELM = o("Aaf:l:m:n:o:qrs:", "namespace: kube-context: all-namespaces all filter: max: output: short deployed failed pending superseded uninstalled uninstalling date reverse selector: time-format: offset: revision: show-desc show-resources template: client values: set: set-string: set-json: set-literal: set-file: show-only: include-crds skip-crds skip-tests skip-schema-validation is-upgrade no-hooks release-name generate-name name-template: kube-version: api-versions: validate strict quiet with-subcharts version: versions devel regexp max-col-width: debug");
/** Tanpa `--kubeconfig` (bisa memuat program), `--server`, dan `--token`. */
export const KUBECTL = o("Awn:o:l:c:fpL:", "all-namespaces watch namespace: context: output: selector: field-selector: show-labels label-columns: sort-by: no-headers container: follow previous tail: since: since-time: timestamps all-containers prefix max-log-requests: ignore-not-found client short recursive api-group: namespaced? verbs:");
export const DOCKER = o("aqlsn:f:", "all quiet latest size no-trunc last: filter: format: no-stream digests tree services status: orphans short index: protocol: client");
export const DOCKER_LOGS = o("ftn:", "follow tail: since: until: timestamps details no-color no-log-prefix index:");
/** Opsi `gh` yang membaca. `--web` membuka browser, `--show-token` menampilkan token. */
export const GH = o("L:s:l:A:a:S:B:H:q:T:cj:vrb:e:R:u:i:yt:", "json: jq: template: limit: state: label: author: assignee: search: base: head: draft app: comments repo: log log-failed job: exit-status verbose attempt: interval: watch required fail-fast patch name-only color: branch: user: event: status: commit: created: updated: all yaml ref: raw files filename: extension: language: visibility: fork source topic: no-archived archived milestone: mention: order: sort: key: owner: closed compact match: active hostname: exclude-drafts exclude-pre-releases undo parents workflow:");
export const GH_API = o("iX:H:f:F:q:p:t:", "include method: header: field: raw-field: input: jq: preview: template: paginate slurp silent verbose cache:");

/** Alat dengan subperintah: opsi untuk subperintah yang hanya membaca. */
export const TOOLS: Record<string, Options> = {
	// Tanpa `--userconfig`, `--browser`, `--viewer`, `--git`, `--node-options`, `--script-shell`: menentukan program.
	npm: o("alpgDPrsqdw:", "all long parseable json global depth: prod production dev only: omit: include: silent quiet link recursive filter: workspace: workspaces no-workspaces include-workspace-root latest compatible color? no-color no-progress offline prefer-offline prefer-online no-unicode unicode audit-level: package-lock-only pattern: loglevel: only-projects lockfile-only dry-run ignore-scripts"),
	// Tanpa `--python` (menjalankan program itu) dan `--log` (menulis berkas).
	pip: o("ouletvqf", "outdated uptodate local user editable exclude-editable include-editable pre format: not-required verbose quiet files all disable-pip-version-check no-color no-input exclude: path:"),
	uv: o("d:qv", "frozen depth: package: prune: invert no-dedupe outdated all-groups group: no-dev only-dev universal quiet verbose short output-format: color:"),
	poetry: o("toalTnqv", "tree outdated latest top-level all only: with: without: why no-ansi no-interaction no-truncate lock strict format: quiet verbose"),
	pipenv: o("", "bare json json-tree reverse"),
	conda: o("n:ef", "name: envs json all system full-name explicit no-pip"),
	gem: o("ladqiv:ebr", "local remote both all versions no-versions details installed no-installed exact prerelease version: quiet verbose"),
	// Tanpa `--config` dan `--manifest-path`: setelannya bisa menyebut program pengganti rustc.
	cargo: o("e:i:p:qvF:d", "workspace package: exclude: depth: prefix: invert? duplicates edges: all-features no-default-features features: target: no-deps format-version: locked offline frozen no-dedupe charset: format: limit: quiet verbose all message-format: color: list"),
	flutter: o("v", "verbose machine no-color android-licenses-status"),
	rustup: o("v", "verbose toolchain:"),
	deno: o("q", "json quiet private no-config"),
	brew: o("1vqlra", "formula formulae cask casks json? versions full-name installed installed-on-request installed-as-dependency greedy quiet verbose all eval-all tree include-build include-test include-optional direct union pinned multiple analytics"),
	// Tanpa `-o` dan `-c`: setelan apt menentukan program yang dijalankannya.
	apt: o("aqiLev", "installed upgradable upgradeable available updates manual-installed all-versions all names-only full recurse quiet verbose app runtime columns: color: enabled disabled"),
};

// --- git ------------------------------------------------------------------------------------------------------------

const DIFF = o(`puszwbaWRDrtcmM?C?B?X?U:G:S:l:q${DIGITS}`, "patch no-patch unified: raw patch-with-raw indent-heuristic no-indent-heuristic minimal patience histogram anchored: diff-algorithm: stat? stat-width: stat-count: stat-name-width: stat-graph-width: compact-summary numstat shortstat dirstat? cumulative dirstat-by-file? summary patch-with-stat name-only name-status submodule? color? no-color color-moved? no-color-moved color-moved-ws: word-diff? word-diff-regex: color-words? no-renames renames rename-empty no-rename-empty check ws-error-highlight: full-index binary abbrev? no-abbrev break-rewrites? find-renames? find-copies? find-copies-harder irreversible-delete diff-filter: pickaxe-all pickaxe-regex find-object: skip-to: rotate-to: relative? no-relative text ignore-cr-at-eol ignore-space-at-eol ignore-space-change ignore-all-space ignore-blank-lines ignore-matching-lines: inter-hunk-context: function-context exit-code quiet no-ext-diff textconv no-textconv ignore-submodules? src-prefix: dst-prefix: no-prefix default-prefix line-prefix: cached staged merge-base ours theirs base cc combined-all-paths");
const LOG = join(DIFF, o("n:giL:EFPv", "follow no-decorate decorate? decorate-refs: decorate-refs-exclude: clear-decorations source mailmap no-mailmap use-mailmap no-use-mailmap log-size max-count: skip: since: after: until: before: since-as-filter: author: committer: grep: grep-reflog: all-match invert-grep regexp-ignore-case basic-regexp extended-regexp fixed-strings perl-regexp remove-empty merges no-merges min-parents: max-parents: no-min-parents no-max-parents first-parent exclude-first-parent-only not all branches? tags? remotes? glob: exclude: exclude-hidden: reflog ignore-missing bisect cherry-mark cherry-pick cherry left-only right-only walk-reflogs merge boundary simplify-by-decoration show-pulls full-history dense sparse simplify-merges ancestry-path? date-order author-date-order topo-order reverse no-walk? do-walk pretty? format: abbrev-commit no-abbrev-commit oneline encoding: expand-tabs? no-expand-tabs notes? no-notes show-signature relative-date date: parents children left-right graph no-graph show-linear-break? diff-merges: no-diff-merges remerge-diff count timestamp header objects objects-edge unpacked disk-usage? no-commit-header commit-header root no-commit-id always creation-factor: no-dual-color"));
const PICK = o("exnsm:X:S?", "edit no-edit no-commit signoff mainline: strategy-option: abort continue skip quit ff allow-empty keep-redundant-commits allow-empty-message empty: cleanup: rerere-autoupdate no-rerere-autoupdate no-gpg-sign gpg-sign? reference");
const FETCH = o("aptnqvkj:46", "all append atomic depth: deepen: shallow-since: shallow-exclude: unshallow update-shallow dry-run porcelain keep prune no-prune no-tags tags refetch jobs: set-upstream quiet verbose progress no-progress ipv4 ipv6 show-forced-updates no-show-forced-updates filter: write-fetch-head no-write-fetch-head no-auto-gc no-auto-maintenance");
const MERGE = o("nqvem:F:X:S?s:", "ff no-ff ff-only squash no-squash commit no-commit edit no-edit stat no-stat summary no-summary compact-summary log? no-log file: strategy: strategy-option: abort continue quit quiet verbose progress no-progress signoff no-signoff no-verify verify allow-unrelated-histories rerere-autoupdate no-rerere-autoupdate autostash no-autostash gpg-sign? no-gpg-sign cleanup: verify-signatures no-verify-signatures into-name:");
const FROM_FILE = o("", "pathspec-from-file: pathspec-file-nul");
/**
 * Semua subperintah git yang bisa jalan tanpa ditanya. Opsi yang membuang perubahan ada di sini supaya aturannya di
 * commands.ts bisa menyebut akibatnya; yang tidak tertulis menjadi "opsi tidak dikenal".
 */
export const GIT_OPTIONS: Record<string, Options> = {
	status: o("sbvzu?", "short branch show-stash porcelain? long verbose untracked-files? ignore-submodules? ignored? column? no-column ahead-behind no-ahead-behind renames no-renames find-renames? null"),
	...each("log show whatchanged rev-list reflog range-diff diff-tree diff-index diff-files", LOG),
	diff: DIFF,
	shortlog: join(LOG, o("sew?", "numbered summary email group:")),
	// Tanpa `--contents` dan `-S`, yang membaca berkas lain. Berkas `--ignore-revs-file` diperiksa seperti dibaca.
	...each("blame annotate", o(`cbltpfenswL:M?C?${DIGITS}`, "root no-root show-stats progress no-progress score-debug show-name show-number porcelain line-porcelain show-email ignore-rev: ignore-revs-file: color-lines color-by-age minimal abbrev: date: encoding: since: first-parent")),
	"rev-parse": o("q", "abbrev-ref? short? verify quiet symbolic symbolic-full-name all branches? tags? remotes? glob: git-dir absolute-git-dir git-common-dir git-path show-toplevel show-prefix show-cdup show-superproject-working-tree is-inside-git-dir is-inside-work-tree is-bare-repository is-shallow-repository path-format: default: revs-only no-revs flags no-flags not since: until: after: before: disambiguate: show-object-format? end-of-options"),
	"ls-files": o("zcdomikstuvfx:", "cached deleted others modified ignored killed stage unmerged resolve-undo directory no-empty-directory eol deduplicate exclude: exclude-standard error-unmatch with-tree: full-name recurse-submodules abbrev? sparse format:"),
	"ls-tree": o("drtlz", "long name-only name-status object-only full-name full-tree abbrev? format:"),
	describe: o("", "dirty? broken? all tags contains abbrev: candidates: exact-match no-exact-match debug long match: exclude: always first-parent"),
	"show-ref": o("dhqs?", "head tags branches heads dereference hash? verify quiet abbrev? exists"),
	"show-branch": o("ragq", "all remotes current topo-order date-order sparse more? list merge-base independent no-name sha1-name topics reflog? color? no-color"),
	"for-each-ref": o("sp", "format: sort: count: points-at: merged? no-merged? contains? no-contains? shell perl python tcl color? ignore-case omit-empty exclude: include-root-refs stdin"),
	"merge-base": o("a", "all octopus independent is-ancestor fork-point"),
	// Tanpa `--batch`: nama objeknya datang dari masukan, jadi isinya bisa berkas rahasia.
	"cat-file": o("tspe", "batch-check? textconv filters follow-symlinks batch-all-objects buffer unordered filter: path:"),
	"name-rev": o("", "tags refs: exclude: all name-only undefined no-undefined always annotate-stdin stdin"),
	cherry: o("v", "verbose abbrev?"),
	"count-objects": o("vH", "verbose human-readable"),
	"check-ignore": o("qvnz", "quiet verbose stdin non-matching"),
	"check-attr": o("az", "all cached stdin source:"),
	"symbolic-ref": o("qm:", "quiet short recurse no-recurse"),
	var: o(""),
	version: o("", "build-options"),
	help: o("ag", "all guides"),
	...each("verify-commit verify-tag", o("v", "verbose raw")),
	fsck: o("v", "unreachable dangling no-dangling root tags cache reflogs no-reflogs full no-full connectivity-only strict verbose progress no-progress name-objects"),
	stripspace: o("sc", "strip-comments comment-lines"),

	branch: o("arvqltcidDmMCfu:", "all remotes verbose quiet list track? no-track show-current column? no-column color? no-color sort: contains? no-contains? merged? no-merged? points-at: format: abbrev? no-abbrev delete move copy force set-upstream-to: unset-upstream create-reflog ignore-case recurse-submodules omit-empty edit-description"),
	tag: o("alsdfvein?u:m:F:", "annotate sign no-sign list sort: contains? no-contains? merged? no-merged? points-at: message: file: cleanup: format: column? no-column color? create-reflog ignore-case delete force verify omit-empty edit trailer:"),
	stash: join(LOG, FROM_FILE, o("pkuqaSm:", "keep-index no-keep-index include-untracked no-include-untracked only-untracked staged message: index")),
	switch: o("qcCdtfm", "quiet create force-create detach track? no-track guess no-guess progress no-progress orphan ignore-other-worktrees force discard-changes merge"),
	restore: join(FROM_FILE, o("SWqs:pm", "staged worktree source: quiet progress no-progress patch merge ours theirs")),
	reset: join(FROM_FILE, o("qNp", "mixed soft hard merge keep quiet no-quiet intent-to-add refresh no-refresh patch")),
	clean: o("ndxXqfie:", "dry-run quiet force exclude: interactive"),
	rm: join(FROM_FILE, o("rfnq", "cached dry-run force ignore-unmatch quiet sparse")),
	commit: join(FROM_FILE, o("aqvsnm:F:C:c:S?u?eizopt:", "all quiet verbose message: file: no-verify verify signoff no-signoff no-edit edit allow-empty allow-empty-message author: date: reuse-message: reedit-message: reset-author fixup: squash: dry-run short branch porcelain long no-gpg-sign gpg-sign? no-status status cleanup: trailer: only include template: untracked-files? null no-post-rewrite amend patch interactive")),
	push: o("nquv46fdo:", "dry-run all branches tags follow-tags set-upstream quiet verbose force force-with-lease? force-if-includes delete mirror prune porcelain progress no-progress atomic no-verify verify thin no-thin push-option: ipv4 ipv6"),
	rebase: o("qvnfkmxisr?S?X:", "onto: continue abort skip quit autostash no-autostash autosquash no-autosquash rebase-merges? no-rebase-merges root keep-base fork-point no-fork-point quiet verbose stat no-stat force-rebase no-ff update-refs no-update-refs committer-date-is-author-date reapply-cherry-picks no-reapply-cherry-picks empty: strategy-option: apply merge no-verify verify signoff gpg-sign? no-gpg-sign whitespace: ignore-whitespace exec: interactive strategy:"),
	fetch: FETCH,
	pull: join(FETCH, MERGE, o("r?", "rebase? no-rebase")),
	merge: MERGE,
	...each("cherry-pick revert", PICK),
	...each("add stage", join(FROM_FILE, o("nvfiupAeN", "dry-run verbose force all no-all ignore-removal no-ignore-removal update intent-to-add refresh ignore-errors ignore-missing renormalize chmod: sparse patch interactive edit"))),
	mv: o("fknv", "force verbose dry-run sparse"),
	am: o("3sqkuiS?C:p:", "abort continue skip quit resolved 3way no-3way signoff quiet keep keep-cr no-keep-cr utf8 no-utf8 ignore-space-change ignore-whitespace whitespace: committer-date-is-author-date ignore-date reject no-verify empty: allow-empty no-gpg-sign"),
	"update-index": o("q", "refresh really-refresh add remove force-remove again assume-unchanged no-assume-unchanged skip-worktree no-skip-worktree chmod: ignore-missing"),
	"write-tree": o(""),
	worktree: o("vzfdqb:B:", "porcelain verbose force detach checkout no-checkout lock reason: orphan track no-track guess-remote no-guess-remote quiet relative-paths no-relative-paths"),
	notes: o("fm:F:C:c:qvs:", "ref: force message: file: allow-empty ignore-missing reuse-message: reedit-message: strategy: commit abort dry-run verbose quiet"),
	apply: o("Rvz3NqC:p:", "check stat numstat summary reverse index cached 3way ours theirs verbose quiet recount unidiff-zero whitespace: ignore-whitespace ignore-space-change directory: include: exclude: reject allow-empty allow-overlap inaccurate-eof apply no-add intent-to-add unsafe-paths"),
	grep: o(`aIiwvhHEGPFnlLzocpWqrA:B:C:m:e:f:${DIGITS}`, "cached untracked exclude-standard no-exclude-standard recurse-submodules text ignore-case word-regexp invert-match no-messages full-name extended-regexp basic-regexp perl-regexp fixed-strings line-number column files-with-matches name-only files-without-match only-matching count color? no-color break heading show-function after-context: before-context: context: max-count: function-context threads: and or not all-match quiet max-depth: recursive no-recursive null textconv no-textconv no-filename"),
};

/**
 * Nama modul bawaan Python. `python -m json.tool` mencari modulnya di folder kerja lebih dulu, jadi `json.py` atau
 * `argparse.py` di sana ikut dijalankan. Yang tidak pernah dimuat alat ini (`test`, `turtle`, …) tidak ditulis.
 */
export const PYTHON_MODULES = new Set(
	"abc argparse ast asyncio atexit base64 binascii bisect builtins bz2 calendar cgi cmd code codecs codeop collections colorsys compileall concurrent configparser contextlib contextvars copy copyreg csv ctypes dataclasses datetime decimal difflib dis distutils email encodings ensurepip enum errno faulthandler fcntl filecmp fileinput fnmatch fractions functools gc genericpath getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http imaplib imghdr imp importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox marshal math mimetypes mmap netrc nt ntpath nturl2path numbers opcode operator optparse os pathlib pickle pip pkg_resources pkgutil platform plistlib posix posixpath pprint profile pwd py_compile pyexpat queue quopri random re readline reprlib resource runpy sched secrets select selectors setuptools shlex shutil signal site sitecustomize smtplib socket socketserver sre_compile sre_constants sre_parse ssl stat statistics string stringprep struct subprocess symtable sys sysconfig syslog tarfile tempfile termios textwrap threading time timeit token tokenize tomllib trace traceback tracemalloc types typing unicodedata urllib usercustomize uu uuid venv warnings weakref webbrowser winreg xml xmlrpc zipapp zipfile zipimport zlib zoneinfo".split(" "),
);
