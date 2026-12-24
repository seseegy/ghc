"""Pembantu uji emulator di komputer: menyalakan server uji, dan menjadi perantara dari app di emulator (10.0.2.2:8099)
ke server itu atau ke adb. Setiap sambungan membawa satu baris JSON dan menerima satu baris JSON."""
import json, subprocess, socketserver, threading, time

ID = "id.griphub.code"
p = subprocess.Popen(["node", "../test/fixtures/panggung-app.ts", "{}"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
tunggu, kabar, kunci, nomor = {}, [], threading.Condition(), 0


def adb(*a):
    r = subprocess.run(["adb", "shell", *a], capture_output=True, text=True)
    return (r.stdout + r.stderr).strip()


def catat(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def baca():
    for b in p.stdout:
        if not b.startswith("{"):
            continue
        m = json.loads(b)
        with kunci:
            if "re" in m:
                tunggu[m["re"]] = m
            else:
                kabar.append(m)
            kunci.notify_all()


def minta(m):
    global nomor
    with kunci:
        nomor += 1
        n = nomor
        p.stdin.write(json.dumps({**m, "n": n}) + "\n")
        p.stdin.flush()
        if not kunci.wait_for(lambda: n in tunggu, 30):
            return {"error": "server uji tidak menjawab"}
        return tunggu.pop(n)


def pesawat(detik):
    adb("cmd", "connectivity", "airplane-mode", "enable")
    time.sleep(detik)
    adb("cmd", "connectivity", "airplane-mode", "disable")


def belakang(detik):
    adb("input", "keyevent", "3")
    time.sleep(detik)
    adb("am", "start", "-n", f"{ID}/.MainActivity")


KERJA = {
    "pesawat": lambda m: threading.Timer(0.3, pesawat, [m["detik"]]).start(),
    "belakang": lambda m: threading.Timer(0.3, belakang, [m["detik"]]).start(),
    # Tautannya dikutip untuk shell HP, karena memuat tanda &.
    "tautan": lambda m: threading.Timer(0.3, lambda: catat(adb("am", "start", "-a", "android.intent.action.VIEW", "-d", f"'{m['link']}'")[:80])).start(),
    "izin": lambda m: {"text": adb("pm", "grant", ID, m["izin"])},
    "kabar": lambda m: {"list": kabar},
}


class Jawab(socketserver.StreamRequestHandler):
    def handle(self):
        m = json.loads(self.rfile.readline())
        catat("diminta:", m["do"])
        r = KERJA[m["do"]](m) if m["do"] in KERJA else minta(m)
        self.wfile.write((json.dumps(r or {}) + "\n").encode())


class Pintu(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


threading.Thread(target=baca, daemon=True).start()
with kunci:
    if not kunci.wait_for(lambda: any(k.get("event") == "ready" for k in kabar), 60):
        raise SystemExit("server uji tidak menyala")
catat("siap di port", kabar[0]["port"])
Pintu(("127.0.0.1", 8099), Jawab).serve_forever()
