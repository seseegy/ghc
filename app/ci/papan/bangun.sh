#!/bin/bash
# Membangun app kecil untuk uji, tanpa Gradle: bangun.sh <apk hasil> [folder app]. Bawaannya papan ketik di folder ini.
# Tidak pernah ikut ke APK app.
set -euo pipefail
HASIL=$(realpath -m "$1")
cd "${2:-$(dirname "$0")}"
MIN=$(sed -n 's/.*minSdkVersion="\([0-9]*\)".*/\1/p' AndroidManifest.xml)
B="$ANDROID_HOME/build-tools/36.0.0"
J=$(ls -d "$ANDROID_HOME"/platforms/android-36*/android.jar | head -1)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
"$B/aapt2" compile --dir res -o "$T/res.zip"
"$B/aapt2" link -o "$T/a.apk" -I "$J" --manifest AndroidManifest.xml "$T/res.zip"
javac -nowarn -source 11 -target 11 -classpath "$J" -d "$T/kelas" ./*.java
"$B/d8" --min-api "$MIN" --lib "$J" --output "$T" $(find "$T/kelas" -name "*.class")
(cd "$T" && zip -q a.apk classes.dex)
"$B/zipalign" -f 4 "$T/a.apk" "$T/b.apk"
keytool -genkeypair -keystore "$T/kunci" -storepass android -keypass android -alias uji -keyalg EC -groupname secp256r1 -validity 30 -dname "CN=Papan uji" 2>/dev/null
"$B/apksigner" sign --ks "$T/kunci" --ks-pass pass:android --out "$HASIL" "$T/b.apk"
