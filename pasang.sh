#!/bin/sh
# Pemasang GripHub Code, tanpa root:
#   curl -fsSL https://raw.githubusercontent.com/seseegy/ghc/tahap-3-sambung/pasang.sh | sh
# Mencopot (chat, setelan, dan kunci di ~/.griphub-code tetap ada):
#   curl -fsSL https://raw.githubusercontent.com/seseegy/ghc/tahap-3-sambung/pasang.sh | sh -s -- --copot
#
# Yang ditulis: ~/.local/share/griphub-code (program) dan ~/.local/bin/griphub (perintahnya).
# Yang tidak disentuh: ~/.griphub, ~/.pi, dan berkas shell seperti ~/.bashrc.
set -eu

VERSI="0.3.0-uji.3"
SHA256="a54b89f9e9ca63b170036cd24690ef4a4f50470efd2af00dd4f6eb68cb69394d"
SUMBER="${GRIPHUB_SUMBER:-https://raw.githubusercontent.com/seseegy/ghc/tahap-3-sambung}"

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

copot() {
	if [ -e "$PERINTAH" ] && milik_kita; then rm -f "$PERINTAH"; fi
	if [ -d "$TEMPAT" ]; then rm -rf "$TEMPAT"; fi
	echo "GripHub Code dicopot. Chat, setelan, dan kunci masih ada di ~/.griphub-code."
	echo "Untuk menghapusnya juga: rm -rf ~/.griphub-code"
}

milik_kita() { grep -q 'dibuat oleh pasang.sh GripHub Code' "$PERINTAH" 2>/dev/null; }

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
	trap 'rm -rf "$KERJA"' EXIT
	trap 'exit 130' INT
	trap 'exit 143' TERM

	unduh "$SUMBER/rilis/griphub-code.tgz" "$KERJA/paket.tgz" || gagal "Paket tidak bisa diunduh. Periksa koneksi lalu ulangi."
	[ "$(jumlah "$KERJA/paket.tgz")" = "$SHA256" ] || gagal "Isi paket tidak cocok dengan jumlah sha256-nya, jadi tidak dipasang. Coba lagi beberapa menit lagi."
	tar -xzf "$KERJA/paket.tgz" -C "$KERJA"

	echo "Mengunduh paket pendukung dari npm"
	# Versi terkunci dan diperiksa npm; skrip pemasangan milik paket tidak dijalankan.
	(cd "$KERJA/griphub-code" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error) >"$KERJA/npm.log" 2>&1 || {
		tail -n 15 "$KERJA/npm.log" >&2
		gagal "npm gagal mengunduh paket pendukung."
	}
	"$NODE" "$KERJA/griphub-code/bin/griphub.js" --version >/dev/null || gagal "Program tidak bisa dijalankan di sini."

	BARU="$TEMPAT/$VERSI-$(date +%s)"
	mv "$KERJA/griphub-code" "$BARU"
	LAMA=$(readlink "$TEMPAT/aktif" 2>/dev/null || true)
	ln -sfn "$BARU" "$TEMPAT/aktif.baru"
	"$NODE" -e 'require("fs").renameSync(process.argv[1], process.argv[2])' "$TEMPAT/aktif.baru" "$TEMPAT/aktif"
	# Versi sebelumnya disisakan satu: griphub yang sedang terbuka mungkin masih memakainya.
	for d in "$TEMPAT"/*/; do
		d=${d%/}
		case "$d" in "$TEMPAT/aktif" | "$BARU" | "$LAMA") ;; *) rm -rf "$d" ;; esac
	done

	mkdir -p "$BIN"
	cat >"$PERINTAH.baru" <<PEMBUNGKUS
#!/bin/sh
# dibuat oleh pasang.sh GripHub Code
NODE="$NODE"
[ -x "\$NODE" ] || NODE=node
exec "\$NODE" "$TEMPAT/aktif/bin/griphub.js" "\$@"
PEMBUNGKUS
	chmod 755 "$PERINTAH.baru"
	mv -f "$PERINTAH.baru" "$PERINTAH"

	echo "Terpasang: $("$PERINTAH" --version)"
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
