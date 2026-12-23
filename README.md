# App uji Tahap 0

App kecil untuk mengukur empat hal sebelum app GripHub Code dibangun: kunci di chip HP, sambungan SSH yang menyambung lagi, sambungan saat layar mati, dan kelancaran chat 10.000 baris. **Bukan bagian dari app akhir dan tidak digabung ke `main`.**

- Id app `id.griphub.uji.tahap0`, ditandatangani kunci sekali pakai yang dibuat ulang di setiap build.
- Di server hanya satu baris di `~/.ssh/authorized_keys`: kuncinya cuma bisa menjalankan `timeout 7200 cat` dan mati sendiri setelah 14 hari.
- `flutter test` menguji sambungan melawan `sshd` asli. `integration_test/` jalan di emulator Android lewat `ci/pembantu.py`.
