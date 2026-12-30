/// Mencoret gambar sebelum dikirim. Coretannya disimpan dalam piksel gambar, bukan ukuran layar, jadi letaknya tetap setelah
/// diperbesar atau layarnya diputar.
library;

import 'dart:async';
import 'dart:io';
import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/salin.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../data/simpanan.dart' show Foto;
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';

/// Urutannya sama dengan [Teks.warnaCoret].
const warnaCoret = [Color(0xFFFF3B4E), Color(0xFFFFC53D), Color(0xFF31C46C), Color(0xFF3D8BFF), Color(0xFFFFFFFF), Color(0xFF17123A)];

/// Tebal garis sebagai bagian dari sisi terpanjang gambar, supaya sama terbacanya di gambar kecil dan besar.
const tebalCoret = [.004, .008, .016];

/// Satu goresan, dalam piksel gambar. Dihaluskan lewat titik tengah, jadi tidak tampak bersudut.
class Goresan {
  Goresan(this.warna, this.tebal, this.awal) : _akhir = awal, _tengah = awal, batas = Rect.fromCircle(center: awal, radius: tebal / 2) {
    _jalur.moveTo(awal.dx, awal.dy);
  }
  final Color warna;
  final double tebal;
  final Offset awal;
  final _jalur = Path();
  Offset _akhir, _tengah;
  Rect batas;

  void ke(Offset x) {
    if (x == _akhir) return;
    _tengah = (_akhir + x) / 2;
    _jalur.quadraticBezierTo(_akhir.dx, _akhir.dy, _tengah.dx, _tengah.dy);
    _akhir = x;
    batas = batas.expandToInclude(Rect.fromCircle(center: x, radius: tebal / 2));
  }

  void lukis(Canvas c) {
    final p = Paint()
      ..color = warna
      ..isAntiAlias = true;
    if (_akhir == awal && _tengah == awal) return c.drawCircle(awal, tebal / 2, p);
    p
      ..style = PaintingStyle.stroke
      ..strokeWidth = tebal
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    c
      ..drawPath(_jalur, p)
      ..drawLine(_tengah, _akhir, p);
  }
}

/// Selesai mengembalikan gambar barunya; keluar dengan cara lain mengembalikan null, dan gambar aslinya tidak berubah.
class LayarCoret extends StatefulWidget {
  const LayarCoret({super.key, required this.foto, this.sub});
  final Foto foto;
  final String? sub;
  @override
  State<LayarCoret> createState() => LayarCoretState();
}

class LayarCoretState extends State<LayarCoret> {
  ui.Image? _gambar;
  bool _hilang = false, _simpan = false, _tanya = false;
  int _warna = 0, _tebal = 1;
  final gores = <Goresan>[], _ulang = <Goresan>[];
  Goresan? _kini;

  /// Digambar ulang tanpa membangun ulang layarnya di setiap gerakan jari.
  final _lukis = ChangeNotifier();

  // --- letak gambar di layar ---
  Size _ruang = Size.zero;
  double besar = 1;
  Offset _geser = Offset.zero;
  static const _paling = 8.0;

  Size get _ukuran => Size(_gambar!.width.toDouble(), _gambar!.height.toDouble());
  double get _skala => min(_ruang.width / _ukuran.width, _ruang.height / _ukuran.height) * besar;
  Offset get _pojok => _ruang.center(Offset.zero) - _ukuran.center(Offset.zero) * _skala + _geser;
  Offset _keGambar(Offset layar) => (layar - _pojok) / _skala;

  /// Tepi gambar tidak pernah lepas dari tepi layar selama gambarnya lebih besar.
  void _rapikan() {
    final x = max(0.0, (_ukuran.width * _skala - _ruang.width) / 2), y = max(0.0, (_ukuran.height * _skala - _ruang.height) / 2);
    _geser = Offset(_geser.dx.clamp(-x, x), _geser.dy.clamp(-y, y));
  }

  @override
  void initState() {
    super.initState();
    unawaited(_buka());
  }

  Future<void> _buka() async {
    try {
      final codec = await ui.instantiateImageCodec(await File(widget.foto.jalur).readAsBytes());
      final g = (await codec.getNextFrame()).image;
      codec.dispose();
      if (!mounted) return g.dispose();
      setState(() => _gambar = g);
    } catch (_) {
      if (mounted) setState(() => _hilang = true);
    }
  }

  @override
  void dispose() {
    _gambar?.dispose();
    _lukis.dispose();
    super.dispose();
  }

  void _segar() {
    // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
    _lukis.notifyListeners();
  }

  // --- jari ---
  /// Satu jari mencoret, dua jari memperbesar dan menggeser. Dibaca langsung, karena pengenal gerak menunggu jarinya bergeser
  /// dulu, sehingga awal goresannya hilang.
  final _jari = <int, Offset>{};
  bool _dua = false;
  double _jarakAwal = 1, _besarAwal = 1;
  Offset _pegang = Offset.zero;

  (Offset, double) get _cubit {
    final [a, b, ...] = _jari.values.toList();
    return ((a + b) / 2, max(1, (a - b).distance));
  }

  void _mulaiCubit() {
    final (tengah, jarak) = _cubit;
    _jarakAwal = jarak;
    _besarAwal = besar;
    _pegang = _keGambar(tengah);
  }

  void _turun(PointerDownEvent e) {
    if (_gambar == null || _tanya || _simpan) return;
    _jari[e.pointer] = e.localPosition;
    if (_jari.length == 1) {
      _kini = Goresan(warnaCoret[_warna], max(_ukuran.width, _ukuran.height) * tebalCoret[_tebal], _keGambar(e.localPosition));
    } else {
      // Jari kedua berarti memperbesar, jadi goresan yang baru dimulai jari pertama dibatalkan.
      _kini = null;
      _dua = true;
      _mulaiCubit();
    }
    _segar();
  }

  void _gerak(PointerMoveEvent e) {
    if (!_jari.containsKey(e.pointer)) return;
    _jari[e.pointer] = e.localPosition;
    if (_dua) {
      if (_jari.length < 2) return;
      final (tengah, jarak) = _cubit;
      final lama = besar;
      besar = (_besarAwal * jarak / _jarakAwal).clamp(1, _paling);
      _geser += tengah - (_pojok + _pegang * _skala);
      _rapikan();
      if (_persen(lama) != _persen(besar)) setState(() {});
    } else {
      _kini?.ke(_keGambar(e.localPosition));
    }
    _segar();
  }

  void _angkat(PointerEvent e) {
    if (_jari.remove(e.pointer) == null) return;
    final g = _kini;
    _kini = null;
    // Gerak kembali Android dari tepi layar membatalkan sentuhannya, dan goresannya ikut batal.
    if (g != null && e is PointerUpEvent && g.batas.overlaps(Offset.zero & _ukuran)) {
      setState(() {
        gores.add(g);
        _ulang.clear();
      });
    }
    if (_jari.isEmpty) {
      _dua = false;
    } else if (_jari.length > 1) {
      _mulaiCubit();
    }
    _segar();
  }

  static int _persen(double x) => (x * 100).round();

  // --- tindakan ---
  void _pindah(List<Goresan> dari, List<Goresan> ke) {
    setState(() => ke.add(dari.removeLast()));
    _segar();
  }

  void _batal() => gores.isEmpty ? Navigator.of(context).pop() : setState(() => _tanya = true);

  Future<void> _selesai() async {
    final app = Lingkup.baca(context), t = context.t, n = Navigator.of(context);
    setState(() => _simpan = true);
    Foto? f;
    try {
      f = await app.hp.gambarDariIsi(await _jadi());
    } on PlatformException {
      // Dikatakan di bawah; goresannya masih ada, jadi bisa dicoba lagi.
    }
    if (!mounted) return;
    if (f == null) {
      app.beriTahu(t.coretGagal);
      return setState(() => _simpan = false);
    }
    n.pop(Foto(sha: f.sha, mime: f.mime, ukuran: f.ukuran, jalur: f.jalur, dicoret: true));
  }

  /// PNG sebesar gambar aslinya. Android lalu menyimpannya seperti gambar lain: JPEG, tanpa lokasi.
  Future<Uint8List> _jadi() async {
    final g = _gambar!, r = ui.PictureRecorder();
    _susun(Canvas(r), g, gores);
    final p = r.endRecording();
    final jadi = await p.toImage(g.width, g.height);
    p.dispose();
    final isi = await jadi.toByteData(format: ui.ImageByteFormat.png);
    jadi.dispose();
    return isi!.buffer.asUint8List();
  }

  static void _susun(Canvas c, ui.Image g, Iterable<Goresan> gores) {
    c
      ..clipRect(Offset.zero & Size(g.width.toDouble(), g.height.toDouble()))
      ..drawImage(g, Offset.zero, Paint()..filterQuality = FilterQuality.medium);
    for (final x in gores) {
      x.lukis(c);
    }
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    Widget atas(Ikon ikon, String label, VoidCallback? onTap) => TombolIkon(ikon, label: label, ukuran: 24, warna: onTap == null ? w.garis : w.teks, onTap: onTap);
    final bisa = !_tanya && !_simpan;
    return PopScope(
      canPop: gores.isEmpty && !_simpan,
      onPopInvokedWithResult: (jadi, _) {
        if (!jadi && !_simpan) setState(() => _tanya = !_tanya);
      },
      child: Kerangka(
        nempel: false,
        kepala: Kepala(
          judul: t.coret,
          sub: widget.sub,
          kanan: Row(mainAxisSize: MainAxisSize.min, children: [
            atas(Ikon.urungkan, t.coretUrungkan, bisa && gores.isNotEmpty ? () => _pindah(gores, _ulang) : null),
            atas(Ikon.majukan, t.coretUlangi, bisa && _ulang.isNotEmpty ? () => _pindah(_ulang, gores) : null),
          ]),
        ),
        isi: Padding(padding: const EdgeInsets.fromLTRB(8, 8, 8, Kerangka.balik + 8), child: _kanvas(context)),
        dok: _tanya
            ? IsiDok(
                'buang',
                redup: true,
                DokBerhenti(judul: t.coretBuang, isi: t.coretBuangIsi, tombol: [
                  TombolBerdua(
                    Tombol(t.buang, jenis: JenisTombol.bahaya, onTap: () => Navigator.of(context).pop()),
                    Tombol(t.coretLanjut, jenis: JenisTombol.utama, tinggi: 48, onTap: () => setState(() => _tanya = false)),
                  ),
                ]),
              )
            : IsiDok('coret', _alat(context)),
      ),
    );
  }

  Widget _kanvas(BuildContext context) {
    final w = context.w, t = context.t, g = _gambar;
    if (g == null) return Center(child: Text(_hilang ? t.gambarHilang : t.memuat, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup)));
    return LayoutBuilder(builder: (context, c) {
      _ruang = c.biggest;
      _rapikan();
      return Stack(
        fit: StackFit.expand,
        children: [
          Semantics(
            image: true,
            label: t.gambarSatu,
            child: Listener(
              behavior: HitTestBehavior.opaque,
              onPointerDown: _turun,
              onPointerMove: _gerak,
              onPointerUp: _angkat,
              onPointerCancel: _angkat,
              child: RepaintBoundary(child: ClipRect(child: CustomPaint(key: const ValueKey('kanvas'), painter: _PelukisCoret(this)))),
            ),
          ),
          if (_persen(besar) > 100)
            Positioned(
              left: 0,
              right: 0,
              bottom: 4,
              child: Center(
                child: Tekan(
                  label: t.coretUtuh(_persen(besar)),
                  sentuh: const Size(48, 48),
                  onTap: () {
                    setState(() {
                      besar = 1;
                      _geser = Offset.zero;
                    });
                    _segar();
                  },
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                    decoration: BoxDecoration(color: w.latar.withValues(alpha: .85), borderRadius: BorderRadius.circular(16)),
                    child: Text('${_persen(besar)}%', style: Huruf.kecil.copyWith(color: w.teks, fontWeight: FontWeight.w600)),
                  ),
                ),
              ),
            ),
        ],
      );
    });
  }

  Widget _alat(BuildContext context) {
    final w = context.w, t = context.t;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Flexible(
          child: SingleChildScrollView(
            child: Column(children: [
              Row(children: [
                for (final (i, x) in warnaCoret.indexed)
                  Expanded(
                    child: Tekan(
                      label: t.warnaCoret(i),
                      terpilih: i == _warna,
                      onTap: _simpan ? null : () => setState(() => _warna = i),
                      child: Center(
                        child: Container(
                          width: 48,
                          height: 48,
                          padding: const EdgeInsets.all(6),
                          decoration: ShapeDecoration(shape: CircleBorder(side: BorderSide(color: i == _warna ? w.teks : const Color(0x00000000), width: 2))),
                          child: DecoratedBox(decoration: ShapeDecoration(color: x, shape: CircleBorder(side: BorderSide(color: w.redup)))),
                        ),
                      ),
                    ),
                  ),
              ]),
              const SizedBox(height: 8),
              Row(children: [
                for (final (i, z) in const [4.0, 8.0, 14.0].indexed) ...[
                  if (i > 0) const SizedBox(width: 8),
                  Expanded(
                    child: Tekan(
                      label: t.tebalCoret(i),
                      terpilih: i == _tebal,
                      onTap: _simpan ? null : () => setState(() => _tebal = i),
                      child: Container(
                        constraints: const BoxConstraints(minHeight: 48),
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                        decoration: BoxDecoration(color: i == _tebal ? w.tombol : null, borderRadius: BorderRadius.circular(16)),
                        child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                          SizedBox.square(dimension: z, child: DecoratedBox(decoration: ShapeDecoration(shape: const CircleBorder(), color: i == _tebal ? w.teks : w.redup))),
                          const SizedBox(width: 9),
                          Flexible(child: Text(t.tebalCoret(i), maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.copyWith(color: i == _tebal ? w.teks : w.redup, fontWeight: FontWeight.w600))),
                        ]),
                      ),
                    ),
                  ),
                ],
              ]),
            ]),
          ),
        ),
        jarakDok,
        TombolBerdua(
          Tombol(t.batal, onTap: _simpan ? null : _batal),
          Tombol(t.selesai, jenis: JenisTombol.utama, tinggi: 48, ikon: Ikon.centang, menunggu: _simpan, onTap: gores.isEmpty ? null : () => unawaited(_selesai())),
        ),
      ],
    );
  }
}

class _PelukisCoret extends CustomPainter {
  _PelukisCoret(this.s) : super(repaint: s._lukis);
  final LayarCoretState s;

  @override
  void paint(Canvas canvas, Size size) {
    canvas
      ..translate(s._pojok.dx, s._pojok.dy)
      ..scale(s._skala);
    LayarCoretState._susun(canvas, s._gambar!, [...s.gores, ?s._kini]);
  }

  @override
  bool shouldRepaint(_PelukisCoret lama) => true;
}
