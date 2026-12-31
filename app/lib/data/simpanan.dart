/// Simpanan di HP: satu berkas SQLite bawaan sistem. Hanya salinan; yang asli selalu di server. Kunci SSH tidak pernah
/// ada di sini.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:isolate';

import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:sqflite/sqflite.dart';

import '../keadaan/uraian.dart';
import '../protokol/pesan.dart';
import '../sambungan/server.dart';

class ServerKenal {
  const ServerKenal({required this.nama, required this.tujuan, required this.perangkat, required this.namaHp});
  final String nama, perangkat, namaHp;
  final Tujuan tujuan;
  ServerKenal ganti({String? nama, Tujuan? tujuan}) => ServerKenal(nama: nama ?? this.nama, tujuan: tujuan ?? this.tujuan, perangkat: perangkat, namaHp: namaHp);
}

/// Gambar atau berkas yang akan dikirim. Salinannya milik app sampai pesannya diterima server.
class Foto {
  const Foto({required this.sha, required this.mime, required this.ukuran, required this.jalur, this.nama, this.dicoret = false});
  Foto.dari(Map<String, Object?> j) : sha = j['sha']! as String, mime = j['mime']! as String, ukuran = j['size']! as int, jalur = j['path']! as String, nama = j['name'] as String?, dicoret = j['drawn'] == true;
  final String sha, mime, jalur;
  final int ukuran;

  /// Hanya untuk berkas yang bukan gambar.
  final String? nama;
  bool get berkas => nama != null;

  /// Sudah dicoret di app ini, untuk tandanya di kolom tulis.
  final bool dicoret;
  Isi toJson() => {'sha': sha, 'mime': mime, 'size': ukuran, 'path': jalur, 'name': ?nama, if (dicoret) 'drawn': true};
}

/// Pesan yang ditulis di HP ini. Disimpan sebelum dikirim, dan baru dihapus setelah server menyatakan menyimpannya.
class Pesanan {
  Pesanan({required this.ref, required this.teks, required this.dibuat, this.chat, this.cara = 'steer', this.folder, this.model, this.berpikir, this.mode, this.bersama = false, this.lanjut = false, this.foto = const []});
  final String ref, teks;
  final int dibuat;

  /// Null: chat baru di [folder]. Pesan berikutnya untuk chat yang belum ada memakai `baru:<ref pertama>`.
  String? chat;
  final String cara;
  final String? folder, model, berpikir, mode;

  /// Pengguna sudah setuju folder ini dipakai dua chat.
  bool bersama;

  /// Bukan pesan baru, tetapi "Lanjutkan" setelah giliran terputus.
  final bool lanjut;

  /// Gambar yang ikut dikirim. Berkasnya tetap di HP sampai pesannya diterima server.
  final List<Foto> foto;
  bool mengunggah = false;

  /// Bagian lampirannya yang sudah sampai di server, selagi diunggah. Null: belum perlu disebut.
  int? persen;

  /// Tidak disimpan: sedang dikirim, sudah diterima, atau ditolak.
  bool dikirim = false, diterima = false;
  String get kunciChat => chat ?? 'baru:$ref';

  Isi toJson() => {'folder': ?folder, 'model': ?model, 'thinking': ?berpikir, 'mode': ?mode, if (bersama) 'shared': true, if (lanjut) 'lanjut': true, if (foto.isNotEmpty) 'images': [for (final f in foto) f.toJson()]};
  static Pesanan dari(Map<String, Object?> b) {
    final j = jsonDecode(b['lain']! as String) as Map<String, Object?>;
    return Pesanan(
      ref: b['ref']! as String, chat: b['chat'] as String?, teks: b['teks']! as String, dibuat: b['dibuat']! as int, cara: b['cara']! as String, //
      folder: j['folder'] as String?, model: j['model'] as String?, berpikir: j['thinking'] as String?, mode: j['mode'] as String?, bersama: j['shared'] == true, lanjut: j['lanjut'] == true,
      foto: [for (final f in j['images'] as List? ?? const []) Foto.dari((f as Map).cast())],
    );
  }
}

typedef EntriSimpan = ({List<Entri> entri, Map<String, (String, List<Blok>)> uraian});

class Simpanan {
  Simpanan._(this._db);
  final Database _db;

  static const versi = 1;
  static const entriPerChat = 200;
  static const _batasByte = 50 * 1024 * 1024;

  static Future<Simpanan> buka(DatabaseFactory f, String berkas) async {
    Future<Database> coba() => f.openDatabase(
          berkas,
          options: OpenDatabaseOptions(
            version: versi,
            onConfigure: (d) async {
              await d.rawQuery('PRAGMA journal_mode = WAL');
              await d.rawQuery('PRAGMA synchronous = NORMAL');
            },
            onCreate: (d, _) async {
              final b = d.batch();
              for (final s in const [
                'CREATE TABLE server (id INTEGER PRIMARY KEY CHECK (id = 1), nama TEXT NOT NULL, alamat TEXT NOT NULL, port INTEGER NOT NULL, akun TEXT NOT NULL, host TEXT NOT NULL, perangkat TEXT NOT NULL, namaHp TEXT NOT NULL)',
                'CREATE TABLE chat (id TEXT PRIMARY KEY, waktu INTEGER NOT NULL, baris TEXT NOT NULL, dibuka INTEGER NOT NULL DEFAULT 0)',
                'CREATE TABLE entri (chat TEXT NOT NULL, urut INTEGER NOT NULL, id TEXT NOT NULL, isi TEXT NOT NULL, PRIMARY KEY (chat, urut)) WITHOUT ROWID',
                'CREATE UNIQUE INDEX entri_id ON entri (chat, id)',
                'CREATE TABLE keluar (ref TEXT PRIMARY KEY, chat TEXT, dibuat INTEGER NOT NULL, cara TEXT NOT NULL, teks TEXT NOT NULL, lain TEXT NOT NULL)',
                'CREATE TABLE setelan (kunci TEXT PRIMARY KEY, nilai TEXT NOT NULL)',
              ]) {
                b.execute(s);
              }
              await b.commit(noResult: true);
            },
          ),
        );
    try {
      return Simpanan._(await coba());
    } on DatabaseException {
      // Berkasnya rusak. Isinya hanya salinan, kecuali nama server, jadi mulai lagi lebih baik daripada app yang tidak terbuka.
      await f.deleteDatabase(berkas);
      return Simpanan._(await coba());
    }
  }

  // --- tulisan yang dikumpulkan ---

  final _antre = <void Function(Batch)>[];
  Timer? _jam;
  Future<void> _tulisan = Future.value();

  void _nanti(void Function(Batch) f) {
    _antre.add(f);
    if (_antre.length >= 50) {
      unawaited(siram());
    } else {
      _jam ??= Timer(const Duration(milliseconds: 500), siram);
    }
  }

  /// Menulis semua yang masih menunggu, misalnya saat app pergi ke belakang.
  Future<void> siram() {
    _jam?.cancel();
    _jam = null;
    if (_antre.isEmpty) return _tulisan;
    final semua = List.of(_antre);
    _antre.clear();
    return _tulisan = _tulisan.catchError((_) {}).then((_) async {
      final b = _db.batch();
      for (final f in semua) {
        f(b);
      }
      await b.commit(noResult: true, continueOnError: true);
    });
  }

  // --- server ---

  Future<ServerKenal?> server() async {
    final b = await _db.query('server');
    if (b.isEmpty) return null;
    final x = b.first;
    return ServerKenal(nama: x['nama']! as String, perangkat: x['perangkat']! as String, namaHp: x['namaHp']! as String, tujuan: Tujuan(alamat: x['alamat']! as String, port: x['port']! as int, akun: x['akun']! as String, host: x['host']! as String));
  }

  Future<void> simpanServer(ServerKenal s) => _db.insert('server', {'id': 1, 'nama': s.nama, 'alamat': s.tujuan.alamat, 'port': s.tujuan.port, 'akun': s.tujuan.akun, 'host': s.tujuan.host, 'perangkat': s.perangkat, 'namaHp': s.namaHp}, conflictAlgorithm: ConflictAlgorithm.replace);

  /// Besar berkas simpanan di HP ini, dalam byte.
  Future<int> ukuran() async {
    await siram();
    final [h, u, kosong] = [for (final p in const ['page_count', 'page_size', 'freelist_count']) (await _db.rawQuery('PRAGMA $p')).first.values.first! as int];
    return (h - kosong) * u;
  }

  /// Membuang salinan isi chat. Daftar chat, draf, dan pesan yang belum terkirim tetap.
  Future<void> kosongkan() async {
    await siram();
    await _db.delete('entri');
    await _db.execute('VACUUM');
    await _db.rawQuery('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  /// Dicabut, atau menyambung ke server lain: semua yang berasal dari server lama hilang. Setelan tampilan tetap.
  Future<void> hapusSemua() async {
    _antre.clear();
    _jam?.cancel();
    _jam = null;
    await _tulisan.catchError((_) {});
    final b = _db.batch();
    for (final t in const ['server', 'chat', 'entri', 'keluar']) {
      b.delete(t);
    }
    b.delete('setelan', where: "kunci LIKE 'draf:%' OR kunci LIKE 'baru:%' OR kunci LIKE 'lihat:%'");
    await b.commit(noResult: true);
    // Halaman yang dihapus masih ada di berkasnya sampai dirapikan.
    await _db.execute('VACUUM');
    await _db.rawQuery('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  // --- daftar chat ---

  Future<List<BarisChat>> chat() async => [for (final x in await _db.query('chat', columns: ['baris'], orderBy: 'waktu DESC', limit: 300)) BarisChat(jsonDecode(x['baris']! as String) as Isi)];

  void simpanBaris(BarisChat b) => _nanti((x) => x.rawInsert('INSERT INTO chat (id, waktu, baris) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET waktu = excluded.waktu, baris = excluded.baris', [b.chat, b.waktu, jsonEncode(b.j)]));

  void hapusChat(String chat) => _nanti((x) {
        x
          ..delete('chat', where: 'id = ?', whereArgs: [chat])
          ..delete('entri', where: 'chat = ?', whereArgs: [chat])
          ..delete('setelan', where: 'kunci IN (?, ?)', whereArgs: ['draf:$chat', 'lihat:$chat']);
      });

  // --- isi chat ---

  Future<EntriSimpan> entri(String chat) async {
    await siram();
    final b = await _db.query('entri', columns: ['isi'], where: 'chat = ?', whereArgs: [chat], orderBy: 'urut');
    if (b.isEmpty) return (entri: <Entri>[], uraian: const <String, (String, List<Blok>)>{});
    final isi = [for (final x in b) x['isi']! as String];
    _nanti((x) => x.rawUpdate('UPDATE chat SET dibuka = ? WHERE id = ?', [DateTime.now().millisecondsSinceEpoch, chat]));
    return Isolate.run(() => _urai(isi));
  }

  static EntriSimpan _urai(List<String> isi) {
    final entri = <Entri>[];
    final uraian = <String, (String, List<Blok>)>{};
    for (final s in isi) {
      final e = Entri(jsonDecode(s) as Isi);
      entri.add(e);
      for (final (i, b) in e.isi.indexed) {
        if (b.k == 'text') uraian['${e.e}:$i'] = (b.md, uraikan(b.md));
      }
    }
    return (entri: entri, uraian: uraian);
  }

  void simpanEntri(String chat, String id, String mentah) => _nanti((x) {
        // Entri yang datang lagi menimpa isinya, tetapi tempatnya tetap.
        x.rawInsert(
          'INSERT INTO entri (chat, urut, id, isi) VALUES (?1, (SELECT coalesce(max(urut), 0) + 1 FROM entri WHERE chat = ?1), ?2, ?3) ON CONFLICT (chat, id) DO UPDATE SET isi = excluded.isi',
          [chat, id, mentah],
        );
      });

  void rapikanEntri(String chat) => _nanti((x) => x.rawDelete('DELETE FROM entri WHERE chat = ?1 AND urut <= (SELECT max(urut) FROM entri WHERE chat = ?1) - $entriPerChat', [chat]));

  /// Membuang entri sesudah [ujung]; null berarti semuanya.
  void potong(String chat, String? ujung) => _nanti((x) => ujung == null
      ? x.delete('entri', where: 'chat = ?', whereArgs: [chat])
      : x.rawDelete('DELETE FROM entri WHERE chat = ?1 AND urut > coalesce((SELECT urut FROM entri WHERE chat = ?1 AND id = ?2), -1)', [chat, ujung]));

  /// Simpanan yang terlalu besar membuang isi chat yang paling lama tidak dibuka.
  Future<void> batasi() async {
    final [h, u] = [for (final p in const ['page_count', 'page_size']) (await _db.rawQuery('PRAGMA $p')).first.values.first! as int];
    if (h * u < _batasByte) return;
    final b = await _db.rawQuery('SELECT chat, sum(length(isi)) AS n FROM entri LEFT JOIN chat ON chat.id = entri.chat GROUP BY entri.chat ORDER BY coalesce(chat.dibuka, 0)');
    var lebih = h * u - _batasByte * 3 ~/ 4;
    for (final x in b) {
      if (lebih <= 0) break;
      await _db.delete('entri', where: 'chat = ?', whereArgs: [x['chat']]);
      lebih -= x['n']! as int;
    }
    await _db.execute('VACUUM');
  }

  // --- kotak keluar: langsung ditulis, tidak dikumpulkan ---

  Future<List<Pesanan>> keluar() async => [for (final x in await _db.query('keluar', orderBy: 'dibuat, rowid')) Pesanan.dari(x)];

  /// Pesan masuk kotak keluar dan hilang dari draf dalam satu tulisan: app yang mati di sini tidak kehilangan, dan tidak
  /// pula menampilkannya dua kali.
  Future<void> pindahKeluar(Pesanan p) async {
    final b = _db.batch()
      ..insert('keluar', _barisKeluar(p), conflictAlgorithm: ConflictAlgorithm.replace)
      ..delete('setelan', where: 'kunci = ?', whereArgs: ['draf:${p.kunciChat}']);
    await b.commit(noResult: true);
  }

  static Map<String, Object?> _barisKeluar(Pesanan p) => {'ref': p.ref, 'chat': p.chat, 'dibuat': p.dibuat, 'cara': p.cara, 'teks': p.teks, 'lain': jsonEncode(p.toJson())};

  Future<void> simpanKeluar(Pesanan p) => _db.insert('keluar', _barisKeluar(p), conflictAlgorithm: ConflictAlgorithm.replace);

  Future<void> hapusKeluar(String ref) => _db.delete('keluar', where: 'ref = ?', whereArgs: [ref]);

  // --- setelan dan draf ---

  Future<Map<String, String>> setelan() async => {for (final x in await _db.query('setelan', where: "kunci NOT LIKE 'draf:%' AND kunci NOT LIKE 'lihat:%'")) x['kunci']! as String: x['nilai']! as String};

  void simpanSetelan(String kunci, String? nilai) => _nanti((x) => nilai == null || nilai.isEmpty ? x.delete('setelan', where: 'kunci = ?', whereArgs: [kunci]) : x.insert('setelan', {'kunci': kunci, 'nilai': nilai}, conflictAlgorithm: ConflictAlgorithm.replace));

  Future<String?> satu(String kunci) async {
    final b = await _db.query('setelan', where: 'kunci = ?', whereArgs: [kunci]);
    return b.isEmpty ? null : b.first['nilai']! as String;
  }

  Future<String> draf(String chat) async {
    await siram();
    final b = await _db.query('setelan', where: 'kunci = ?', whereArgs: ['draf:$chat']);
    return b.isEmpty ? '' : b.first['nilai']! as String;
  }

  /// Chat → draf. Pesan untuk chat yang belum ada di server tidak termasuk.
  Future<Map<String, String>> semuaDraf() async {
    await siram();
    return {for (final x in await _db.query('setelan', where: "kunci LIKE 'draf:%' AND kunci NOT LIKE 'draf:baru:%'")) (x['kunci']! as String).substring(5): x['nilai']! as String};
  }

  void simpanDraf(String chat, String teks) => simpanSetelan('draf:$chat', teks);

  /// App dimatikan sistem: yang belum ditulis hilang.
  @visibleForTesting
  Future<void> matikan() async {
    _jam?.cancel();
    _antre.clear();
    await _tulisan.catchError((_) {});
    await _db.close();
  }

  Future<void> tutup() async {
    await siram();
    await _db.close();
  }
}
