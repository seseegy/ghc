"""Membuka APK rilis di emulator, menjalankan uji chat dengan mengetuk layar, lalu mencetak hasil yang tampil."""
import re, subprocess, sys, time
import xml.etree.ElementTree as ET


def adb(*a, **k):
    return subprocess.run(["adb", *a], capture_output=True, **k).stdout


def simpul():
    adb("shell", "uiautomator", "dump", "/sdcard/u.xml")
    x = adb("exec-out", "cat", "/sdcard/u.xml")
    return list(ET.fromstring(x).iter("node")) if x.startswith(b"<?xml") else []


def teks(n):
    return n.get("content-desc") or n.get("text") or ""


def cari(kata, detik=60):
    for _ in range(detik // 2):
        for n in simpul():
            if kata in teks(n):
                return n
        time.sleep(2)
    sys.exit(f"Tidak tampil: {kata}\n" + "\n".join(teks(n) for n in simpul()) + adb("logcat", "-d", "-t", "80", text=True))


def ketuk(n):
    a, b, c, d = map(int, re.findall(r"\d+", n.get("bounds")))
    adb("shell", "input", "tap", str((a + c) // 2), str((b + d) // 2))


def gambar(nama):
    open(nama, "wb").write(adb("exec-out", "screencap", "-p"))


ID = "id.griphub.uji.tahap0"
for i in range(3):
    adb("shell", "am", "force-stop", ID)
    adb("shell", "am", "start", "-W", "-n", f"{ID}/.MainActivity")
    cari("Mulai uji chat")
gambar("layar-beranda.png")
ketuk(cari("Mulai uji chat"))
time.sleep(15)
gambar("layar-chat.png")
cari("Ulangi uji chat", 300)
for _ in range(12):
    hasil = [teks(n) for n in simpul() if "Hasil uji GripHub Code" in teks(n)]
    if hasil:
        break
    adb("shell", "input", "swipe", "300", "900", "300", "300", "200")
    time.sleep(1)
gambar("layar-hasil.png")
print(hasil[0] if hasil else sys.exit("Hasil tidak ditemukan"))
if "Mengalir" not in hasil[0] or "Galat" in hasil[0]:
    sys.exit("Hasil tidak lengkap")
