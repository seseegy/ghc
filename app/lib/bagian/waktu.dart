/// Memilih waktu WIB: sekali di satu hari, atau berulang. Dipakai pesan terjadwal dan pengingat.
library;

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/jadwal.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'kolom.dart';
import 'tombol.dart';

const _sehari = 24 * 3600000, _seminggu = [1, 2, 3, 4, 5, 6, 0];
const _selang = [5, 15, 30, 60, 120, 360, 720];

class PilihanWaktu extends ChangeNotifier {
  /// [luas]: juga selang, dan beberapa hari serta jam. Hanya untuk otomasi di server yang mengenalnya.
  PilihanWaktu(this.kini, Teks t, WaktuJadwal? awal, {this.luas = false})
      : _jenis = luas && awal?.jenis == 'weekly' ? 'days' : awal?.jenis ?? 'once',
        _tanggal = switch (awal?.at) { final at? when at > kini() => at, _ => kini() + _sehari },
        _hari = awal?.hari ?? wib(kini()).weekday % 7,
        _tiap = awal?.tiap ?? 30,
        _hariSelang = {...awal?.tiap == null ? _seminggu : awal!.banyakHari ?? _seminggu},
        _hariPilih = {...awal?.tiap == null ? awal?.banyakHari ?? [awal?.hari ?? wib(kini()).weekday % 7] : [wib(kini()).weekday % 7]},
        _antara = awal?.mulai != null,
        mulai = TextEditingController(text: t.jamTulis(awal?.mulai ?? '08:00')),
        sampai = TextEditingController(text: t.jamTulis(awal?.sampai ?? '22:00')),
        jam = TextEditingController(text: awal?.banyakJam?.map(t.jamTulis).join(', ') ?? (awal?.jam != null ? t.jamTulis(awal!.jam!) : (awal?.at == null ? t.jamTulis('07:00') : t.jamWib(awal!.at!)))) {
    for (final c in [jam, mulai, sampai]) {
      c.addListener(notifyListeners);
    }
  }
  final int Function() kini;
  final bool luas;
  final TextEditingController jam, mulai, sampai;
  final fokus = FocusNode(), fokusMulai = FocusNode(), fokusSampai = FocusNode();

  String _jenis;
  String get jenis => _jenis;
  set jenis(String x) {
    _jenis = x;
    notifyListeners();
  }

  /// Untuk yang sekali: harinya.
  int _tanggal;

  /// Untuk yang mingguan: 0 = Minggu.
  int _hari;

  /// Untuk selang: menitnya, harinya, dan apakah hanya di antara dua jam.
  int _tiap;
  final Set<int> _hariSelang, _hariPilih;
  bool _antara;

  void _ganti(void Function() ubah) {
    ubah();
    notifyListeners();
  }

  /// Jam yang ditulis, dipisah koma atau spasi. Null kalau ada yang bukan jam.
  List<String>? get _semuaJam {
    final bagian = [for (final x in jam.text.split(RegExp(r'[,;\s]+'))) if (x.isNotEmpty) bacaJam(x)];
    return bagian.isEmpty || bagian.length > 24 || bagian.contains(null) ? null : ({...bagian.nonNulls}.toList()..sort());
  }

  WaktuJadwal? get waktu {
    if (_jenis == 'every') {
      final semua = _hariSelang.length == 7, hari = semua ? null : (_hariSelang.toList()..sort());
      if (_hariSelang.isEmpty) return null;
      if (!_antara) return WaktuJadwal.selang(_tiap, banyakHari: hari);
      final a = bacaJam(mulai.text), b = bacaJam(sampai.text);
      return a == null || b == null || a == b ? null : WaktuJadwal.selang(_tiap, mulai: a, sampai: b, banyakHari: hari);
    }
    if (_jenis == 'days') {
      final j = _semuaJam;
      if (j == null || _hariPilih.isEmpty) return null;
      // Satu hari dan satu jam tetap ditulis seperti dulu, supaya app lama juga bisa membacanya.
      return j.length == 1 && _hariPilih.length == 1 ? WaktuJadwal.rutin('weekly', j.first, _hariPilih.first) : WaktuJadwal.banyak(_hariPilih.toList()..sort(), j);
    }
    final j = bacaJam(jam.text);
    if (j == null) return null;
    return _jenis == 'once' ? WaktuJadwal.sekali(saatWib(wib(_tanggal), j)) : WaktuJadwal.rutin(_jenis, j, _jenis == 'weekly' ? _hari : null);
  }

  int? get berikut => waktu?.berikut(kini());

  static bool _samaHari(int a, int b) {
    final x = wib(a), y = wib(b);
    return x.year == y.year && x.month == y.month && x.day == y.day;
  }

  @override
  void dispose() {
    for (final c in [jam, mulai, sampai]) {
      c.dispose();
    }
    for (final f in [fokus, fokusMulai, fokusSampai]) {
      f.dispose();
    }
    super.dispose();
  }
}

class BagianWaktu extends StatelessWidget {
  const BagianWaktu(this.p, {super.key});
  final PilihanWaktu p;

  Widget _hari(Teks t, Set<int> pilih) => DeretCip([
        for (final h in _seminggu) Cip(t.namaHari(h), aktif: pilih.contains(h), onTap: () => p._ganti(() => pilih.contains(h) ? pilih.remove(h) : pilih.add(h))),
      ]);

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: p,
        builder: (context, _) {
          final t = context.t, w = context.w, kini = p.kini(), waktu = p.waktu, berikut = p.berikut, j = p._jenis;
          final salah = switch (j) {
            'every' => p._hariSelang.isEmpty ? t.pilihHariDulu : t.jadwalAntaraSalah,
            'days' => p._hariPilih.isEmpty ? t.pilihHariDulu : t.jadwalJamBanyakSalah,
            _ => t.jadwalJamSalah,
          };
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            DeretCip([for (final x in p.luas ? const ['once', 'every', 'daily', 'workdays', 'days'] : const ['once', 'daily', 'workdays', 'weekly']) Cip(t.ulangJadwal(x), aktif: j == x, onTap: () => p.jenis = x)]),
            if (j == 'once') ...[
              const SizedBox(height: 8),
              DeretCip([
                // Yang lebih jauh dari dua bulan hanya bisa dibuat dari terminal.
                for (var i = 0; i < 60; i++)
                  if (kini + i * _sehari case final h) Cip(t.hariJadwal(h, kini), aktif: PilihanWaktu._samaHari(h, p._tanggal), onTap: () => p._ganti(() => p._tanggal = h)),
              ]),
            ],
            if (j == 'weekly') ...[
              const SizedBox(height: 8),
              DeretCip([for (final h in _seminggu) Cip(t.namaHari(h), aktif: p._hari == h, onTap: () => p._ganti(() => p._hari = h))]),
            ],
            if (j == 'every') ...[
              const SizedBox(height: 8),
              DeretCip([for (final n in {..._selang, p._tiap}.toList()..sort()) Cip(t.lamaSelang(n), aktif: p._tiap == n, onTap: () => p._ganti(() => p._tiap = n))]),
              const SizedBox(height: 8),
              _hari(t, p._hariSelang),
              const SizedBox(height: 8),
              DeretCip([for (final x in const [false, true]) Cip(x ? t.antaraJam : t.sepanjangHari, aktif: p._antara == x, onTap: () => p._ganti(() => p._antara = x))]),
              if (p._antara) ...[
                const SizedBox(height: 10),
                Row(children: [
                  Expanded(child: KolomSatu(isi: p.mulai, fokus: p.fokusMulai, petunjuk: t.jamTulis('08:00'), ikon: Ikon.jam, angka: true, onSelesai: (_) => p.fokusSampai.requestFocus())),
                  const SizedBox(width: 10),
                  Expanded(child: KolomSatu(isi: p.sampai, fokus: p.fokusSampai, petunjuk: t.jamTulis('22:00'), ikon: Ikon.jam, angka: true, onSelesai: (_) => p.fokusSampai.unfocus())),
                ]),
              ],
            ],
            if (j == 'days') ...[const SizedBox(height: 8), _hari(t, p._hariPilih)],
            if (j != 'every') ...[
              const SizedBox(height: 10),
              KolomSatu(isi: p.jam, fokus: p.fokus, petunjuk: j == 'days' ? t.jadwalJamBanyak : t.jadwalJam, ikon: Ikon.jam, angka: j != 'days', onSelesai: (_) => p.fokus.unfocus()),
            ],
            Padding(
              padding: const EdgeInsets.fromLTRB(3, 8, 3, 0),
              child: Text(
                waktu == null ? salah : (berikut == null ? t.jadwalLewat : [t.jadwalBerikut(t.padaJadwal(berikut, kini)), if (j == 'every') t.kaliSehari(waktu.kaliSehari)].join(', ')),
                style: Huruf.kecil.w(berikut == null ? w.tanya : w.redup),
              ),
            ),
          ]);
        },
      );
}
