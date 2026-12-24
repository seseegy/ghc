"""APK rilis di emulator: disambungkan ke server uji, ditimpa APK berikutnya, lalu harus tersambung lagi tanpa pairing.
Dipakai: pasang_ulang.py <apk berikutnya>. pembantu.py harus sudah jalan."""
import html, json, re, socket, subprocess, sys, time

ID = "id.griphub.code"
APK = sys.argv[1]


def adb(*a):
    r = subprocess.run(["adb", *a], capture_output=True, text=True)
    return (r.stdout + r.stderr).strip()


def minta(apa, **m):
    for sisa in range(30, -1, -1):
        try:
            s = socket.create_connection(("127.0.0.1", 8099), 60)
            break
        except OSError:
            if not sisa:
                raise
            time.sleep(1)
    with s, s.makefile("rw") as f:
        f.write(json.dumps({"do": apa, **m}) + "\n")
        f.flush()
        r = json.loads(f.readline())
    if r.get("error"):
        sys.exit(f"{apa}: {r['error']}")
    return r


def layar():
    adb("shell", "uiautomator", "dump", "/sdcard/u.xml")
    x = adb("exec-out", "cat", "/sdcard/u.xml")
    ada = []
    for simpul in re.findall(r"<node [^>]*>", x):
        kotak = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', simpul)
        for t in re.findall(r'(?:text|content-desc)="([^"]+)"', simpul):
            ada.append((html.unescape(t), tuple(map(int, kotak.groups()))))
    return ada


def tampil(*salah_satu, bukan=(), detik=60):
    batas = time.time() + detik
    while True:
        ada = layar()
        for t, k in ada:
            if any(b in t for b in bukan):
                sys.exit(f"Muncul: {t}")
            if any(s in t for s in salah_satu):
                return k
        if time.time() > batas:
            sys.exit(f"Tidak tampil: {salah_satu}. Di layar: {[t for t, _ in ada]}")


def versi():
    return int(re.search(r"versionCode=(\d+)", adb("shell", "dumpsys", "package", ID)).group(1))


SAMBUNG = ("Sambungkan server", "Connect a server")
BERANDA = ("Mau mulai di folder mana", "Which folder do you want")
adb("shell", "am", "start", "-W", "-n", f"{ID}/.MainActivity")
tampil(*SAMBUNG)
minta("tautan", link=minta("pair", address="10.0.2.2")["link"])
tampil("Empat kata ini harus sama", "These four words must match")
for _ in range(60):
    if any(k.get("stage") == "ask" for k in minta("kabar")["list"]):
        break
    time.sleep(0.5)
minta("approve", ok=True)
a, b, c, d = tampil("Sama, sambungkan", "They match, connect")
time.sleep(1)
adb("shell", "input", "tap", str((a + c) // 2), str((b + d) // 2))
tampil(*BERANDA)
awal, hp = versi(), minta("devices")["list"]
print("HASIL| tersambung, versi", awal, "dan", len(hp), "HP terdaftar")

hasil = adb("install", "-r", APK)
if "Success" not in hasil:
    sys.exit(f"APK berikutnya ditolak: {hasil}")
if versi() <= awal:
    sys.exit(f"Versinya tidak naik: {awal} lalu {versi()}")
adb("shell", "am", "start", "-W", "-n", f"{ID}/.MainActivity")
tampil(*BERANDA, bukan=SAMBUNG)
if [x["id"] for x in minta("devices")["list"]] != [x["id"] for x in hp]:
    sys.exit("Daftar HP di server berubah")
# Beranda bisa berasal dari simpanan. Kabar dicabut hanya sampai kalau app-nya sungguh tersambung dengan kunci lamanya.
minta("revoke", device=hp[0]["id"])
tampil("HP ini sudah dicabut", "This phone was removed")
print("HASIL| ditimpa versi", versi(), "dan tersambung lagi tanpa pairing")
