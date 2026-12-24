#!/bin/sh
# Pemasang GripHub Code, tanpa root:
#   curl -fsSL https://raw.githubusercontent.com/seseegy/ghc/main/pasang.sh | sh
# Mencopot (chat, setelan, dan kunci di ~/.griphub-code tetap ada):
#   curl -fsSL https://raw.githubusercontent.com/seseegy/ghc/main/pasang.sh | sh -s -- --copot
#
# Yang ditulis: ~/.local/share/griphub-code (program) dan ~/.local/bin/griphub (perintahnya).
# Yang tidak disentuh: ~/.griphub, ~/.pi, dan berkas shell seperti ~/.bashrc.
set -eu

VERSI="0.4.0-uji.4"
SHA256="483920f83b1d723c2db6ff6455676c9b0aa29fc702a409209cfb18e8739b6477"
SUMBER="${GRIPHUB_SUMBER:-https://raw.githubusercontent.com/seseegy/ghc/main}"

gagal() {
	printf '\n%s\n' "$1" >&2
	exit 1
}

ada() { command -v "$1" >/dev/null 2>&1; }

jumlah() {
	if ada sha256sum; then sha256sum "$1" | cut -d' ' -f1
	else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

unduh() {
	if ada curl; then curl -fsSL "$1" -o "$2"
	elif ada wget; then wget -qO "$2" "$1"
	else gagal "Butuh curl atau wget."; fi
}

# Menjalankan perintah sambil memperlihatkan bahwa ia masih berjalan: `⠙ Mengunduh · 7 dtk`. Tanpa terminal: satu baris biasa.
tunggu() {
	LABEL=$1
	shift
	if [ ! -t 1 ] || [ "${TERM:-dumb}" = dumb ]; then
		echo "$LABEL"
		("$@")
		return
	fi
	case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in
		*[Uu][Tt][Ff]*) TANDA="⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏" ;;
		*) TANDA="| / - \\" ;;
	esac
	# Mesin tanpa `sleep` pecahan memakai jeda satu detik.
	JEDA=0.1
	sleep 0.01 2>/dev/null || JEDA=1
	MULAI=$(date +%s)
	"$@" &
	KERJAAN=$!
	while kill -0 "$KERJAAN" 2>/dev/null; do
		for T in $TANDA; do
			LAMA_TUNGGU=$(($(date +%s) - MULAI))
			if [ "$LAMA_TUNGGU" -gt 0 ]; then printf '\r\033[K%s %s · %s dtk' "$T" "$LABEL" "$LAMA_TUNGGU"; else printf '\r\033[K%s %s' "$T" "$LABEL"; fi
			sleep "$JEDA"
			kill -0 "$KERJAAN" 2>/dev/null || break
		done
	done
	printf '\r\033[K'
	HASIL=0
	wait "$KERJAAN" || HASIL=$?
	KERJAAN=""
	return "$HASIL"
}

copot() {
	if [ -e "$TEMPAT/layanan" ] && [ -e "$PERINTAH" ] && milik_kita; then "$PERINTAH" server berhenti || :; fi
	if [ -e "$PERINTAH" ] && milik_kita; then rm -f "$PERINTAH"; fi
	if [ -d "$TEMPAT" ]; then rm -rf "$TEMPAT"; fi
	echo "GripHub Code dicopot. Chat, setelan, dan kunci masih ada di ~/.griphub-code."
	echo "Untuk menghapusnya juga: rm -rf ~/.griphub-code"
}

milik_kita() { grep -q 'dibuat oleh pasang.sh GripHub Code' "$PERINTAH" 2>/dev/null; }

# Versi terkunci dan diperiksa npm; skrip pemasangan milik paket tidak dijalankan.
# `exec`: yang dihentikan Ctrl+C adalah npm-nya sendiri, bukan shell pembungkusnya.
pendukung() { cd "$KERJA/griphub-code" && exec npm ci --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error >"$KERJA/npm.log" 2>&1; }

# Semua di dalam fungsi: unduhan yang terpotong tidak menjalankan setengah skrip.
utama() {
	[ -n "${HOME:-}" ] && [ -d "$HOME" ] || gagal "Folder home tidak ditemukan."
	TEMPAT="${XDG_DATA_HOME:-$HOME/.local/share}/griphub-code"
	BIN="$HOME/.local/bin"
	PERINTAH="$BIN/griphub"

	case "${1:-}" in
		--copot) copot; exit 0 ;;
		"") ;;
		*) gagal "Pilihan tidak dikenal: $1" ;;
	esac

	ada node || gagal "Node.js belum ada. GripHub Code perlu Node.js 22.19 atau lebih baru: https://nodejs.org/en/download"
	NODE=$(node -p 'process.execPath')
	node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=19)?0:1)' ||
		gagal "Node.js $(node -p process.versions.node) terlalu lama. GripHub Code perlu 22.19 atau lebih baru: https://nodejs.org/en/download"
	ada npm || gagal "npm belum ada. Biasanya terpasang bersama Node.js."
	ada tar || gagal "tar belum ada."
	if [ -e "$PERINTAH" ] && ! milik_kita; then gagal "Sudah ada perintah lain di $PERINTAH. Pindahkan dulu, lalu ulangi."; fi

	echo "Memasang GripHub Code $VERSI"
	umask 077
	mkdir -p "$TEMPAT"
	KULIT=${SHELL:-/bin/bash}
	KULIT=${KULIT##*/}
	KERJA=$(mktemp -d "$TEMPAT/.pasang-XXXXXX")
	KERJAAN=""
	# Yang masih mengunduh dihentikan dan ditunggu mati dulu, supaya tidak menulis lagi ke folder yang sedang dihapus.
	trap 'if [ -n "$KERJAAN" ]; then kill "$KERJAAN" 2>/dev/null || :; wait "$KERJAAN" 2>/dev/null || :; echo; fi; rm -rf "$KERJA"' EXIT
	trap 'exit 130' INT
	trap 'exit 143' TERM

	tunggu "Mengunduh GripHub Code" unduh "$SUMBER/rilis/griphub-code.tgz" "$KERJA/paket.tgz" || gagal "Paket tidak bisa diunduh. Periksa koneksi lalu ulangi."
	[ "$(jumlah "$KERJA/paket.tgz")" = "$SHA256" ] || gagal "Isi paket tidak cocok dengan jumlah sha256-nya, jadi tidak dipasang. Coba lagi beberapa menit lagi."
	tar -xzf "$KERJA/paket.tgz" -C "$KERJA"

	tunggu "Mengunduh paket pendukung dari npm" pendukung || {
		tail -n 15 "$KERJA/npm.log" >&2
		gagal "npm gagal mengunduh paket pendukung."
	}
	"$NODE" "$KERJA/griphub-code/bin/griphub.js" --version >/dev/null || gagal "Program tidak bisa dijalankan di sini."

	BARU="$TEMPAT/$VERSI-$(date +%s)"
	mv "$KERJA/griphub-code" "$BARU"
	LAMA=$(readlink "$TEMPAT/aktif" 2>/dev/null || true)
	ln -sfn "$BARU" "$TEMPAT/aktif.baru"
	"$NODE" -e 'require("fs").renameSync(process.argv[1], process.argv[2])' "$TEMPAT/aktif.baru" "$TEMPAT/aktif"
	# Versi sebelumnya disisakan satu: griphub yang sedang terbuka mungkin masih memakainya. Layanan untuk HP berganti
	# versi belakangan, setelah semua chat diam, jadi folder yang dipakainya juga tidak boleh hilang.
	LAYANAN=$(readlink "$TEMPAT/layanan" 2>/dev/null || true)
	JALAN=$(sed -n 's/.*"folder":"\([^"]*\)".*/\1/p' "${GRIPHUB_CODE_HOME:-$HOME/.griphub-code}/server/berjalan.json" 2>/dev/null || true)
	for d in "$TEMPAT"/*/; do
		d=${d%/}
		case "${d##*/}" in aktif | layanan | "${BARU##*/}" | "${LAMA##*/}" | "${LAYANAN##*/}" | "${JALAN##*/}") ;; *) rm -rf "$d" ;; esac
	done

	mkdir -p "$BIN"
	cat >"$PERINTAH.baru" <<PEMBUNGKUS
#!/bin/sh
# dibuat oleh pasang.sh GripHub Code
NODE="$NODE"
[ -x "\$NODE" ] || NODE=node
VERSI=aktif
# Layanan dan jembatan HP memakai versi yang sudah lulus diperiksa.
case "\${1:-}:\${2:-}" in server:jalan | sambung:*) [ ! -e "$TEMPAT/layanan/bin/griphub.js" ] || VERSI=layanan ;; esac
exec "\$NODE" "$TEMPAT/\$VERSI/bin/griphub.js" "\$@"
PEMBUNGKUS
	chmod 755 "$PERINTAH.baru"
	mv -f "$PERINTAH.baru" "$PERINTAH"

	echo "Terpasang: $("$PERINTAH" --version)"
	[ -z "$LAYANAN" ] || echo "Layanan untuk HP ikut pindah ke versi ini begitu semua chat diam."
	ada git || echo "Catatan: git belum ada, jadi undo belum bisa dipakai."
	case ":$PATH:" in
		*":$BIN:"*)
			echo
			echo "Masuk ke folder proyekmu, lalu ketik: griphub"
			;;
		*)
			echo
			echo "Supaya bisa dipanggil dengan nama griphub, jalankan sekali:"
			echo
			echo "  echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.${KULIT}rc && export PATH=\"\$HOME/.local/bin:\$PATH\""
			echo
			echo "Lalu masuk ke folder proyekmu dan ketik: griphub"
			;;
	esac
}

utama "$@"
