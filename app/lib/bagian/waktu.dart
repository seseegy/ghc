/// Memilih waktu WIB: sekali di satu hari, atau berulang. Dipakai pesan terjadwal dan pengingat.
library;

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../keadaan/jadwal.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'kolom.dart';
import 'tombol.dart';

const _sehari = 24 * 3600000;

class PilihanWaktu extends ChangeNotifier {
  PilihanWaktu(this.kini, Teks t, [WaktuJadwal? awal])
      : _jenis = awal?.jenis ?? 'once',
        _tanggal = switch (awal?.at) { final at? when at > kini() => at, _ => kini() + _sehari },
        _hari = awal?.hari ?? wib(kini()).weekday % 7,
        jam = TextEditingController(text: awal?.jam != null ? t.jamTulis(awal!.jam!) : (awal?.at == null ? t.jamTulis('07:00') : t.jamWib(awal!.at!))) {
    jam.addListener(notifyListeners);
  }
  final int Function() kini;
  final TextEditingController jam;
  final fokus = FocusNode();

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

  WaktuJadwal? get waktu {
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
    jam.dispose();
    fokus.dispose();
    super.dispose();
  }
}

class BagianWaktu extends StatelessWidget {
  const BagianWaktu(this.p, {super.key});
  final PilihanWaktu p;
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: p,
        builder: (context, _) {
          final t = context.t, w = context.w, kini = p.kini(), waktu = p.waktu, berikut = p.berikut;
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            DeretCip([for (final j in const ['once', 'daily', 'workdays', 'weekly']) Cip(t.ulangJadwal(j), aktif: p._jenis == j, onTap: () => p.jenis = j)]),
            if (p._jenis == 'once') ...[
              const SizedBox(height: 8),
              DeretCip([
                // Yang lebih jauh dari dua bulan hanya bisa dibuat dari terminal.
                for (var i = 0; i < 60; i++)
                  if (kini + i * _sehari case final h)
                    Cip(t.hariJadwal(h, kini), aktif: PilihanWaktu._samaHari(h, p._tanggal), onTap: () {
                      p._tanggal = h;
                      p.jenis = 'once';
                    }),
              ]),
            ],
            if (p._jenis == 'weekly') ...[
              const SizedBox(height: 8),
              DeretCip([
                for (final h in const [1, 2, 3, 4, 5, 6, 0])
                  Cip(t.namaHari(h), aktif: p._hari == h, onTap: () {
                    p._hari = h;
                    p.jenis = 'weekly';
                  }),
              ]),
            ],
            const SizedBox(height: 10),
            KolomSatu(isi: p.jam, fokus: p.fokus, petunjuk: t.jadwalJam, ikon: Ikon.jam, angka: true, onSelesai: (_) => p.fokus.unfocus()),
            Padding(
              padding: const EdgeInsets.fromLTRB(3, 8, 3, 0),
              child: Text(waktu == null ? t.jadwalJamSalah : (berikut == null ? t.jadwalLewat : t.jadwalBerikut(t.padaJadwal(berikut, kini))), style: Huruf.kecil.w(berikut == null ? w.tanya : w.redup)),
            ),
          ]);
        },
      );
}
