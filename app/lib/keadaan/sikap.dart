/// Dari keadaan kerja agent ke sikap Nempel. Tidak memakai jam: kapan bentuknya benar-benar berganti diatur Nempel.
library;

import '../rupa/nempel.dart';
import 'reduksi.dart';

SikapNempel sikapKerja(KeadaanChat k) {
  final h = k.hidup;
  if (h.coba != null) return SikapNempel.antre;
  return switch (h.fase) {
    'thinking' => SikapNempel.berpikir,
    'writing' => SikapNempel.menulis,
    'tests' => SikapNempel.menjalankan,
    'queued' || 'compacting' || 'retrying' => SikapNempel.antre,
    'tools' => sikapAlat(k.buka.values.lastOrNull?.alat),
    // starting, waiting, dan pesan yang baru dikirim.
    _ => SikapNempel.menunggu,
  };
}

SikapNempel sikapAlat(String? alat) => switch (alat) {
      null => SikapNempel.bekerja,
      'read' => SikapNempel.membaca,
      'grep' || 'find' || 'web_search' || 'web_fetch' => SikapNempel.mencari,
      'write' || 'edit' => SikapNempel.menulis,
      _ => SikapNempel.menjalankan,
    };
