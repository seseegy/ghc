"""Pembantu uji emulator di komputer: menjalankan perintah pemasangan kunci melawan sshd asli, dan menekan tombol HP lewat adb."""
import base64, os, pathlib, socketserver, subprocess, sys, threading, time

DIR = pathlib.Path(sys.argv[1]).resolve()
PORT = 2299


def adb(*a):
    return subprocess.run(["adb", "shell", *a], capture_output=True, text=True).stdout


def sshd():
    (DIR / ".ssh").mkdir(parents=True, exist_ok=True)
    (DIR / ".ssh/authorized_keys").write_text("ssh-ed25519 AAAAkuncilama milik-pengguna")
    subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(DIR / "ssh_host_ed25519_key")], check=True)
    (DIR / "cfg").write_text(
        f"Port {PORT}\nListenAddress 127.0.0.1\nHostKey {DIR}/ssh_host_ed25519_key\nPidFile none\n"
        f"AuthorizedKeysFile {DIR}/.ssh/authorized_keys\nStrictModes no\nPasswordAuthentication no\n"
        "KbdInteractiveAuthentication no\nUsePAM no\n"
    )
    return subprocess.Popen(["/usr/sbin/sshd", "-D", "-e", "-f", str(DIR / "cfg")])


def pesawat():
    adb("cmd", "connectivity", "airplane-mode", "enable")
    time.sleep(5)
    adb("cmd", "connectivity", "airplane-mode", "disable")


def catat(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def layar(detik):
    adb("input", "keyevent", "223")
    time.sleep(2)
    catat("layar mati;", adb("dumpsys", "deviceidle", "force-idle").strip())
    akhir = time.time() + detik - 5
    while time.time() < akhir:
        time.sleep(min(30, max(0, akhir - time.time())))
        catat("doze", adb("dumpsys", "deviceidle", "get", "deep").strip(), "; layanan", "ada" if "Layanan" in adb("dumpsys", "activity", "services", "id.griphub.uji.tahap0") else "berhenti")
    adb("dumpsys", "deviceidle", "unforce")
    # Baterai tetap "dicabut": memasangnya lagi sebelum uji selesai membuat app tidak menghitung uji itu.
    adb("input", "keyevent", "224")
    catat("layar nyala")


class Jawab(socketserver.StreamRequestHandler):
    def handle(self):
        apa = self.rfile.readline().decode().strip()
        catat("diminta:", apa[:40])
        if apa.startswith("pasang ") and apa != "pasang charger":
            perintah = base64.b64decode(apa[7:]).decode().replace("/etc/ssh/", f"{DIR}/")
            env = {**os.environ, "HOME": str(DIR), "SSH_CONNECTION": f"10.0.2.15 5000 203.0.113.1 {PORT}"}
            r = subprocess.run(["bash", "-c", perintah], env=env, capture_output=True, text=True)
            self.wfile.write((r.stdout + r.stderr).encode())
        elif apa == "pasang charger":
            adb("dumpsys", "battery", "set", "ac", "1")
        elif apa == "cabut charger":
            adb("dumpsys", "battery", "unplug")
        elif apa == "pesawat":
            threading.Timer(0.5, pesawat).start()
        elif apa.startswith("layar mati "):
            threading.Timer(0.5, layar, [int(apa.split()[-1])]).start()


class Pintu(socketserver.ThreadingTCPServer):
    allow_reuse_address = True


p = sshd()
try:
    Pintu(("127.0.0.1", 8099), Jawab).serve_forever()
finally:
    p.terminate()
