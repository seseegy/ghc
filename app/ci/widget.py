"""Widget APK rilis di emulator: kesembilannya, pada ukuran terkecil, bawaan, dan terbesar, di setiap keadaan, gelap dan
terang, dengan warna GripHub dan warna HP, dan dengan huruf besar. Yang diperiksa: tidak ada tulisan atau tombol yang
keluar dari widgetnya, kalimat kita sendiri tidak terpotong, dan warnanya terbaca.
Dipakai: widget.py <apk papan uji>. APK app sudah terpasang."""
import json, re, subprocess, sys, time

ID, TUAN = "id.griphub.code", "id.griphub.papan"
CONTOH = json.load(open("ci/widget-contoh.json"))
CHAT = "0199a2b4-7c1e-7d20-9f00-000000000001"
# Terkecil, bawaan, dan terbesar yang wajar di HP, dalam dp. Satu kotak paling pendek sekitar 51 dp: HP yang direbahkan.
UKURAN = {
    "Papan": ["110x50", "250x50", "110x110", "250x110", "320x180", "380x420"],
    "PapanIzin": ["110x110", "180x110", "250x110", "320x180", "380x300"],
    "PapanTulis": ["180x50", "250x50", "380x70"],
    "PapanPantau": ["180x50", "320x50", "180x110", "250x110", "320x180", "380x300"],
    "PapanNempel": ["50x50", "110x110", "180x180"],
    "PapanAktivitas": ["180x110", "250x110", "320x180", "380x300"],
    "PapanKredit": ["110x50", "250x50", "110x110", "170x180", "320x180"],
    "PapanServer": ["180x110", "250x110", "320x180", "380x300"],
    "PapanProyek": ["110x110", "170x180", "320x110", "380x300"],
}


def adb(*a, masuk=None):
    r = subprocess.run(["adb", *a], capture_output=True, text=True, input=masuk)
    return (r.stdout + r.stderr).strip()


def catatan(tanda, detik=60, wajib=True):
    batas = time.time() + detik
    while time.time() < batas:
        ada = adb("logcat", "-d", "-v", "raw", "-s", "TUAN:I").splitlines()
        if any(b.startswith("GAGAL") for b in ada):
            sys.exit("\n".join(ada)[-4000:])
        if any(b.startswith(tanda) for b in ada):
            return ada
        time.sleep(0.4)
    print(adb("logcat", "-d", "-t", "2000", "*:W")[-5000:])
    if not wajib:
        return None
    sys.exit(f"Tidak ada kabar {tanda}")


def tuan(*a):
    adb("logcat", "-c")
    return adb("shell", "am", "start", "-n", f"{TUAN}/.Tuan", *a)


def geser(x, kini, k=""):
    if isinstance(x, dict):
        return {a: geser(b, kini, a) for a, b in x.items()}
    if isinstance(x, list):
        return [geser(b, kini) for b in x]
    return x + kini if k in ("pada", "sejak", "putus") and isinstance(x, int) else x


def dinamis(x):
    """Kata milik pengguna: judul chat, nama proyek, perintah. Ini boleh dipotong dengan titik tiga."""
    if isinstance(x, dict):
        for a, b in x.items():
            if a in ("judul", "proyek", "ket", "kode", "di", "tempat", "t", "nama", "model", "folder") and isinstance(b, str):
                yield from (s for s in b.split("\n") if len(s) > 2)
            else:
                yield from dinamis(b)
    elif isinstance(x, list):
        for b in x:
            yield from dinamis(b)


adb("shell", "input", "keyevent", "3")
for _ in range(6):
    kata_root = adb("root")
    time.sleep(3)
    adb("wait-for-device")
    if adb("shell", "id", "-u") == "0":
        break
else:
    sys.exit(f"Emulatornya tidak bisa dijadikan root: {kata_root!r}")
SIMPAN = f"/data/data/{ID}/shared_prefs/papan.xml"
if "Success" not in (h := adb("install", "-r", sys.argv[1])):
    sys.exit(f"Papan uji ditolak: {h}")
adb("shell", "appwidget", "grantbind", "--package", TUAN, "--user", "0")
# App dibuka sekali, supaya simpanan widgetnya ada dan Android mengenal widgetnya.
adb("shell", "am", "start", "-W", "-n", f"{ID}/.MainActivity")
for _ in range(30):
    if "isi2" in adb("shell", "cat", SIMPAN):
        break
    time.sleep(1)
else:
    sys.exit(f"App tidak menulis isi widgetnya: {adb('shell', 'cat', SIMPAN)}")
adb("shell", "input", "keyevent", "3")

# Emulator yang baru menyala masih memasang layanan Google, dan pernah tidak membuka papan ujinya sama sekali. Kabar GAGAL
# tetap menghentikan tesnya saat itu juga.
adb("logcat", "-G", "4M")
for coba in (1, 2, 3):
    buka = tuan("--es", "pasang", ",".join(f"{w}:{u}" for w, us in UKURAN.items() for u in us))
    if kabar := catatan("TERPASANG", wajib=coba == 3):
        break
    print(f"Papan uji belum terbuka (percobaan {coba}): {buka}")
    adb("shell", "am", "force-stop", TUAN)
pasang = json.loads(next(b for b in kabar if b.startswith("TERPASANG"))[10:])
print("HASIL|", len(pasang), "widget terpasang di layar utama uji")
PROYEK = {"server": "", "folder": "/home/kamu/toko-kopi", "nama": "toko-kopi", "tempat": "vps-utama"}
ATUR = {"PapanTulis": PROYEK, "PapanPantau": {"chat": CHAT, "judul": "Tambah ekspor CSV"}, "PapanProyek": {"pilih": []}}
salah, dilihat = [], 0


def xml(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;").replace("\n", "&#10;")


def periksa(nama, keadaan, gelap, hp=False, diatur=True, huruf=1.0):
    global dilihat
    x = geser(CONTOH["isi"][keadaan], int(time.time() * 1000))
    x["kata"] = CONTOH["kata"]["en" if keadaan == "inggris" else "id"]
    x["hp"] = hp
    isi = {"isi2": json.dumps(x, ensure_ascii=False)}
    if diatur:
        for i, w in pasang.items():
            if (a := ATUR.get(w.split(":")[0])) is not None:
                isi[f"atur:{i}"] = json.dumps(a)
    # Prosesnya dimatikan dulu, karena simpanan yang sudah dibaca tidak dibaca ulang.
    for p in adb("shell", "pidof", ID).split():
        adb("shell", "kill", "-9", p)
    adb("shell", f"cat > {SIMPAN}", masuk="<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map>\n" + "".join(f'<string name="{xml(a)}">{xml(b)}</string>\n' for a, b in isi.items()) + "</map>\n")
    adb("shell", "cmd", "uimode", "night", "yes" if gelap else "no")
    if adb("shell", "settings", "get", "system", "font_scale") != str(huruf):
        adb("shell", "settings", "put", "system", "font_scale", str(huruf))
        time.sleep(1.5)
    # Jam milik widget sendiri: menggambar ulang semuanya, juga saat app-nya tidak berjalan.
    adb("shell", "am", "broadcast", "-a", "waktu", "-n", f"{ID}/.PenerimaPapan")
    time.sleep(2.5)
    tuan("--es", "potret", nama)
    utuh = []
    for b in catatan(f"SELESAI {nama}"):
        if b.startswith("WIDGET "):
            utuh.append(b[7:])
        elif b.startswith("LANJUT "):
            utuh[-1] += b[7:]
    ada = [json.loads(b) for b in utuh]
    if len(ada) != len(pasang):
        salah.append((nama, "semua", ("tidak tergambar", "", f"{len(ada)} dari {len(pasang)}")))
    milik = {*dinamis(x), "toko-kopi", "vps-utama", "Tambah ekspor CSV"}
    rahasia = [s for s in dinamis(CONTOH["isi"]["penuh"]) if s not in ("GripHub Code", "vps-utama") and not s.startswith(("griphub", "terakhir"))]
    for w in ada:
        dilihat += 1

        def catat(apa, t):
            salah.append((nama, w["w"], (apa, t.get("di", ""), t)))

        if not w["isi"] and not w["gambar"]:
            catat("kosong", {})
        for t in w["isi"]:
            s = t.get("t", "(gambar)")
            if t.get("keluar") and not t.get("gulir"):
                catat("di luar widget", t)
            elif t.get("tinggi"):
                catat("terpotong ke bawah", t)
            elif t.get("potong") and not any(m in s or s in m for m in milik):
                catat("kalimat terpotong", t)
            elif t.get("jelas", 9) < 3:
                catat("sulit dibaca", t)
            if x["rahasia"] and any(r in s for r in rahasia):
                catat("bocor saat dikunci", t)
            if "Error" in s or "Problem loading" in s or "{" in s:
                catat("salah isi", t)
    adb("pull", f"/sdcard/Android/data/{TUAN}/files/{nama}.png", f"../layar-widget-{nama}.png")
    print(f"HASIL| {nama}: {len(ada)} widget")
    return {w["w"]: w for w in ada}


def kata(w):
    return " | ".join(t.get("t", "").replace("\n", " / ") for t in w["isi"])


gelap = periksa("penuh-gelap", "penuh", True)
terang = periksa("penuh-terang", "penuh", False)
for w in gelap.values():
    print("LIHAT|", w["w"], "|", kata(w))
if gelap["Papan:250x110"]["latar"] == terang["Papan:250x110"]["latar"]:
    salah.append(("tema", "Papan", ("latar gelap dan terang sama", "", "")))
warna = periksa("warna-hp-gelap", "penuh", True, hp=True)
periksa("warna-hp-terang", "penuh", False, hp=True)
if warna["Papan:250x110"]["latar"] == gelap["Papan:250x110"]["latar"]:
    salah.append(("warna", "Papan", ("warna HP tidak dipakai", "", "")))
periksa("belum-diatur", "penuh", True, diatur=False)
for n, keadaan in enumerate(k for k in CONTOH["isi"] if k != "penuh"):
    ada = periksa(keadaan, keadaan, n % 2 == 0)
    for u in ("Papan:250x110", "PapanIzin:250x110", "PapanPantau:320x180"):
        if u in ada:
            print("LIHAT|", keadaan, u, "|", kata(ada[u]))
periksa("huruf-besar", "penuh", False, huruf=1.3)
periksa("huruf-besar-izin", "ditolak", True, huruf=1.3)
adb("shell", "settings", "put", "system", "font_scale", "1.0")
adb("shell", "cmd", "uimode", "night", "no")
if salah:
    # Kesalahan yang sama di banyak keadaan ditulis sekali.
    kelompok = {}
    for keadaan, widget, x in salah:
        kelompok.setdefault((widget, x[0], x[1]), []).append((keadaan, x[2]))
    for (widget, apa, di), semua in sorted(kelompok.items()):
        print(f"SALAH| {widget} {di} {apa} ({len(semua)}x: {', '.join(dict.fromkeys(k for k, _ in semua))[:120]}): {str(semua[0][1])[:200]}")
    sys.exit(f"{len(salah)} hal salah di {dilihat} gambar widget")
print("HASIL|", dilihat, "gambar widget: tidak ada yang keluar, terpotong, atau sulit dibaca")
