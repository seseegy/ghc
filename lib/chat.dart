/// Chat contoh 10.000 baris, aliran tulisan dari jalur terpisah, dan pengukur gambar.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:developer' show Timeline;
import 'dart:isolate';
import 'dart:math';
import 'dart:ui' show FramePhase;

import 'package:flutter/scheduler.dart';
import 'package:material_ui/material_ui.dart';

enum Jenis { pengguna, teks, kode, langkah }

class Blok {
  Blok(this.jenis, this.isi, {this.sambung = false, this.lanjut = false});
  final Jenis jenis;
  String isi;

  /// Potongan dari blok yang sama: menyambung yang di atasnya, dan dilanjutkan di bawahnya.
  final bool sambung;
  bool lanjut;
  int get baris => '\n'.allMatches(isi).length + 1;
}

const _kata = 'agent membaca berkas lalu mengubah fungsi yang menghitung saldo supaya angka memakai titik dan koma sesuai '
    'bahasa Indonesia sesudah itu semua tes dijalankan lagi dan hasilnya diperiksa satu per satu sebelum disimpan ke git';
const _kode = [
  'export function rupiah(nilai: number): string {',
  '  const [bulat, pecahan] = nilai.toFixed(2).split(".");',
  '  if (!Number.isFinite(nilai)) throw new Error("bukan angka");',
  '  const ribuan = bulat.replace(/\\B(?=(\\d{3})+(?!\\d))/g, ".");',
  '  // Pecahan nol tidak ditampilkan.',
  '  return pecahan === "00" ? ribuan : `\${ribuan},\${pecahan}`;',
  '}',
  '',
];

/// Baris terbanyak dalam satu potongan. Blok yang masuk layar disusun sekaligus, jadi blok panjang membuat satu gambar terlambat.
const barisPotongan = {Jenis.kode: 10};

List<Blok> potong(List<Blok> blok) => [
      for (final b in blok)
        if (barisPotongan[b.jenis] case final n? when b.baris > n)
          ...() {
            final baris = b.isi.split('\n');
            return [
              for (var i = 0; i < baris.length; i += n)
                Blok(b.jenis, baris.sublist(i, min(i + n, baris.length)).join('\n'), sambung: i > 0, lanjut: i + n < baris.length),
            ];
          }()
        else
          b,
    ];

/// Selalu menghasilkan chat yang sama untuk [baris] yang sama.
List<Blok> buatChat(int baris, {int benih = 7}) {
  final acak = Random(benih);
  final kata = _kata.split(' ');
  String kalimat(int n) => List.generate(n, (_) => kata[acak.nextInt(kata.length)]).join(' ');
  final out = <Blok>[];
  var sisa = baris;
  while (sisa > 0) {
    final r = acak.nextInt(20);
    final b = switch (r) {
      0 => Blok(Jenis.pengguna, kalimat(8 + acak.nextInt(20))),
      < 9 => Blok(Jenis.teks, List.generate(1 + acak.nextInt(4), (_) => kalimat(10 + acak.nextInt(40))).join('\n')),
      < 14 => Blok(Jenis.kode, List.generate(5 + acak.nextInt(40), (i) => _kode[(i + r) % _kode.length]).join('\n')),
      _ => Blok(Jenis.langkah, 'Membaca packages/core/src/berkas_${acak.nextInt(900)}.ts\n${kalimat(6)}'),
    };
    if (b.baris > sisa) b.isi = b.isi.split('\n').take(sisa).join('\n');
    sisa -= b.baris;
    out.add(b);
  }
  return out;
}

/// Jalur terpisah: chat datang sebagai satu JSON per baris dan diurai di sini, seperti rencana app.
Future<List<Blok>> muatChat(int baris) => Isolate.run(() {
      final kiriman = buatChat(baris).map((b) => jsonEncode({'t': 'entry', 'j': b.jenis.index, 'isi': b.isi})).toList();
      return [
        for (final k in kiriman.map((s) => jsonDecode(s) as Map<String, dynamic>)) Blok(Jenis.values[k['j'] as int], k['isi'] as String),
      ];
    });

typedef Potongan = ({bool baru, Jenis jenis, String isi});

/// Jawaban agent yang mengalir: sekitar 600 huruf per detik, dikumpulkan tiap 50 milidetik.
Stream<List<Potongan>> aliran(Duration lama) {
  final pintu = ReceivePort();
  Isolate? jalur;
  final c = StreamController<List<Potongan>>(onCancel: () {
    jalur?.kill(priority: Isolate.immediate);
    pintu.close();
  });
  pintu.listen((m) => m == null ? c.close() : c.add(m as List<Potongan>));
  Isolate.spawn(_alirkan, (pintu.sendPort, lama)).then((i) => jalur = i);
  return c.stream;
}

Future<void> _alirkan((SendPort, Duration) a) async {
  final (kirim, lama) = a;
  final blok = buatChat(4000, benih: 11).where((b) => b.jenis != Jenis.pengguna).toList();
  final jam = Stopwatch()..start();
  var (i, awal, terkirim) = (0, 0, 0);
  while (jam.elapsed < lama) {
    await Future<void>.delayed(const Duration(milliseconds: 50));
    var jatah = jam.elapsedMilliseconds * 600 ~/ 1000 - terkirim;
    final batch = <Potongan>[];
    while (jatah > 0) {
      final b = blok[i % blok.length];
      final n = min(jatah, b.isi.length - awal);
      final teks = jsonDecode(jsonEncode({'isi': b.isi.substring(awal, awal + n)})) as Map<String, dynamic>;
      batch.add((baru: awal == 0, jenis: b.jenis, isi: teks['isi'] as String));
      awal += n;
      jatah -= n;
      terkirim += n;
      if (awal == b.isi.length) {
        i++;
        awal = 0;
      }
    }
    kirim.send(batch);
  }
  kirim.send(null);
}

/// Angka gambar (frame) selama satu uji.
class HasilGambar {
  HasilGambar(List<FrameTiming> t, this.hz)
      : jumlah = t.length,
        _berat = [for (final f in t) max(f.buildDuration.inMicroseconds, f.rasterDuration.inMicroseconds) / 1000]..sort(),
        _susun = [for (final f in t) f.buildDuration.inMicroseconds / 1000]..sort(),
        _lukis = [for (final f in t) f.rasterDuration.inMicroseconds / 1000]..sort(),
        _utuh = [for (final f in t) f.totalSpan.inMicroseconds / 1000]..sort();
  final int jumlah;
  final double hz;
  final List<double> _berat, _susun, _lukis, _utuh;

  static double _di(List<double> s, double p) => s.isEmpty ? 0 : s[min(s.length - 1, (s.length * p).floor())];
  double lewat(double ms) => jumlah == 0 ? 0 : 100 * _berat.where((x) => x > ms).length / jumlah;
  double get tengah => _di(_berat, .5);
  double get p99 => _di(_berat, .99);
  double get terlama => _berat.isEmpty ? 0 : _berat.last;
  double get utuhP99 => _di(_utuh, .99);
  bool get lulus => jumlah > 0 && lewat(16) < 1;

  Map<String, Object> toJson() => {
        'gambar': jumlah,
        'lewat16': lewat(16),
        'lewatLayar': lewat(1000 / hz),
        'hz': hz,
        'tengah': tengah,
        'p99': p99,
        'terlama': terlama,
        'susunP99': _di(_susun, .99),
        'lukisP99': _di(_lukis, .99),
        'utuhP99': utuhP99,
        'lulus': lulus,
      };
}

class PengukurGambar {
  final _waktu = <FrameTiming>[];
  void _catat(List<FrameTiming> t) => _waktu.addAll(t);
  int _mulai = 0;

  void mulai() {
    _waktu.clear();
    _mulai = Timeline.now;
    SchedulerBinding.instance.addTimingsCallback(_catat);
  }

  /// Flutter melaporkan waktu gambar berkelompok, paling lambat sekitar satu detik kemudian.
  Future<HasilGambar> selesai(double hz) async {
    final akhir = Timeline.now;
    await Future<void>.delayed(const Duration(milliseconds: 1300));
    SchedulerBinding.instance.removeTimingsCallback(_catat);
    int mulaiGambar(FrameTiming f) => f.timestampInMicroseconds(FramePhase.buildStart);
    return HasilGambar(_waktu.where((f) => mulaiGambar(f) >= _mulai && mulaiGambar(f) <= akhir).toList(), hz);
  }
}

class IsiChat extends ChangeNotifier {
  IsiChat(this.blok, {this.memotong = true});
  final List<Blok> blok;
  final bool memotong;
  final ValueNotifier<int> versiTerakhir = ValueNotifier(0);

  /// Blok yang sedang ditulis dipotong begitu melewati batas, supaya yang digambar ulang tetap kecil.
  bool _potongTerakhir() {
    final b = blok.last;
    final n = barisPotongan[b.jenis];
    if (n == null) return false;
    var i = -1;
    for (var k = 0; k < n; k++) {
      i = b.isi.indexOf('\n', i + 1);
      if (i < 0) return false;
    }
    final sisa = b.isi.substring(i + 1);
    b.isi = b.isi.substring(0, i);
    b.lanjut = true;
    blok.add(Blok(b.jenis, sisa, sambung: true));
    return true;
  }

  void tambah(List<Potongan> p) {
    var baru = false;
    for (final x in p) {
      if (x.baru) {
        blok.add(Blok(x.jenis, x.isi));
        baru = true;
      } else {
        blok.last.isi += x.isi;
      }
      while (memotong && _potongTerakhir()) {
        baru = true;
      }
    }
    // Hanya blok terakhir yang digambar ulang, kecuali jumlah blok bertambah.
    baru ? notifyListeners() : versiTerakhir.value++;
  }
}

class DaftarChat extends StatelessWidget {
  const DaftarChat({super.key, required this.isi, required this.gulir});
  final IsiChat isi;
  final ScrollController gulir;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: isi,
        builder: (context, _) {
          final n = isi.blok.length;
          return ListView.builder(
            controller: gulir,
            reverse: true,
            addAutomaticKeepAlives: false,
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
            itemCount: n,
            findChildIndexCallback: (k) => k is ValueKey<int> && k.value < n ? n - 1 - k.value : null,
            itemBuilder: (context, i) {
              final ke = n - 1 - i;
              final b = isi.blok[ke];
              return KeyedSubtree(
                key: ValueKey(ke),
                child: i == 0 ? ValueListenableBuilder(valueListenable: isi.versiTerakhir, builder: (_, _, _) => TampilBlok(b)) : TampilBlok(b),
              );
            },
          );
        },
      );
}

class TampilBlok extends StatelessWidget {
  const TampilBlok(this.blok, {super.key});
  final Blok blok;

  static final _warna = RegExp(r'(//[^\n]*)|("[^"\n]*")|\b(export|function|const|if|throw|new|return)\b');
  static List<TextSpan> _sorot(String s) {
    final out = <TextSpan>[];
    var i = 0;
    for (final m in _warna.allMatches(s)) {
      if (m.start > i) out.add(TextSpan(text: s.substring(i, m.start)));
      final c = m[1] != null ? const Color(0xFF8A84AD) : (m[2] != null ? const Color(0xFF4ADE9C) : const Color(0xFF9F9DFF));
      out.add(TextSpan(text: m[0], style: TextStyle(color: c)));
      i = m.end;
    }
    out.add(TextSpan(text: s.substring(i)));
    return out;
  }

  @override
  Widget build(BuildContext context) => switch (blok.jenis) {
        Jenis.pengguna => Align(
            alignment: Alignment.centerRight,
            child: Container(
              margin: const EdgeInsets.only(left: 48, top: 12, bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: const BoxDecoration(color: Color(0xFF5F5CF5), borderRadius: BorderRadius.horizontal(left: Radius.circular(20), right: Radius.circular(4))),
              child: Text(blok.isi, style: const TextStyle(color: Colors.white, fontSize: 15)),
            ),
          ),
        Jenis.teks => Padding(padding: EdgeInsets.only(left: 20, top: blok.sambung ? 0 : 6, bottom: blok.lanjut ? 0 : 6), child: Text(blok.isi, style: const TextStyle(fontSize: 15, height: 1.45))),
        Jenis.kode => Container(
            margin: EdgeInsets.only(left: 20, top: blok.sambung ? 0 : 6, bottom: blok.lanjut ? 0 : 6),
            padding: EdgeInsets.fromLTRB(12, blok.sambung ? 0 : 12, 12, blok.lanjut ? 0 : 12),
            decoration: BoxDecoration(
              color: const Color(0xFF191630),
              borderRadius: BorderRadius.vertical(
                top: blok.sambung ? Radius.zero : const Radius.elliptical(12, 12),
                bottom: blok.lanjut ? Radius.zero : const Radius.elliptical(12, 12),
              ),
            ),
            child: Text.rich(TextSpan(children: _sorot(blok.isi)), style: const TextStyle(fontFamily: 'monospace', fontSize: 12, height: 1.4)),
          ),
        Jenis.langkah => Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: CustomPaint(
              painter: const _Centang(),
              child: Padding(padding: const EdgeInsets.only(left: 20), child: Text(blok.isi, style: const TextStyle(fontSize: 13, color: Color(0xFFA9A3CC)))),
            ),
          ),
      };
}

/// Butir selesai di rel. Digambar langsung: lebih murah daripada Row berisi Icon untuk tiap langkah.
class _Centang extends CustomPainter {
  const _Centang();
  static final _isi = Paint()..color = const Color(0xFF4ADE9C);
  static final _garis = Paint()
    ..color = const Color(0xFF0F0D1C)
    ..style = PaintingStyle.stroke
    ..strokeWidth = 1.6
    ..strokeCap = StrokeCap.round;
  static final _bentuk = Path()
    ..moveTo(4.2, 9.2)
    ..lineTo(6.2, 11.2)
    ..lineTo(9.9, 7.2);
  @override
  void paint(Canvas canvas, Size size) => canvas
    ..drawCircle(const Offset(7, 9), 6, _isi)
    ..drawPath(_bentuk, _garis);
  @override
  bool shouldRepaint(_Centang lama) => false;
}
