"""App uji ikon di emulator: ikonnya ditukar setelah app ditinggalkan, selalu tepat satu, dan tetap bisa dibuka.
Dipakai: ikon.py <apk uji ikon>"""
import re, subprocess, sys, time

ID = "id.griphub.ujiikon"


def adb(*a):
    r = subprocess.run(["adb", *a], capture_output=True, text=True)
    return (r.stdout + r.stderr).strip()


def ikon():
    x = adb("shell", "cmd", "package", "query-activities", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", ID)
    return sorted(re.findall(rf"{ID}/(\S+)", x))


def tunggu(benar, apa, detik=40):
    batas = time.time() + detik
    while time.time() < batas:
        if x := benar():
            return x
        time.sleep(0.5)
    print(adb("logcat", "-d", "-t", "1500", "*:W")[-4000:])
    sys.exit(f"Tidak terjadi: {apa}. Ikon sekarang {ikon()}")


def letak(kata):
    adb("shell", "uiautomator", "dump", "/sdcard/x.xml")
    m = re.search(rf'text="{kata}[^"]*"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', adb("shell", "cat", "/sdcard/x.xml"))
    return m and [(int(m[1]) + int(m[3])) // 2, (int(m[2]) + int(m[4])) // 2]


if "Success" not in (h := adb("install", "-r", sys.argv[1])):
    sys.exit(f"App uji ikon ditolak: {h}")
tunggu(lambda: ikon() == [".Semangat"], "satu ikon Semangat setelah dipasang")
for kali, mau in enumerate((".Ngantuk", ".Semangat", ".Ngantuk"), 1):
    # Lewat ikon yang sedang aktif, seperti orang menekannya.
    print(adb("shell", "am", "start", "-W", "-n", f"{ID}/{ikon()[0]}").splitlines()[-1])
    tombol = tunggu(lambda: letak("Tukar ikon saat"), "tombol tukar tampil")
    adb("shell", "input", "tap", *map(str, tombol))
    tunggu(lambda: letak("Siap"), "siap ditukar")
    if ikon() == [mau]:
        sys.exit("Ikon ditukar selagi app masih di depan")
    adb("shell", "input", "keyevent", "3")
    tunggu(lambda: ikon() == [mau], f"ikon menjadi {mau}")
    print("HASIL|", f"penukaran {kali}: tepat satu ikon, {mau}")
adb("uninstall", ID)
