/// Panduan yang ikut di dalam app: `docs/app.md` dan terjemahannya, dibagi menurut judul `##` supaya bisa dibuka per
/// bagian, dicari, dan dirujuk dari layar lain.
library;

import 'package:flutter/services.dart';

import 'uraian.dart';

/// Bagian yang dibuka tombol bantuan di layar lain, dengan jangkar judulnya di panduan Indonesia dan Inggris.
enum Topik {
  menyambungkan('menyambungkan', 'connecting'),
  izin('menjawab-izin', 'answering-permissions'),
  tinjau('meninjau-undo-dan-git', 'reviewing-undo-and-git'),
  model('biaya-dan-model', 'cost-and-models'),
  server('yang-harus-dinyalakan-di-server', 'what-to-turn-on-at-the-server'),
  pengingat('pengingat', 'reminders'),
  cadangan('backup-chat', 'backing-up-chats'),
  masalah('kalau-ada-masalah', 'when-something-is-wrong');

  const Topik(this._id, this._en);
  final String _id, _en;
  String jangkar(bool id) => id ? _id : _en;
}

const _docs = 'https://github.com/seseegy/ghc/blob/main/docs/';

/// Tautan ke bagian lain di panduan yang sama. Pengurai hanya mengenal alamat web, jadi jangkarnya dititipkan di sini.
const _dalam = 'https://panduan.invalid/#';

/// Jangkar yang ditunjuk [tautan], atau null kalau itu alamat web biasa.
String? jangkarDari(String tautan) => tautan.startsWith(_dalam) ? tautan.substring(_dalam.length) : null;

/// Sama dengan jangkar judul di GitHub.
String jangkarJudul(String judul) => judul.toLowerCase().replaceAll(RegExp(r'[^\p{L}\p{N}\s_-]', unicode: true), '').trim().replaceAll(' ', '-');

class Bagian {
  Bagian(this.judul, String isi) : jangkar = jangkarJudul(judul), blok = uraikan(isi);
  final String judul, jangkar;
  final List<Blok> blok;

  /// Tulisan setiap blok, satu baris per baris tabel.
  late final List<List<String>> _baris = [for (final b in blok) [for (final x in b.polos.split('\n')) if (x.trim().isNotEmpty) x.trim().replaceAll(RegExp(r'\s*\t\s*'), ' · ')]];
}

/// Satu hasil pencarian: [blok] yang memuatnya, dan [cuplikan] barisnya. Kosong kalau yang cocok hanya judulnya.
typedef Temuan = ({Bagian bagian, int blok, String cuplikan});

class Panduan {
  Panduan._(this.bagian, this.griphub);

  final List<Bagian> bagian;

  /// Versi `griphub` yang dijelaskan panduan ini, jadi juga yang disarankan di server.
  final String griphub;

  static final _siap = <String, Panduan>{};

  /// Null selama belum pernah dibaca.
  static Panduan? siap(bool id) => _siap[_berkas(id)];
  static String _berkas(bool id) => id ? 'bantuan/app.md' : 'bantuan/app.en.md';
  static Future<Panduan> muat(bool id) async => _siap[_berkas(id)] ??= Panduan.urai(await rootBundle.loadString(_berkas(id)));

  factory Panduan.urai(String md) {
    final hasil = <Bagian>[], isi = StringBuffer(), pembuka = StringBuffer();
    String? judul;
    var pagar = false;
    void tutup() {
      if (judul != null) hasil.add(Bagian(judul, '$isi'));
      isi.clear();
    }

    for (final b in _tautan(md).split('\n')) {
      if (b.trimLeft().startsWith('```')) pagar = !pagar;
      if (!pagar && b.startsWith('## ')) {
        tutup();
        judul = b.substring(3).trim();
      } else {
        (judul == null ? pembuka : isi).writeln(b);
      }
    }
    tutup();
    return Panduan._(hasil, RegExp(r'`griphub` (\d+\.\d+\.\d+)').firstMatch('$pembuka')?[1] ?? '0.0.0');
  }

  static String _tautan(String md) => md.replaceAllMapped(RegExp(r'\]\((?!https?://)([^)\s]+)\)'), (m) {
        final x = m[1]!;
        return x.startsWith('#') ? ']($_dalam${x.substring(1)})' : '](${Uri.parse(_docs).resolve(x)})';
      });

  /// Bagian dengan jangkar itu, dan blok tempat mulai membacanya. Judul kecil (`###`) juga punya jangkar.
  ({Bagian bagian, int blok})? cariJangkar(String jangkar) {
    for (final b in bagian) {
      if (b.jangkar == jangkar) return (bagian: b, blok: 0);
      final i = b.blok.indexWhere((x) => x is Judul && jangkarJudul(x.polos) == jangkar);
      if (i >= 0) return (bagian: b, blok: i);
    }
    return null;
  }

  /// Bagian yang memuat semua kata di [tulisan], yang judulnya cocok lebih dulu.
  List<Temuan> cari(String tulisan) {
    final kata = [for (final x in tulisan.toLowerCase().split(RegExp(r'\s+'))) if (x.isNotEmpty) x];
    if (kata.isEmpty) return const [];
    final judul = <Temuan>[], isi = <Temuan>[];
    for (final b in bagian) {
      final nama = b.judul.toLowerCase();
      if (!kata.every((k) => nama.contains(k) || b._baris.any((l) => l.any((x) => x.toLowerCase().contains(k))))) continue;
      var (terbaik, blok, cuplikan) = (0, 0, '');
      for (final (i, l) in b._baris.indexed) {
        for (final x in l) {
          final n = kata.where(x.toLowerCase().contains).length;
          if (n > terbaik) (terbaik, blok, cuplikan) = (n, i, x);
        }
      }
      final kena = kata.every(nama.contains);
      (kena ? judul : isi).add((bagian: b, blok: kena ? 0 : blok, cuplikan: _potong(cuplikan, kata)));
    }
    return [...judul, ...isi];
  }

  /// Paling panjang dua baris di HP, dengan kata yang dicari tetap terlihat.
  static String _potong(String x, List<String> kata) {
    const lebar = 110;
    if (x.length <= lebar) return x;
    final di = kata.map(x.toLowerCase().indexOf).where((i) => i >= 0).fold(x.length, (a, b) => a < b ? a : b);
    var awal = di <= lebar ~/ 2 ? 0 : x.indexOf(' ', di - lebar ~/ 2) + 1;
    if (awal > di) awal = di;
    final akhir = awal + lebar >= x.length ? x.length : x.lastIndexOf(' ', awal + lebar);
    return '${awal > 0 ? '… ' : ''}${x.substring(awal, akhir <= awal ? x.length : akhir)}${akhir < x.length ? ' …' : ''}';
  }
}
