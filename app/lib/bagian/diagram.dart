/// Menata dan melukis diagram dari `keadaan/diagram.dart`.
library;

import 'dart:async';
import 'dart:math';

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/diagram.dart';
import '../keadaan/uraian.dart';
import '../layar/rute.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'kerangka.dart';
import 'salin.dart';
import 'tekan.dart';

/// Hasil penataan: ukuran seluruhnya dan cara melukisnya.
class TataDiagram {
  const TataDiagram(this.ukuran, this.lukis);
  final Size ukuran;
  final void Function(Canvas c) lukis;
}

TextPainter _tp(String s, TextStyle g, {double lebar = 170, int? baris}) => TextPainter(text: TextSpan(text: s, style: g), textDirection: TextDirection.ltr, textAlign: TextAlign.center, maxLines: baris, ellipsis: baris == null ? null : '…')..layout(maxWidth: lebar);

TataDiagram tataDiagram(Diagram d, Warna w) => switch (d) { Alur() => _Penata(d, w).tata(), Urutan() => _tataUrutan(d, w) };

/// Satu tempat di lapisan: simpul, atau titik lewat untuk panah yang melompati beberapa lapisan.
class _Tempat {
  _Tempat(this.id, this.lapis, this.lebar, this.tinggi, [this.simpul, this.tp]);
  final String id;
  final int lapis;

  /// Menurut arah lapisannya: [lebar] menyamping, [tinggi] searah alirannya.
  final double lebar, tinggi;
  final SimpulDiagram? simpul;
  final TextPainter? tp;
  double x = 0, y = 0;
  final atas = <_Tempat>[], bawah = <_Tempat>[];
}

class _Penata {
  _Penata(this.d, this.w);
  final Alur d;
  final Warna w;
  static const _selaSamping = 26.0, _tepi = 14.0;

  TataDiagram tata() {
    final id = d.simpul.keys.toList();
    final keluar = <String, List<String>>{for (final x in id) x: []};
    for (final s in d.sisi) {
      if (s.dari != s.ke) keluar[s.dari]!.add(s.ke);
    }
    // Panah yang kembali ke atas dibalik dulu, supaya lapisannya bisa diurutkan.
    final balik = <(String, String)>{}, status = <String, int>{};
    void telusur(String x) {
      status[x] = 1;
      for (final y in keluar[x]!) {
        if (status[y] == 1) {
          balik.add((x, y));
        } else if (status[y] == null) {
          telusur(y);
        }
      }
      status[x] = 2;
    }

    for (final x in id) {
      if (status[x] == null) telusur(x);
    }
    final lapis = {for (final x in id) x: 0};
    final turun = {for (final s in d.sisi) if (s.dari != s.ke) balik.contains((s.dari, s.ke)) ? (s.ke, s.dari) : (s.dari, s.ke)};
    for (var ulang = 0; ulang < id.length; ulang++) {
      var ubah = false;
      for (final (a, b) in turun) {
        if (lapis[b]! < lapis[a]! + 1) {
          lapis[b] = lapis[a]! + 1;
          ubah = true;
        }
      }
      if (!ubah) break;
    }

    final gaya = Huruf.kecil.w(w.teks), tempat = <String, _Tempat>{};
    for (final x in id) {
      final s = d.simpul[x]!;
      final tp = s.bentuk == BentukSimpul.titikAwal ? null : _tp(s.teks, gaya);
      final (l, t) = switch (s.bentuk) {
        BentukSimpul.titikAwal => (18.0, 18.0),
        BentukSimpul.wajik => (tp!.width * 1.45 + 34, tp.height * 1.6 + 26),
        BentukSimpul.lingkaran => (max(tp!.width, tp.height) + 28, max(tp.width, tp.height) + 28),
        BentukSimpul.segiEnam || BentukSimpul.stadion => (tp!.width + 40, tp.height + 20),
        BentukSimpul.silinder => (tp!.width + 28, tp.height + 32),
        _ => (max(tp!.width + 28, 44.0), tp.height + 20),
      };
      tempat[x] = d.mendatar ? _Tempat(x, lapis[x]!, t, l, s, tp) : _Tempat(x, lapis[x]!, l, t, s, tp);
    }
    final baris = List.generate(lapis.values.reduce(max) + 1, (_) => <_Tempat>[]);
    for (final x in id) {
      baris[lapis[x]!].add(tempat[x]!);
    }

    // Jalur setiap panah, dari lapisan atas ke bawah.
    final jalur = <List<_Tempat>?>[];
    for (final (n, s) in d.sisi.indexed) {
      if (s.dari == s.ke) {
        jalur.add(null);
        continue;
      }
      final dibalik = balik.contains((s.dari, s.ke));
      final a = tempat[dibalik ? s.ke : s.dari]!, b = tempat[dibalik ? s.dari : s.ke]!;
      final l = [a];
      for (var k = a.lapis + 1; k < b.lapis; k++) {
        final t = _Tempat('lewat:$n:$k', k, 10, 0);
        baris[k].add(t);
        l.add(t);
      }
      l.add(b);
      for (var k = 0; k + 1 < l.length; k++) {
        l[k].bawah.add(l[k + 1]);
        l[k + 1].atas.add(l[k]);
      }
      jalur.add(l);
    }
    final rantai = {for (final x in tempat.values) x: [for (final k in d.kelompok) if (k.anggota.contains(x.id)) k]};
    _urutkan(baris, rantai);
    _letakkan(baris);
    final berbingkai = _pisahkan(baris);

    // Jarak antarlapisan cukup untuk tulisan di panahnya.
    final label = <int, TextPainter>{};
    var tertinggi = 0.0;
    for (final (n, s) in d.sisi.indexed) {
      if (s.teks.isEmpty) continue;
      final t = label[n] = _tp(s.teks, Huruf.kecil.copyWith(color: w.redup, fontSize: 12), lebar: 130);
      tertinggi = max(tertinggi, d.mendatar ? t.width : t.height);
    }
    final sela = 38 + (tertinggi == 0 ? 0 : tertinggi + 6) + (d.kelompok.isEmpty ? 0 : 14);
    var y = _tepi + (d.kelompok.isEmpty ? 0 : 24);
    for (final b in baris) {
      final t = b.map((x) => x.tinggi).reduce(max);
      for (final x in b) {
        x.y = y + t / 2;
      }
      y += t + sela;
    }
    final panjang = y - sela + _tepi + (d.kelompok.isEmpty ? 0 : 12);
    final semua = [for (final b in baris) ...b];
    // Tulisan dan putaran di tepi bisa lebih lebar daripada simpulnya.
    var kiri = semua.map((x) => x.x - x.lebar / 2).reduce(min), kanan = semua.map((x) => x.x + x.lebar / 2 + (d.sisi.any((s) => s.dari == s.ke && s.dari == x.id) ? 34 : 0)).reduce(max);
    for (final MapEntry(key: n, value: t) in label.entries) {
      final l = jalur[n];
      if (l == null) continue;
      final (a, b) = _tengah(l);
      final m = (a.x + b.x) / 2, s = (d.mendatar ? t.height : t.width) / 2 + 6;
      kiri = min(kiri, m - s);
      kanan = max(kanan, m + s);
    }
    final pinggir = _tepi + (d.kelompok.isEmpty ? 0 : 12);
    for (final x in semua) {
      x.x += pinggir - kiri;
    }
    final lebar = kanan - kiri + 2 * pinggir;
    if (d.terbalik) {
      for (final x in semua) {
        x.y = panjang - x.y;
      }
    }

    Offset o(double x, double y) => d.mendatar ? Offset(y, x) : Offset(x, y);
    Rect kotak(_Tempat t) => Rect.fromCenter(center: o(t.x, t.y), width: d.mendatar ? t.tinggi : t.lebar, height: d.mendatar ? t.lebar : t.tinggi);
    return TataDiagram(d.mendatar ? Size(panjang, lebar) : Size(lebar, panjang), (c) {
      for (final k in berbingkai) {
        final l = [for (final x in k.anggota) kotak(tempat[x]!)];
        if (l.isEmpty) continue;
        final r = l.reduce((a, b) => a.expandToInclude(b)).inflate(10), judul = _tp(k.judul, Huruf.kecil.copyWith(color: w.redup, fontSize: 12), lebar: max(60, r.width), baris: 1);
        final bingkai = RRect.fromRectAndRadius(Rect.fromLTRB(r.left, r.top - judul.height, r.right, r.bottom), const Radius.circular(14));
        c
          ..drawRRect(bingkai, Paint()..color = w.garis.withValues(alpha: .22))
          ..drawRRect(bingkai, _kuas(w.garis));
        judul.paint(c, Offset(r.left + 8, r.top - judul.height + 2));
      }
      for (final (n, s) in d.sisi.indexed) {
        final l = jalur[n];
        l == null ? _putaran(c, kotak(tempat[s.dari]!)) : _panah(c, s, l, balik.contains((s.dari, s.ke)), o);
      }
      for (final x in id) {
        _simpul(c, tempat[x]!, kotak(tempat[x]!));
      }
      for (final MapEntry(key: n, value: t) in label.entries) {
        final l = jalur[n];
        final Offset p;
        if (l == null) {
          final r = kotak(tempat[d.sisi[n].dari]!);
          p = Offset(r.right + 20, r.top - t.height / 2);
        } else {
          final (a, b) = _tengah(l);
          p = o((a.x + b.x) / 2, (_ujung(a, b) + _ujung(b, a)) / 2);
        }
        final r = Rect.fromCenter(center: p, width: t.width + 8, height: t.height + 2);
        c.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(6)), Paint()..color = w.kartu);
        t.paint(c, r.topLeft + const Offset(4, 1));
      }
    });
  }

  static (_Tempat, _Tempat) _tengah(List<_Tempat> l) {
    final k = (l.length - 1) ~/ 2;
    return (l[k], l[k + 1]);
  }

  /// Tepi [a] yang menghadap [b].
  static double _ujung(_Tempat a, _Tempat b) => a.y + (b.y > a.y ? a.tinggi : -a.tinggi) / 2;

  /// Beberapa kali diurutkan menurut rata-rata letak tetangganya, supaya panahnya jarang bersilangan.
  static void _urutkan(List<List<_Tempat>> baris, Map<_Tempat, List<KelompokDiagram>> rantai) {
    for (var k = 0; k < 6; k++) {
      for (final b in k.isEven ? baris : baris.reversed) {
        final kedudukan = <_Tempat, double>{};
        for (final (i, x) in b.indexed) {
          final t = k.isEven ? x.atas : x.bawah;
          kedudukan[x] = t.isEmpty ? i.toDouble() : t.map((y) => baris[y.lapis].indexOf(y)).reduce((p, q) => p + q) / t.length;
        }
        final urut = {for (final (i, x) in b.indexed) x: i};
        b.sort((p, q) => kedudukan[p] == kedudukan[q] ? urut[p]! - urut[q]! : kedudukan[p]!.compareTo(kedudukan[q]!));
        final jadi = _kumpulkan(b, rantai, 0);
        b.setAll(0, jadi);
      }
    }
  }

  /// Anggota satu kelompok berjajar, di tempat anggotanya yang paling depan.
  static List<_Tempat> _kumpulkan(List<_Tempat> b, Map<_Tempat, List<KelompokDiagram>> rantai, int dalam) {
    final out = <Object, List<_Tempat>>{};
    for (final x in b) {
      final r = rantai[x] ?? const [];
      (out[r.length > dalam ? r[dalam] : x] ??= []).add(x);
    }
    return [for (final MapEntry(:key, :value) in out.entries) ...key is KelompokDiagram && value.length > 1 ? _kumpulkan(value, rantai, dalam + 1) : value];
  }

  /// Yang bukan anggota digeser keluar dari bingkai kelompoknya. Bingkai yang tetap memuat simpul lain tidak digambar,
  /// supaya tidak ada yang tampak menjadi anggota padahal bukan.
  List<KelompokDiagram> _pisahkan(List<List<_Tempat>> baris) {
    const batas = 24.0;
    (double, double, int, int)? kotak(KelompokDiagram k) {
      final l = [for (final b in baris) for (final x in b) if (k.anggota.contains(x.id)) x];
      if (l.isEmpty) return null;
      return (l.map((x) => x.x - x.lebar / 2).reduce(min), l.map((x) => x.x + x.lebar / 2).reduce(max), l.map((x) => x.lapis).reduce(min), l.map((x) => x.lapis).reduce(max));
    }

    Iterable<_Tempat> tersangkut(KelompokDiagram k, double jarak) sync* {
      final r = kotak(k);
      if (r == null) return;
      for (var n = r.$3; n <= r.$4; n++) {
        for (final x in baris[n]) {
          if (x.simpul != null && !k.anggota.contains(x.id) && x.x + x.lebar / 2 > r.$1 - jarak && x.x - x.lebar / 2 < r.$2 + jarak) yield x;
        }
      }
    }

    for (var ulang = 0; ulang < 12; ulang++) {
      var ubah = false;
      for (final k in d.kelompok) {
        for (final x in tersangkut(k, batas - 1).toList()) {
          final r = kotak(k)!, b = baris[x.lapis], i = b.indexOf(x);
          final anggota = [for (final (n, y) in b.indexed) if (k.anggota.contains(y.id)) n];
          final kanan = anggota.isEmpty ? x.x >= (r.$1 + r.$2) / 2 : i > anggota.last;
          final geser = kanan ? r.$2 + batas - (x.x - x.lebar / 2) : r.$1 - batas - (x.x + x.lebar / 2);
          if (kanan ? geser <= 0 : geser >= 0) continue;
          for (final y in kanan ? b.skip(i) : b.take(i + 1)) {
            y.x += geser;
          }
          ubah = true;
        }
      }
      if (!ubah) break;
    }
    return [for (final k in d.kelompok) if (tersangkut(k, 10).isEmpty) k];
  }

  static void _letakkan(List<List<_Tempat>> baris) {
    double jarak(_Tempat a, _Tempat b) => (a.lebar + b.lebar) / 2 + _selaSamping;
    for (final b in baris) {
      var x = 0.0;
      for (final (i, t) in b.indexed) {
        x = i == 0 ? 0 : x + jarak(b[i - 1], t);
        t.x = x;
      }
      for (final t in b) {
        t.x -= x / 2;
      }
    }
    for (var k = 0; k < 24; k++) {
      for (final b in k.isEven ? baris : baris.reversed) {
        final ingin = [
          for (final t in b)
            () {
              final l = k > 18 ? [...t.atas, ...t.bawah] : (k.isEven ? t.atas : t.bawah);
              return l.isEmpty ? t.x : l.map((y) => y.x).reduce((p, q) => p + q) / l.length;
            }(),
        ];
        // Didorong dari kiri dan dari kanan, lalu diambil tengahnya: tidak ada yang bertumpuk, dan tidak condong ke satu sisi.
        final kiri = List.of(ingin), kanan = List.of(ingin);
        for (var i = 1; i < b.length; i++) {
          kiri[i] = max(kiri[i], kiri[i - 1] + jarak(b[i - 1], b[i]));
        }
        for (var i = b.length - 2; i >= 0; i--) {
          kanan[i] = min(kanan[i], kanan[i + 1] - jarak(b[i], b[i + 1]));
        }
        for (var i = 0; i < b.length; i++) {
          b[i].x = (kiri[i] + kanan[i]) / 2;
        }
      }
    }
  }

  static Paint _kuas(Color c, [double tebal = 1.4]) => Paint()
    ..color = c
    ..style = PaintingStyle.stroke
    ..strokeWidth = tebal;

  void _simpul(Canvas c, _Tempat t, Rect r) {
    final isi = Paint()..color = w.tombol, tepi = _kuas(w.aksi.withValues(alpha: .8));
    void bentuk(Path p) => c
      ..drawPath(p, isi)
      ..drawPath(p, tepi);
    switch (t.simpul!.bentuk) {
      case BentukSimpul.titikAwal:
        c.drawCircle(r.center, 8, Paint()..color = w.teks);
        if (t.simpul!.id == '[akhir]') c.drawCircle(r.center, 8, _kuas(w.kartu, 5)..strokeWidth = 3);
        if (t.simpul!.id == '[akhir]') c.drawCircle(r.center, 9, _kuas(w.teks));
      case BentukSimpul.wajik:
        bentuk(Path()..moveTo(r.center.dx, r.top)..lineTo(r.right, r.center.dy)..lineTo(r.center.dx, r.bottom)..lineTo(r.left, r.center.dy)..close());
      case BentukSimpul.segiEnam:
        bentuk(Path()..moveTo(r.left + 14, r.top)..lineTo(r.right - 14, r.top)..lineTo(r.right, r.center.dy)..lineTo(r.right - 14, r.bottom)..lineTo(r.left + 14, r.bottom)..lineTo(r.left, r.center.dy)..close());
      case BentukSimpul.lingkaran:
        bentuk(Path()..addOval(r));
      case BentukSimpul.silinder:
        const e = 7.0;
        bentuk(Path()
          ..moveTo(r.left, r.top + e)
          ..arcToPoint(Offset(r.right, r.top + e), radius: Radius.elliptical(r.width / 2, e))
          ..lineTo(r.right, r.bottom - e)
          ..arcToPoint(Offset(r.left, r.bottom - e), radius: Radius.elliptical(r.width / 2, e))
          ..close());
        c.drawPath(Path()..moveTo(r.left, r.top + e)..arcToPoint(Offset(r.right, r.top + e), radius: Radius.elliptical(r.width / 2, e), clockwise: false), tepi);
      case final b:
        bentuk(Path()..addRRect(RRect.fromRectAndRadius(r, Radius.circular(switch (b) { BentukSimpul.stadion => r.height / 2, BentukSimpul.bulat => 14, _ => 6 }))));
    }
    final tp = t.tp;
    if (tp != null) tp.paint(c, r.center - Offset(tp.width / 2, tp.height / 2) + Offset(0, t.simpul!.bentuk == BentukSimpul.silinder ? 4 : 0));
  }

  void _panah(Canvas c, SisiDiagram s, List<_Tempat> l, bool dibalik, Offset Function(double, double) o) {
    final p = Path();
    Offset? awal, akhir, sebelum, sesudah;
    for (var k = 0; k + 1 < l.length; k++) {
      final a = l[k], b = l[k + 1];
      final ya = _ujung(a, b), yb = _ujung(b, a), m = (ya + yb) / 2;
      final pa = o(a.x, ya), pb = o(b.x, yb), ka = o(a.x, m), kb = o(b.x, m);
      if (k == 0) p.moveTo(pa.dx, pa.dy);
      p.cubicTo(ka.dx, ka.dy, kb.dx, kb.dy, pb.dx, pb.dy);
      awal ??= pa;
      sebelum ??= ka;
      akhir = pb;
      sesudah = kb;
    }
    final warna = w.redup, kuas = _kuas(warna, s.rupa == RupaGaris.tebal ? 3 : 1.5);
    s.rupa == RupaGaris.putus ? _putus(c, p, kuas) : c.drawPath(p, kuas);
    if (dibalik ? s.panahBalik : s.panah) _kepala(c, akhir!, sesudah!, warna);
    if (dibalik ? s.panah : s.panahBalik) _kepala(c, awal!, sebelum!, warna);
  }

  void _putaran(Canvas c, Rect r) {
    final a = Offset(r.right, r.center.dy - 8), b = Offset(r.right, r.center.dy + 8);
    c.drawPath(Path()..moveTo(a.dx, a.dy)..cubicTo(a.dx + 34, a.dy - 14, b.dx + 34, b.dy + 14, b.dx, b.dy), _kuas(w.redup, 1.5));
    _kepala(c, b, b + const Offset(12, 5), w.redup);
  }
}

void _putus(Canvas c, Path p, Paint kuas) {
  for (final m in p.computeMetrics()) {
    for (var x = 0.0; x < m.length; x += 9) {
      c.drawPath(m.extractPath(x, min(x + 5, m.length)), kuas);
    }
  }
}

void _kepala(Canvas c, Offset ujung, Offset dari, Color warna) {
  final a = ujung - dari, d = a.distance == 0 ? const Offset(0, 1) : a / a.distance, n = Offset(-d.dy, d.dx);
  final x = ujung - d * 9;
  c.drawPath(Path()..moveTo(ujung.dx, ujung.dy)..lineTo((x + n * 4.5).dx, (x + n * 4.5).dy)..lineTo((x - n * 4.5).dx, (x - n * 4.5).dy)..close(), Paint()..color = warna);
}

TataDiagram _tataUrutan(Urutan d, Warna w) {
  final id = d.peserta.keys.toList(), gaya = Huruf.kecil.copyWith(color: w.teks, fontWeight: FontWeight.w600), kecil = Huruf.kecil.copyWith(color: w.teks, fontSize: 12.5), redup = kecil.copyWith(color: w.redup);
  final nama = [for (final x in id) _tp(d.peserta[x]!, gaya, lebar: 130)], ke = {for (final (i, x) in id.indexed) x: i};
  final tinggiNama = nama.map((t) => t.height).reduce(max) + 18;
  // Jarak dua garis bersebelahan cukup untuk pesan terpanjang di antaranya.
  final jarak = [for (var i = 0; i + 1 < id.length; i++) (nama[i].width + nama[i + 1].width) / 2 + 40];
  final teks = <int, TextPainter>{};
  var kiri = nama.first.width / 2 + 14, kanan = nama.last.width / 2 + 14;
  for (final (n, l) in d.langkah.indexed) {
    switch (l) {
      case PesanUrutan():
        final t = teks[n] = _tp(l.teks, kecil, lebar: 190), a = ke[l.dari]!, b = ke[l.ke]!;
        if (a == b) {
          a + 1 < id.length ? jarak[a] = max(jarak[a], t.width + 58) : kanan = max(kanan, t.width + 58);
        } else {
          final p = min(a, b), q = max(a, b), kini = jarak.sublist(p, q).reduce((x, y) => x + y), perlu = t.width + 30;
          if (perlu > kini) {
            for (var i = p; i < q; i++) {
              jarak[i] += (perlu - kini) / (q - p);
            }
          }
        }
      case CatatanUrutan():
        final t = teks[n] = _tp(l.teks, kecil, lebar: 160), a = ke[l.dari]!, b = ke[l.ke]!;
        if (l.sisi < 0) a > 0 ? jarak[a - 1] = max(jarak[a - 1], t.width + 36) : kiri = max(kiri, t.width + 36);
        if (l.sisi > 0) a + 1 < id.length ? jarak[a] = max(jarak[a], t.width + 36) : kanan = max(kanan, t.width + 36);
        if (l.sisi == 0 && min(a, b) == 0) kiri = max(kiri, t.width / 2 + 24);
        if (l.sisi == 0 && max(a, b) == id.length - 1) kanan = max(kanan, t.width / 2 + 24);
      case PembatasUrutan():
        if (l.teks.isNotEmpty) teks[n] = _tp(l.teks, redup, lebar: 260, baris: 1);
    }
  }
  final x = [kiri];
  for (final j in jarak) {
    x.add(x.last + j);
  }
  final lebar = x.last + kanan;
  final y = <double>[];
  var t = tinggiNama + 26;
  for (final (n, l) in d.langkah.indexed) {
    y.add(t);
    t += switch (l) { PesanUrutan() => teks[n]!.height + (l.dari == l.ke ? 34 : 20), CatatanUrutan() => teks[n]!.height + 26, PembatasUrutan() => teks[n] == null ? 12 : 28 };
  }
  final tinggi = t + 14;
  Paint kuas(Color c, [double tebal = 1.4]) => _Penata._kuas(c, tebal);
  return TataDiagram(Size(lebar, tinggi), (c) {
    for (var i = 0; i < id.length; i++) {
      _putus(c, Path()..moveTo(x[i], tinggiNama + 8)..lineTo(x[i], tinggi - 4), kuas(w.garis, 1.5));
      final r = RRect.fromRectAndRadius(Rect.fromCenter(center: Offset(x[i], 8 + tinggiNama / 2), width: nama[i].width + 24, height: tinggiNama), const Radius.circular(10));
      c
        ..drawRRect(r, Paint()..color = w.tombol)
        ..drawRRect(r, kuas(w.aksi.withValues(alpha: .8)));
      nama[i].paint(c, r.center - Offset(nama[i].width / 2, nama[i].height / 2));
    }
    for (final (n, l) in d.langkah.indexed) {
      final p = teks[n];
      switch (l) {
        case PesanUrutan():
          final a = x[ke[l.dari]!], b = x[ke[l.ke]!], g = y[n] + p!.height + 4;
          final garis = Path();
          final Offset ujung, dari;
          if (a == b) {
            p.paint(c, Offset(a + 40, y[n]));
            garis
              ..moveTo(a, g - 8)
              ..cubicTo(a + 44, g - 10, a + 44, g + 12, a, g + 10);
            (ujung, dari) = (Offset(a, g + 10), Offset(a + 14, g + 11));
          } else {
            p.paint(c, Offset((a + b) / 2 - p.width / 2, y[n]));
            garis
              ..moveTo(a, g)
              ..lineTo(b, g);
            (ujung, dari) = (Offset(b, g), Offset(a, g));
          }
          final warna = l.gagal ? w.gagal : w.redup;
          l.putus ? _putus(c, garis, kuas(warna, 1.5)) : c.drawPath(garis, kuas(warna, 1.5));
          if (l.gagal) {
            final q = kuas(warna, 2);
            final o = ujung - Offset((ujung.dx - dari.dx).sign * 6, 0);
            c
              ..drawLine(o + const Offset(-5, -5), o + const Offset(5, 5), q)
              ..drawLine(o + const Offset(5, -5), o + const Offset(-5, 5), q);
          } else if (l.panah) {
            _kepala(c, ujung, dari, warna);
          }
        case CatatanUrutan():
          final a = x[ke[l.dari]!], b = x[ke[l.ke]!], m = l.sisi == 0 ? (a + b) / 2 : a + l.sisi * (p!.width / 2 + 24);
          final r = RRect.fromRectAndRadius(Rect.fromCenter(center: Offset(m, y[n] + p!.height / 2 + 4), width: max(p.width + 20, l.sisi == 0 ? (b - a).abs() + 24 : 0), height: p.height + 14), const Radius.circular(8));
          c
            ..drawRRect(r, Paint()..color = Color.alphaBlend(w.tanya.withValues(alpha: .16), w.kartu))
            ..drawRRect(r, kuas(w.tanya.withValues(alpha: .5), 1));
          p.paint(c, r.center - Offset(p.width / 2, p.height / 2));
        case PembatasUrutan():
          final g = y[n] + (p == null ? 0 : p.height / 2);
          c.drawLine(Offset(6, g), Offset(lebar - 6, g), kuas(w.garis, 1));
          if (p != null) {
            final r = Rect.fromLTWH(10, y[n] - 1, p.width + 16, p.height + 2);
            c.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(6)), Paint()..color = w.tombol);
            p.paint(c, r.topLeft + const Offset(8, 1));
          }
      }
    }
  });
}

class _Pelukis extends CustomPainter {
  const _Pelukis(this.t, this.f);
  final TataDiagram t;
  final double f;
  @override
  void paint(Canvas c, Size _) {
    c.scale(f);
    t.lukis(c);
  }

  @override
  bool shouldRepaint(_Pelukis l) => !identical(l.t, t) || l.f != f;
}

/// Kartu di dalam jawaban. Diketuk untuk membukanya penuh, dan kodenya selalu bisa dilihat dan disalin.
class KartuDiagram extends StatefulWidget {
  const KartuDiagram(this.b, {super.key});
  final BlokDiagram b;
  @override
  State<KartuDiagram> createState() => _KartuDiagramState();
}

class _KartuDiagramState extends State<KartuDiagram> {
  bool _kode = false;
  (Warna, Diagram, TataDiagram)? _jadi;

  TataDiagram _tata(Warna w) {
    final j = _jadi;
    if (j != null && identical(j.$1, w) && identical(j.$2, widget.b.diagram)) return j.$3;
    final t = tataDiagram(widget.b.diagram, w);
    _jadi = (w, widget.b.diagram, t);
    return t;
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    return Container(
      decoration: BoxDecoration(color: w.kartu, borderRadius: Sudut.diRel),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(left: 16, right: 4),
            child: Row(children: [
              Expanded(child: Text(t.diagram, style: Huruf.monoKecil.w(w.redup))),
              TombolIkon(Ikon.terminal, label: _kode ? t.lihatDiagram : t.lihatKode, warna: _kode ? w.tautan : null, onTap: () => setState(() => _kode = !_kode)),
              TombolSalin(() => widget.b.teks, label: t.salinKode),
            ]),
          ),
          if (_kode)
            SingleChildScrollView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.fromLTRB(16, 0, 16, 14), child: Text(widget.b.teks, softWrap: false, style: Huruf.monoKecil.w(w.teks)))
          else
            LayoutBuilder(builder: (context, c) {
              final d = _tata(w);
              // Diperkecil sampai tulisannya masih terbaca; selebihnya digeser.
              final f = min(1.0, max(.62, c.maxWidth / d.ukuran.width)), tinggi = min(d.ukuran.height * f, 460.0);
              final terpotong = d.ukuran.height * f > tinggi + 1 || d.ukuran.width * f > c.maxWidth + 1;
              return Tekan(
                skala: 1,
                label: t.diagram,
                petunjuk: t.bukaPenuh,
                onTap: () => unawaited(buka(context, LayarDiagram(widget.b))),
                child: Column(children: [SizedBox(
                  height: tinggi + 6,
                  child: SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: ConstrainedBox(
                      constraints: BoxConstraints(minWidth: c.maxWidth),
                      child: ClipRect(child: Align(alignment: Alignment.topCenter, child: CustomPaint(size: d.ukuran * f, painter: _Pelukis(d, f)))),
                    ),
                  ),
                ),
                if (terpotong) Padding(padding: const EdgeInsets.fromLTRB(16, 8, 16, 14), child: Text(t.ketukPenuh, style: Huruf.kecil.w(w.tautan))),
                ]),
              );
            }),
        ],
      ),
    );
  }
}

/// Diagram penuh, bisa digeser dan diperbesar.
class LayarDiagram extends StatefulWidget {
  const LayarDiagram(this.b, {super.key});
  final BlokDiagram b;
  @override
  State<LayarDiagram> createState() => _LayarDiagramState();
}

class _LayarDiagramState extends State<LayarDiagram> {
  final _letak = TransformationController();
  bool _pas = false;

  @override
  void dispose() {
    _letak.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, d = tataDiagram(widget.b.diagram, w);
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.diagram, kanan: TombolSalin(() => widget.b.teks, label: t.salinKode)),
      isi: LayoutBuilder(builder: (context, c) {
        if (!_pas) {
          // Dibuka pas selebar layar, di tengah.
          _pas = true;
          final f = min(1.6, min(c.maxWidth / d.ukuran.width, max(.4, c.maxHeight / d.ukuran.height)));
          _letak.value = Matrix4.identity()
            ..translateByDouble(max(0, (c.maxWidth - d.ukuran.width * f) / 2), max(0, (c.maxHeight - d.ukuran.height * f) / 3), 0, 1)
            ..scaleByDouble(f, f, f, 1);
        }
        return InteractiveViewer(
          transformationController: _letak,
          constrained: false,
          minScale: .2,
          maxScale: 5,
          boundaryMargin: const EdgeInsets.all(400),
          child: Semantics(label: widget.b.teks, image: true, child: CustomPaint(size: d.ukuran, painter: _Pelukis(d, 1))),
        );
      }),
      dok: null,
    );
  }
}
