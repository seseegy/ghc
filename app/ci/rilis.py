"""Membuka APK rilis di emulator: menyala tanpa galat, dan layar pertamanya difoto."""
import subprocess, sys, time

ID = "id.griphub.code"


def adb(*a, **k):
    return subprocess.run(["adb", *a], capture_output=True, **k).stdout


lama = []
for i in range(5):
    adb("shell", "am", "force-stop", ID)
    time.sleep(1)
    x = adb("shell", "am", "start", "-W", "-n", f"{ID}/.MainActivity", text=True)
    lama += [int(b.split()[-1]) for b in x.splitlines() if b.startswith("TotalTime")]
    time.sleep(3)
print("TotalTime ms:", lama)
for tema in ("yes", "no"):
    adb("shell", "cmd", "uimode", "night", tema)
    time.sleep(2)
    open(f"layar-{'gelap' if tema == 'yes' else 'terang'}.png", "wb").write(adb("exec-out", "screencap", "-p"))
adb("shell", "input", "keyevent", "3")
time.sleep(1)
open("layar-ikon.png", "wb").write(adb("exec-out", "screencap", "-p"))
catatan = adb("logcat", "-d", text=True)
galat = [b for b in catatan.splitlines() if "FATAL EXCEPTION" in b or "E flutter" in b]
if galat or not adb("shell", "pidof", ID):
    sys.exit("\n".join(galat) or "App berhenti sendiri")
