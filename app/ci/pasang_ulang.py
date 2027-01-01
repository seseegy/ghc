"""APK rilis di emulator: versi lama disambungkan ke server uji dan dipakai, ditimpa versi ini, lalu ditimpa versi
berikutnya. Setiap kali, chat dan sambungannya harus tetap ada tanpa pairing lagi.
Dipakai: pasang_ulang.py <apk lama> <apk ini> <apk berikutnya> <apk papan uji>. pembantu.py harus sudah jalan."""
import html, json, re, socket, struct, subprocess, sys, time, zlib

ID = "id.griphub.code"
LAMA, INI, BERIKUTNYA, PAPAN = sys.argv[1:5]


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


def tampil(*salah_satu, bukan=(), detik=60, persis=False):
    batas = time.time() + detik
    while True:
        ada = layar()
        for t, k in ada:
            if any(b in t for b in bukan):
                sys.exit(f"Muncul: {t}")
            if any(s == t if persis else s in t for s in salah_satu):
                return k
        if time.time() > batas:
            sys.exit(f"Tidak tampil: {salah_satu}. Di layar: {[t for t, _ in ada]}")


def foto(nama):
    open(f"../layar-{nama}.png", "wb").write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)


def buka_panel(*salah_satu):
    """Membuka panel notifikasi. Panel yang masih menutup setelah tombolnya diketuk bisa menelan satu perintah buka."""
    for _ in range(6):
        adb("shell", "cmd", "statusbar", "expand-notifications")
        time.sleep(2)
        if any(s in t for t, _ in layar() for s in salah_satu):
            return
    sys.exit(f"Panel notifikasi tidak terbuka. Di layar: {[t for t, _ in layar()]}")


def versi():
    return int(re.search(r"versionCode=(\d+)", adb("shell", "dumpsys", "package", ID)).group(1))


def ikon():
    """Ikon app yang aktif menurut Android. Harus selalu tepat satu."""
    x = adb("shell", "cmd", "package", "query-activities", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", ID)
    return sorted(re.findall(rf"{ID}/(\S+)", x))


SAMBUNG = ("Sambungkan server", "Connect a server")
BERANDA = ("Mau mulai di folder mana", "Which folder do you want")


def ketuk(k):
    adb("shell", "input", "tap", str((k[0] + k[2]) // 2), str((k[1] + k[3]) // 2))
    time.sleep(1)


def tulis(s):
    adb("shell", "input", "text", s.replace(" ", "%s"))
    time.sleep(1)


def timpa(apk):
    """Memasang di atas yang ada. Versinya harus naik, dan server harus tetap mengenal HP yang sama."""
    dulu = versi()
    hasil = adb("install", "-r", apk)
    if "Success" not in hasil:
        sys.exit(f"{apk} ditolak: {hasil}")
    if versi() <= dulu:
        sys.exit(f"Versinya tidak naik: {dulu} lalu {versi()}")
    # Nama ikonnya tetap, jadi yang sudah ada di layar utama HP tidak hilang.
    if ikon() != [".MainActivity"]:
        sys.exit(f"Ikon app berubah setelah diperbarui: {ikon()}")
    adb("shell", "am", "start", "-W", "-n", f"{ID}/.MainActivity")


adb("uninstall", ID)
hasil = adb("install", LAMA)
if "Success" not in hasil:
    sys.exit(f"Versi lama ditolak: {hasil}")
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

PROYEK = minta("kabar")["list"][0]["project"].rstrip("/").split("/")[-1]
minta("scripts", list=[{"when": "halo lama", "steps": [{"text": "Jawaban untuk versi lama."}]}])
ketuk(tampil(PROYEK))
# Kolomnya sendiri tidak bernama di versi lama; letaknya di kiri tombol kirim.
a, b, c, d = tampil("Kirim", "Send")
ketuk((a - 300, b, a - 100, d))
tulis("halo lama")
ketuk(tampil("Kirim", "Send"))
tampil("Jawaban untuk versi lama")
time.sleep(3)

timpa(INI)
# Chat pertamanya sudah selesai, jadi widgetnya ditawarkan. Sekali saja: setelah ditimpa lagi di bawah tidak muncul.
tampil("Taruh di layar utama?", "Put it on your home screen?", bukan=SAMBUNG)
foto("tawar-widget")
ketuk(tampil("Nanti", "Later", persis=True))
ketuk(tampil("halo lama", "Jawaban untuk versi lama", bukan=SAMBUNG))
tampil("Jawaban untuk versi lama")
adb("shell", "input", "keyevent", "4")
time.sleep(2)
if [x["id"] for x in minta("devices")["list"]] != [x["id"] for x in hp]:
    sys.exit("Daftar HP di server berubah")
print("HASIL| ditimpa dari versi lama ke", versi(), "dan chatnya masih ada, tanpa pairing")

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
ketuk(tampil("Lampirkan", "Attach"))
ketuk(tampil("Dari galeri", "From your gallery"))
ketuk(tampil("Photo taken", "Media taken", "Foto diambil"))
ketuk(tampil("Add (", "Add", "Done", "Tambahkan"))
tampil("Hapus gambar 2", "Remove image 2", detik=20)
open("../layar-gambar.png", "wb").write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)
print("HASIL| gambar dibagikan dan dipilih, keduanya tampil di kolom tulis")



def kabar_android():
    x = adb("shell", "dumpsys", "notification", "--noredact")
    return [b for b in x.split("NotificationRecord(")[1:] if f"pkg={ID}" in b[:200]]


def tunggu_kabar(isi, detik=60):
    batas = time.time() + detik
    while time.time() < batas:
        if any(isi in b for b in kabar_android()):
            return
        time.sleep(1)
    sys.exit(f"Notifikasi tidak muncul: {isi}. Yang ada: {[re.findall(r'android.(?:title|text)=.*', b) for b in kabar_android()]}")


# Berkas selain gambar, lewat pemilih berkas milik Android.
adb("shell", "sh", "-c", "'echo galat-dari-log-uji > /sdcard/Download/catatan-uji.txt'")
adb("shell", "content", "call", "--uri", "content://media/", "--method", "scan_file", "--arg", "/sdcard/Download/catatan-uji.txt")
ketuk(tampil("Lampirkan", "Attach"))
ketuk(tampil("PDF, log, zip"))
time.sleep(3)
if not any("catatan-uji" in t for t, _ in layar()):
    ketuk(tampil("Show roots", "Tampilkan root"))
    ketuk(tampil("Downloads", "Download"))
ketuk(tampil("catatan-uji"))
tampil("Hapus catatan-uji.txt", "Remove catatan-uji.txt", detik=20)
print("HASIL| berkas dipilih lewat pemilih Android")

# Notifikasi: agent bekerja selagi app di belakang dan HP tertidur, meminta izin, lalu selesai.
minta("put", path="skrip.js", text="console.log('jalan')")
minta("scripts", list=[{"when": "kerja di belakang", "steps": [
    {"tool": {"name": "bash", "arguments": {"command": "sleep 12"}}},
    {"tool": {"name": "bash", "arguments": {"command": "node skrip.js"}}},
    {"text": "Beres dikerjakan."},
]}])
if any(b in t for b in BERANDA for t, _ in layar()):
    ketuk(tampil(PROYEK))
a, b, c, d = tampil("Lampirkan", "Attach")
ketuk((c + 100, b, c + 300, d))
tulis("kerja di belakang")
ketuk(tampil("Kirim", "Send"))
# Judul dialognya juga memuat kata "Allow", jadi tombolnya dicari persis.
ketuk(tampil("Allow", "Izinkan", persis=True))
# Ketukan selagi dialognya masih bergerak masuk tidak diterima, dan izinnya tercatat sesaat setelah diketuk.
for _ in range(15):
    if "POST_NOTIFICATIONS: granted=true" in adb("shell", "dumpsys", "package", ID):
        break
    lagi = [k for t, k in layar() if t in ("Allow", "Izinkan")]
    if lagi:
        ketuk(lagi[0])
    time.sleep(1)
else:
    sys.exit(f"Izin notifikasi tidak diberikan. Di layar: {[t for t, _ in layar()]}")
time.sleep(1)
adb("shell", "input", "keyevent", "3")
for _ in range(10):
    if "PenjagaKerja" in adb("shell", "dumpsys", "activity", "services", ID):
        break
    time.sleep(1)
else:
    print(adb("shell", "dumpsys", "activity", "services", ID)[-1500:])
    print(adb("logcat", "-d", "-t", "400", "-s", "ActivityManager:W", "flutter:V", "AndroidRuntime:E")[-3000:])
    adb("shell", "am", "start", "-n", f"{ID}/.MainActivity")
    time.sleep(3)
    print([t for t, _ in layar()])
    sys.exit("Layanan penjaga tidak menyala")
adb("shell", "dumpsys", "battery", "unplug")
adb("shell", "input", "keyevent", "223")
print("HASIL| tidur dalam:", adb("shell", "dumpsys", "deviceidle", "force-idle"))
tunggu_kabar("node skrip.js", 90)
# Penjaganya ikut diperbarui dari belakang, tanpa dinyalakan ulang.
for _ in range(15):
    jaga = [b for b in kabar_android() if re.search(r"\bid=3\b", b[:300])]
    if any("waiting for your answer" in b or "menunggu jawabanmu" in b for b in jaga):
        break
    time.sleep(1)
else:
    sys.exit(f"Notifikasi penjaga tidak diperbarui: {[re.findall(r'android.(?:title|text)=.*', b) for b in jaga]}")
if "PenjagaKerja" not in adb("shell", "dumpsys", "activity", "services", ID):
    sys.exit("Layanan penjaga mati selagi menunggu jawaban")
print("HASIL| penjaganya diperbarui dari belakang")
adb("shell", "dumpsys", "deviceidle", "unforce")
adb("shell", "input", "keyevent", "224")
adb("shell", "wm", "dismiss-keyguard")
buka_panel("node skrip.js", "Jalankan", "Run", "Izinkan sekali", "Allow once")
foto("notifikasi-izin")
if not any("Izinkan sekali" in t or "Allow once" in t for t, _ in layar()):
    # Notifikasinya masih terlipat di panel.
    ketuk(tampil("node skrip.js", "Jalankan", "Run"))
ketuk(tampil("Izinkan sekali", "Allow once"))
print("HASIL| izin dijawab dari notifikasi")
tunggu_kabar("Beres dikerjakan", 60)
for _ in range(20):
    if "PenjagaKerja" not in adb("shell", "dumpsys", "activity", "services", ID):
        break
    time.sleep(1)
else:
    sys.exit("Layanan penjaga masih menyala setelah selesai")
# Yang tampil di layar kunci menyebut hal yang sama dengan notifikasinya.
umum = [re.findall(r"android\.text=.*", b.split("publicNotification", 1)[1]) for b in kabar_android() if "Beres dikerjakan" in b and "publicNotification" in b]
print("HASIL| teks notifikasi selesai di layar kunci:", umum)
if any(not re.search(r"\((Selesai|Finished)\)", " ".join(x)) for x in umum):
    sys.exit(f"Teks layar kuncinya tidak menyebut selesai: {umum}")
buka_panel("Beres dikerjakan")
foto("notifikasi-selesai")
ketuk(tampil("Beres dikerjakan"))
tampil("Beres dikerjakan.")
if any("Beres" in b for b in kabar_android()):
    sys.exit("Notifikasinya masih ada setelah dibuka")
foto("chat-dari-notifikasi")
adb("shell", "dumpsys", "battery", "reset")
c = minta("calls")
if not any("galat-dari-log-uji" in u for u in c["users"]):
    sys.exit("Isi berkas tidak sampai ke agent")
print("HASIL| selesai dikabarkan, penjaganya berhenti, dan chatnya terbuka dari notifikasi")

# Panel digeser turun dengan jari: yang pendek kembali, yang jauh menutup menunya saja.
# "Info chat" tidak dipakai sebagai tanda: cincin konteks di kepala layar juga bernama begitu.
def geser_turun(jauh):
    a, b, c, d = tampil("Muat ulang chat", "Reload the chat")
    adb("shell", "input", "swipe", str((a + c) // 2), str((b + d) // 2), str((a + c) // 2), str((b + d) // 2 + jauh), "700")
    time.sleep(2)


ketuk(tampil("Menu chat", "Chat menu"))
awal_menu = tampil("Muat ulang chat", "Reload the chat")
geser_turun(90)
if tampil("Muat ulang chat", "Reload the chat") != awal_menu:
    sys.exit("Panel yang digeser sedikit tidak kembali ke tempatnya")
geser_turun(700)
if any("Muat ulang chat" in t or "Reload the chat" in t for t, _ in layar()):
    sys.exit("Panel yang digeser jauh tidak tertutup")
tampil("Beres dikerjakan.")
print("HASIL| panel mengikuti jari, kembali, dan tertutup")

# Ekspor: disimpan lewat Android, lalu dibagikan ke app lain.
ketuk(tampil("Menu chat", "Chat menu"))
ketuk(tampil("Info chat", "Chat info"))
for _ in range(4):
    adb("shell", "input", "swipe", "500", "1500", "500", "500", "200")
ketuk(tampil("Ekspor chat", "Export chat"))
ketuk(tampil("Simpan ke HP", "Save to the phone"))
# Persis: "Save to the phone" milik app bisa masih tampil sebelum layar simpan milik Android terbuka.
ketuk(tampil("SAVE", "Save", "Simpan", "SIMPAN", persis=True))
for _ in range(15):
    if "Beres dikerjakan" in adb("shell", "cat", "/sdcard/Download/*.md"):
        break
    time.sleep(1)
else:
    sys.exit(f"Ekspornya tidak tersimpan: {adb('shell', 'ls', '/sdcard/Download')}. Di layar: {[t for t, _ in layar()]}")
ketuk(tampil("Ekspor chat", "Export chat"))
ketuk(tampil("Bagikan", "Share"))
time.sleep(3)
if "Chooser" not in adb("shell", "dumpsys", "activity", "activities") and "Resolver" not in adb("shell", "dumpsys", "activity", "activities"):
    sys.exit("Menu bagikan tidak terbuka")
foto("bagikan")
print("HASIL| ekspor tersimpan dan menu bagikan terbuka")
adb("shell", "input", "keyevent", "4")
time.sleep(1)

# Bypass: ditolak selama mati di server, lalu perlu PIN HP, tampil jelas, dan dimatikan dengan satu ketukan.
def pilih_bypass():
    ketuk(tampil("Menu chat", "Chat menu"))
    ketuk(tampil("Kapan agent bertanya", "When the agent asks"))
    # Izinnya ditanyakan ke server begitu daftarnya terbuka.
    time.sleep(2)
    ketuk(tampil("Bypass"))


adb("shell", "am", "start", "-n", f"{ID}/.MainActivity")
time.sleep(2)
for _ in range(4):
    if any("Menu chat" in t or "Chat menu" in t for t, _ in layar()):
        break
    adb("shell", "input", "keyevent", "4")
    time.sleep(1)
pilih_bypass()
tampil("griphub server atur bypass nyala")
adb("shell", "input", "keyevent", "4")
time.sleep(1)
minta("bypass", on=True)
adb("shell", "locksettings", "set-pin", "1234")
pilih_bypass()
ketuk(tampil("Ya, bypass semua", "Yes, bypass everything"))
# Layar PIN milik Android menampilkan alasan dari app. Angkanya baru diketik setelah layar itu siap.
for _ in range(20):
    ada = [t for t, _ in layar()]
    if not any("Your message" in t or "Pesanmu" in t for t in ada) and any("PIN" in t for t in ada):
        break
    time.sleep(1)
else:
    print(adb("logcat", "-d", "-t", "3000")[-6000:])
    sys.exit(f"Layar PIN tidak muncul: {ada}")
print("HASIL| layar PIN:", ada)
foto("bypass-pin")
time.sleep(1)
for x in "1234":
    adb("shell", "input", "keyevent", str(7 + int(x)))
adb("shell", "input", "keyevent", "66")
time.sleep(3)
ada = [t for t, _ in layar()]
if not any("Bypass nyala" in t or "Bypass is on" in t for t in ada):
    print("HASIL| setelah PIN:", ada)
    print("\n".join(x for x in adb("logcat", "-d", "-t", "4000").splitlines() if re.search(r"iometric|redential|flutter|LockSettings|Keyguard", x))[-6000:])
tampil("Bypass nyala", "Bypass is on")
foto("bypass-nyala")
ketuk(tampil("Tanya lagi", "Ask again"))
for _ in range(15):
    if not any("Bypass nyala" in t or "Bypass is on" in t for t, _ in layar()):
        break
    time.sleep(1)
else:
    sys.exit("Bypass masih nyala setelah diminta bertanya lagi")
adb("shell", "locksettings", "clear", "--old", "1234")
minta("bypass", on=False)
print("HASIL| Bypass perlu izin server dan PIN HP, dan mati dengan satu ketukan")

# Gambar dari papan ketik. Papan uji menempel seperti Papan klip Gboard: hanya kalau kolomnya mengaku menerima gambar.
PAPAN_ID = "id.griphub.papan"


def tempel(nama, mime):
    adb("logcat", "-c")
    adb("shell", "am", "broadcast", "-a", f"{PAPAN_ID}.TEMPEL", "-p", PAPAN_ID, "--es", "nama", nama, "--es", "mime", mime)
    for _ in range(20):
        ada = adb("logcat", "-d", "-s", "PAPAN:I")
        if f"{nama} diserahkan: true" in ada:
            return
        if f"{nama} di" in ada:
            break
        time.sleep(0.5)
    sys.exit(f"{nama} tidak diterima kolom tulis: {ada}")


hasil = adb("install", "-r", PAPAN)
if "Success" not in hasil:
    sys.exit(f"Papan uji ditolak: {hasil}")
awal_papan = adb("shell", "settings", "get", "secure", "default_input_method")
# Android baru mengenal papan ketiknya beberapa saat setelah terpasang; sebelum itu perintahnya ditolak.
for _ in range(20):
    kata = [adb("shell", "ime", x, f"{PAPAN_ID}/.Papan") for x in ("enable", "set")]
    if PAPAN_ID in adb("shell", "settings", "get", "secure", "default_input_method"):
        break
    time.sleep(1)
else:
    sys.exit(f"Papan uji tidak bisa dipilih: {kata}. Yang dikenal: {adb('shell', 'ime', 'list', '-a', '-s')}")
minta("scripts", list=[{"when": "lihat tempelan", "steps": [{"text": "Dua gambar dari papan ketik."}]}])
a, b, c, d = tampil("Lampirkan", "Attach")
ketuk((c + 100, b, c + 300, d))
# Papan ketik ada di jendelanya sendiri, jadi tidak terbaca dari layar app.
for _ in range(20):
    ime = adb("shell", "dumpsys", "input_method")
    if f"{PAPAN_ID}/.Papan" in "".join(re.findall(r"m(?:CurId|CurMethodId|SelectedMethodId)=.*", ime)) and "mInputShown=true" in ime:
        break
    time.sleep(1)
else:
    sys.exit(f"Papan uji tidak terbuka: {re.findall(r'm(?:CurId|CurMethodId|InputShown|SelectedMethodId)=.*', ime)}")
tempel("lokasi.jpg", "image/jpeg")
tampil("Hapus gambar 1", "Remove image 1", detik=20)
tempel("gerak.gif", "image/gif")
tampil("Hapus gambar 2", "Remove image 2", detik=20)
foto("papan-ketik")
tempel("rusak.png", "image/png")
tampil("Gambar dari keyboard tidak bisa dibaca", "The image from the keyboard could not be read", detik=20)
if any("Hapus gambar 3" in t or "Remove image 3" in t for t, _ in layar()):
    sys.exit("Berkas yang bukan gambar ikut terlampir")
tulis("lihat tempelan")
ketuk(tampil("Kirim", "Send"))
tampil("Dua gambar dari papan ketik")
isi = minta("calls")["pictures"]
if [x["mime"] for x in isi[-2:]] != ["image/jpeg", "image/jpeg"] or any(x["meta"] for x in isi):
    sys.exit(f"Gambar dari papan ketik tidak sampai, atau masih membawa lokasi: {isi}")
adb("shell", "ime", "set", awal_papan)
adb("uninstall", PAPAN_ID)
print("HASIL| gambar dan GIF dari papan ketik terlampir, terkirim tanpa lokasi, dan yang rusak dikatakan")

# Pintasan ikon dan widget.
if "baru" not in adb("shell", "dumpsys", "shortcut", ID):
    sys.exit("Pintasan ikon tidak terdaftar")
adb("shell", "am", "start", "-n", f"{ID}/.MainActivity", "--es", "pintasan", "cari")
tampil("Cari judul", "Cari", "Search")
foto("pintasan-cari")
adb("shell", "am", "start", "-n", f"{ID}/.MainActivity", "--es", "pintasan", "baru")
time.sleep(3)
if "mInputShown=true" not in adb("shell", "dumpsys", "input_method"):
    sys.exit("Pintasan chat baru tidak menaruh kursor di kolom tulis")
adb("shell", "input", "keyevent", "4")
time.sleep(1)
ketuk(tampil("Tersambung", "Connected"))
for _ in range(8):
    baris = [k for t, k in layar() if re.match(r"Widgets?(\n|$)", t)]
    if baris and baris[0][3] < 1900:
        break
    adb("shell", "input", "swipe", "500", "1500", "500", "900", "300")
    time.sleep(1)
else:
    sys.exit(f"Baris Widget tidak ada di Pengaturan: {[t for t, _ in layar()]}")
ketuk(baris[0])
foto("widget-pengaturan")


def pasang(*nama):
    """Tekan Pasang di app, lalu setujui pertanyaan milik Android."""
    ketuk(tampil(*nama))
    time.sleep(1)


def setujui():
    ketuk(tampil("Add to home screen", "Add automatically", "Tambahkan ke layar utama", "Tambahkan"))
    time.sleep(3)


def di_layar_utama(*teks, detik=60):
    """Widgetnya bisa ditaruh Android di halaman mana saja."""
    batas = time.time() + detik
    while time.time() < batas:
        adb("shell", "input", "keyevent", "3")
        time.sleep(1.5)
        for _ in range(4):
            for t, k in layar():
                if any(s in t for s in teks):
                    return k
            adb("shell", "input", "swipe", "950", "900", "100", "900", "200")
            time.sleep(1.5)
    foto("widget-hilang")
    sys.exit(f"Tidak ada di layar utama: {teks}. Yang tampil: {[t for t, _ in layar()]}")


def ke_app():
    adb("shell", "am", "start", "-n", f"{ID}/.MainActivity")
    time.sleep(2)


pasang("Pasang Izin menunggu", "Add Waiting for permission")
setujui()
ke_app()
pasang("Pasang Chat aktif", "Add Active chats")
setujui()
ke_app()
# Yang ini memilih proyeknya dulu.
pasang("Pasang Tulis cepat", "Add Quick message")
ketuk(tampil(PROYEK))
ketuk(tampil("Pasang", "Add", persis=True))
setujui()
di_layar_utama("Tidak ada yang menunggu", "Nothing is waiting")
di_layar_utama("Tidak ada yang bekerja", "Nothing at work")
foto("widget")
di_layar_utama(f"{PROYEK} ·")
ketuk(tampil("Tulis pesan", "Write a message", persis=True))
for _ in range(12):
    time.sleep(1)
    if "mInputShown=true" in adb("shell", "dumpsys", "input_method") and any(PROYEK in t for t, _ in layar()):
        break
else:
    foto("tulis-cepat-gagal")
    sys.exit(f"Tulis cepat tidak membuka kolom tulis: {[t for t, _ in layar()]}")
print("HASIL| tiga widget dipasang dari dalam app, dan Tulis cepat membuka kolom tulis proyeknya")

# Izin ditolak dari widget: sampai ke server, dan perintahnya tidak pernah jalan.
minta("put", path="tulis.js", text="require('node:fs').writeFileSync('bocor.txt', 'x')")
minta("scripts", list=[{"when": "tolak dari widget", "steps": [
    {"tool": {"name": "bash", "arguments": {"command": "node tulis.js"}}},
    {"text": "Lanjut tanpa perintah itu."},
]}])
tulis("tolak dari widget")
ketuk(tampil("Kirim", "Send"))
time.sleep(1)
di_layar_utama("node tulis.js", detik=90)
foto("widget-izin")
ketuk(tampil("Tolak", "Deny", persis=True))
tampil("Sudah ditolak", "Denied", "Menolak", "Denying", detik=10)
foto("widget-ditolak")
tunggu_kabar("Lanjut tanpa perintah itu", 60)
if minta("exists", path="bocor.txt")["ok"]:
    sys.exit("Perintah yang ditolak dari widget tetap jalan")
di_layar_utama("Tidak ada yang menunggu", "Nothing is waiting", detik=40)
print("HASIL| izin ditolak dari widget, sampai ke server, dan perintahnya tidak jalan")
adb("shell", "am", "start", "-n", f"{ID}/.MainActivity")
time.sleep(2)

# Bantuan: panduannya terbaca dari dalam APK, dan pemeriksaannya bertanya ke Android dan server yang sungguhan.
adb("shell", "am", "start", "-n", f"{ID}/.MainActivity", "--es", "pintasan", "baru")
time.sleep(3)
tulis("/bantuan")
ketuk(tampil("Kirim", "Send"))
ketuk(tampil("Menjawab izin", "Answering permissions"))
tampil("cukup diketuk", "a tap is enough")
foto("bantuan")
adb("shell", "input", "keyevent", "4")
time.sleep(1)
ketuk(tampil("Periksa masalah", "Check for problems"))
ketuk(tampil("Periksa semua", "Check all"))
for kata in (("Tersambung, menjawab", "Connected, answers", "Tersambung, tetapi lambat", "Connected, but slow"), ("Berjalan ·", "Running ·"), ("Diatur Android", "Managed by Android", "Tidak dibatasi", "Not restricted")):
    tampil(*kata, detik=40)
foto("periksa")
print("HASIL| panduan terbaca di APK, dan pemeriksaan masalah menjawab dari HP dan server")

# Grafik aktivitas: angkanya dihitung server dari riwayat chat yang sungguhan.
adb("shell", "am", "start", "-n", f"{ID}/.MainActivity", "--es", "pintasan", "baru")
time.sleep(3)
tulis("/stats")
ketuk(tampil("Kirim", "Send"))
tampil("dalam setahun", "in a year", detik=40)
foto("aktivitas")
print("HASIL| grafik aktivitas tampil dari riwayat di server")

# Pesan terjadwal: dibuat dengan menahan tombol kirim, dijalankan server, dan hasilnya dikabarkan walau app-nya sudah mati.
minta("scripts", list=[{"when": "kerja malam", "steps": [{"text": "Tes malam beres."}]}])
adb("shell", "am", "start", "-n", f"{ID}/.MainActivity", "--es", "pintasan", "baru")
time.sleep(3)
tulis("kerja malam")
a, b, c, d = tampil("Kirim", "Send")
x, y = str((a + c) // 2), str((b + d) // 2)
adb("shell", "input", "swipe", x, y, x, y, "1200")
tampil("Kirim nanti", "Send later")
foto("kirim-nanti")
ketuk(tampil("1 jam lagi", "In 1 hour"))
for _ in range(20):
    if ada := minta("schedules")["data"]["items"]:
        break
    time.sleep(1)
else:
    sys.exit(f"Jadwalnya tidak sampai ke server: {[t for t, _ in layar()]}")
j = ada[0]
if (j["text"].lower(), j["chat"], j["perm"], len(ada)) != ("kerja malam", None, "ask", 1) or not 3500 < j["next"] / 1000 - time.time() < 3700:
    sys.exit(f"Jadwalnya berbeda dari yang ditulis: {ada}")
adb("shell", "input", "keyevent", "3")
for _ in range(20):
    if "PemeriksaJadwal" in adb("shell", "dumpsys", "jobscheduler", ID):
        break
    time.sleep(1)
else:
    sys.exit("App tidak meminta dibangunkan setelah jadwalnya")
for _ in range(20):
    adb("shell", "am", "kill", ID)
    time.sleep(1)
    if not adb("shell", "pidof", ID):
        break
else:
    sys.exit("App tidak bisa dimatikan dari belakang")
# Waktunya dimajukan dari terminal, supaya tesnya tidak menunggu satu jam.
r = minta("schedules", sched=j["id"], save={"text": j["text"], "folder": j["folder"], "when": {"kind": "once", "at": int(time.time() * 1000) + 3000}, "credits": 10, "minutes": 30, "perm": "ask", "allow": [], "branch": False})
for _ in range(60):
    akhir = minta("schedules")["data"]["items"][0].get("last") or {}
    if akhir.get("over") == "ok":
        break
    time.sleep(1)
else:
    sys.exit(f"Jadwalnya tidak jalan di server: {minta('schedules')}")
if any("Tes malam beres" in b for b in kabar_android()) or adb("shell", "pidof", ID):
    sys.exit("App seharusnya masih mati")
print("HASIL| dibangunkan Android:", adb("shell", "cmd", "jobscheduler", "run", "-f", ID, "71"))
tunggu_kabar("Tes malam beres", 90)
buka_panel("Tes malam beres")
foto("notifikasi-jadwal")
ketuk(tampil("Tes malam beres"))
tampil("Otomasi · ", "Automation · ")
foto("dikirim-terjadwal")
print("HASIL| pesan terjadwal dari tombol kirim, dijalankan server, dan dikabarkan setelah app dimatikan")

# Pengingat: jam tenangnya dimatikan dulu dari layarnya, karena uji ini berjalan di jam berapa pun. Lalu agent diminta membuat
# satu, kartunya disetujui, app dimatikan, dan Android sendiri yang menampilkannya tepat waktu.
def ke_baris(pola, nama):
    for _ in range(14):
        k = [k for t, k in layar() if re.match(pola, t)]
        if k and 200 < k[0][1] and k[0][3] < 2000:
            return k[0]
        adb("shell", "input", "swipe", "500", "1500", "500", "1000", "300")
        time.sleep(1)
    sys.exit(f"Baris {nama} tidak ada: {[t for t, _ in layar()]}")


def ke_notifikasi():
    adb("shell", "am", "start", "-n", f"{ID}/.MainActivity", "--es", "pintasan", "baru")
    time.sleep(3)
    adb("shell", "input", "keyevent", "4")
    time.sleep(1)
    ketuk(tampil("Tersambung", "Connected"))
    ketuk(ke_baris(r"(Notifikasi|Notifications)(\n|$)", "Notifikasi"))
    tampil("Kabar dari chat", "News from chats")


ke_notifikasi()
ketuk(ke_baris(r"(Jam tenang|Quiet hours)(\n|$)", "Jam tenang"))
foto("jam-tenang")
ketuk(tampil("Matikan", "Turn off", persis=True))
time.sleep(2)
pada = int(time.time()) + 100 + 7 * 3600
pada += -pada % 60
minta("scripts", list=[{"when": "ingatkan aku", "steps": [{"tool": {"name": "remind", "arguments": {"text": "cek PR toko kopi", "at": time.strftime("%Y-%m-%d %H:%M", time.gmtime(pada))}}}, {"text": "Pengingatnya sudah dipasang."}]}])
adb("shell", "am", "start", "-n", f"{ID}/.MainActivity", "--es", "pintasan", "baru")
time.sleep(3)
tulis("ingatkan aku")
ketuk(tampil("Kirim", "Send"))
tampil("cek PR toko kopi")
foto("kartu-pengingat")
ketuk(tampil("Buat pengingat", "Set the reminder"))
tampil("Pengingatnya sudah dipasang")
for _ in range(20):
    # Android menamai alarmnya dengan aksinya, bukan dengan kelas penerimanya.
    alarm = adb("shell", "dumpsys", "alarm")
    if "*walarm*:siap" in alarm:
        break
    time.sleep(1)
else:
    foto("pengingat-gagal")
    sys.exit("Pengingatnya tidak dititipkan ke Android:\n" + "\n".join([b.strip() for b in alarm.splitlines() if ID in b][:40]))
adb("shell", "input", "keyevent", "3")
for _ in range(20):
    adb("shell", "am", "kill", ID)
    time.sleep(1)
    if not adb("shell", "pidof", ID):
        break
else:
    sys.exit("App tidak bisa dimatikan dari belakang")
if any("cek PR toko kopi" in b for b in kabar_android()):
    sys.exit("Pengingatnya muncul sebelum waktunya")
tunggu_kabar("cek PR toko kopi", 200)
telat = time.time() + 7 * 3600 - pada
if telat > 60:
    sys.exit(f"Pengingatnya telat {round(telat)} detik")
print("HASIL| pengingat buatan agent muncul", round(telat), "detik setelah waktunya, dengan app yang sudah mati")
buka_panel("cek PR toko kopi")
foto("notifikasi-pengingat")
for t in (("Tunda 1 jam", "Snooze 1 hour"), ("Jangan ingatkan ini lagi", "Stop these reminders")):
    if not any(x.lower() in y.lower() for x in t for y, _ in layar()):
        # Tombolnya masih terlipat.
        a, b, c, d = tampil("cek PR toko kopi")
        adb("shell", "input", "swipe", str((a + c) // 2), str(d), str((a + c) // 2), str(d + 500), "400")
        time.sleep(2)
mati = [k for t, k in layar() if t.lower() in ("jangan ingatkan ini lagi", "stop these reminders")]
if not mati:
    sys.exit(f"Tombol pengingat tidak ada: {[t for t, _ in layar()]}")
ketuk(mati[0])
for _ in range(20):
    if not any("cek PR toko kopi" in b for b in kabar_android()):
        break
    time.sleep(1)
else:
    sys.exit("Pengingatnya tidak ditutup")
adb("shell", "cmd", "statusbar", "collapse")

timpa(BERIKUTNYA)
# Papan ketik emulator kadang menulis huruf pertamanya besar.
tampil("Beres dikerjakan", "kerja di belakang", "Kerja di belakang", bukan=(*SAMBUNG, "Taruh di layar utama?", "Put it on your home screen?"))
print("HASIL| ditimpa versi", versi(), "dan chatnya masih ada, tanpa pairing")

# Yang dimatikan dari notifikasi tetap mati di versi berikutnya.
ke_notifikasi()
ke_baris(r"(Otomasi besar akan mulai|Large automation about to start)(\n|$)", "Otomasi besar")
adb("shell", "uiautomator", "dump", "/sdcard/u.xml")
nyala = {}
for simpul in re.findall(r"<node [^>]*>", adb("exec-out", "cat", "/sdcard/u.xml")):
    t = re.search(r'(?:text|content-desc)="((?:Pengingat buatanmu|Your reminders|Izin yang lama|Permissions left)[^"]*)"', simpul)
    if t and 'checkable="true"' in simpul:
        nyala[t.group(1)[:9]] = 'checked="true"' in simpul
if sorted(nyala.values()) != [False, True] or nyala.get("Pengingat", nyala.get("Your remi")):
    sys.exit(f"Pilihan pengingatnya tidak bertahan: {nyala}")
foto("atur-pengingat")
print("HASIL| 'Jangan ingatkan ini lagi' tetap berlaku setelah app diperbarui")
adb("shell", "input", "keyevent", "4")
time.sleep(1)
adb("shell", "input", "keyevent", "4")
time.sleep(1)

# Saran lanjutan: bloknya ditulis model, dipotong server, dan cipnya hanya mengisi kolom tulis.
minta("scripts", list=[{"when": "beri saran", "steps": [{"text": "Jawabannya sudah jadi.\n\n<next>\nTulis tesnya sekarang\n</next>"}]}])
adb("shell", "am", "start", "-n", f"{ID}/.MainActivity", "--es", "pintasan", "baru")
time.sleep(3)
tulis("beri saran")
ketuk(tampil("Kirim", "Send"))
tampil("Jawabannya sudah jadi")
kotak = tampil("Isi kolom tulis dengan: Tulis tesnya sekarang", "Fill the message box with: Tulis tesnya sekarang")
if any("<next>" in t for t, _ in layar()):
    sys.exit("Tanda sarannya tampil di jawaban")
foto("saran-lanjutan")
n = minta("calls")["n"]
ketuk(kotak)
tampil("Tulis tesnya sekarang", persis=True)
time.sleep(3)
if minta("calls")["n"] != n or any("Isi kolom" in t or "Fill the message" in t for t, _ in layar()):
    sys.exit("Saran yang diketuk terkirim sendiri, atau cipnya masih ada")
print("HASIL| saran lanjutan mengisi kolom tulis tanpa mengirim, dan tandanya tidak pernah tampil")

# Kamera: app kamera milik Android menulis fotonya lewat penyedia berkas app ini.
# Pintasan chat baru membawa ke kolom tulis dari layar mana pun.
adb("shell", "am", "start", "-n", f"{ID}/.MainActivity", "--es", "pintasan", "baru")
time.sleep(3)
ketuk(tampil("Lampirkan", "Attach"))
ketuk(tampil("Memotret sekarang", "Take a photo now"))
for _ in range(12):
    ada = {t: k for t, k in layar()}
    if any(t.startswith(("Hapus gambar 1", "Remove image 1")) for t in ada):
        break
    # Izin kamera, sapaan pertama app kamera, tombol jepret, lalu tanda jadi.
    for t in ("While using the app", "Done", "NEXT", "Next", "Shutter", "Shutter button", "Take photo"):
        if t in ada:
            ketuk(ada[t])
            break
    time.sleep(2)
else:
    foto("kamera-gagal")
    sys.exit(f"Foto dari kamera tidak masuk: {[t for t, _ in layar()]}")
print("HASIL| foto dari kamera masuk ke kolom tulis")

# Ikon ikut suasana: ditukar Android setelah app ditinggalkan, tidak selagi agent bekerja, dan selalu tepat satu.
LAYAR = f"{ID}/.LayarUtama"


def tunggu_ikon(mau, detik):
    batas = time.time() + detik
    while time.time() < batas:
        ada = ikon()
        if ada == [mau]:
            # Sekitar satu detik setelah ditukar, Android masih menutup layar yang dibuka dari ikon lama.
            return time.sleep(5)
        if len(ada) != 1:
            sys.exit(f"Ikon yang aktif tidak tepat satu: {ada}")
        time.sleep(0.5)
    x = adb("shell", "dumpsys", "jobscheduler", ID)
    print("\n".join(b for b in x.splitlines() if re.search(r"PenukarIkon|HitungIngat|/73|/72|JOB #|Minimum latency|Required constraints|Unsatisfied", b))[-5000:])
    print(adb("shell", "dumpsys", "activity", "services", ID)[-1500:])
    adb("root")
    time.sleep(4)
    adb("wait-for-device")
    print(adb("shell", "cat", f"/data/data/{ID}/shared_prefs/ikon.xml"))
    print(adb("logcat", "-d", "-t", "1500", "-s", "ActivityManager:*", "ActivityTaskManager:*", "JobScheduler:*", "flutter:*", "AndroidRuntime:*")[-6000:])
    sys.exit(f"Ikon tidak menjadi {mau}: {ikon()}")


def sekarang():
    """Pekerjaan penukarnya menunggu beberapa menit; di sini dijalankan Android saat itu juga."""
    # Baru dijadwalkan setelah app tahu gilirannya selesai, beberapa detik sesudah jawabannya tampil.
    for _ in range(20):
        kata = adb("shell", "cmd", "jobscheduler", "run", "-f", ID, "73")
        if "Could not find" not in kata:
            return kata
        time.sleep(1)
    sys.exit("Penukaran ikonnya tidak dijadwalkan")


def ke_suasana():
    adb("shell", "am", "start", "-n", LAYAR, "--es", "pintasan", "baru")
    time.sleep(3)
    adb("shell", "input", "keyevent", "4")
    time.sleep(1)
    ketuk(tampil("Tersambung", "Connected"))
    ketuk(ke_baris(r"(Ikon ikut suasana|Mood icon)(\n|$)", "Ikon ikut suasana"))
    return tampil("Ikuti suasana", "Follow along")


if ikon() != [".MainActivity"]:
    sys.exit(f"Ikonnya berganti padahal belum dinyalakan: {ikon()}")
minta("clock", days=2)
saklar = ke_suasana()
ketuk(saklar)
tampil("Sekarang", "Now", detik=30)
foto("ikon-suasana")
if "*alarm*:ikon" not in adb("shell", "dumpsys", "alarm"):
    sys.exit("Pemeriksaan hariannya tidak dipasang")
time.sleep(14)
if ikon() != [".MainActivity"]:
    sys.exit("Ikonnya ditukar selagi app masih terbuka")
adb("shell", "input", "keyevent", "3")
tunggu_ikon(".IkonNgantuk", 30)
print("HASIL| ikon menjadi Ngantuk setelah app ditinggalkan, dan tidak selagi app terbuka")
foto("ikon-layar-utama")

# Pintasan pindah ke ikon yang baru, widget tetap membuka app, dan app yang dibuka dari ikon baru tidak tertutup sendiri.
for _ in range(20):
    pintas = adb("shell", "dumpsys", "shortcut", ID)
    if re.search(r"id=baru.*?IkonNgantuk", pintas, re.S):
        break
    time.sleep(1)
else:
    sys.exit(f"Pintasannya tidak ikut ikon yang baru: {re.findall(r'(?:id|activity)=[^ ,]*', pintas)}")
ketuk(di_layar_utama("Tulis pesan", "Write a message"))
time.sleep(4)
if not re.search(rf"topResumedActivity=.*{ID}/", adb("shell", "dumpsys", "activity", "activities")):
    sys.exit("Widgetnya tidak membuka app setelah ikon berganti")
adb("shell", "input", "keyevent", "3")
time.sleep(2)
adb("shell", "am", "start", "-W", "-n", f"{ID}/.IkonNgantuk")
mulai = time.time()
while time.time() - mulai < 15:
    if not re.search(rf"topResumedActivity=.*{ID}/", adb("shell", "dumpsys", "activity", "activities")):
        sys.exit(f"App tertutup sendiri {time.time() - mulai:.1f} detik setelah dibuka dari ikon baru")
    time.sleep(1)
print("HASIL| pintasan, widget, dan ikon barunya membuka app")

# Dipasang ulang di atasnya: pilihannya bertahan.
if "Success" not in (hasil := adb("install", "-r", BERIKUTNYA)):
    sys.exit(f"Tidak bisa dipasang ulang: {hasil}")
time.sleep(5)
tunggu_ikon(".IkonNgantuk", 1)
print("HASIL| setelah app dipasang ulang, ikonnya tetap satu dan tetap Ngantuk")

# Ada giliran hari ini: pulih, tetapi baru setelah app ditinggalkan dan agent selesai.
minta("scripts", list=[{"when": "bangunkan nempel", "steps": [{"text": "Nempel sudah bangun."}]}, {"when": "kerja lama", "steps": [{"tool": {"name": "bash", "arguments": {"command": "sleep 40"}}}, {"text": "Kerja lama selesai."}]}])
adb("shell", "am", "start", "-n", LAYAR, "--es", "pintasan", "baru")
time.sleep(3)
tulis("bangunkan nempel")
ketuk(tampil("Kirim", "Send"))
tampil("Nempel sudah bangun")
time.sleep(6)
adb("shell", "input", "keyevent", "3")
time.sleep(3)
if ikon() != [".IkonNgantuk"]:
    sys.exit("Ikonnya ditukar tanpa menunggu")
print("HASIL|", sekarang())
tunggu_ikon(".MainActivity", 20)
print("HASIL| setelah ada giliran, ikonnya pulih menjadi Semangat")

# Seminggu kemudian, dengan agent yang masih bekerja: menunggu sampai selesai. Lalu dimatikan.
minta("clock", days=9)
adb("shell", "am", "start", "-n", LAYAR, "--es", "pintasan", "baru")
time.sleep(4)
tampil("Tersambung", "Connected")
tulis("kerja lama")
ketuk(tampil("Kirim", "Send"))
time.sleep(4)
adb("shell", "input", "keyevent", "3")
time.sleep(3)
if "PenjagaKerja" not in adb("shell", "dumpsys", "activity", "services", ID):
    sys.exit("Penjaganya tidak menyala selagi agent bekerja")
print("HASIL|", sekarang())
time.sleep(3)
if ikon() != [".MainActivity"]:
    sys.exit("Ikonnya ditukar selagi agent bekerja")
print("HASIL| selagi agent bekerja, ikonnya tidak ditukar")
tunggu_kabar("Kerja lama selesai", 90)
minta("clock", days=18)
saklar = ke_suasana()
tampil("Sekarang", "Now", detik=30)
adb("shell", "input", "keyevent", "3")
# Yang dijadwalkan sebelum app dibuka bisa masih menunggu; app harus sungguh sudah tidak terlihat.
time.sleep(3)
print("HASIL|", sekarang())
tunggu_ikon(".IkonPingsan", 20)
ketuk(ke_suasana())
tampil("Selama ini mati", "While this is off")
time.sleep(2)
adb("shell", "input", "keyevent", "3")
tunggu_ikon(".MainActivity", 30)
print("HASIL| Pingsan setelah lebih dari seminggu, dan mematikannya mengembalikan Semangat")
adb("shell", "am", "start", "-W", "-n", f"{ID}/.MainActivity")

# Beranda bisa berasal dari simpanan. Kabar dicabut hanya sampai kalau app-nya sungguh tersambung dengan kunci lamanya.
minta("revoke", device=hp[0]["id"])
tampil("HP ini sudah dicabut", "This phone was removed")
print("HASIL| versi", versi(), "masih tersambung dengan kunci lamanya, lalu dicabut dari server")
