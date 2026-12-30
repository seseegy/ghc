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
    print(jejak(), f"\nDi depan: {depan()}")
    subprocess.run("adb exec-out screencap -p > ../layar-ikon-gagal.png", shell=True)
    sys.exit(f"Tidak terjadi: {apa}. Ikon sekarang {ikon()}")


def depan():
    m = re.search(r"topResumedActivity=.*? (\S+/\S+) ", adb("shell", "dumpsys", "activity", "activities"))
    return m[1] if m else ""


def jejak():
    return adb("logcat", "-d", "-v", "time", "-s", "UJIIKON:*", "ActivityTaskManager:*", "ActivityManager:I", "PackageManager:*", "AndroidRuntime:*")[-6000:]


def letak(kata):
    adb("shell", "uiautomator", "dump", "/sdcard/x.xml")
    m = re.search(rf'text="{kata}[^"]*"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', adb("shell", "cat", "/sdcard/x.xml"))
    return m and [(int(m[1]) + int(m[3])) // 2, (int(m[2]) + int(m[4])) // 2]


if "Success" not in (h := adb("install", "-r", sys.argv[1])):
    sys.exit(f"App uji ikon ditolak: {h}")
tunggu(lambda: ikon() == [".Semangat"], "satu ikon Semangat setelah dipasang")
adb("logcat", "-G", "8M")


def buka():
    adb("shell", "am", "start", "-W", "-n", f"{ID}/{ikon()[0]}")
    tunggu(lambda: depan().startswith(ID), "app uji terbuka")


for kali, mau in enumerate((".Ngantuk", ".Semangat", ".Ngantuk"), 1):
    # Lewat ikon yang sedang aktif, seperti orang menekannya.
    buka()
    tombol = tunggu(lambda: letak("Tukar ikon saat"), "tombol tukar tampil")
    adb("shell", "input", "tap", *map(str, tombol))
    tunggu(lambda: letak("Siap"), "siap ditukar")
    if ikon() == [mau]:
        sys.exit("Ikon ditukar selagi app masih di depan")
    adb("shell", "input", "keyevent", "3")
    tunggu(lambda: ikon() == [mau], f"ikon menjadi {mau}")
    print("HASIL|", f"penukaran {kali}: tepat satu ikon, {mau}")
    # Sekitar satu detik kemudian Android membersihkan yang memakai ikon lama, dan app yang dibuka lagi secepat itu ikut
    # tertutup. Setelahnya app harus bisa dibuka dan tetap terbuka.
    time.sleep(6)
    print("HASIL|", "masih di daftar app terakhir:", "ya" if ID in adb("shell", "dumpsys", "activity", "recents") else "tidak", "| ditutup di belakang:", "ya" if "DITUTUP" in adb("logcat", "-d", "-s", "UJIIKON:*") else "tidak")
    adb("logcat", "-c")
    buka()
    mulai = time.time()
    while time.time() - mulai < 15:
        if not depan().startswith(ID):
            print(jejak())
            sys.exit(f"App tertutup sendiri {time.time() - mulai:.1f} detik setelah dibuka lagi")
        time.sleep(0.5)
    print("HASIL|", "dibuka lagi 6 detik setelah ditukar: tetap terbuka")
adb("uninstall", ID)
