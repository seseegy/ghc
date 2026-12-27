/// Pertama kali dibuka sampai tersambung: selamat datang, pindai atau tempel kode, empat kata, dan sebab-sebab gagal.
library;

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/salin.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../hp.dart';
import '../keadaan/bantuan.dart' show Topik;
import '../protokol/tautan.dart';
import '../rupa/ikon.dart';
import '../rupa/nempel.dart';
import '../rupa/rupa.dart';
import '../sambungan/pairing.dart';
import '../sambungan/server.dart';
import 'bantuan.dart';
import 'dok_sambungan.dart';
import 'rute.dart';

const perintahPasang = 'curl -fsSL https://raw.githubusercontent.com/seseegy/ghc/main/pasang.sh | sh';

class _Tengah extends StatelessWidget {
  const _Tengah({required this.sikap, required this.judul, required this.isi, this.tambahan});
  final SikapNempel sikap;
  final String judul, isi;
  final Widget? tambahan;
  @override
  Widget build(BuildContext context) => Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(28, 24, 28, Kerangka.balik + 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Nempel(sikap: sikap, besar: true),
              const SizedBox(height: 20),
              Semantics(header: true, child: Text(judul, textAlign: TextAlign.center, style: Huruf.judul.w(context.w.teks))),
              const SizedBox(height: 8),
              Text(isi, textAlign: TextAlign.center, style: Huruf.isi.w(context.w.redup)),
              ?tambahan,
            ],
          ),
        ),
      );
}

class LayarHai extends StatelessWidget {
  const LayarHai({super.key});
  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    return Kerangka(
      nempel: false,
      kepala: const Align(alignment: Alignment.centerRight, child: Padding(padding: EdgeInsets.fromLTRB(0, 6, 10, 6), child: TombolBantuan(Topik.menyambungkan))),
      isi: _Tengah(sikap: SikapNempel.tenang, judul: 'GripHub Code', isi: t.haiIsi),
      dok: IsiDok(
        'hai',
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Tombol(t.haiSambung, jenis: JenisTombol.utama, onTap: () => unawaited(buka(context, const LayarPindai()))),
            Tekan(
              onTap: () => unawaited(bukaPilihan(context, judul: t.pasangJudul, isi: (tutup) => [Text(t.pasangIsi, style: Huruf.isi.w(w.redup)), jarakDok, const KotakPerintah(perintahPasang), jarakDok, Tombol(t.lanjut, onTap: () {
                    tutup();
                    unawaited(buka(context, const LayarPindai()));
                  })])),
              child: ConstrainedBox(constraints: const BoxConstraints(minHeight: 48), child: Center(heightFactor: 1, child: Padding(padding: const EdgeInsets.only(top: 14, bottom: 6), child: Text(t.haiBelum, textAlign: TextAlign.center, style: Huruf.tombol.w(w.redup))))),
            ),
          ],
        ),
      ),
    );
  }
}

class LayarDicabut extends StatelessWidget {
  const LayarDicabut(this.d, {super.key});
  final Dicabut d;
  @override
  Widget build(BuildContext context) {
    final t = context.t;
    return Kerangka(
      nempel: false,
      kepala: const SizedBox(),
      isi: _Tengah(
        sikap: SikapNempel.putus,
        judul: d.nama == null ? t.cabutJudul : t.serverTercabut(d.nama!),
        isi: t.cabutIsi,
        tambahan: d.pesan.isEmpty ? null : Padding(padding: const EdgeInsets.only(top: 16), child: Text(t.cabutTertahan(d.pesan.length), textAlign: TextAlign.center, style: Huruf.kecil.w(context.w.tanya))),
      ),
      dok: IsiDok(
        'dicabut',
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (d.pesan.isNotEmpty) ...[
              Tombol(t.salinPesan, ikon: Ikon.salin, onTap: () {
                unawaited(salinTeks(d.pesan.join('\n\n')));
                Lingkup.baca(context).beriTahu(t.tersalin);
              }),
              jarakDok,
            ],
            if (d.nama != null) ...[Tombol(t.keServerLain, onTap: Lingkup.baca(context).tutupDicabut), jarakDok],
            Tombol(t.sambungLagi, jenis: JenisTombol.utama, onTap: () => unawaited(buka(context, const LayarPindai()))),
          ],
        ),
      ),
    );
  }
}

/// Judul besar dan penjelasan di atas isi, untuk semua layar pairing.
class _Halaman extends StatelessWidget {
  const _Halaman({required this.judul, required this.isi, required this.anak, required this.dok});
  final String judul, isi;
  final List<Widget> anak;
  final IsiDok? dok;
  @override
  Widget build(BuildContext context) => Kerangka(
        kepala: const Kepala(judul: '', kanan: TombolBantuan(Topik.menyambungkan)),
        isi: Align(
          alignment: Alignment.topCenter,
          child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(24, 4, 24, Kerangka.balik + Kerangka.ruangNempel),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(header: true, child: Text(judul, style: Huruf.judul.w(context.w.teks))),
              const SizedBox(height: 8),
              Text(isi, style: Huruf.isi.w(context.w.redup)),
              const SizedBox(height: 14),
              ...anak,
            ],
          ),
        ),
        ),
        dok: dok,
      );
}

class LayarPindai extends StatefulWidget {
  const LayarPindai({super.key, this.contoh});

  /// Pengganti gambar kamera, untuk gambar acuan.
  final Widget? contoh;
  @override
  State<LayarPindai> createState() => _LayarPindaiState();
}

class _LayarPindaiState extends State<LayarPindai> with WidgetsBindingObserver {
  late final Hp _hp = Lingkup.baca(context).hp;
  Kamera? _kamera;
  StreamSubscription<String>? _baca;
  bool _selesai = false, _bukan = false;
  Timer? _bukanJam;

  @override
  void initState() {
    super.initState();
    if (widget.contoh != null) return;
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(_nyala()));
  }

  Future<void> _nyala() async {
    Kamera? k;
    try {
      k = await _hp.bukaKamera();
    } on PlatformException {
      k = null;
    }
    if (!mounted || _selesai) {
      unawaited(_hp.tutupKamera());
      return;
    }
    // Izin ditolak: langsung ke tempel kode, bukan layar kosong.
    if (k == null) return _tempel(izin: true);
    setState(() => _kamera = k);
    _baca ??= _hp.pindaian.listen((s) {
      if (_selesai || !mounted) return;
      final t = Tautan.baca(s);
      if (t == null) {
        setState(() => _bukan = true);
        _bukanJam?.cancel();
        _bukanJam = Timer(const Duration(seconds: 2), () => setState(() => _bukan = false));
        return;
      }
      _selesai = true;
      unawaited(Navigator.of(context).pushReplacement(ruteKe<void>(LayarPairing(t))));
    });
  }

  void _tempel({bool izin = false}) {
    _selesai = true;
    unawaited(Navigator.of(context).pushReplacement(ruteKe<void>(LayarTempel(kameraDitolak: izin))));
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    if (_selesai) return;
    // Izin kamera juga membuat app sebentar tidak aktif, jadi hanya `paused` yang mematikan kameranya.
    if (s == AppLifecycleState.paused && _kamera != null) {
      setState(() => _kamera = null);
      unawaited(_hp.tutupKamera());
    } else if (s == AppLifecycleState.resumed && _kamera == null && _baca != null) {
      unawaited(_nyala());
    }
  }

  @override
  void dispose() {
    _bukanJam?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_baca?.cancel());
    if (widget.contoh == null) unawaited(_hp.tutupKamera());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, k = _kamera;
    return _Halaman(
      judul: t.pindaiJudul,
      isi: t.pindaiIsi,
      anak: [
        KotakPerintah('griphub hp', latar: w.kartu),
        const SizedBox(height: 18),
        AspectRatio(
          aspectRatio: 1.15,
          child: Container(
            foregroundDecoration: BoxDecoration(borderRadius: BorderRadius.circular(30), border: Border.all(color: _bukan ? w.tanya : w.aksi, width: 2)),
            decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(30)),
            clipBehavior: Clip.antiAlias,
            child: widget.contoh ?? (k == null ? null : FittedBox(fit: BoxFit.cover, child: RotatedBox(quarterTurns: k.putar, child: SizedBox(width: k.lebar, height: k.tinggi, child: Texture(textureId: k.tekstur))))),
          ),
        ),
        if (_bukan) Padding(padding: const EdgeInsets.only(top: 10), child: Semantics(liveRegion: true, child: Text(t.pindaiBukan, textAlign: TextAlign.center, style: Huruf.kecil.w(w.tanya)))),
      ],
      dok: IsiDok(
        'pindai',
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [Text(t.pindaiSini, style: Huruf.isi.w(w.teks)), const SizedBox(height: 10), Tombol(t.pindaiTempel, ikon: Ikon.papanKlip, onTap: _tempel)],
        ),
      ),
    );
  }
}

class LayarTempel extends StatefulWidget {
  const LayarTempel({super.key, this.kameraDitolak = false, this.awal, this.kini});
  final bool kameraDitolak;
  final Tautan? awal;
  final DateTime? kini;
  @override
  State<LayarTempel> createState() => _LayarTempelState();
}

class _LayarTempelState extends State<LayarTempel> {
  late Tautan? _t = widget.awal;
  bool _bukan = false;

  /// Papan klip hanya dibaca saat kolomnya ditekan.
  Future<void> _tempel() async {
    final d = await Clipboard.getData(Clipboard.kTextPlain);
    if (!mounted) return;
    final t = Tautan.baca(d?.text ?? '');
    setState(() {
      _t = t;
      _bukan = t == null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, x = _t;
    final sisa = x == null ? 0 : ((x.sampai * 1000 - (widget.kini ?? DateTime.now()).millisecondsSinceEpoch) / 60000).ceil();
    return _Halaman(
      judul: t.tempelJudul,
      isi: widget.kameraDitolak ? '${t.kameraIzin}\n${t.tempelIsi}' : t.tempelIsi,
      anak: [
        Tekan(
          onTap: () => unawaited(_tempel()),
          skala: .985,
          child: Container(
            constraints: const BoxConstraints(minHeight: 76),
            padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
            decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(20), border: Border.all(color: x != null ? w.aksi : w.garis, width: 1.5)),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: x == null
                  ? [Row(children: [const GambarIkon(Ikon.papanKlip, ukuran: 18), const SizedBox(width: 12), Expanded(child: Text(t.tempelKolom, style: Huruf.isi.w(w.redup)))])]
                  : [
                      // Kuncinya tidak pernah ditampilkan utuh.
                      Text('griphub-code://sambung?…', maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.mono.w(w.teks)),
                      const SizedBox(height: 4),
                      Text(sisa > 0 ? t.tempelSisa(x.nama, sisa) : t.kodeBasi, style: Huruf.kecil.w(sisa > 0 ? w.berhasil : w.gagal)),
                    ],
            ),
          ),
        ),
        if (_bukan) Padding(padding: const EdgeInsets.only(top: 10), child: Semantics(liveRegion: true, child: Text(t.tempelBukan, style: Huruf.kecil.w(w.tanya)))),
      ],
      dok: IsiDok(
        'tempel',
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Tombol(t.lanjut, jenis: JenisTombol.utama, onTap: x == null ? null : () => unawaited(Navigator.of(context).pushReplacement(ruteKe<void>(LayarPairing(x))))),
            if (!widget.kameraDitolak) ...[jarakDok, Tombol(t.pindaiSaja, onTap: () => unawaited(Navigator.of(context).pushReplacement(ruteKe<void>(const LayarPindai()))))],
          ],
        ),
      ),
    );
  }
}

enum TahapPairing { menyambung, kata, menunggu, basi, beda, alamat, versi, gagal }

/// Dari kode yang terbaca sampai tersambung. Semua sebab gagal berakhir di dok dengan satu langkah berikutnya.
class LayarPairing extends StatefulWidget {
  const LayarPairing(this.tautan, {super.key, this.uji});
  final Tautan tautan;

  /// Keadaan tetap untuk gambar acuan.
  final (TahapPairing, List<String>)? uji;
  @override
  State<LayarPairing> createState() => _LayarPairingState();
}

class _LayarPairingState extends State<LayarPairing> {
  late Tautan _t = widget.tautan;
  late TahapPairing _tahap = widget.uji?.$1 ?? TahapPairing.menyambung;
  late List<String> _kata = widget.uji?.$2 ?? const [];
  String _server = '';
  String? _teks;
  Pairing? _p;
  Completer<bool>? _jawab;
  final _alamat = TextEditingController();
  late final Aplikasi _app = Lingkup.baca(context);

  @override
  void initState() {
    super.initState();
    _alamat.text = Tujuan(alamat: _t.alamat, port: _t.port, akun: _t.akun, host: _t.host).alamatPort;
    if (widget.uji == null) unawaited(_jalan());
  }

  @override
  void dispose() {
    _p?.batal();
    _alamat.dispose();
    if (widget.uji == null) unawaited(_app.hp.jagaPairing(false).catchError((_) {}));
    super.dispose();
  }

  Future<void> _jalan() async {
    setState(() => _tahap = TahapPairing.menyambung);
    final hp = _app.hp;
    // Pengguna bisa harus berpindah ke Termux untuk menekan Y; tanpa ini sambungannya mati di belakang.
    unawaited(hp.jagaPairing(true).catchError((_) {}));
    try {
      final titik = await hp.kunciPublik();
      final p = _p = Pairing(_t, kunci: kunciPublik(titik), namaHp: await hp.nama(), bahasa: _app.teks.kode, versiApp: versiApp);
      final h = await p.jalankan(
        cocok: (kata, server) {
          if (!mounted) return Future.value(false);
          setState(() {
            _kata = kata;
            _server = server;
            _tahap = TahapPairing.kata;
          });
          return (_jawab = Completer<bool>()).future;
        },
        menunggu: () {
          if (mounted) setState(() => _tahap = TahapPairing.menunggu);
        },
      );
      if (!mounted) return;
      final n = Navigator.of(context);
      await _app.dipasangkan(h);
      n.popUntil((r) => r.isFirst);
    } on PairingGagal catch (e) {
      if (!mounted) return;
      setState(() {
        _teks = e.teks;
        _tahap = switch (e.sebab) { GagalPairing.basi => TahapPairing.basi, GagalPairing.beda => TahapPairing.beda, GagalPairing.alamat => TahapPairing.alamat, GagalPairing.versi => TahapPairing.versi, GagalPairing.lain => TahapPairing.gagal };
      });
    } catch (e) {
      if (mounted) setState(() => _tahap = TahapPairing.gagal);
    } finally {
      unawaited(hp.jagaPairing(false).catchError((_) {}));
    }
  }

  void _alamatBaru() {
    final s = _alamat.text.trim();
    // `[2001:db8::1]:22`, `vps.contoh.id:22`, atau tanpa port.
    final m = RegExp(r'^(?:\[([^\]]+)\]|([^:]+))(?::(\d{1,5}))?$').firstMatch(s);
    final alamat = m?[1] ?? m?[2] ?? s, port = int.tryParse(m?[3] ?? '') ?? (m?[3] == null ? 22 : 0);
    if (!Tautan.alamatSah(alamat) || port < 1 || port > 65535) return;
    _t = _t.ke(alamat, port);
    unawaited(_jalan());
  }

  void _pindaiLagi() => unawaited(Navigator.of(context).pushReplacement(ruteKe<void>(const LayarPindai())));
  void _tempelLagi() => unawaited(Navigator.of(context).pushReplacement(ruteKe<void>(const LayarTempel())));

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    final ulang = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [Tombol(t.pindaiBaru, jenis: JenisTombol.utama, onTap: _pindaiLagi), jarakDok, Tombol(t.tempelKode, ikon: Ikon.papanKlip, onTap: _tempelLagi)],
    );
    final perintah = KotakPerintah('griphub hp', latar: w.kartu);
    switch (_tahap) {
      case TahapPairing.menyambung:
        return _Halaman(judul: t.menyambung, isi: '${_t.nama}\n${_alamat.text}', anak: const [], dok: IsiDok('menyambung', sikap: SikapNempel.berputar, Tombol(t.batal, onTap: () => Navigator.pop(context))));
      case TahapPairing.kata || TahapPairing.menunggu:
        final tunggu = _tahap == TahapPairing.menunggu;
        return _Halaman(
          judul: t.kataJudul,
          isi: t.kataIsi,
          anak: [
            EmpatKata(_kata),
            const SizedBox(height: 20),
            DaftarFakta([(t.faktaServer, _server.isEmpty ? _t.nama : _server, null), (t.faktaAkun, _t.akun, null), (t.faktaHp, t.faktaHpIsi, null)]),
          ],
          dok: tunggu
              ? IsiDok('menunggu', sikap: SikapNempel.berputar, KepalaDok(judul: t.kataTunggu, kanan: Tombol(t.batal, onTap: () => Navigator.pop(context))))
              : IsiDok(
                  'kata',
                  sikap: SikapNempel.bertanya,
                  Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [Tombol(t.kataYa, jenis: JenisTombol.utama, onTap: () => _jawab?.complete(true)), jarakDok, Tombol(t.kataBeda, onTap: () => _jawab?.complete(false))],
                  ),
                ),
        );
      case TahapPairing.basi:
        return _Halaman(judul: t.kodeBasi, isi: t.kodeBasiIsi, anak: [perintah], dok: IsiDok('basi', sikap: SikapNempel.putus, ulang));
      case TahapPairing.beda:
        return _Halaman(judul: t.kataBedaJudul, isi: _teks ?? t.kodeBasiIsi, anak: [perintah], dok: IsiDok('basi', sikap: SikapNempel.putus, ulang));
      case TahapPairing.alamat:
        return _Halaman(
          judul: t.alamatGagal,
          isi: t.alamatIsi(_t.alamat),
          anak: const [],
          dok: IsiDok(
            'alamat',
            sikap: SikapNempel.putus,
            Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [KolomSatu(isi: _alamat, petunjuk: 'vps.contoh.id:22', mono: true, onSelesai: (_) => _alamatBaru()), jarakDok, TombolBerdua(Tombol(t.batal, onTap: () => Navigator.pop(context)), Tombol(t.cobaLagi, onTap: _alamatBaru))],
            ),
          ),
        );
      case TahapPairing.versi:
        return _Halaman(judul: t.perbaruiApp, isi: _teks ?? t.perbaruiAppIsi, anak: const [], dok: IsiDok('versi', Tombol(t.unduhBaru, jenis: JenisTombol.utama, onTap: () => unawaited(_app.hp.bukaAlamat(alamatRilis)))));
      case TahapPairing.gagal:
        return _Halaman(judul: t.pasanganGagal, isi: _teks ?? t.kodeBasiIsi, anak: [perintah], dok: IsiDok('basi', sikap: SikapNempel.putus, ulang));
    }
  }
}
