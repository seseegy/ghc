// Gambar emas setiap layar di dua tema. Perbarui dengan: flutter test --update-goldens test/layar_test.dart
library;

import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/aplikasi.dart';
import 'package:griphub_code/keadaan/susunan.dart';
import 'package:griphub_code/layar/beranda.dart';
import 'package:griphub_code/layar/cari.dart';
import 'package:griphub_code/layar/chat.dart';
import 'package:griphub_code/layar/folder.dart';
import 'package:griphub_code/layar/langkah.dart';
import 'package:griphub_code/layar/latar.dart';
import 'package:griphub_code/layar/kredit.dart';
import 'package:griphub_code/layar/model.dart';
import 'package:griphub_code/layar/mulai.dart';
import 'package:griphub_code/layar/pengaturan.dart';
import 'package:griphub_code/layar/pilih_teks.dart';
import 'package:griphub_code/layar/qr.dart';
import 'package:griphub_code/layar/simpan_git.dart';
import 'package:griphub_code/layar/tinjau.dart';
import 'package:griphub_code/layar/urungkan.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/protokol/tautan.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:material_ui/material_ui.dart';

import 'alat/isi.dart';
import 'alat/panggung_layar.dart';

void _diam(String _) {}

typedef Buat = Widget Function(Panggung p);

LayarChat bukaChat(Panggung p, Naskah n, {UjiDok? uji}) {
  final r = p.server.buka(n.chat);
  p.pesan(beranda);
  p.pesan(n.pesan);
  return LayarChat(ruang: r, uji: uji);
}

void gambar(String nama, Buat buat, {Future<void> Function(WidgetTester t)? lalu, List<bool> tema = const [true, false], Size ukuran = const Size(390, 844), double huruf = 1, double papan = 0, bool en = false}) {
  for (final gelap in tema) {
    testWidgets('$nama ${gelap ? 'gelap' : 'terang'}', (t) async {
      final p = Panggung(en: en);
      await pasang(t, p, buat(p), gelap: gelap, ukuran: ukuran, huruf: huruf, papan: papan);
      if (lalu != null) {
        await lalu(t);
        await t.pump();
        await t.pump(const Duration(milliseconds: 700));
      }
      await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/$nama${gelap ? '' : '-terang'}.png'));
      await bongkar(t);
    });
  }
}

void main() {
  gambar('01-beranda', (p) {
    p.pesan(beranda);
    p.app.tulis('baru:folder', '/home/kamu/toko-kopi');
    return LayarBeranda(server: p.server, kini: kiniUji);
  });
  gambar('02-bekerja', (p) => bukaChat(p, bekerja()));
  gambar('03-izin', (p) => bukaChat(p, izin(), uji: const UjiDok(tahan: .4)));
  gambar('10-selesai', (p) => bukaChat(p, selesai()));

  // --- 13 kartu pertanyaan dan saldo habis ---
  for (final MapEntry(key: nama, value: q) in pertanyaan.entries) {
    gambar(nama, (p) => bukaChat(p, izin(q), uji: const UjiDok()));
  }
  gambar('84-agent-bertanya', (p) => bukaChat(p, izin(tanyaAgent([soalKunci])), uji: const UjiDok()));
  gambar('85-agent-centang', (p) => bukaChat(p, izin(tanyaAgent(soalBeberapa)), uji: const UjiDok()), lalu: (t) async {
    await t.tap(find.text('Tidak pernah'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 20));
    await t.pump(const Duration(milliseconds: 700));
    await t.tap(find.text('Chat'));
    await t.tap(find.text('Setelan'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 20));
    await t.pump(const Duration(milliseconds: 700));
  });
  gambar('86-agent-ringkasan', (p) => bukaChat(p, izin(tanyaAgent(soalBeberapa)), uji: const UjiDok()), lalu: (t) async {
    await t.tap(find.text('Tidak pernah'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 20));
    await t.pump(const Duration(milliseconds: 700));
    await t.tap(find.text('Ingatan'));
    await t.pump();
    await t.tap(find.text('Lanjut'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 20));
    await t.pump(const Duration(milliseconds: 700));
    await t.tap(find.text('Lewati'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 20));
    await t.pump(const Duration(milliseconds: 700));
  });
  gambar('87-agent-dijawab', (p) => bukaChat(p, izin()
    ..entri([{'k': 'note', 'text': 'Agent bertanya', 'ask': {'items': [{'q': 'Backup kunci API ikut atau tidak?', 'a': ['Tidak pernah']}, {'q': 'Yang ikut dicadangkan apa saja?', 'a': ['Chat', 'Setelan'], 'own': 'juga berkas skill'}]}}])
    ..teks('Oke, kunci tidak ikut. Saya lanjutkan ke format berkasnya.')
    ..hidup()));
  gambar('u7-agent-besar', (p) => bukaChat(p, izin(tanyaAgent(soalBeberapa)), uji: const UjiDok()), ukuran: const Size(360, 640), huruf: 1.5, tema: [true]);
  gambar('p03-arahan', (p) => bukaChat(p, izin(), uji: const UjiDok(catatan: 'deny')));
  gambar('p14-dijawab-lain', (p) {
    final l = bukaChat(p, izin());
    p.pesan([{'t': 'question.closed', 'chat': chatB, 'q': 'q1', 'choice': 'once', 'label': 'Izinkan sekali', 'by': {'name': 'laptop kantor'}}, {'t': 'state', 'chat': chatB, 'phase': 'tools', 'since': jam(21, 3)}]);
    return l;
  });

  // --- keadaan dok ---
  gambar('d01-router', (p) => bukaChat(p, izin()..hidup(fase: 'retrying', lain: {'retry': {'until': jam(21, 4, 8), 'attempt': 2, 'of': 3, 'why': 'Router penuh'}, 'since': jam(21, 3)})), tema: [true]);
  gambar('d02-meringkas', (p) => bukaChat(p, izin()..hidup(fase: 'compacting', lain: {'since': jam(21, 3, 54)})), tema: [true]);
  gambar('d03-antre', (p) => bukaChat(p, Naskah(chatA)..user('Rapikan README')..hidup(fase: 'queued', lain: {'place': 1})), tema: [true]);
  gambar('d04-folder', (p) {
    p.hub.jawab = (m) => m['t'] == 'prompt' ? {'t': 'error', 're': m['id'], 'code': 'folder_busy', 'text': 'Folder dipakai', 'retry': true, 'data': {'chat': chatA, 'title': 'Tambah ekspor CSV'}} : null;
    final l = bukaChat(p, selesai());
    l.ruang.kirim('Rapikan juga README');
    return l;
  }, tema: [true]);
  gambar('d05-terputus', (p) => bukaChat(p, selesai()..hidup(fase: 'cut', lain: {'cut': {'at': jam(21, 2), 'why': 'restart'}})), tema: [true]);
  gambar('d06-akun', (p) {
    p.hub.jawab = (m) => m['t'] == 'prompt' ? {'t': 'error', 're': m['id'], 'code': 'login', 'text': 'Belum masuk', 'retry': true} : null;
    final l = bukaChat(p, selesai());
    l.ruang.kirim('Lanjut');
    return l;
  }, tema: [true]);
  for (final (nama, f) in const [('d07-layanan', FaseSambung.layananMati), ('d08-identitas', FaseSambung.identitasBeda), ('d11-app-lama', FaseSambung.appLama), ('24-memperbarui', FaseSambung.memperbarui)]) {
    gambar(nama, (p) {
      final l = bukaChat(p, selesai());
      p.hub.fase(f);
      return l;
    }, tema: [true]);
  }
  gambar('08-sinyal-putus', (p) {
    final l = bukaChat(p, bekerja());
    p.server.putusTampak = true;
    p.hub.fase(FaseSambung.jeda, lagi: DateTime.now().millisecondsSinceEpoch + 4400);
    l.ruang.kirim('Sekalian nama filenya pakai bulan, misalnya laporan-desember.csv');
    return l;
  });

  // --- keadaan chat lain ---
  gambar('16-antre-pesan', (p) => bukaChat(p, bekerja()..hidup(fase: 'tools', buka: [{'call': 'c8', 'title': 'Mengubah laporan.ts', 'tool': 'edit', 'at': jam(21, 3, 51)}], antre: [{'ref': 'a1', 'text': 'Judul kolomnya bahasa Indonesia ya', 'how': 'steer'}, {'ref': 'a2', 'text': 'Setelah itu rapikan README', 'how': 'queue'}], lain: {'since': jam(21, 3, 12), 'step': [2, 4]})));
  gambar('19-gagal', (p) => bukaChat(p, selesai(gagal: true)));
  gambar('25-terminal', (p) => bukaChat(p, selesai()..hidup(terminal: true)), tema: [true]);
  gambar('tulisan', (p) => bukaChat(p, Naskah(chatA)
    ..user('Jelaskan caranya')
    ..teks('## Cara kerjanya\n\nAda **dua bagian** dan satu `berkas.ts` di [dokumen](https://contoh.id/a).\n\n- Yang pertama, dengan tulisan panjang yang patah ke baris berikutnya\n  - lebih dalam\n- Yang *kedua*\n\n1. Satu\n2. Dua\n\n> Kutipan dari README\n\n```ts\n// komentar\nexport function baris(r: Baris) {\n  const total = angka(r.total, 2);\n  return [r.tgl, r.nama, total, r.catatan, r.keterangan].join(";");\n}\n```\n\n| Nama | Harga |\n| --- | --- |\n| Kopi | 12.000 |\n| Teh tarik | 9.000 |')
    ..hidup(fase: 'writing', teks: 'Lalu tulisan yang masih **menga', lain: {'since': jam(21, 3, 50)})));

  gambar('tulisan-2', (p) => bukaChat(p, Naskah(chatA)
    ..user('Cara pasangnya?')
    ..teks('# Pasang di server\n\n1. Ambil kodenya\n\n    ```sh\n    git clone https://contoh.id/toko-kopi.git && cd toko-kopi && npm ci\n    ```\n\n2. Isi `.env`\n   - `PORT` untuk alamatnya\n   - `KUNCI` dari panel\n\n> [!WARNING]\n> Jangan simpan `.env` ke git:\n> - kuncinya ikut tersebar\n>\n> ```sh\n> echo .env >> .gitignore\n> ```\n\n![Tampilan panel](https://contoh.id/panel.png)\n\n| Paket | Harga |\n| :-- | --: |\n| Kecil | 12.000 |\n| Besar | 109.000 |\n\nTekan <kbd>Ctrl</kbd> &amp; <kbd>C</kbd> untuk berhenti.')
    ..usai()
    ..hidup()));
  gambar('30-menu-pesan', (p) => bukaChat(p, selesai()), lalu: (t) => t.longPress(find.textContaining('dibuka di Excel')));
  gambar('31-menu-chat', (p) => bukaChat(p, selesai()), lalu: (t) => t.tap(find.bySemanticsLabel('Menu chat')));
  gambar('32-hapus', (p) => bukaChat(p, selesai()), lalu: (t) async {
    await t.tap(find.bySemanticsLabel('Menu chat'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 700));
    await t.ensureVisible(find.text('Hapus chat'));
    await t.pump();
    await t.tap(find.text('Hapus chat'));
  }, tema: [true]);
  gambar('33-cari', (p) {
    p.pesan(beranda);
    p.hub.jawab = (m) => m['t'] == 'chats.list' ? {'rows': [for (final x in beranda.first['rows']! as List) x, baris('c9', 'Pindahkan gambar ke CDN', 'toko-kopi', 'done', '12 berkas', DateTime(2026, 12, 2).millisecondsSinceEpoch)], 'more': true, 'next': '1:c9'} : null;
    return LayarCari(server: p.server, kini: kiniUji);
  });
  gambar('34-pilih-teks', (p) => const LayarPilihTeks('Tombolnya sudah ada di pojok kanan tabel. Pemisahnya titik koma.', onKutip: _diam), tema: [true]);
  gambar('35-nama', (p) {
    p.pesan(beranda);
    return LayarBeranda(server: p.server, kini: kiniUji);
  }, lalu: (t) async {
    await t.longPress(find.text('Perbaiki tampilan struk'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 700));
    await t.tap(find.text('Ganti nama'));
  }, tema: [true]);

  // --- layar lain ---
  gambar('04-tinjau', (p) {
    p.hub.jawab = (m) => m['t'] != 'diff'
        ? null
        : (m['path'] == null
            ? {'items': [for (final (i, f) in ['src/laporan/laporan.ts', 'src/csv.ts', 'test/csv.test.ts'].indexed) {'id': 'i$i', 'path': f, 'action': 'edit', 'plus': [24, 18, 31][i], 'minus': [6, 0, 0][i], 'binary': false, 'touched': false, 'reviewed': i == 1}]}
            : {'path': m['path'], 'id': 'i0', 'binary': false, 'patch': ['--- a/x', '+++ b/x', '@@ -12,4 +12,6 @@', ' export function baris(r: Baris) {', '-  return [r.tgl, r.nama, r.total].join(",");', '+  const total = angka(r.total);', '+  return [r.tgl, r.nama, total]', '+    .map(kutip).join(";");', ' }', '@@ -35,2 +37,3 @@', ' <Toolbar>', '+  <TombolEkspor saatTekan={unduh} />', ' </Toolbar>']});
    return LayarTinjau(ruang: bukaChat(p, selesai()).ruang);
  });
  gambar('05-model', (p) {
    p.pesan(beranda);
    p.app.tulis('model:favorit', 'claude-sonnet-5');
    p.app.tulis('model:terakhir', 'deepseek-v4.1-flash');
    return LayarModel(server: p.server, awal: modelUji());
  });
  gambar('36-rincian-model', (p) {
    p.pesan(beranda);
    return LayarModel(server: p.server, awal: modelUji());
  }, lalu: (t) => t.tap(find.bySemanticsLabel('Rincian claude-sonnet-5')));
  gambar('37-kredit', (p) {
    p.pesan(beranda);
    p.hub.jawab = (m) => m['t'] == 'account' ? kreditUji() : null;
    return LayarKredit(server: p.server, kini: kiniUji);
  });
  gambar('06-pindai', (p) => LayarPindai(contoh: Builder(builder: (c) => const Center(child: SizedBox(width: 180, child: GambarQr('x'))))));
  final tautan = Tautan(alamat: 'vps.contoh.id', port: 22, akun: 'kamu', jenisHost: 'ssh-ed25519', sidikHost: 'A' * 43, nama: 'vps-utama', sampai: kiniUji.add(const Duration(minutes: 9)).millisecondsSinceEpoch ~/ 1000, benih: Uint8List(32));
  gambar('07-kata', (p) => LayarPairing(tautan, uji: const (TahapPairing.kata, ['kopi', 'layar', 'sungai', 'tujuh'])));
  gambar('13-tempel', (p) => LayarTempel(awal: tautan, kini: kiniUji), tema: [true]);
  gambar('14-basi', (p) => LayarPairing(tautan, uji: const (TahapPairing.basi, [])), tema: [true]);
  gambar('d12-alamat', (p) => LayarPairing(tautan, uji: const (TahapPairing.alamat, [])), tema: [true]);
  gambar('09-kosong', (p) {
    p.hub.jawab = (m) => m['t'] == 'folders' ? {'path': '/home/kamu', 'parent': '/home', 'home': '/home/kamu', 'git': null, 'dirs': <Isi>[], 'more': false, 'recent': [{'path': '/home/kamu/pakar', 'name': 'pakar', 'git': 'main'}, {'path': '/home/kamu/toko-kopi', 'name': 'toko-kopi', 'git': 'main'}]} : null;
    p.pesan([{'t': 'chats', 'rows': <Isi>[], 'more': false}, beranda.last]);
    p.app.tulis('baru:folder', '/home/kamu/pakar');
    return LayarBeranda(server: p.server, kini: kiniUji);
  });
  gambar('12-hai', (p) => const LayarHai());
  gambar('23-dicabut', (p) => const LayarDicabut(Dicabut(['Sekalian rapikan README'])));
  gambar('17-langkah', (p) {
    p.hub.jawab = (m) => m['t'] == 'output' ? {'text': r'$ npm test' '\n\n  laporan\n    lulus pemisah titik koma\n    lulus angka memakai koma\n    gagal nama berkas memakai bulan\n\n  Diharapkan  laporan-2026-12.csv\n  Didapat     laporan-12-2026.csv\n\n  1 gagal, 13 lulus', 'from': 0, 'size': 208} : null;
    return LayarLangkah(ruang: bukaChat(p, selesai()).ruang, langkah: const BarangLangkah('call:c6', call: 'c6', judul: 'Menjalankan npm test', alat: 'bash', samping: 'kode 1 · 38 dtk', keadaan: KeadaanLangkah.gagal));
  });
  gambar('38-cari-keluaran', (p) {
    p.hub.jawab = (m) => m['t'] == 'output' ? {'text': r'$ npm test' '\n\n  laporan\n    lulus pemisah titik koma\n    lulus angka memakai koma\n    gagal nama berkas memakai bulan', 'from': 0, 'size': 120} : null;
    return LayarLangkah(ruang: bukaChat(p, selesai()).ruang, langkah: const BarangLangkah('call:c6', call: 'c6', judul: 'Menjalankan npm test -- --berkas=laporan.test.ts', alat: 'bash', samping: 'kode 1 · 38 dtk', keadaan: KeadaanLangkah.gagal));
  }, lalu: (t) async {
    await t.tap(find.bySemanticsLabel('Cari di keluaran ini'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 400));
    await t.enterText(find.byType(TextField), 'memakai');
  }, tema: [true]);
  gambar('39-gagal-tindakan', (p) => bukaChat(p, Naskah(chatA)
    ..user('Tambahkan ekspor CSV')
    ..langkah('b1', 'Membaca laporan.ts', 'read')
    ..langkah('b2', 'Membaca csv.ts', 'read')
    ..entri([{'k': 'turn', 'ms': 1000, 'at': jam(21, 3), 'models': ['gpt-6.1-terra'], 'auto': true, 'requests': 1, 'tokens': 10, 'credits': .01, 'agents': 0, 'settled': true, 'aborted': false, 'changed': false, 'error': {'kind': 'model_capacity', 'text': 'Model gpt-6.1-terra sedang penuh. Coba lagi sebentar lagi, atau ganti model.'}}])
    ..hidup()));
  gambar('40-kartu-dilipat', (p) => bukaChat(p, izin(pertanyaan['p01-perintah'])), lalu: (t) async {
    await t.pump(const Duration(milliseconds: 700));
    await t.tap(find.bySemanticsLabel('Lipat pertanyaan ini'));
    await t.pump();
    await t.pump(const Duration(milliseconds: 100));
    await t.pump(const Duration(milliseconds: 700));
    await t.pump(const Duration(milliseconds: 700));
  }, tema: [true]);
  gambar('41-urungkan', (p) {
    p.hub.jawab = (m) => m['t'] == 'undo.plan' ? rencanaUndo() : null;
    return LayarUrungkan(ruang: bukaChat(p, selesai()).ruang, e: 'x', pesan: 'Tambahkan tombol ekspor CSV di laporan. Pakai titik koma, dibuka di Excel.');
  });
  gambar('42-simpan-git', (p) {
    p.hub.jawab = (m) => m['t'] == 'commit.plan' ? rencanaGit() : null;
    return LayarSimpanGit(ruang: bukaChat(p, selesai()).ruang);
  });
  gambar('18-latar', (p) => LayarLatar(ruang: bukaChat(p, bekerja()..hidup(fase: 'tools', agent: [{'id': 'a1', 'title': 'Cari tabel lain yang serupa', 'profile': 'read', 'state': 'running', 'ms': 42000, 'credits': .01, 'calls': 14}, {'id': 'a2', 'title': 'Periksa format tanggal', 'profile': 'read', 'state': 'waiting', 'ms': 0, 'credits': 0, 'calls': 0}], latar: [{'id': 2, 'title': 'Unduh data contoh', 'state': 'failed', 'code': 1, 'started': jam(21, 1), 'ended': jam(21, 1, 12)}, {'id': 1, 'title': 'npm run build', 'state': 'running', 'code': null, 'started': jam(21, 1), 'tail': 'membangun 214 berkas'}])).ruang));
  gambar('22-pengaturan', (p) {
    p.pesan([{'t': 'welcome', 're': 1, 'v': 1, 'versi': '0.4.0', 'epoch': 'e', 'nama': 'vps-utama', 'device': 'd_1', 'lang': 'id', 'can': ['pair'], 'minApp': '0.1.0', 'now': DateTime.now().millisecondsSinceEpoch}, ...beranda]);
    return LayarPengaturan(server: p.server, kini: kiniUji, awal: [{'id': 'd_1', 'name': 'Pixel', 'here': true, 'online': true}, {'id': 'd_2', 'name': 'Tablet rumah', 'here': false, 'online': false, 'last': DateTime(2026, 12, 22, 18, 20).millisecondsSinceEpoch}]);
  });
  gambar('28-folder', (p) {
    p.hub.jawab = (m) => {'path': '/home/kamu/kerja', 'parent': '/home/kamu', 'home': '/home/kamu', 'git': null, 'more': false, 'dirs': [{'name': 'pakar', 'path': '/home/kamu/kerja/pakar', 'git': true}, {'name': 'toko-kopi', 'path': '/home/kamu/kerja/toko-kopi', 'git': true}, {'name': 'catatan', 'path': '/home/kamu/kerja/catatan'}, {'name': 'arsip-2025', 'path': '/home/kamu/kerja/arsip-2025'}]};
    return LayarFolder(server: p.server);
  });

  // --- ukuran HP dan huruf ---
  gambar('u1-kecil', (p) => bukaChat(p, izin(), uji: const UjiDok()), ukuran: const Size(360, 640), tema: [true]);
  gambar('u2-papan-ketik', (p) => bukaChat(p, bekerja()), ukuran: const Size(360, 640), papan: 260, tema: [true]);
  gambar('u3-besar', (p) {
    p.pesan(beranda);
    return LayarBeranda(server: p.server, kini: kiniUji);
  }, ukuran: const Size(430, 932), tema: [true]);
  for (final (papan, ada) in const [(260.0, false), (0.0, true)]) {
    testWidgets('HP pendek, papan ketik $papan: cip ${ada ? 'tampil' : 'disembunyikan'}', (t) async {
      final p = Panggung();
      await pasang(t, p, bukaChat(p, bekerja()), ukuran: const Size(360, 640), papan: papan);
      expect(find.text('Arahkan sekarang'), ada ? findsOneWidget : findsNothing);
      expect(find.textContaining('Langkah 3 dari 4'), ada ? findsOneWidget : findsNothing);
      expect(find.text('Hentikan'), findsOneWidget);
      await bongkar(t);
    });
  }

  // Peringatan undo tidak boleh tergulir ke luar pandangan selagi tombol izinkannya ada.
  for (final (ukuran, huruf) in const [(Size(360, 640), 1.0), (Size(360, 640), 1.5), (Size(360, 640), 2.0), (Size(390, 844), 1.5), (Size(390, 844), 2.0)]) {
    testWidgets('peringatan undo terlihat di ${ukuran.width.round()}x${ukuran.height.round()} huruf $huruf', (t) async {
      final p = Panggung();
      await pasang(t, p, bukaChat(p, izin(), uji: const UjiDok()), ukuran: ukuran, huruf: huruf);
      expect(find.text('tidak bisa mengembalikan yang ini').hitTestable(), findsOneWidget);
      await bongkar(t);
    });
  }
  gambar('u4-huruf-15', (p) => bukaChat(p, izin(), uji: const UjiDok()), huruf: 1.5, tema: [true]);
  gambar('u5-huruf-2', (p) => bukaChat(p, selesai()), huruf: 2, tema: [true]);
  gambar('u6-mendatar', (p) => bukaChat(p, bekerja()), ukuran: const Size(844, 390), tema: [true]);
  gambar('en-izin', (p) => bukaChat(p, bekerja()), en: true, tema: [true]);
}
