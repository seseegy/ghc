library;

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/perintah.dart';
import '../bagian/rel.dart';
import '../bagian/salin.dart';
import '../bagian/saran_berkas.dart';
import '../bagian/segarkan.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bagian/barang.dart';
import '../bahasa/teks.dart';
import '../data/simpanan.dart';
import '../keadaan/chat.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/nempel.dart';
import '../rupa/rupa.dart';
import 'aktivitas.dart';
import 'bantuan.dart';
import '../sambungan/penghubung.dart';
import 'cari.dart';
import 'chat.dart';
import 'dok_sambungan.dart';
import 'folder.dart';
import 'jadwal.dart';
import 'kredit.dart';
import 'mode.dart';
import 'model.dart';
import 'pengaturan.dart';
import 'rute.dart';
import 'urus_chat.dart';
import 'widget.dart';
import 'servers.dart';
import 'versi.dart';

class LayarBeranda extends StatefulWidget {
  const LayarBeranda({super.key, required this.server, this.kini});
  final Server server;

  /// Jam tetap, untuk gambar acuan.
  final DateTime? kini;
  @override
  State<LayarBeranda> createState() => _LayarBerandaState();
}

class _LayarBerandaState extends State<LayarBeranda> {
  final _tulis = TextEditingController(), _fokus = FocusNode();
  List<Isi> _folder = const [];
  String _rumah = '';
  bool _mintaFolder = false, _tahanDobel = false;
  List<String> _tempelan = const [];

  /// Chat yang dicentang; null berarti tidak sedang memilih.
  Set<String>? _pilih;
  bool _mengerjakan = false;

  Server get s => widget.server;

  final _kolom = GlobalKey<KolomTulisState>();
  AppLifecycleListener? _tungguDepan;

  @override
  void initState() {
    super.initState();
    s
      ..addListener(_perluFolder)
      ..addListener(_kembalikanTersangkut)
      ..addListener(_tawarkan);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _perluFolder();
      _kembalikanTersangkut();
      _tawarkan();
    });
  }

  /// Pesan lama yang tidak bisa dikirim kembali ke kolom tulis. Hanya selagi app di depan: yang diambil di belakang bisa
  /// hilang bersama prosesnya sebelum sempat dibaca.
  void _kembalikanTersangkut() {
    final di = WidgetsBinding.instance.lifecycleState;
    if (!mounted || s.tersangkut.isEmpty || (di != null && di != AppLifecycleState.resumed)) return;
    final a = Lingkup.baca(context), l = s.ambilTersangkut();
    setState(() {
      s.fotoBaru = a.tambahFoto(s.fotoBaru, [for (final p in l) ...p.foto]);
      for (final p in l) {
        if (p.teks.isNotEmpty) _tambahTulisan(p.teks);
      }
    });
    a.beriTahu(context.t.pesanTersangkut);
  }

  /// Yang sudah ditulis di sini tidak dihapus.
  void _tambahTulisan(String x) {
    if (x.length >= tempelanPanjang) {
      _tempelan = [..._tempelan, x];
      return;
    }
    final isi = _tulis.text.trim().isEmpty ? x : '${_tulis.text.trimRight()}\n$x';
    _tulis.value = TextEditingValue(text: isi, selection: TextSelection.collapsed(offset: isi.length));
  }

  bool _menawarkan = false;

  /// Widget layar utama ditawarkan sekali, begitu ada chat yang selesai.
  void _tawarkan() {
    if (_menawarkan || !mounted || Lingkup.baca(context).baca('papan:tawar') != null || !s.baris.values.any((b) => b.keadaan == 'done')) return;
    _menawarkan = true;
    unawaited(tawarkanWidget(context).whenComplete(() => _menawarkan = false));
  }

  /// Folder yang sering dipakai, untuk beranda yang masih kosong.
  void _perluFolder() {
    if (_mintaFolder || !s.tersambung || !s.dimuat || s.baris.isNotEmpty) return;
    _mintaFolder = true;
    unawaited(_ambilFolder());
  }

  Future<void> _ambilFolder() async {
    try {
      final d = await s.minta('folders') as Isi;
      if (!mounted) return;
      final baru = (d['recent'] as List? ?? const []).cast<Isi>().toList();
      setState(() {
        _rumah = d['home'] as String? ?? '';
        _folder = (baru.isNotEmpty ? baru : (d['dirs']! as List).cast<Isi>()).take(3).toList();
      });
    } catch (_) {
      _mintaFolder = false;
    }
  }

  @override
  void dispose() {
    s
      ..removeListener(_perluFolder)
      ..removeListener(_kembalikanTersangkut)
      ..removeListener(_tawarkan);
    _tungguDepan?.dispose();
    _tulis.dispose();
    _fokus.dispose();
    super.dispose();
  }

  String? _pilihan(Aplikasi a) => a.baca('baru:folder') ?? s.kelompok(const {'done', 'running', 'waiting', 'queued', 'cut'}).firstOrNull?.folder;

  Future<void> _gantiFolder(Aplikasi a) async {
    final f = await buka<String>(context, LayarFolder(server: s, awal: _pilihan(a)));
    if (f != null) a.tulis('baru:folder', f);
  }

  Future<void> _kirim(Aplikasi a) async {
    if (_tahanDobel) return;
    final teks = gabungTempelan(_tulis.text, _tempelan);
    var f = _pilihan(a);
    if (f == null) {
      await _gantiFolder(a);
      f = a.baca('baru:folder');
      if (f == null || !mounted) return;
    }
    _tahanDobel = true;
    _tulis.clear();
    final r = a.chatBaru(teks, f, foto: s.fotoBaru);
    if (mounted) {
      setState(() {
        s.fotoBaru = const [];
        _tempelan = const [];
      });
    }
    await buka<void>(context, LayarChat(ruang: r));
    _tahanDobel = false;
  }

  /// Tombol kirim ditahan: pesannya memulai chat baru nanti, atau secara rutin.
  Future<void> _nanti(Aplikasi a, [String? teks]) async {
    var f = _pilihan(a);
    if (f == null) {
      await _gantiFolder(a);
      f = a.baca('baru:folder');
      if (f == null || !mounted) return;
    }
    await kirimNanti(context, s, folder: f, teks: teks ?? gabungTempelan(_tulis.text, _tempelan), lampiran: teks == null && s.fotoBaru.isNotEmpty, jadi: () {
      if (teks != null || !mounted) return;
      _tulis.clear();
      setState(() => _tempelan = const []);
    });
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: Listenable.merge([...Lingkup.of(context).servers, s, Lingkup.baca(context).pintasan]), builder: (context, _) => _bangun(context));

  Widget _bangun(BuildContext context) {
    final a = Lingkup.of(context), t = context.t;
    if (a.titipan case final x?) {
      a.titipan = null;
      _tambahTulisan(x);
    }
    final kosong = s.dimuat && s.baris.isEmpty && s.keluar.isEmpty;
    final folder = _pilihan(a);
    final khusus = dokSambungan(context, s, chat: false);
    final jalan = s.yangJalan;
    if (_pilih != null) return _memilih(context);
    if (a.pintasan.value case final p? when p == 'baru' || p == 'lampir') {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || a.pintasan.value != p) return;
        // Ditekan di layar utama: permintaannya tiba sebelum app kembali ke depan, dan keyboard yang diminta saat itu
        // diabaikan Android. Dikerjakan begitu app-nya benar-benar di depan.
        final di = WidgetsBinding.instance.lifecycleState;
        if (di != null && di != AppLifecycleState.resumed) {
          _tungguDepan ??= AppLifecycleListener(onResume: () {
            _tungguDepan?.dispose();
            _tungguDepan = null;
            if (mounted) setState(() {});
          });
          return;
        }
        a.pintasan.value = null;
        if (p == 'baru') {
          _fokus.requestFocus();
          // Kolom yang masih terpilih sejak keyboardnya ditutup tidak membukanya lagi sendiri.
          WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(SystemChannels.textInput.invokeMethod<void>('TextInput.show')));
          WidgetsBinding.instance.scheduleFrame();
          return;
        }
        if (_kolom.currentState case final k?) unawaited(k.pilihLampiran(k.context));
      });
    }
    return Kerangka(
      kepala: _Kepala(s: s, jalan: jalan),
      isi: kosong ? _kosong(context, a, folder) : _daftar(context),
      dok: s.pairing != null
          ? _pairing(context, s.pairing!)
          : khusus ??
              IsiDok(
                'tulis',
                sikap: s.putusTampak ? SikapNempel.putus : (jalan > 0 ? SikapNempel.bekerja : (s.kelompok(const {'waiting'}).isNotEmpty ? SikapNempel.bertanya : SikapNempel.tenang)),
                Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (s.putusTampak) ...[KepalaPutus(s: s, isi: jalan > 0 ? t.putusIsi : t.putusDiam), jarakDok],
                    if (folder != null) SaranBerkas(key: ValueKey(folder), tulis: _tulis, server: s, folder: folder),
                    SaranPerintah(tulis: _tulis, semua: () => _perintah(a), fokus: _fokus, kabar: a.beriTahu),
                    KolomTulis(key: _kolom, isi: _tulis, fokus: _fokus, petunjuk: kosong && folder != null ? t.kerjaanPertama(namaTerakhir(folder)) : t.tulisKerjaan, onKirim: () {
                      if (!jalankanPerintah(_tulis, _perintah(a), t, a.beriTahu)) unawaited(_kirim(a));
                    }, onNanti: !s.bisa.contains('schedule') ? null : () => unawaited(_nanti(a)), berkas: s.bisa.contains('file'), tempelan: _tempelan, onTempelan: (x) => setState(() => _tempelan = x), foto: s.fotoBaru, onFoto: (x) {
                      final lama = s.fotoBaru;
                      setState(() => s.fotoBaru = x);
                      s.buangFoto([for (final f in lama) if (!x.any((y) => y.sha == f.sha)) f]);
                    }),
                    const SizedBox(height: 8),
                    DeretCip(
                      kosong
                          ? [for (final c in [t.contoh1, t.contoh2]) Cip(c, onTap: () => _tulis.value = TextEditingValue(text: c, selection: TextSelection.collapsed(offset: c.length)))]
                          : [
                              Cip(folder == null ? t.pilihFolder : namaTerakhir(folder), ikon: Ikon.folder, onTap: () => unawaited(_gantiFolder(a))),
                              CipModel(a.baca('baru:model'), onTap: () => unawaited(buka(context, LayarModel(server: s)))),
                              Cip(t.mode(_modeBaru(a)), ikon: Ikon.perisai, warnaIkon: s.bypassBaru ? context.w.gagal : null, onTap: () => unawaited(_mode(context, a))),
                            ],
                    ),
                  ],
                ),
              ),
    );
  }

  // --- memilih banyak chat ---

  static bool _bisaDipilih(BarisChat b) => b.keadaan == 'done' || b.keadaan == 'cut';

  Widget _memilih(BuildContext context) {
    final t = context.t;
    final boleh = {for (final b in s.kelompok(const {'done', 'cut'})) b.chat};
    // Yang sementara itu mulai bekerja atau terhapus tidak ikut lagi.
    final pilih = _pilih = {for (final c in _pilih!) if (boleh.contains(c)) c};
    final bisa = pilih.isNotEmpty && s.tersambung && !_mengerjakan;
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (_, _) => setState(() => _pilih = null),
      child: Kerangka(
        kepala: Kepala(
          judul: t.dipilih(pilih.length),
          onKembali: () => setState(() => _pilih = null),
          kanan: Tekan(
            onTap: () => setState(() => _pilih = pilih.length == boleh.length ? {} : boleh),
            child: Padding(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12), child: Text(pilih.length == boleh.length ? t.kosongkanPilihan : t.centangSemua, style: Huruf.kecil.copyWith(color: context.w.tautan, fontWeight: FontWeight.w600))),
          ),
        ),
        isi: _daftar(context),
        dok: IsiDok(
          'pilih',
          Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (s.putusTampak) ...[KepalaPutus(s: s, isi: t.putusDiam), jarakDok],
            TombolBerdua(
              Tombol(t.arsipkan, ikon: Ikon.arsip, onTap: !bisa ? null : () => unawaited(_kerjakan(pilih, 'chat.archive', const {'on': true}, s.teks.diarsipkanBanyak))),
              Tombol(t.hapus, jenis: JenisTombol.bahaya, ikon: Ikon.hapus, onTap: !bisa ? null : () => _hapusBanyak(pilih)),
            ),
          ]),
        ),
      ),
    );
  }

  void _hapusBanyak(Set<String> pilih) {
    final t = context.t;
    unawaited(bukaPilihan(context, judul: t.hapusBanyakTanya(pilih.length), isi: (tutup) => [
          Text(t.hapusBanyakIsi, style: Huruf.isi.w(context.w.redup)),
          jarakDok,
          TombolBerdua(
            Tombol(t.batal, onTap: tutup),
            Tombol(t.hapus, jenis: JenisTombol.bahaya, onTap: () {
              tutup();
              unawaited(_kerjakan(pilih, 'chat.delete', const {}, s.teks.dihapusBanyak));
            }),
          ),
        ]));
  }

  /// Satu per satu, supaya yang gagal di tengah tidak membatalkan yang lain. Yang gagal tetap tercentang.
  Future<void> _kerjakan(Set<String> pilih, String t, Isi isi, String Function(int) kabar) async {
    setState(() => _mengerjakan = true);
    var beres = 0;
    String? galat;
    final sisa = {...pilih};
    for (final c in pilih) {
      try {
        await s.minta(t, {'chat': c, ...isi});
        beres++;
        sisa.remove(c);
      } on GalatServer catch (e) {
        galat = e.teks;
      } on Terputus {
        galat = s.teks.putusJudul;
        break;
      }
    }
    s.saatKabar?.call([if (beres > 0) kabar(beres), ?galat].join('. '));
    if (!mounted) return;
    setState(() {
      _mengerjakan = false;
      _pilih = sisa.isEmpty ? null : sisa;
    });
  }

  /// Yang masuk akal sebelum ada chat; permintaan siap pakai memulai chat baru.
  List<Perintah> _perintah(Aplikasi a) {
    final t = context.t;
    void ke(Widget l) => unawaited(buka(context, l));
    void minta(String isi) {
      _tulis.text = isi;
      unawaited(_kirim(a));
    }

    return [
      Perintah('model', (_) => ke(LayarModel(server: s))),
      Perintah('thinking', alias: const ['berpikir'], (_) => ke(LayarModel(server: s))),
      Perintah('mode', (_) => unawaited(_mode(context, a))),
      Perintah('plan', alias: const ['rencana'], isian: true, (x) {
        s.bypassBaru = false;
        a.tulis('baru:mode', 'plan');
        if (x.isNotEmpty) minta(x);
      }),
      Perintah('review', alias: const ['tinjau'], isian: true, (x) => minta(t.mintaTinjau(x))),
      Perintah('explain', alias: const ['jelaskan'], isian: true, (x) => x.isEmpty ? a.beriTahu(t.sebutkanJelaskan) : minta(t.mintaJelaskan(x))),
      Perintah('fix', alias: const ['perbaiki'], isian: true, (x) => minta(t.mintaFix(x))),
      Perintah('init', alias: const ['mulai'], isian: true, (x) => minta(t.mintaInit(x))),
      Perintah('resume', alias: const ['lanjut'], (_) => ke(LayarCari(server: s))),
      Perintah('balance', alias: const ['saldo'], (_) => ke(LayarKredit(server: s))),
      Perintah('limit', alias: const ['batas'], (_) => ke(LayarKredit(server: s))),
      if (s.bisa.contains('activity')) Perintah('stats', alias: const ['aktivitas'], (_) => ke(LayarAktivitas(server: s))),
      if (s.bisa.contains('schedule')) Perintah('automation', alias: const ['otomasi', 'schedule', 'jadwal'], isian: true, (x) => x.isEmpty ? ke(LayarJadwal(server: s, folder: _pilihan(a))) : unawaited(_nanti(a, x))),
      Perintah('settings', alias: const ['setelan'], (_) => ke(LayarPengaturan(server: s))),
      Perintah('help', alias: const ['bantuan'], (_) => ke(const LayarBantuan())),
    ];
  }

  String _modeBaru(Aplikasi a) => s.bypassBaru ? 'bypass' : a.baca('baru:mode') ?? 'ask_risky';

  Future<void> _mode(BuildContext context, Aplikasi a) => pilihMode(context, s, kini: _modeBaru(a), chatBaru: true, pilih: (m) {
        s.bypassBaru = m == 'bypass';
        if (m != 'bypass') a.tulis('baru:mode', m);
        if (mounted) setState(() {});
      });

  IsiDok _pairing(BuildContext context, PermintaanPairing p) {
    final t = context.t;
    return IsiDok(
      'pairing:${p.pairing}',
      tepi: TepiDok.tanya,
      sikap: SikapNempel.bertanya,
      redup: true,
      DokBerhenti(
        judul: t.mauMasuk(p.nama),
        isi: t.mauMasukIsi,
        tambahan: EmpatKata(p.kata, latar: context.w.latar),
        tombol: [TombolBerdua(Tombol(t.kataBeda, onTap: () => s.jawabPairing(p, false)), Tombol(t.setujui, jenis: JenisTombol.tanya, onTap: () => s.jawabPairing(p, true)))],
      ),
    );
  }

  // --- daftar ---

  Widget _daftar(BuildContext context) {
    final t = context.t, w = context.w;
    final baru = [for (final p in s.keluar) if (_pilih == null && p.chat == null && !p.diterima) p];
    final memilih = _pilih != null;
    // Yang masih bekerja tidak bisa dipilih, jadi tidak ditampilkan selagi memilih.
    final menunggu = memilih ? const <BarisChat>[] : s.kelompok(const {'waiting'}), jalan = memilih ? const <BarisChat>[] : s.kelompok(const {'running'}), antre = memilih ? const <BarisChat>[] : s.kelompok(const {'queued'}), semuaSelesai = s.kelompok(const {'done', 'cut', 'terminal'});
    final semat = [for (final b in semuaSelesai) if (b.disematkan) b], selesai = [for (final b in semuaSelesai) if (!b.disematkan) b];
    final a = Lingkup.of(context), ada = memilih ? null : a.rilis.tersedia, terpasang = memilih ? null : a.baruTerpasang;
    final baris = <Widget Function()>[
      if (ada != null && a.baca('rilis:tutup') != ada.versi) () => _KartuVersi(t.versiTersedia(ada.versi), tutup: () => a.tulis('rilis:tutup', ada.versi)) else if (terpasang != null) () => _KartuVersi(t.versiTerpasang(terpasang), tutup: () => a.tulis('versi:kabar', null)),
      if (menunggu.isNotEmpty) () => _Bagian(t.menungguKamu, warna: w.tanya, awal: true),
      for (final b in menunggu) () => _KartuMenunggu(b, kini: _kini, onTap: () => _bukaChat(b.chat), onLongPress: () => _urus(b)),
      if (jalan.isNotEmpty) () => _Bagian(t.sedangJalan, awal: menunggu.isEmpty),
      for (final b in jalan) () => BarisDaftar(butir: Butir.jalan, judul: b.judul, sub: _sub(b), kanan: b.sejak == null ? null : Berjalan(b.sejak!, (ms) => Text(t.lama(ms), style: Huruf.monoKecil.w(w.redup))), onTap: () => _bukaChat(b.chat), onLongPress: () => _urus(b)),
      if (antre.isNotEmpty || baru.isNotEmpty) () => _Bagian(t.antre, awal: menunggu.isEmpty && jalan.isEmpty),
      for (final p in baru) () => _barisBaru(p),
      for (final b in antre) () => BarisDaftar(butir: Butir.diam, judul: b.judul, sub: _sub(b), onTap: () => _bukaChat(b.chat), onLongPress: () => _urus(b)),
      // Di bawah yang sedang bekerja atau menunggu, supaya yang perlu dijawab tetap paling atas.
      if (!memilih && s.bisa.contains('activity') && a.baca(kunciKartuAktivitas) != 'mati') () => BarisRel(tepi: EdgeInsets.zero, child: KartuAktivitas(s)),
      if (semat.isNotEmpty) () => _Bagian(t.disematkan, awal: menunggu.isEmpty && jalan.isEmpty && antre.isEmpty && baru.isEmpty),
      for (final b in semat) () => _barisSelesai(b),
      for (final (i, b) in selesai.indexed) ...[
        if (i == 0 || _hari(b) != _hari(selesai[i - 1])) () => _Bagian(t.hariSelesai(_hari(b)), awal: i == 0 && semat.isEmpty && menunggu.isEmpty && jalan.isEmpty && antre.isEmpty && baru.isEmpty),
        () => _barisSelesai(b),
      ],
      if (s.chatLagi && s.tersambung) () => BarisRel(child: Align(alignment: Alignment.centerLeft, child: Tekan(onTap: () => s.muatLagi().ignore(), child: Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(t.muatLagi, style: Huruf.kecil.copyWith(color: w.tautan, fontWeight: FontWeight.w600)))))),
    ];
    return SegarkanTarik(
      onSegarkan: s.segarkan,
      child: CustomScrollView(
      physics: const AlwaysScrollableScrollPhysics(),
      slivers: [
        SliverList.builder(itemCount: baris.length, itemBuilder: (_, i) => baris[i]()),
        SliverFillRemaining(
          hasScrollBody: false,
          child: ConstrainedBox(constraints: const BoxConstraints(minHeight: Kerangka.balik + Kerangka.ruangNempel), child: CustomPaint(painter: PelukisRel(atas: Garis.biasa, bawah: Garis.biasa, pusat: 0, celah: 0, w: w))),
        ),
      ],
    ));
  }

  /// 0 hari ini, 1 kemarin, 2 seminggu terakhir, 3 lebih lama.
  int _hari(BarisChat b) {
    final k = _kini, x = DateTime.fromMillisecondsSinceEpoch(b.waktu);
    // Lewat UTC, supaya hari yang 23 atau 25 jam tidak salah hitung.
    final n = DateTime.utc(k.year, k.month, k.day).difference(DateTime.utc(x.year, x.month, x.day)).inDays;
    return n <= 0 ? 0 : (n == 1 ? 1 : (n < 7 ? 2 : 3));
  }

  Widget _barisSelesai(BarisChat b) {
    final p = _pilih;
    if (p == null) return BarisSelesai(b, kini: _kini, onTap: () => _bukaChat(b.chat), onLongPress: () => _urus(b));
    void tukar() => setState(() => p.contains(b.chat) ? p.remove(b.chat) : p.add(b.chat));
    return _bisaDipilih(b) ? BarisSelesai(b, kini: _kini, terpilih: p.contains(b.chat), onTap: tukar, onLongPress: tukar) : Opacity(opacity: .5, child: IgnorePointer(child: BarisSelesai(b, kini: _kini, onTap: tukar, onLongPress: tukar)));
  }

  void _urus(BarisChat b) => bukaMenuChat(context, s, b, pilih: _bisaDipilih(b) ? () => setState(() => _pilih = {b.chat}) : null);

  DateTime get _kini => widget.kini ?? DateTime.now();

  String _sub(BarisChat b) => ringkasBaris(context.t, b);

  Widget _barisBaru(Pesanan p) => BarisDaftar(butir: Butir.putus, judul: p.teks.trim().split('\n').first, sub: '${namaTerakhir(p.folder ?? '')} · ${s.tersambung ? context.t.pesanKirim : context.t.pesanTahan}', onTap: () => unawaited(buka(context, LayarChat(ruang: s.ruang[p.kunciChat] ??= _ruangBaru(p)))));
  RuangChat _ruangBaru(Pesanan p) => RuangChat(s, pertama: p)..dimuat = true;

  void _bukaChat(String chat) => unawaited(buka(context, LayarChat(ruang: s.buka(chat))));

  // --- belum ada kerjaan ---

  Widget _kosong(BuildContext context, Aplikasi a, String? folder) {
    final t = context.t, w = context.w;
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(20, 24, 20, Kerangka.balik + 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(child: Nempel(sikap: s.putusTampak ? SikapNempel.putus : SikapNempel.tenang, besar: true)),
          const SizedBox(height: 20),
          Text(t.kosongJudul, textAlign: TextAlign.center, style: Huruf.judul.w(w.teks)),
          const SizedBox(height: 6),
          Text(t.kosongIsi, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup)),
          const SizedBox(height: 18),
          for (final f in _folder)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: _KartuFolder(f, rumah: _rumah, dipilih: f['path'] == folder, onTap: () => a.tulis('baru:folder', f['path']! as String)),
            ),
          if (folder != null && !_folder.any((f) => f['path'] == folder)) Padding(padding: const EdgeInsets.only(bottom: 10), child: _KartuFolder({'path': folder, 'name': namaTerakhir(folder)}, rumah: _rumah, dipilih: true, onTap: () {})),
          Tekan(
            onTap: () => unawaited(_gantiFolder(a)),
            child: Container(
              constraints: const BoxConstraints(minHeight: 48),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              alignment: Alignment.center,
              decoration: BoxDecoration(borderRadius: BorderRadius.circular(18), border: Border.all(color: w.garis)),
              child: Text(t.folderLain, textAlign: TextAlign.center, style: Huruf.tombol.w(w.teks)),
            ),
          ),
        ],
      ),
    );
  }
}

class _Kepala extends StatelessWidget {
  const _Kepala({required this.s, required this.jalan});
  final Server s;
  final int jalan;
  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    final a = Lingkup.of(context), banyak = a.servers.length > 1;
    // Yang menunggu di server lain tidak terlihat di daftar ini, jadi disebut di bawah namanya.
    final lain = [for (final x in a.servers) if (!identical(x, s)) x.kelompok(const {'waiting'}).length].fold(0, (n, x) => n + x);
    final (warna, teks) = lain > 0
        ? (w.tanya, t.diServerLain(lain))
        : s.tersambung
            ? (w.berhasil, [t.tersambung, if (jalan > 0) t.jalan(jalan)].join(' · '))
            : (s.putusTampak ? (w.redup, s.fase == FaseSambung.memperbarui ? t.perbaruiServer : t.putusJudul) : (w.redup, t.mencari));
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 12, 16, 10),
      child: Row(
        children: [
          Expanded(
            child: Tekan(
              onTap: () => unawaited(banyak ? gantiServer(context) : buka(context, LayarPengaturan(server: s))),
              petunjuk: banyak ? t.server : t.pengaturan,
              skala: .985,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(children: [
                    Flexible(child: Text(s.kenal.nama, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.judul.w(w.teks))),
                    if (banyak) const Padding(padding: EdgeInsets.only(left: 6, top: 3), child: GambarIkon(Ikon.bawah, ukuran: 18)),
                  ]),
                  Row(
                    children: [
                      SizedBox.square(dimension: 8, child: DecoratedBox(decoration: ShapeDecoration(shape: const CircleBorder(), color: warna))),
                      const SizedBox(width: 6),
                      Flexible(child: Text(teks, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.redup))),
                    ],
                  ),
                ],
              ),
            ),
          ),
          TombolIkon(Ikon.cari, label: t.cariChat, ukuran: 22, warna: w.teks, onTap: () => unawaited(buka(context, LayarCari(server: s)))),
          const SizedBox(width: 6),
          Tekan(
            onTap: () => unawaited(buka(context, LayarKredit(server: s))),
            label: '${t.kreditJudul}. ${s.akun?.saldo == null ? t.saldoTakTahu : '${t.angka(s.akun!.saldo!, 1)} ${t.kreditTersisa}'}',
            child: Container(
              constraints: const BoxConstraints(minWidth: 65, minHeight: 56),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(18)),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [Text(s.akun?.saldo == null ? '–' : t.angka(s.akun!.saldo!, 1), style: Huruf.subjudul.w(w.teks)), Text(t.kredit, style: Huruf.kecil.w(w.redup))],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Bagian extends StatelessWidget {
  const _Bagian(this.judul, {this.warna, this.awal = false});
  final String judul;
  final Color? warna;
  final bool awal;
  @override
  Widget build(BuildContext context) => BarisRel(child: Padding(padding: EdgeInsets.only(top: awal ? 14 : 13, bottom: 3), child: Semantics(header: true, child: Text(judul, style: Huruf.kecil.w(warna ?? context.w.redup)))));
}

String ringkasBaris(Teks t, BarisChat b) {
  final isi = switch (b.keadaan) { 'cut' => t.berhentiTiba, 'terminal' => t.dibukaTerminal, _ => b.baris };
  return [b.namaFolder, if (isi.isNotEmpty) isi.replaceAll('\n', ' ')].join(' · ');
}

/// Chat yang tidak sedang bekerja, dengan waktunya di kanan.
class BarisSelesai extends StatelessWidget {
  const BarisSelesai(this.b, {super.key, required this.kini, required this.onTap, required this.onLongPress, this.terpilih});

  /// Ada selama memilih banyak chat.
  final bool? terpilih;
  final BarisChat b;
  final DateTime kini;
  final VoidCallback onTap, onLongPress;
  @override
  Widget build(BuildContext context) => BarisDaftar(
        butir: switch (b.keadaan) { 'cut' => Butir.gagal, 'terminal' || 'queued' => Butir.diam, 'running' => Butir.jalan, 'waiting' => Butir.izin, _ => Butir.selesai },
        judul: b.judul,
        sub: ringkasBaris(context.t, b),
        belumDibaca: b.belumDibaca,
        kanan: terpilih != null ? Centang(terpilih!) : Row(mainAxisSize: MainAxisSize.min, children: [
          if (b.disematkan) const Padding(padding: EdgeInsets.only(right: 6), child: GambarIkon(Ikon.sematkan, ukuran: 13)),
          if (b.bisu) const Padding(padding: EdgeInsets.only(right: 6), child: GambarIkon(Ikon.loncengMati, ukuran: 13)),
          Text(context.t.kapan(b.waktu, kini), style: Huruf.monoKecil.w(context.w.redup)),
        ]),
        onTap: onTap,
        onLongPress: onLongPress,
      );
}

/// Ada versi baru, atau baru saja diperbarui. Ditutup sekali, tidak muncul lagi untuk versi itu.
class _KartuVersi extends StatelessWidget {
  const _KartuVersi(this.judul, {required this.tutup});
  final String judul;
  final VoidCallback tutup;
  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 6),
      child: Container(
        decoration: BoxDecoration(color: w.kartu, borderRadius: Sudut.diRel),
        child: Row(children: [
          Expanded(
            child: Tekan(
              onTap: () {
                tutup();
                unawaited(buka(context, const LayarVersi()));
              },
              skala: .985,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 11, 4, 12),
                child: Row(children: [
                  GambarIkon(Ikon.bintang, ukuran: 20, warna: w.tautan),
                  const SizedBox(width: 14),
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(judul, style: Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w600)), Text(t.lihatYangBaru, style: Huruf.kecil.w(w.redup))])),
                ]),
              ),
            ),
          ),
          TombolIkon(Ikon.silang, label: t.aTutup, ukuran: 16, onTap: tutup),
        ]),
      ),
    );
  }
}

class Centang extends StatelessWidget {
  const Centang(this.ya, {super.key});
  final bool ya;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Semantics(
      checked: ya,
      child: AnimatedContainer(
        duration: context.lama(Gerak.cepat),
        width: 24,
        height: 24,
        decoration: BoxDecoration(color: ya ? w.aksi : w.aksi.withValues(alpha: 0), shape: BoxShape.circle, border: Border.all(color: ya ? w.aksi : w.redup, width: 1.6)),
        child: ya ? Center(child: GambarIkon(Ikon.centang, ukuran: 14, warna: w.diAksi, tebal: 3)) : null,
      ),
    );
  }
}

class BarisDaftar extends StatelessWidget {
  const BarisDaftar({super.key, required this.butir, required this.judul, this.sub = '', this.kanan, this.onTap, this.onLongPress, this.belumDibaca = false});
  final Butir butir;
  final String judul, sub;
  final Widget? kanan;
  final VoidCallback? onTap, onLongPress;
  final bool belumDibaca;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Stack(
      children: [
        BarisRel(
          butir: butir,
          pusat: 18,
          child: Tekan(
            onTap: onTap,
            onLongPress: onLongPress,
            tombol: onTap != null,
            skala: .985,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 58),
              child: Padding(
                padding: const EdgeInsets.only(top: 7, bottom: 8),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(judul, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.subjudul.w(w.teks)),
                          if (sub.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 3), child: Text(sub, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.redup))),
                        ],
                      ),
                    ),
                    if (belumDibaca) Semantics(label: context.t.aBelumDibaca, child: Padding(padding: const EdgeInsets.only(left: 12, top: 7), child: SizedBox.square(dimension: 8, child: DecoratedBox(decoration: ShapeDecoration(shape: const CircleBorder(), color: w.tautan))))),
                    if (kanan != null) Padding(padding: EdgeInsets.only(left: belumDibaca ? 8 : 12, top: 2.5), child: kanan),
                  ],
                ),
              ),
            ),
          ),
        ),
        // Garis biru di bawah kerjaan yang jalan.
        if (butir == Butir.jalan) Positioned(left: Letak.rel - 2, top: 29, width: 4, height: 28, child: DecoratedBox(decoration: BoxDecoration(color: w.aksi, borderRadius: BorderRadius.circular(2)))),
      ],
    );
  }
}

class _KartuMenunggu extends StatelessWidget {
  const _KartuMenunggu(this.b, {required this.kini, required this.onTap, required this.onLongPress});
  final BarisChat b;
  final DateTime kini;
  final VoidCallback onTap, onLongPress;
  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    final lama = kini.millisecondsSinceEpoch + Berjalan.selisih - b.waktu;
    return BarisRel(
      butir: Butir.izin,
      pusat: 23,
      tepi: const EdgeInsets.only(left: Letak.isi, right: Letak.tepi),
      child: Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Tekan(
          onTap: onTap,
          onLongPress: onLongPress,
          skala: .985,
          child: Container(
            padding: const EdgeInsets.fromLTRB(16, 14, 14, 14),
            decoration: BoxDecoration(color: w.kartuTanya, borderRadius: Sudut.diRel),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(b.judul, maxLines: 2, overflow: TextOverflow.ellipsis, style: Huruf.subjudul.w(w.teks)),
                const SizedBox(height: 2),
                Text([b.namaFolder, if (lama > 0) t.lama(lama)].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.redup)),
                if (b.baris.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 9), child: Text(b.baris, maxLines: 2, overflow: TextOverflow.ellipsis, style: Huruf.mono.w(w.teks))),
                const SizedBox(height: 10),
                ExcludeSemantics(child: Tombol(t.lihatPermintaan, jenis: JenisTombol.tanya, onTap: onTap, tinggi: 46)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _KartuFolder extends StatelessWidget {
  const _KartuFolder(this.f, {required this.rumah, required this.dipilih, required this.onTap});
  final Isi f;
  final String rumah;
  final bool dipilih;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    final git = f['git'];
    return Tekan(
      onTap: onTap,
      terpilih: dipilih,
      skala: .985,
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 11, 16, 11),
        decoration: BoxDecoration(color: w.kartu, borderRadius: Sudut.diRel, border: Border.all(color: dipilih ? w.aksi : w.kartu, width: 1.5)),
        child: Row(
          children: [
            GambarIkon(Ikon.folder, ukuran: 20, warna: dipilih ? w.tautan : w.redup),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(f['name']! as String, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.subjudul.w(w.teks)),
                  Text([pendekkan(f['path']! as String, rumah), if (git is String) t.gitCabang(git).split(' · ').last].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.redup)),
                ],
              ),
            ),
            if (dipilih) GambarIkon(Ikon.centang, ukuran: 20, warna: w.tautan),
          ],
        ),
      ),
    );
  }
}
