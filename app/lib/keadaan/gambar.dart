/// Gambar di dalam chat: yang dibaca agent dan yang dikirim pengguna. Diambil dari server hanya kalau akan terlihat, lalu disimpan sementara di HP.
library;

import 'dart:async';
import 'dart:collection';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';

import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import 'server.dart';

/// Gambar ke-[i] dari satu pesan ([e]) atau satu langkah ([call]).
@immutable
class AsalGambar {
  const AsalGambar({this.e, this.call, this.path, required this.i, this.ref, this.jalur});

  /// [path] untuk gambar di folder proyek.
  final String? e, call, path;
  final int i;

  /// Untuk yang baru dikirim dari HP ini: isinya sudah ada di sini.
  final String? ref, jalur;
  bool get diServer => e != null || call != null || path != null;
  String get kunci => path != null ? 'p:$path' : call != null ? 'c:$call:$i' : (e != null ? 'e:$e:$i' : 'r:$ref:$i');
  @override
  bool operator ==(Object o) => o is AsalGambar && o.e == e && o.call == call && o.path == path && o.i == i && o.ref == ref && o.jalur == jalur;
  @override
  int get hashCode => Object.hash(e, call, path, i, ref, jalur);
}

class PemuatGambar {
  PemuatGambar(this.server, {Directory? folder}) : _folder = folder ?? tempat();

  /// Folder sementara app, yang juga dibersihkan Android saat penyimpanannya hampir penuh.
  @visibleForTesting
  static Directory Function() tempat = () => Directory('${Directory.systemTemp.path}/gambar-chat');
  final Server server;
  final Directory _folder;

  /// Server lama belum bisa mengirimkan gambarnya; yang tampil hanya jumlahnya.
  bool get bisa => server.bisa.contains('image');

  static const _palingIngat = 24 * 1024 * 1024, _palingSimpan = 60 * 1024 * 1024;
  final _ingat = <String, Uint8List>{};
  int _besar = 0;
  final _jalan = <String, Future<Uint8List>>{};
  int _sibuk = 0;
  final _antre = Queue<Completer<void>>();

  void ingat(String kunci, Uint8List isi) {
    if (isi.length > _palingIngat ~/ 3) return;
    _besar += isi.length - (_ingat.remove(kunci)?.length ?? 0);
    _ingat[kunci] = isi;
    while (_besar > _palingIngat) {
      _besar -= _ingat.remove(_ingat.keys.first)!.length;
    }
  }

  static String _k(String chat, AsalGambar a, bool kecil) => '$chat|${a.kunci}|${kecil ? 'kecil' : 'utuh'}';

  /// Yang sudah ada di ingatan, supaya gambar yang digulir kembali tidak berkedip.
  Uint8List? segera(String chat, AsalGambar a, {bool kecil = false}) => _ambil(_k(chat, a, kecil)) ?? (a.ref == null ? null : _ambil('ref:${a.ref}:${a.i}')) ?? (kecil ? _ambil(_k(chat, a, false)) : null);
  Uint8List? _ambil(String k) {
    final x = _ingat.remove(k);
    return x == null ? null : _ingat[k] = x;
  }

  /// Menunggu sambungan kalau sedang putus. Melempar [GalatServer] kalau gambarnya memang tidak ada.
  Future<Uint8List> ambil(String chat, AsalGambar a, {bool kecil = false}) {
    final ada = segera(chat, a, kecil: kecil);
    if (ada != null) return SynchronousFuture(ada);
    final k = _k(chat, a, kecil);
    return _jalan[k] ??= _muat(chat, a, kecil, k).whenComplete(() {
      // Tidak dikembalikan: future ini akan menunggu dirinya sendiri.
      _jalan.remove(k)?.ignore();
    });
  }

  File _berkas(String k) => File('${_folder.path}/${sha1.convert(utf8.encode(k))}');

  Future<Uint8List> _muat(String chat, AsalGambar a, bool kecil, String k) async {
    if (a.jalur case final j?) {
      try {
        final isi = await File(j).readAsBytes();
        ingat('ref:${a.ref}:${a.i}', isi);
        return isi;
      } on FileSystemException {
        if (!a.diServer) rethrow;
      }
    }
    final f = _berkas(k);
    // Berkas proyek bisa berubah kapan saja, jadi tidak disimpan.
    if (a.path != null) return _unduh(chat, a, kecil);
    try {
      final isi = await f.readAsBytes();
      if (isi.isNotEmpty) {
        ingat(k, isi);
        return isi;
      }
    } on FileSystemException {
      // Belum pernah diambil.
    }
    if (_sibuk >= 2) {
      final c = Completer<void>();
      _antre.add(c);
      await c.future;
    }
    _sibuk++;
    try {
      final isi = await _unduh(chat, a, kecil);
      ingat(k, isi);
      unawaited(_simpan(f, isi));
      return isi;
    } finally {
      _sibuk--;
      if (_antre.isNotEmpty) _antre.removeFirst().complete();
    }
  }

  Future<Uint8List> _unduh(String chat, AsalGambar a, bool kecil) async {
    while (true) {
      try {
        final out = BytesBuilder(copy: false);
        var dari = 0, ukuran = 1;
        while (dari < ukuran) {
          final lanjut = {if (dari > 0) 'from': dari};
          final d = await (a.path != null
              ? server.minta('file.read', {'chat': chat, 'path': a.path, ...lanjut})
              : server.minta('image', {'chat': chat, 'e': ?(a.call == null ? a.e : null), 'call': ?a.call, 'i': a.i, if (kecil) 'small': true, ...lanjut})) as Isi;
          final data = d['data']! as String;
          ukuran = d['size']! as int;
          if (data.isEmpty) break;
          out.add(base64Decode(data));
          dari += data.length;
        }
        return out.takeBytes();
      } on Terputus {
        await _tunggu();
      }
    }
  }

  Future<void> _tunggu() {
    final c = Completer<void>();
    void lihat() {
      if (!server.tersambung) return;
      server.removeListener(lihat);
      c.complete();
    }

    if (server.tersambung) return Future<void>.delayed(const Duration(milliseconds: 200));
    server.addListener(lihat);
    return c.future;
  }

  Future<void> _simpan(File f, Uint8List isi) async {
    try {
      await _folder.create(recursive: true);
      final s = File('${f.path}.${isi.length}.baru');
      await s.writeAsBytes(isi);
      await s.rename(f.path);
      await _rapikan();
    } on FileSystemException {
      // Penyimpanan penuh: gambarnya tetap tampil, hanya tidak diingat.
    }
  }

  Future<List<(File, FileStat)>> _isi() async {
    try {
      return [await for (final x in _folder.list()) if (x is File) (x, await x.stat())];
    } on FileSystemException {
      return const [];
    }
  }

  Future<void> _rapikan() async {
    final semua = await _isi()..sort((a, b) => a.$2.modified.compareTo(b.$2.modified));
    var n = semua.fold(0, (a, x) => a + x.$2.size);
    for (final (f, s) in semua) {
      if (n <= _palingSimpan) break;
      n -= s.size;
      f.delete().ignore();
    }
  }

  Future<int> ukuran() async => (await _isi()).fold<int>(0, (a, x) => a + x.$2.size);

  Future<void> kosongkan() async {
    _ingat.clear();
    _besar = 0;
    try {
      await _folder.delete(recursive: true);
    } on FileSystemException {
      // Memang belum ada.
    }
  }
}

/// Jenis gambar menurut isinya, untuk disimpan atau dibagikan.
(String mime, String akhiran) jenisGambar(Uint8List b) => switch (b) {
      [0x89, 0x50, ...] => ('image/png', 'png'),
      [0x47, 0x49, 0x46, ...] => ('image/gif', 'gif'),
      [0x52, 0x49, 0x46, 0x46, ...] => ('image/webp', 'webp'),
      _ => ('image/jpeg', 'jpg'),
    };
