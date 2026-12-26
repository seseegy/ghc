"""APK rilis di emulator: disambungkan ke server uji, ditimpa APK berikutnya, lalu harus tersambung lagi tanpa pairing.
Dipakai: pasang_ulang.py <apk berikutnya>. pembantu.py harus sudah jalan."""
import html, json, re, socket, struct, subprocess, sys, time, zlib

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


def ketuk(k):
    adb("shell", "input", "tap", str((k[0] + k[2]) // 2), str((k[1] + k[3]) // 2))
    time.sleep(1)


# Gambar: dibagikan dari app lain, lalu dipilih lewat pemilih gambar milik Android.
def bagian(jenis, isi):
    return struct.pack(">I", len(isi)) + jenis + isi + struct.pack(">I", zlib.crc32(jenis + isi))


for nama, warna in (("satu", b"\x5a\x8c\x3c"), ("dua", b"\xc8\x78\x28")):
    isi = zlib.compress((b"\0" + warna * 3000) * 2000)
    open(f"/tmp/{nama}.png", "wb").write(b"\x89PNG\r\n\x1a\n" + bagian(b"IHDR", struct.pack(">IIBBBBB", 3000, 2000, 8, 2, 0, 0, 0)) + bagian(b"IDAT", isi) + bagian(b"IEND", b""))
    adb("push", f"/tmp/{nama}.png", f"/sdcard/Pictures/{nama}.png")
    adb("shell", "content", "call", "--uri", "content://media/", "--method", "scan_file", "--arg", f"/sdcard/Pictures/{nama}.png")
for _ in range(20):
    ids = re.findall(r"_id=(\d+)", adb("shell", "content", "query", "--uri", "content://media/external/images/media", "--projection", "_id"))
    if len(ids) >= 2:
        break
    time.sleep(1)
else:
    sys.exit("Gambar uji tidak masuk galeri")
# Izin bacanya hanya ikut alamat di -d; app biasa mendapatkannya sendiri dari Android saat membagikan.
uri = f"content://media/external/images/media/{ids[0]}"
adb("shell", "am", "start", "-a", "android.intent.action.SEND", "-d", uri, "-t", "image/png", "--grant-read-uri-permission", "--eu", "android.intent.extra.STREAM", uri, "-n", f"{ID}/.MainActivity")
tampil("Hapus gambar 1", "Remove image 1")
ketuk(tampil("Lampirkan gambar", "Attach images"))
ketuk(tampil("Photo taken", "Media taken", "Foto diambil"))
ketuk(tampil("Add (", "Add", "Done", "Tambahkan"))
tampil("Hapus gambar 2", "Remove image 2", detik=20)
open("../layar-gambar.png", "wb").write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)
print("HASIL| gambar dibagikan dan dipilih, keduanya tampil di kolom tulis")

# Beranda bisa berasal dari simpanan. Kabar dicabut hanya sampai kalau app-nya sungguh tersambung dengan kunci lamanya.
minta("revoke", device=hp[0]["id"])
tampil("HP ini sudah dicabut", "This phone was removed")
print("HASIL| ditimpa versi", versi(), "dan tersambung lagi tanpa pairing")
