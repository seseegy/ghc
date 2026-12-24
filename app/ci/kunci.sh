#!/usr/bin/env bash
# Membuat kunci tetap untuk menandatangani APK GripHub Code. Dijalankan pemilik repo, sekali saja, di VPS atau Termux.
# Kuncinya tidak dikirim ke mana pun. Kalau hilang, APK berikutnya tidak bisa memperbarui yang sudah terpasang.
set -euo pipefail
umask 077
D="${1:-$HOME/griphub-kunci-apk}"
if [ -e "$D/kunci.p12" ]; then
  echo "Kunci sudah ada di $D. Tidak dibuat lagi."
else
  command -v openssl >/dev/null || { echo "openssl belum ada. Di Termux: pkg install openssl-tool"; exit 1; }
  mkdir -p "$D"
  T=$(mktemp -d)
  trap 'rm -rf "$T"' EXIT
  openssl rand -hex 24 > "$D/sandi.txt"
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -sha256 -days 18250 \
    -subj "/CN=GripHub Code" -keyout "$T/k.pem" -out "$T/s.pem" 2>/dev/null
  openssl pkcs12 -export -name griphub -inkey "$T/k.pem" -in "$T/s.pem" -passout "file:$D/sandi.txt" -out "$T/kunci.p12"
  openssl x509 -in "$T/s.pem" -outform DER | openssl dgst -sha256 -r | cut -d' ' -f1 > "$D/sidik.txt"
  mv "$T/kunci.p12" "$D/kunci.p12"
fi
cat <<X

Simpan dua rahasia ini di GitHub: repo ghc, Settings, Secrets and variables, Actions, New repository secret.

1. Name: GRIPHUB_KEYSTORE
   Secret:
$(openssl base64 -A -in "$D/kunci.p12")

2. Name: GRIPHUB_KEYSTORE_SANDI
   Secret:
$(cat "$D/sandi.txt")

Jangan kirim keduanya ke siapa pun, termasuk ke chat. Yang boleh dibagikan hanya sidiknya:
$(cat "$D/sidik.txt")

Salin folder $D ke tempat aman lain, lalu bersihkan layar dengan: clear
X
