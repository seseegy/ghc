/// Perintah garis miring di kolom tulis, dengan nama yang sama seperti di CLI. Setiap perintah membuka layar atau tindakan
/// yang memang sudah ada di app; yang siap pakai dikirim sebagai pesan biasa.
library;

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../rupa/rupa.dart';
import 'tekan.dart';

class Perintah {
  const Perintah(this.nama, this.jalankan, {this.alias = const [], this.isian = false, this.sebab});
  final String nama;
  final List<String> alias;

  /// Bisa diikuti tulisan, misalnya `/explain src/bayar.ts`.
  final bool isian;

  /// Kenapa belum bisa dipakai sekarang.
  final String? sebab;
  final void Function(String isi) jalankan;
  bool punya(String x) => nama == x || alias.contains(x);
}

/// Ada di CLI, tetapi belum bisa dari HP.
const perintahTerminal = {
  'topup', 'isi', 'isisaldo', 'history', 'riwayat', 'doctor', 'periksa', 'report', 'lapor', 'bug', 'dismiss', 'tutup', 'login', 'masuk', 'logout', 'quit', 'keluar', 'exit',
};

/// Yang bisa dipakai di dalam chat, menurut urutan sarannya. Ditampilkan juga di Bantuan.
const perintahApp = [
  'model', 'thinking', 'mode', 'plan', 'undo', 'redo', 'diff', 'commit', 'review', 'explain', 'fix', 'init', 'copy', 'compact', 'agents', 'fork', 'rename', 'delete', 'new', 'resume', //
  'automation', 'balance', 'limit', 'stats', 'reload', 'context', 'cost', 'memory', 'prompt', 'skills', 'mcp', 'test', 'pin', 'export', 'settings', 'help',
];

/// Hanya berarti di dalam sebuah chat.
const perintahChat = {
  'cost', 'biaya', 'prompt', 'instruksi', 'test', 'tes', 'mcp', 'context', 'konteks', 'memory', 'ingatan', 'skills', 'skill', 'pin', 'sematkan', 'export', 'ekspor', 'undo', 'urungkan', 'redo', 'diff', 'perubahan', //
  'commit', 'copy', 'salin', 'compact', 'ringkas', 'agents', 'agen', 'fork', 'cabang', 'rename', 'namai', 'delete', 'hapus', 'reload', 'muatulang', 'new', 'baru', 'clear',
};

final _bentuk = RegExp(r'^/([A-Za-z]+)(?:\s+([\s\S]*))?$');

/// Null kalau [tulisan] bukan perintah yang dikenal, misalnya alamat berkas `/etc/hosts`. Yang seperti itu tetap pesan biasa.
({String nama, String isi, Perintah? perintah})? bacaPerintah(String tulisan, List<Perintah> semua) {
  final m = _bentuk.firstMatch(tulisan.trim());
  if (m == null) return null;
  final nama = m[1]!.toLowerCase();
  final p = semua.where((x) => x.punya(nama)).firstOrNull;
  if (p == null && !perintahTerminal.contains(nama) && !perintahChat.contains(nama)) return null;
  return (nama: nama, isi: (m[2] ?? '').trim(), perintah: p);
}

/// Saran selama namanya masih diketik.
List<Perintah> saranPerintah(String tulisan, List<Perintah> semua) {
  if (!tulisan.startsWith('/') || tulisan.contains(RegExp(r'\s'))) return const [];
  final q = tulisan.substring(1).toLowerCase();
  return [
    for (final x in semua) if (x.nama.startsWith(q)) x,
    if (q.isNotEmpty) for (final x in semua) if (!x.nama.startsWith(q) && x.alias.any((a) => a.startsWith(q))) x,
  ];
}

/// Menjalankan isi kolom tulis kalau itu perintah. Mengembalikan false kalau harus dikirim seperti biasa.
bool jalankanPerintah(TextEditingController tulis, List<Perintah> semua, Teks t, ValueChanged<String> kabar) {
  final x = bacaPerintah(tulis.text, semua);
  if (x == null) return false;
  if (x.perintah == null) {
    kabar(perintahChat.contains(x.nama) ? t.bukaChatDulu(x.nama) : t.hanyaTerminal(x.nama));
  } else if (x.perintah!.sebab case final s?) {
    kabar(s);
  } else {
    tulis.clear();
    x.perintah!.jalankan(x.isi);
  }
  return true;
}

/// Daftar saran di atas kolom tulis.
class SaranPerintah extends StatelessWidget {
  const SaranPerintah({super.key, required this.tulis, required this.semua, required this.fokus, required this.kabar, this.shell});

  /// Null: `!` tidak dijalankan dari sini, dan tulisannya terkirim sebagai pesan biasa.
  final bool? shell;
  final TextEditingController tulis;
  final List<Perintah> Function() semua;
  final FocusNode? fokus;
  final ValueChanged<String> kabar;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
        valueListenable: tulis,
        builder: (context, v, _) {
          final w = context.w, t = context.t;
          if (v.text.startsWith('!')) return Padding(padding: const EdgeInsets.only(left: 4, right: 4, bottom: 10), child: Text(switch (shell) { null => t.seruDiChat, false => t.seruBelum, _ => v.text.startsWith('!!') ? t.seruDiam : t.seruIsi }, style: Huruf.kecil.w(w.tanya)));
          final ada = v.text.startsWith('/') ? saranPerintah(v.text, semua()) : const <Perintah>[];
          if (ada.isEmpty) return const SizedBox.shrink();
          final tinggi = MediaQuery.sizeOf(context).height - MediaQuery.viewInsetsOf(context).bottom;
          return Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: ConstrainedBox(
              constraints: BoxConstraints(maxHeight: (tinggi * .36).clamp(96, 264)),
              child: ListView(
                shrinkWrap: true,
                padding: EdgeInsets.zero,
                children: [for (final p in ada) _baris(context, p)],
              ),
            ),
          );
        },
      );

  Widget _baris(BuildContext context, Perintah p) {
    final w = context.w, t = context.t, mati = p.sebab != null;
    return Tekan(
      skala: 1,
      onTap: () {
        if (p.sebab case final s?) return kabar(s);
        if (p.isian) {
          final isi = '/${p.nama} ';
          tulis.value = TextEditingValue(text: isi, selection: TextSelection.collapsed(offset: isi.length));
          return fokus?.requestFocus();
        }
        tulis.clear();
        p.jalankan('');
      },
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 48),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Text('/${p.nama}', style: Huruf.mono.w(mati ? w.redup : w.tautan)),
              Text(p.sebab ?? t.perintahIsi(p.nama), maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.redup)),
            ],
          ),
        ),
      ),
    );
  }
}
