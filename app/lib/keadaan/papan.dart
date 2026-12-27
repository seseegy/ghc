/// Isi widget di layar utama HP, dari daftar chat yang terakhir diketahui.
library;

import 'dart:async';

import '../bahasa/teks.dart';
import '../hp.dart';
import '../protokol/pesan.dart';

/// Dengan kunci app menyala, judul chatnya tidak ikut: layar utama terlihat siapa pun yang memegang HP-nya.
Map<String, Object?> isiPapan(Teks t, Iterable<BarisChat>? semua, {String nama = '', bool rahasia = false}) {
  if (semua == null) return {'judul': '', 'ket': t.papanBelum, 'baris': const <Object>[], 'menunggu': 0, 'jalan': 0};
  const urutan = {'waiting': 0, 'running': 1, 'queued': 2};
  final l = [for (final b in semua) if (!b.arsip) b]..sort((a, b) => (urutan[a.keadaan] ?? 3).compareTo(urutan[b.keadaan] ?? 3) * 2 + b.waktu.compareTo(a.waktu).sign);
  int n(String k) => l.where((b) => b.keadaan == k).length;
  final menunggu = n('waiting'), jalan = n('running') + n('queued');
  return {
    'judul': rahasia ? '' : nama,
    'rahasia': rahasia,
    'menunggu': menunggu,
    'jalan': jalan,
    'ket': [if (menunggu > 0) t.papanMenunggu(menunggu), if (jalan > 0) t.jalan(jalan), if (menunggu + jalan == 0) t.papanTenang].join(' · '),
    'baris': rahasia ? const <Object>[] : [for (final b in l.take(3)) {'chat': b.chat, 'state': b.keadaan, 'teks': b.judul}],
  };
}

class PenulisPapan {
  PenulisPapan(this.hp, this.isi);
  final Hp hp;
  final Map<String, Object?> Function() isi;
  String? _lama;
  Timer? _jam;

  /// Daftar chat bisa berubah belasan kali sedetik; widgetnya cukup sesekali.
  void berubah() => _jam ??= Timer(const Duration(seconds: 1), tulis);

  void tulis() {
    _jam?.cancel();
    _jam = null;
    final x = isi();
    if ('$x' == _lama) return;
    _lama = '$x';
    unawaited(hp.papan(x).catchError((Object _) {}));
  }

  void lepas() {
    _jam?.cancel();
    _jam = null;
  }
}
