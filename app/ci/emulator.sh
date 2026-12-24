#!/bin/bash
# Menyalakan emulator di mesin GitHub. Lisensi hanya yang sudah ada di mesin itu: tanpa masukan, sdkmanager gagal
# kalau ada yang belum disetujui, bukan menyetujuinya.
set -euo pipefail
PATH="$ANDROID_HOME/platform-tools:$PATH"
S="$ANDROID_HOME/cmdline-tools/latest/bin"
I="system-images;android-36;google_apis;x86_64"
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules >/dev/null
sudo udevadm control --reload-rules && sudo udevadm trigger --name-match=kvm
"$S/sdkmanager" emulator "$I" </dev/null 2>&1 | tr '\r' '\n' | grep -v '^\[' | tail -5
echo no | "$S/avdmanager" create avd -n uji -k "$I" -d pixel_6 >/dev/null
nohup "$ANDROID_HOME/emulator/emulator" -avd uji -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 >/tmp/emulator.log 2>&1 &
for _ in $(seq 120); do
	kill -0 $! 2>/dev/null || { tail -30 /tmp/emulator.log; exit 1; }
	[ "$(timeout 5 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break
	sleep 3
done
adb shell getprop ro.build.version.release
adb shell settings put global window_animation_scale 0
adb shell input keyevent 82
