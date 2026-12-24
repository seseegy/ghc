/// Perubahan satu berkas (`diff` bentuk unified) menjadi baris yang siap digambar.
library;

import 'dart:math';

enum JenisBaris { sama, tambah, kurang, lompat }

class BarisBeda {
  const BarisBeda(this.jenis, this.teks, {this.lama, this.baru, this.lompat = 0});
  final JenisBaris jenis;
  final String teks;
  final int? lama, baru;

  /// Banyaknya baris sama yang tidak ditampilkan.
  final int lompat;
}

class Beda {
  const Beda(this.baris, this.terbesar);
  final List<BarisBeda> baris;
  final int terbesar;

  static final _kepala = RegExp(r'^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@');

  static Beda dari(List<String> patch) {
    final out = <BarisBeda>[];
    var (lama, baru, besar) = (0, 0, 1);
    var akhir = 1;
    var mulai = false;
    for (final l in patch) {
      final m = _kepala.firstMatch(l);
      if (m != null) {
        lama = int.parse(m[1]!);
        baru = int.parse(m[3]!);
        final n = baru - akhir;
        if (n > 0) out.add(BarisBeda(JenisBaris.lompat, '', lompat: n));
        mulai = true;
        continue;
      }
      // Kepala berkas (`diff --git`, `---`, `+++`) sudah tampil di atas layar.
      if (!mulai || l.startsWith(r'\')) continue;
      final isi = l.isEmpty ? '' : l.substring(1);
      switch (l.isEmpty ? ' ' : l[0]) {
        case '+':
          out.add(BarisBeda(JenisBaris.tambah, isi, baru: baru++));
        case '-':
          out.add(BarisBeda(JenisBaris.kurang, isi, lama: lama++));
        default:
          out.add(BarisBeda(JenisBaris.sama, isi, lama: lama++, baru: baru++));
      }
      akhir = baru;
      besar = max(besar, max(lama, baru));
    }
    return Beda(out, besar);
  }
}
