import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'chat.dart';
import 'hp.dart';
import 'kunci.dart';
import 'sambungan.dart';
import 'uji.dart';

final uji = Uji();

void main() {
  runApp(AppUji(uji: uji));
  unawaited(uji.buka(layarSiap: WidgetsBinding.instance.waitUntilFirstFrameRasterized));
  uji.pantauCharger();
}

class AppUji extends StatelessWidget {
  const AppUji({super.key, required this.uji});
  final Uji uji;

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Uji GripHub Code',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF5F5CF5), brightness: Brightness.dark, surface: const Color(0xFF0F0D1C)),
          scaffoldBackgroundColor: const Color(0xFF0F0D1C),
        ),
        home: Beranda(uji: uji),
      );
}

class Beranda extends StatefulWidget {
  const Beranda({super.key, required this.uji});
  final Uji uji;
  @override
  State<Beranda> createState() => _BerandaState();
}

class _BerandaState extends State<Beranda> {
  final alamat = TextEditingController(), port = TextEditingController(), akun = TextEditingController();
  Uji get u => widget.uji;
  bool _terisi = false;

  @override
  void dispose() {
    alamat.dispose();
    port.dispose();
    akun.dispose();
    super.dispose();
  }

  void _isi(Server s) {
    alamat.text = s.alamat;
    port.text = '${s.port}';
    akun.text = s.akun;
    _terisi = true;
  }

  void _kabar(String s) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(s)));

  Future<void> _salin(String s, String kabar) async {
    await Clipboard.setData(ClipboardData(text: s));
    if (mounted) _kabar(kabar);
  }

  Future<void> _tempel() async {
    final s = Server.dariTempelan((await Clipboard.getData('text/plain'))?.text ?? '');
    if (!mounted) return;
    if (s == null) return _kabar('Baris GRIPHUBUJI tidak ditemukan. Salin dari kata GRIPHUBUJI sampai SELESAI, lalu coba lagi.');
    _isi(s);
    u.pakaiServer(s);
  }

  void _sambung() {
    final s = u.server;
    if (s == null || alamat.text.trim().isEmpty) return;
    FocusScope.of(context).unfocus();
    u.pakaiServer(Server(alamat: alamat.text.trim(), port: int.tryParse(port.text.trim()) ?? 22, akun: akun.text.trim(), sidik: s.sidik));
    u.sambungkan();
  }

  Future<void> _chat() => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => UjiChat(uji: u)));

  Widget _kartu(String judul, String isi, List<Widget> anak) => Card(
        margin: const EdgeInsets.only(bottom: 12),
        color: const Color(0xFF191630),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 10, children: [
            Text(judul, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
            Text(isi, style: const TextStyle(fontSize: 14, height: 1.4, color: Color(0xFFA9A3CC))),
            ...anak,
          ]),
        ),
      );

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Uji GripHub Code')),
        body: ListenableBuilder(
          listenable: u,
          builder: (context, _) {
            if (!_terisi && u.server != null) _isi(u.server!);
            final k = u.sambungan?.keadaan ?? Keadaan.mati;
            final tersambung = k == Keadaan.tersambung;
            final status = switch (k) {
              Keadaan.tersambung => 'Tersambung lewat ${u.jaringan ?? 'jaringan'}.',
              Keadaan.menyambung => u.sambungan?.galat ?? (u.jaringan == null ? 'Tidak ada jaringan.' : 'Menyambungkan…'),
              Keadaan.ditolak => u.sambungan!.galat!,
              Keadaan.mati => 'Belum tersambung.',
            };
            return ListView(padding: const EdgeInsets.all(16), children: [
              if (u.galatHp != null) _kartu('Ada yang gagal di HP ini', u.galatHp!, const []),
              _kartu('1. Chat 10.000 baris', 'Sekitar 75 detik, tanpa server. Jangan sentuh layar selama uji.', [
                FilledButton(onPressed: _chat, child: Text(u.data['chat'] == null ? 'Mulai uji chat' : 'Ulangi uji chat')),
              ]),
              _kartu('2. Sambungkan server', 'Salin perintahnya, jalankan di server, salin baris GRIPHUBUJI yang muncul, lalu kembali ke sini dan tekan Tempel.', [
                FilledButton(
                  onPressed: u.titik == null ? null : () => _salin(perintahPasang(u.titik!, DateTime.now()), 'Perintah disalin. Tempel di server.'),
                  child: const Text('Salin perintah server'),
                ),
                OutlinedButton(onPressed: _tempel, child: const Text('Tempel hasil server')),
                if (u.server != null) ...[
                  TextField(controller: alamat, autocorrect: false, keyboardType: TextInputType.url, decoration: const InputDecoration(labelText: 'Alamat, sama seperti di Termux')),
                  Row(spacing: 12, children: [
                    Expanded(child: TextField(controller: akun, autocorrect: false, decoration: const InputDecoration(labelText: 'Akun'))),
                    SizedBox(width: 96, child: TextField(controller: port, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Port'))),
                  ]),
                  ValueListenableBuilder(
                    valueListenable: alamat,
                    builder: (_, a, _) => switch (a.text.trim()) {
                      '' => const _Peringatan('IP publik server tidak ketahuan. Ketik alamat yang kamu pakai di Termux.'),
                      final x when alamatInternal(x) => const _Peringatan('Ini alamat internal server, jadi HP mungkin tidak bisa mencapainya. Ganti dengan IP publik atau alamat yang kamu pakai di Termux.'),
                      _ => const SizedBox.shrink(),
                    },
                  ),
                  FilledButton(onPressed: u.latarJalan ? null : _sambung, child: Text(tersambung ? 'Sambungkan ulang' : 'Sambungkan')),
                ],
                Text(status, style: TextStyle(color: tersambung ? const Color(0xFF4ADE9C) : (k == Keadaan.ditolak ? const Color(0xFFFF7A85) : null))),
              ]),
              _kartu('3. Mode pesawat', 'Tekan Mulai dan tunggu pembandingnya selesai sendiri. Setelah itu nyalakan mode pesawat, tunggu 5 detik, matikan, dan tunggu angkanya naik. Ulangi sampai $targetPesawat kali.', [
                FilledButton(
                  onPressed: u.ujiPesawat ? u.hentikanPesawat : (tersambung && !u.latarJalan ? u.mulaiPesawat : null),
                  child: Text(u.ujiPesawat ? 'Hentikan' : 'Mulai uji mode pesawat'),
                ),
                Text(u.ujiPesawat && u.ulang.length < targetUlang
                    ? 'Pembanding: ${u.ulang.length} dari $targetUlang. Jangan sentuh dulu.'
                    : '${u.ujiPesawat ? 'Sekarang nyalakan lalu matikan mode pesawat. ' : ''}Tersambung lagi: ${u.pesawat.length} dari $targetPesawat kali'),
              ]),
              _kartu('4. Layar mati tanpa charger', 'Cabut charger, tekan Mulai, lalu matikan layar paling sedikit 30 menit. Boleh dibiarkan semalaman: uji berhenti sendiri setelah 90 menit.', [
                FilledButton(
                  onPressed: u.latarJalan ? u.hentikanLatar : (tersambung && !u.dicolok ? u.mulaiLatar : null),
                  child: Text(u.latarJalan ? 'Hentikan' : 'Mulai lewat ${u.jaringan ?? 'jaringan ini'}'),
                ),
                if (u.dicolok) Text(u.latarJalan ? 'Charger terpasang, jadi uji ini tidak dihitung. Cabut, lalu mulai lagi.' : 'HP sedang diisi. Cabut charger dulu.', style: const TextStyle(color: Color(0xFFFFB14A))),
                for (final j in u.latar.keys) Text('$j: ${_ringkas(u.latar[j] as Map<String, dynamic>?)}'),
                TextButton(onPressed: Hp.setelanBaterai, child: const Text('Buka setelan baterai (hanya kalau diminta)')),
              ]),
              _kartu('5. Kirim hasil', 'Hasil tidak memuat alamat server, akun, atau kunci.', [
                FilledButton(onPressed: () => _salin(u.hasil(), 'Hasil disalin. Tempel di chat.'), child: const Text('Salin hasil')),
                SelectableText(u.hasil(), style: const TextStyle(fontSize: 12, height: 1.45, color: Color(0xFFA9A3CC))),
              ]),
              _kartu('Selesai menguji', 'Jalankan perintah ini di server untuk menghapus kunci uji, lalu copot app ini. Tanpa dihapus pun kuncinya mati sendiri setelah 14 hari.', [
                OutlinedButton(onPressed: () => _salin(perintahCopot, 'Perintah disalin. Tempel di server.'), child: const Text('Salin perintah hapus kunci')),
              ]),
            ]);
          },
        ),
      );

  static String _ringkas(Map<String, dynamic>? m) {
    if (m == null) return 'belum diuji';
    final menit = ((m['lama'] as int?) ?? 0) ~/ 60000;
    if (m['dicolok'] == true) return 'tidak dihitung, charger sempat terpasang';
    if (m['selesai'] == true) return 'selesai $menit menit, putus ${m['putus']} kali';
    if (m['mati'] != null) return 'app dimatikan sistem setelah $menit menit';
    if (m['dihentikan'] == true) return 'dihentikan setelah $menit menit';
    return 'berjalan $menit menit, putus ${m['putus']} kali';
  }
}

class _Peringatan extends StatelessWidget {
  const _Peringatan(this.isi);
  final String isi;
  @override
  Widget build(BuildContext context) => Text(isi, style: const TextStyle(color: Color(0xFFFFB14A)));
}

class UjiChat extends StatefulWidget {
  const UjiChat({super.key, required this.uji, this.alir = const Duration(seconds: 20), this.gulir = const Duration(seconds: 10)});
  final Uji uji;
  final Duration alir, gulir;
  @override
  State<UjiChat> createState() => _UjiChatState();
}

class _UjiChatState extends State<UjiChat> {
  final gulir = ScrollController();
  IsiChat? isi;
  String tahap = 'Memuat 10.000 baris';

  @override
  void initState() {
    super.initState();
    unawaited(_jalan());
  }

  @override
  void dispose() {
    gulir.dispose();
    super.dispose();
  }

  void _tahap(String s) => setState(() => tahap = s);

  Future<void> _jalan() async {
    // Tunggu perpindahan halaman selesai, supaya tidak ikut terukur.
    await Future<void>.delayed(const Duration(milliseconds: 600));
    final w = Stopwatch()..start();
    final blok = await muatChat(10000);
    if (!mounted) return;
    setState(() => isi = IsiChat(potong(blok)));
    await WidgetsBinding.instance.endOfFrame;
    final muat = w.elapsedMilliseconds;
    var memori = 0;
    final jam = Timer.periodic(const Duration(seconds: 2), (_) => Hp.memoriMb().then((m) => memori = m > memori ? m : memori, onError: (_) => memori));
    final hz = ((widget.uji.data['hp'] as Map?)?['hz'] as num?)?.toDouble() ?? 60;
    final ukur = PengukurGambar();
    try {
      _tahap('Tulisan mengalir');
      await Future<void>.delayed(const Duration(seconds: 1));
      ukur.mulai();
      await for (final p in aliran(widget.alir)) {
        if (!mounted) return;
        isi!.tambah(p);
      }
      final hasilAlir = await ukur.selesai(hz);
      if (!mounted) return;
      _tahap('Digulir naik dan turun');
      final hasilGulir = await _ukurGulir(ukur, hz);
      if (hasilGulir == null || !mounted) return;
      setState(() {
        tahap = 'Digulir, cara lama';
        isi = IsiChat(buatChat(10000), memotong: false);
      });
      final hasilLama = await _ukurGulir(ukur, hz);
      if (hasilLama == null || !mounted) return;
      widget.uji.hasilChat(muat: muat, alir: hasilAlir, gulir: hasilGulir, gulirLama: hasilLama, memori: memori);
      Navigator.of(context).pop();
    } finally {
      jam.cancel();
    }
  }

  Future<HasilGambar?> _ukurGulir(PengukurGambar ukur, double hz) async {
    await Future<void>.delayed(const Duration(milliseconds: 700));
    if (!mounted) return null;
    ukur.mulai();
    await gulir.animateTo(6000.0 * widget.gulir.inMilliseconds / 1000, duration: widget.gulir, curve: Curves.linear);
    if (!mounted) return null;
    await gulir.animateTo(0, duration: widget.gulir, curve: Curves.linear);
    return ukur.selesai(hz);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tahap, style: const TextStyle(fontSize: 16))),
        body: isi == null ? const Center(child: CircularProgressIndicator()) : DaftarChat(key: ObjectKey(isi), isi: isi!, gulir: gulir),
      );
}
