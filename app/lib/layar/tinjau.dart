library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/barang.dart';
import '../bagian/kerangka.dart';
import '../bagian/kode.dart';
import '../bagian/pewarna.dart';
import '../bagian/kolom.dart';
import '../bagian/memuat.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bagian/isi_dok.dart';
import '../bahasa/teks.dart';
import '../keadaan/beda.dart';
import '../keadaan/chat.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'bantuan.dart';
import 'dok_sambungan.dart';
import 'berkas.dart';
import 'rute.dart';
import 'simpan_git.dart';

/// Meninjau perubahan berkas demi berkas. Digeser kiri atau kanan untuk pindah.
class LayarTinjau extends StatefulWidget {
  const LayarTinjau({super.key, required this.ruang, this.awal});
  final RuangChat ruang;

  /// Berkas yang dibuka pertama.
  final String? awal;
  @override
  State<LayarTinjau> createState() => _LayarTinjauState();
}

class _LayarTinjauState extends State<LayarTinjau> {
  PageController? _hal;
  List<Isi>? _berkas;
  String? _galat;
  int _i = 0;
  bool _menandai = false;
  final _beda = <String, Future<Beda?>>{};

  /// Baris yang sedang diberi arahan: nomor baris di daftar dan isinya.
  ({String path, int baris, int? nomor})? _arah;
  final _tulis = TextEditingController(), _fokus = FocusNode();
  RuangChat get r => widget.ruang;

  @override
  void initState() {
    super.initState();
    unawaited(_ambil());
  }

  @override
  void dispose() {
    _hal?.dispose();
    _tulis.dispose();
    _fokus.dispose();
    super.dispose();
  }

  Future<void> _ambil() async {
    try {
      final d = await r.server.minta('diff', {'chat': r.chat}) as Isi;
      if (!mounted) return;
      final semua = (d['items']! as List).cast<Isi>().toList();
      final awal = widget.awal;
      var i = awal == null ? -1 : semua.indexWhere((x) => x['path'] == awal || (x['path']! as String).endsWith('/$awal') || awal.endsWith('/${x['path']}'));
      if (i < 0) i = semua.indexWhere((x) => x['reviewed'] != true);
      if (i < 0) i = 0;
      setState(() {
        _berkas = semua;
        _i = i;
        // Setelah satu berkas diurungkan daftarnya diambil lagi, dan halamannya sudah ada.
        final h = _hal;
        if (h == null) {
          _hal = PageController(initialPage: i);
        } else if (h.hasClients) {
          h.jumpToPage(i);
        }
      });
    } on GalatServer catch (e) {
      if (mounted) setState(() => _galat = e.teks);
    } on Terputus {
      if (mounted) setState(() => _galat = context.t.putusJudul);
    }
  }

  Future<Beda?> _isi(Isi f) => _beda[f['id']! as String] ??= () async {
        final d = await r.server.minta('diff', {'chat': r.chat, 'path': f['path']}) as Isi;
        if (d['binary'] == true) return null;
        return Beda.dari((d['patch']! as List).cast<String>());
      }()
        // Yang gagal boleh dicoba lagi saat berkasnya dibuka berikutnya.
        ..then((_) {}, onError: (Object _) {
          _beda.remove(f['id']);
        });

  Future<void> _batalTandai() async {
    final f = _berkas![_i];
    if (await r.server.coba('diff.mark', {'chat': r.chat, 'ids': [f['id']], 'on': false}) == null || !mounted) return;
    setState(() => f['reviewed'] = false);
  }

  bool get _bisaUrung => r.server.bisa.contains('undo.file') && r.server.tersambung && !r.k.bekerja && !r.k.terminal;

  /// Untuk berkas yang sedang dilihat: melihat isinya sekarang, atau membuang perubahan agent di sana.
  void _menu() {
    final t = context.t, path = _berkas![_i]['path']! as String;
    unawaited(bukaPilihan(context, judul: namaTerakhir(path), isi: (tutup) => [
          BarisMenu(ikon: Ikon.berkas, judul: t.bukaBerkasnya, onTap: () {
            tutup();
            unawaited(bukaBerkas(context, r, path));
          }),
          BarisMenu(ikon: Ikon.urungkan, warnaIkon: context.w.gagal, judul: t.urungkanBerkas, sub: r.server.bisa.contains('undo.file') ? (r.k.bekerja ? t.hentikanDulu : (r.k.terminal ? t.tutupTerminal : null)) : t.perluServer(t.urungkanBerkas), onTap: !_bisaUrung ? null : () {
            tutup();
            unawaited(_tanyaUrung(path));
          }),
        ]));
  }

  Future<void> _tanyaUrung(String path) async {
    final d = await r.server.coba('undo.file', {'chat': r.chat, 'path': path});
    if (d is! Isi || !mounted) return;
    final t = context.t, w = context.w, berkas = (d['items']! as List).cast<Isi>();
    await bukaPilihan(context, judul: t.urungkanBerkas, isi: (tutup) => [
          Text(t.urungkanBerkasIsi(namaTerakhir(path)), style: Huruf.isi.w(w.redup)),
          for (final f in berkas) BarisMenu(ikon: switch (f['action']) { 'delete' => Ikon.hapus, 'recreate' => Ikon.tambah, _ => Ikon.urungkan }, warnaIkon: f['action'] == 'delete' ? w.gagal : null, judul: f['path']! as String, sub: [t.aksiUndo(f['action']! as String), if (f['touched'] == true) t.berubahSetelahnya].join(' · '), warnaSub: f['touched'] == true ? w.tanya : null, onTap: null, kanan: const SizedBox()),
          jarakDok,
          TombolTahan(t.tahanUrungkan, onTahan: () async {
            tutup();
            if (await r.server.coba('undo.file', {'chat': r.chat, 'path': path, 'plan': d['plan']}) == null || !mounted) return;
            r.server.saatKabar?.call(t.berkasKembali);
            _beda.clear();
            final n = Navigator.of(context);
            await _ambil();
            if (_berkas!.isEmpty && n.mounted) n.pop();
          }),
        ]);
  }

  /// Semua berkas dengan letaknya, untuk melompat tanpa menggeser satu per satu.
  void _daftar() {
    final t = context.t, semua = _berkas!;
    unawaited(bukaPilihan(context, judul: t.belumDitinjau(semua.length, semua.where((x) => x['reviewed'] != true).length), isi: (tutup) => [
          for (final (i, x) in semua.indexed)
            BarisMenu(
              ikon: x['reviewed'] == true ? Ikon.centang : Ikon.papanKlip,
              warnaIkon: x['reviewed'] == true ? context.w.berhasil : null,
              judul: namaTerakhir(x['path']! as String),
              sub: (x['path']! as String).contains('/') ? (x['path']! as String).substring(0, (x['path']! as String).lastIndexOf('/')) : null,
              kanan: Padding(padding: const EdgeInsets.only(left: 10), child: AngkaBeda(x['plus']! as int, x['minus']! as int)),
              terpilih: i == _i,
              onTap: () {
                tutup();
                _ke(i);
              },
            ),
        ]));
  }

  Future<void> _sudah() async {
    final f = _berkas![_i], t = _i + 1 >= _berkas!.length;
    setState(() => _menandai = true);
    try {
      await r.server.minta('diff.mark', {'chat': r.chat, 'ids': [f['id']], 'on': true});
      f['reviewed'] = true;
    } on GalatServer catch (e) {
      r.server.saatKabar?.call(e.teks);
    } on Terputus {
      r.server.saatKabar?.call(r.server.teks.putusJudul);
    }
    if (!mounted) return;
    setState(() => _menandai = false);
    if (t) return Navigator.pop(context);
    _ke(_i + 1);
  }

  void _ke(int i) {
    if (context.diam) {
      _hal!.jumpToPage(i);
    } else {
      unawaited(_hal!.animateToPage(i, duration: Gerak.biasa, curve: Gerak.geser));
    }
  }

  void _arahkan(String path, BarisBeda b, int i) {
    setState(() => _arah = (path: path, baris: i, nomor: b.baru ?? b.lama));
    WidgetsBinding.instance.addPostFrameCallback((_) => _fokus.requestFocus());
  }

  void _kirimArahan() {
    final a = _arah!, isi = _tulis.text.trim();
    if (isi.isEmpty) return;
    unawaited(r.kirim('${a.path}${a.nomor == null ? '' : ':${a.nomor}'}\n$isi'));
    _tulis.clear();
    Lingkup.baca(context).tulis('petunjuk:arahan', 'sudah');
    setState(() => _arah = null);
    r.server.saatKabar?.call(context.t.arahanTerkirim);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, semua = _berkas;
    if (semua == null || semua.isEmpty) {
      return Kerangka(nempel: false, kepala: Kepala(judul: t.tinjauPerubahan, sub: r.judul, kanan: TombolBantuan(jangkar: 'meninjau-undo-dan-git', server: r.server)), isi: Center(child: Padding(padding: const EdgeInsets.all(24), child: semua == null && _galat == null ? const Memuat() : Text(_galat ?? t.tanpaPerubahan, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup)))), dok: null);
    }
    final f = semua[_i], path = f['path']! as String;
    final folder = path.contains('/') ? path.substring(0, path.lastIndexOf('/')) : '';
    final tes = r.k.entri.reversed.expand((e) => e.isi).where((b) => b.k == 'tests').map((b) => HasilTes(b.j)).firstOrNull;
    final a = _arah;
    return PopScope(
      canPop: a == null,
      onPopInvokedWithResult: (pergi, _) {
        if (!pergi) setState(() => _arah = null);
      },
      child: Kerangka(
        nempel: false,
        kepala: Column(
          children: [
            Kepala(judul: namaTerakhir(path), sub: folder, kanan: Padding(padding: const EdgeInsets.only(right: 8), child: AngkaBeda(f['plus']! as int, f['minus']! as int)), onMenu: _menu),
            SizedBox(
              width: double.infinity,
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: Row(
                  children: [
                    for (var i = 0; i < semua.length; i++)
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: Cip(namaTerakhir(semua[i]['path']! as String), aktif: i == _i, ikon: semua[i]['reviewed'] == true ? Ikon.centang : null, warnaIkon: w.berhasil, onTap: () => _ke(i)),
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 4),
          ],
        ),
        isi: PageView.builder(
          controller: _hal,
          itemCount: semua.length,
          onPageChanged: (i) => setState(() {
            _i = i;
            _arah = null;
          }),
          itemBuilder: (context, i) => FutureBuilder(
            future: _isi(semua[i]),
            builder: (context, x) {
              if (x.hasError) return Center(child: Text(switch (x.error) { final GalatServer e => e.teks, _ => t.putusJudul }, style: Huruf.isi.w(w.redup)));
              if (x.connectionState != ConnectionState.done) return const Center(child: Memuat());
              final b = x.data;
              if (b == null || b.baris.isEmpty) return Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(b == null ? t.berkasBiner : t.tanpaPerubahan, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup))));
              final p = semua[i]['path']! as String;
              return GambarBeda(b, bahasa: p.contains('.') ? p.split('.').last.toLowerCase() : '', dipilih: a?.path == p ? a!.baris : null, onTahan: (n) => _arahkan(p, b.baris[n], n));
            },
          ),
        ),
        dok: a != null
            ? IsiDok(
                'arahan',
                Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    KepalaDok(judul: t.arahanBaris(a.nomor), sub: Text(a.path, maxLines: 1)),
                    jarakDok,
                    KolomTulis(isi: _tulis, fokus: _fokus, petunjuk: t.arahanIsi, onKirim: _kirimArahan),
                  ],
                ),
              )
            : IsiDok(
                'tinjau',
                Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      child: Row(
                        children: [
                          Expanded(
                            child: Align(
                              alignment: Alignment.centerLeft,
                              child: Tekan(
                                onTap: _daftar,
                                petunjuk: t.bukaDaftar,
                                sentuh: const Size(44, 44),
                                child: Row(mainAxisSize: MainAxisSize.min, children: [Flexible(child: Text(t.berkasDari(_i + 1, semua.length), style: Huruf.kecil.copyWith(color: w.tautan, fontWeight: FontWeight.w600))), const SizedBox(width: 5), GambarIkon(Ikon.bawah, ukuran: 13, warna: w.tautan)]),
                              ),
                            ),
                          ),
                          if (f['touched'] == true) Expanded(flex: 2, child: Text(t.berubahLagi, textAlign: TextAlign.right, style: Huruf.kecil.w(w.tanya))) else if (tes != null) Expanded(flex: 2, child: Text(tes.baris, textAlign: TextAlign.right, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(tes.bersih ? w.berhasil : w.gagal))),
                        ],
                      ),
                    ),
                    if (Lingkup.of(context).baca('petunjuk:arahan') == null) Padding(padding: const EdgeInsets.fromLTRB(4, 0, 4, 4), child: Text(t.petunjukArahan, style: Huruf.kecil.w(w.redup))),
                    const SizedBox(height: 6),
                    if (f['reviewed'] == true)
                      TombolBerdua(
                        Tombol(t.batalTandai, onTap: () => unawaited(_batalTandai())),
                        Tombol(_i + 1 >= semua.length ? t.selesai : t.berikutnya, jenis: JenisTombol.utama, onTap: () => _i + 1 >= semua.length ? Navigator.pop(context) : _ke(_i + 1)),
                      )
                    else
                      Tombol(_i + 1 >= semua.length ? t.sudahSelesai : t.sudahBerikut, jenis: JenisTombol.utama, menunggu: _menandai, onTap: () => unawaited(_sudah())),
                    // Setelah semuanya dilihat, langkah berikutnya biasanya menyimpannya.
                    if (_i + 1 >= semua.length && r.baris?.cabang != null && !r.k.terminal) Padding(padding: const EdgeInsets.only(top: 10), child: Tombol(t.simpanGit, ikon: Ikon.cabang, onTap: () => unawaited(buka(context, LayarSimpanGit(ruang: r))))),
                  ],
                ),
              ),
      ),
    );
  }
}

/// Isi perubahan satu berkas. Baris panjang patah ke bawah, dan hanya yang terlihat yang disusun.
class GambarBeda extends StatelessWidget {
  const GambarBeda(this.b, {super.key, required this.bahasa, this.dipilih, this.onTahan});
  final Beda b;
  final String bahasa;
  final int? dipilih;
  final ValueChanged<int>? onTahan;

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    final skala = MediaQuery.textScalerOf(context);
    final nomor = lebarHuruf(Huruf.monoKecil, skala) * '${b.terbesar}'.length + 14;
    return ListView.builder(
      padding: const EdgeInsets.only(top: 6, bottom: Kerangka.balik + 16),
      itemCount: b.baris.length,
      itemBuilder: (context, i) {
        final x = b.baris[i];
        if (x.jenis == JenisBaris.lompat) return Padding(padding: EdgeInsets.fromLTRB(nomor + 26, 8, 16, 8), child: Text(t.barisSama(x.lompat), style: Huruf.kecil.w(w.redup)));
        final (latar, tanda, warna) = switch (x.jenis) { JenisBaris.tambah => (w.tambah, '+', w.berhasil), JenisBaris.kurang => (w.kurang, '-', w.gagal), _ => (null, ' ', w.redup) };
        final isi = x.teks.replaceAll('\t', '  ');
        return GestureDetector(
          behavior: HitTestBehavior.opaque,
          onLongPress: onTahan == null ? null : () => onTahan!(i),
          child: Semantics(
            label: x.jenis == JenisBaris.tambah ? t.aTambah : (x.jenis == JenisBaris.kurang ? t.aKurang : null),
            child: Container(
              color: dipilih == i ? w.aksi.withValues(alpha: .45) : latar,
              padding: const EdgeInsets.fromLTRB(0, 3, 14, 3),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(width: nomor + 6, child: Text('${x.baru ?? x.lama ?? ''}', textAlign: TextAlign.right, style: Huruf.monoKecil.w(w.redup))),
                  SizedBox(width: 24, child: Text(tanda, textAlign: TextAlign.center, style: Huruf.monoKecil.w(warna))),
                  Expanded(child: Text.rich(x.jenis == JenisBaris.sama ? TextSpan(text: isi, style: TextStyle(color: w.redup)) : warnaiKode(isi, bahasa, w), style: Huruf.monoKecil)),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
