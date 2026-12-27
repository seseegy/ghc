/// Yang diminta app dari Android: kunci di chip, kabar jaringan, kamera, tautan masuk, dan layanan pairing.
library;

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:local_auth/local_auth.dart';

import 'data/simpanan.dart' show Foto;

class KabarJaringan {
  const KabarJaringan({required this.ada, this.id, this.siap = false});
  final bool ada, siap;
  final String? id;
}

/// Gambar kamera sebagai tekstur, dan putaran yang membuatnya tegak.
class Kamera {
  const Kamera(this.tekstur, this.lebar, this.tinggi, [this.putar = 0]);
  final int tekstur;
  final double lebar, tinggi;

  /// Seperempat putaran searah jarum jam.
  final int putar;
}

abstract class Hp {
  Future<Uint8List> kunciPublik();
  Future<Uint8List> tanda(Uint8List data);
  Future<void> hapusKunci();
  Future<String> nama();
  Future<String> folder();
  Stream<KabarJaringan> get jaringan;

  /// Tautan `griphub-code://` yang membuka app.
  Stream<String> get tautan;

  /// Tulisan dan gambar yang dibagikan dari app lain. Null di dalam daftar: gambar itu tidak bisa dibaca.
  Stream<({String teks, List<Foto?> foto})> get bagikan;

  /// Menjaga proses tetap hidup selama pengguna berpindah ke terminal saat pairing.
  Future<void> jagaPairing(bool nyala);
  Future<void> bukaAlamat(String url);

  /// Kode QR sebagai baris modul; benar berarti gelap.
  Future<List<List<bool>>> qr(String teks);

  /// Menyalakan kamera. Null kalau izinnya ditolak atau kameranya tidak bisa dipakai.
  Future<Kamera?> bukaKamera();

  /// Kode QR yang terbaca selama kamera menyala.
  Stream<String> get pindaian;
  Future<void> tutupKamera();

  /// Null kalau HP tidak punya kunci layar.
  Future<bool?> kunciLayar(String alasan);

  /// Menutupi isi app di daftar app terakhir (Android 13 ke atas).
  Future<void> rahasiakan(bool ya);

  /// Membuka pemilih gambar Android. Null di dalamnya: berkas itu tidak bisa dibaca.
  Future<List<Foto?>> pilihGambar(int paling);

  /// Memotret lewat app kamera milik HP. Null kalau izin kameranya ditolak; kosong kalau batal.
  Future<List<Foto?>?> potret();

  /// Apakah yang terakhir disalin di HP adalah gambar, tanpa membacanya.
  Future<bool> adaGambarTempelan();
  Future<List<Foto?>> gambarTempelan(int paling);

  /// Menyimpan gambar yang disisipkan dari papan ketik (content:// atau bytes). Null kalau tidak bisa dibaca.
  Future<Foto?> gambarDariUri(String uri);
  Future<Foto?> gambarDariBytes(Uint8List bytes);

  /// Membuka pemilih berkas Android. Null di dalamnya: berkas itu tidak bisa dibaca, atau terlalu besar.
  Future<List<Foto?>> pilihBerkas(int paling);

  /// Membuka menu bagikan Android untuk satu berkas.
  Future<void> bagikanBerkas(String nama, String mime, Uint8List isi);

  /// Menyimpan ke tempat yang dipilih pengguna. False kalau batal.
  Future<bool> simpanBerkas(String nama, String mime, Uint8List isi);

  /// Apakah Android mengizinkan notifikasi app ini.
  Future<bool> kabarBoleh();

  /// Meminta izinnya. Di Android 12 ke bawah tidak ada yang ditanyakan.
  Future<bool> kabarMinta();
  Future<void> kabarSetelan();

  /// Menampilkan atau mengganti notifikasi satu chat.
  Future<void> kabar(Map<String, Object?> isi);
  Future<void> tutupKabar(String chat);

  /// Kunci chat yang notifikasinya masih tampil.
  Future<List<String>> kabarAktif();

  /// Layanan di depan Android, supaya sambungannya tidak diputus selama app di belakang.
  Future<void> jagaKerja(bool nyala, {String judul = '', String isi = '', bool bangun = true, Map<String, Object?>? pulau});

  /// `tidak` (HP ini tidak punya), `dilarang`, atau `boleh`.
  Future<String> pulau();

  /// Menampilkan contoh-contoh itu bergantian di Hyper Island.
  Future<void> cobaPulau(List<Map<String, Object?>> contoh);

  /// Isi widget di layar utama: `judul`, `ket`, dan paling banyak tiga `baris`.
  Future<void> papan(Map<String, Object?> isi);

  /// Meminta Android menaruh widgetnya di layar utama. False kalau layar utamanya tidak bisa.
  Future<bool> pasangPapan();

  /// Pintasan ikon (`pintasan`), atau notifikasi ditekan (`aksi` null) atau salah satu tombolnya.
  Stream<Map<String, String?>> get aksiKabar;

  /// Menghapus salinan gambar selain yang masih ditunggu pesan di kotak keluar.
  Future<void> bersihkanGambar(Iterable<String> dipakai);

  /// Ikon ikut suasana (Draft 7; mati secara bawaan).
  Future<bool> ikonSuasanaAktif();
  Future<void> ikonSuasanaAtur(bool aktif);
  Future<String> ikonSuasanaCek(int hariDiam);

  /// Notifikasi pengingat lokal (Draft 10).
  Future<void> pengingat(Map<String, Object?> isi);
  Future<void> pengingatAtur(String jenis, bool nyala);
  Future<void> jadwalkanPengingat();

  /// Data tambahan untuk widget Aktivitas dan Kredit.
  Future<void> widgetAktivitas(Map<String, Object?> isi);
  Future<void> widgetKredit(Map<String, Object?> isi);
}

class HpAndroid implements Hp {
  static const _k = MethodChannel('griphub/hp');
  static const _j = EventChannel('griphub/jaringan'), _t = EventChannel('griphub/tautan');

  @override
  Future<Uint8List> kunciPublik() async => (await _k.invokeMethod<Uint8List>('kunci'))!;
  @override
  Future<Uint8List> tanda(Uint8List data) async => (await _k.invokeMethod<Uint8List>('tanda', data))!;
  @override
  Future<void> hapusKunci() => _k.invokeMethod('hapusKunci');
  @override
  Future<String> nama() async => (await _k.invokeMethod<String>('nama'))!;
  @override
  Future<String> folder() async => (await _k.invokeMethod<String>('folder'))!;
  @override
  late final Stream<KabarJaringan> jaringan = _j.receiveBroadcastStream().map((x) {
    final m = x as Map;
    return KabarJaringan(ada: m['id'] != null, id: m['id'] as String?, siap: m['siap'] == true);
  });
  @override
  late final Stream<String> tautan = _t.receiveBroadcastStream().cast<String>();
  @override
  late final Stream<({String teks, List<Foto?> foto})> bagikan = const EventChannel('griphub/bagikan').receiveBroadcastStream().map((x) => (teks: ((x as Map)['teks'] as String? ?? '').trim(), foto: _foto(x['gambar'] as List)));
  static List<Foto?> _foto(List<Object?>? l) => [for (final x in l ?? const <Object?>[]) x == null ? null : Foto.dari((x as Map).cast())];
  @override
  Future<void> jagaPairing(bool nyala) => _k.invokeMethod('jaga', nyala);
  @override
  Future<void> bukaAlamat(String url) => _k.invokeMethod('buka', url);

  @override
  Future<List<List<bool>>> qr(String teks) async {
    final b = (await _k.invokeMethod<Uint8List>('qr', teks))!;
    final n = b.first;
    return [for (var y = 0; y < n; y++) [for (var x = 0; x < n; x++) b[1 + y * n + x] == 1]];
  }

  @override
  Future<Kamera?> bukaKamera() async {
    final m = await _k.invokeMethod<Map<Object?, Object?>>('kamera');
    return m == null ? null : Kamera(m['tekstur']! as int, (m['lebar']! as int).toDouble(), (m['tinggi']! as int).toDouble(), m['putar']! as int);
  }

  static const _p = EventChannel('griphub/pindaian');
  @override
  late final Stream<String> pindaian = _p.receiveBroadcastStream().cast<String>();
  @override
  Future<void> tutupKamera() => _k.invokeMethod('tutupKamera');

  @override
  Future<List<Foto?>> pilihGambar(int paling) async => _foto(await _k.invokeListMethod<Object?>('gambar', paling));
  @override
  Future<List<Foto?>?> potret() async {
    final l = await _k.invokeListMethod<Object?>('potret');
    return l == null ? null : _foto(l);
  }

  @override
  Future<bool> adaGambarTempelan() async => await _k.invokeMethod<bool>('adaTempelan') ?? false;
  @override
  Future<List<Foto?>> gambarTempelan(int paling) async => _foto(await _k.invokeListMethod<Object?>('tempelan', paling));
  @override
  Future<Foto?> gambarDariUri(String uri) async {
    final m = await _k.invokeMethod<Map<Object?, Object?>>('gambarUri', uri);
    return m == null ? null : Foto.dari(m.cast());
  }
  @override
  Future<Foto?> gambarDariBytes(Uint8List bytes) async {
    final m = await _k.invokeMethod<Map<Object?, Object?>>('gambarBytes', bytes);
    return m == null ? null : Foto.dari(m.cast());
  }
  @override
  Future<List<Foto?>> pilihBerkas(int paling) async => _foto(await _k.invokeListMethod<Object?>('berkas', paling));
  @override
  Future<void> bagikanBerkas(String nama, String mime, Uint8List isi) => _k.invokeMethod('bagikanBerkas', {'nama': nama, 'mime': mime, 'isi': isi});
  @override
  Future<bool> simpanBerkas(String nama, String mime, Uint8List isi) async => await _k.invokeMethod<bool>('simpanBerkas', {'nama': nama, 'mime': mime, 'isi': isi}) ?? false;
  @override
  Future<bool> kabarBoleh() async => await _k.invokeMethod<bool>('kabarBoleh') ?? false;
  @override
  Future<bool> kabarMinta() async => await _k.invokeMethod<bool>('kabarMinta') ?? false;
  @override
  Future<void> kabarSetelan() => _k.invokeMethod('kabarSetelan');
  @override
  Future<void> kabar(Map<String, Object?> isi) => _k.invokeMethod('kabar', isi);
  @override
  Future<void> tutupKabar(String chat) => _k.invokeMethod('tutupKabar', chat);
  @override
  Future<bool> pasangPapan() async => await _k.invokeMethod<bool>('pasangPapan') ?? false;
  @override
  Future<void> papan(Map<String, Object?> isi) => _k.invokeMethod('papan', isi);
  @override
  Future<List<String>> kabarAktif() async => await _k.invokeListMethod<String>('kabarAktif') ?? const [];
  @override
  Future<void> jagaKerja(bool nyala, {String judul = '', String isi = '', bool bangun = true, Map<String, Object?>? pulau}) => _k.invokeMethod('jagaKerja', {'nyala': nyala, 'judul': judul, 'isi': isi, 'bangun': bangun, 'pulau': pulau});
  @override
  Future<String> pulau() async => await _k.invokeMethod<String>('pulau') ?? 'tidak';
  @override
  Future<void> cobaPulau(List<Map<String, Object?>> contoh) => _k.invokeMethod('pulauCoba', contoh);
  @override
  late final Stream<Map<String, String?>> aksiKabar = const EventChannel('griphub/aksi').receiveBroadcastStream().map((x) => (x as Map).cast<String, String?>());
  @override
  Future<void> bersihkanGambar(Iterable<String> dipakai) => _k.invokeMethod('bersihkanGambar', dipakai.toList());

  @override
  Future<void> rahasiakan(bool ya) => _k.invokeMethod('rahasia', ya);
  @override
  Future<bool> ikonSuasanaAktif() async => await _k.invokeMethod<bool>('ikonSuasanaAktif') ?? false;
  @override
  Future<void> ikonSuasanaAtur(bool aktif) => _k.invokeMethod('ikonSuasanaAtur', aktif);
  @override
  Future<String> ikonSuasanaCek(int hariDiam) async => await _k.invokeMethod<String>('ikonSuasanaCek', hariDiam) ?? 'semangat';
  @override
  Future<void> pengingat(Map<String, Object?> isi) => _k.invokeMethod('pengingat', isi);
  @override
  Future<void> pengingatAtur(String jenis, bool nyala) => _k.invokeMethod('pengingatAtur', {'jenis': jenis, 'nyala': nyala});
  @override
  Future<void> jadwalkanPengingat() => _k.invokeMethod('jadwalkanPengingat');
  @override
  Future<void> widgetAktivitas(Map<String, Object?> isi) => _k.invokeMethod('widgetAktivitas', isi);
  @override
  Future<void> widgetKredit(Map<String, Object?> isi) => _k.invokeMethod('widgetKredit', isi);

  @override
  Future<bool?> kunciLayar(String alasan) async {
    final a = LocalAuthentication();
    try {
      if (!await a.isDeviceSupported()) return null;
      return await a.authenticate(localizedReason: alasan);
    } on LocalAuthException catch (e) {
      return e.code == LocalAuthExceptionCode.noCredentialsSet ? null : false;
    } on PlatformException {
      return false;
    }
  }
}
