/// Kode galat dari layanan, pasangan dari `packages/link/src/hp/kode.ts`. Kalimatnya selalu ikut dikirim.
library;

enum Kode {
  pesanSalah('bad_message'),
  versi('version'),
  terlaluBesar('too_large'),
  terlaluSering('rate'),
  dicabut('revoked'),
  tanpaChat('no_chat'),
  diTerminal('in_terminal'),
  sedangJalan('running'),
  ditutup('closed'),
  berubah('changed'),
  pilihan('choice'),
  tidakBoleh('not_allowed'),
  folderDipakai('folder_busy'),
  tanpaFolder('no_folder'),
  bukanGit('not_git'),
  rencanaLama('plan_old'),
  commitGagal('commit_failed'),
  masuk('login'),
  router('router'),
  jatuh('crashed'),
  disk('disk'),
  dimatikan('stopped'),
  belumAda('unsupported'),
  pasangan('pair'),
  dalam('internal');

  const Kode(this.nama);
  final String nama;
  static Kode baca(String nama) => values.firstWhere((k) => k.nama == nama, orElse: () => dalam);
}

/// Jawaban `error` dari layanan. [teks] sudah dalam bahasa perangkat ini.
class GalatServer implements Exception {
  const GalatServer(this.kode, this.teks, {this.ulang = false, this.jenis, this.data});
  factory GalatServer.dari(Map<String, Object?> m) => GalatServer(Kode.baca(m['code']! as String), m['text']! as String, ulang: m['retry'] == true, jenis: m['kind'] as String?, data: switch (m['data']) { final Map d => d.cast(), _ => null });
  final Kode kode;
  final String teks;
  final bool ulang;
  final String? jenis;
  final Map<String, Object?>? data;
  @override
  String toString() => 'GalatServer(${kode.nama})';
}
