/// Yang diminta app dari Android: kunci di chip, kabar jaringan, kamera, tautan masuk, dan layanan pairing.
library;

import 'dart:async';
import 'dart:convert';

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

/// Satu widget di layar utama HP. [atur] berisi yang dipilih saat memasangnya, dan null kalau belum dipilih.
class PapanTerpasang {
  const PapanTerpasang(this.id, this.jenis, [this.atur]);
  final int id;
  final String jenis;
  final Map<String, Object?>? atur;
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

  /// Gambar yang disisipkan keyboard, dari alamat `content://`-nya. Null: tidak bisa dibaca.
  Future<Foto?> gambarDariUri(String uri);

  /// Sama, dari isinya. Dibuat ulang seperti gambar lain, jadi lokasi dan data kameranya tidak ikut.
  Future<Foto?> gambarDariIsi(Uint8List isi);

  /// Membuka pemilih berkas Android. Null di dalamnya: berkas itu tidak bisa dibaca, atau terlalu besar.
  Future<List<Foto?>> pilihBerkas(int paling);

  /// Membuka menu bagikan Android untuk satu berkas.
  Future<void> bagikanBerkas(String nama, String mime, Uint8List isi);

  /// Membuka menu bagikan Android untuk sepotong tulisan, misalnya alamat.
  Future<void> bagikanTeks(String teks);

  /// Menyimpan ke tempat yang dipilih pengguna. False kalau batal.
  Future<bool> simpanBerkas(String nama, String mime, Uint8List isi);

  /// Versi Android, dan `bebas`, `biasa`, atau `dibatasi` untuk pemakaian baterai di belakang.
  Future<({String android, String baterai})> keadaanHp();

  /// Halaman app ini di setelan Android, tempat baterainya diatur.
  Future<void> setelanApp();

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

  /// Kapan paling cepat app dibangunkan untuk menanyakan hasil pesan terjadwal. Null membatalkannya.
  Future<void> periksaJadwal(int? pada);

  /// Yang dibangunkan itu sudah selesai, jadi Android boleh menidurkannya lagi.
  Future<void> periksaUsai();

  /// Menampilkan satu pengingat (`keadaan/pengatur_ingat.dart`), sebagai JSON.
  Future<void> ingat(String isi);

  /// [cek]: kapan paling cepat app diminta menghitung pengingatnya lagi. [siap]: pengingat yang isinya sudah pasti, JSON,
  /// dan ditampilkan Android tepat waktu walau app mati. Menggantikan yang dipasang sebelumnya.
  Future<void> aturIngat(int? cek, String siap);

  /// Yang terjadi pada pengingat selagi app mati: `tampil|kunci|waktu`, `tunda|kunci|sampai`, atau `mati|jenis`.
  Future<List<String>> aksiIngat();
  Future<void> tutupIngat(String kunci);

  /// Hitungan yang diminta [aturIngat] sudah selesai.
  Future<void> ingatUsai();

  /// Ikon app yang sedang aktif, dan kapan terakhir berganti ke yang lebih lesu ([turun]) atau lebih segar ([naik]). 0: belum pernah.
  Future<({String kini, int turun, int naik})> ikon();

  /// Ikon yang diinginkan. Android menukarnya setelah app ditinggalkan; [segera] tanpa menunggu lama. [cek]: kapan paling
  /// cepat app diminta menghitung suasananya lagi. Null: tidak perlu lagi.
  Future<void> aturIkon(String mau, {bool segera = false, int? cek});

  /// `tidak` (HP ini tidak punya), `dilarang`, atau `boleh`.
  Future<String> pulau();

  /// Menampilkan contoh-contoh itu bergantian di Hyper Island.
  Future<void> cobaPulau(List<Map<String, Object?>> contoh);

  /// Isi semua widget di layar utama (`keadaan/papan.dart`). Yang menggambarnya Android, juga setelah app ditutup.
  Future<void> papan(Map<String, Object?> isi);

  /// Apakah layar utama HP ini menerima widget yang dipasang dari dalam app.
  Future<bool> papanBisa();

  /// Meminta Android menaruh satu widget di layar utama, dengan pilihannya. False kalau layar utamanya tidak bisa.
  Future<bool> pasangPapan(String jenis, [Map<String, Object?>? atur]);

  /// Widget yang terpasang, dengan pilihannya masing-masing.
  Future<List<PapanTerpasang>> papanTerpasang();
  Future<void> aturPapan(int id, Map<String, Object?> atur);

  /// App ke belakang, jadi yang tampil layar utama HP.
  Future<void> keLayarUtama();

  /// Pintasan ikon (`pintasan`), atau notifikasi ditekan (`aksi` null) atau salah satu tombolnya.
  Stream<Map<String, String?>> get aksiKabar;

  /// Menghapus salinan gambar selain yang masih ditunggu pesan di kotak keluar.
  Future<void> bersihkanGambar(Iterable<String> dipakai);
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
  Future<Foto?> gambarDariUri(String uri) async => _foto([await _k.invokeMethod<Object?>('gambarUri', uri)]).single;
  @override
  Future<Foto?> gambarDariIsi(Uint8List isi) async => _foto([await _k.invokeMethod<Object?>('gambarIsi', isi)]).single;
  @override
  Future<List<Foto?>> pilihBerkas(int paling) async => _foto(await _k.invokeListMethod<Object?>('berkas', paling));
  @override
  Future<void> bagikanBerkas(String nama, String mime, Uint8List isi) => _k.invokeMethod('bagikanBerkas', {'nama': nama, 'mime': mime, 'isi': isi});
  @override
  Future<void> bagikanTeks(String teks) => _k.invokeMethod('bagikanTeks', teks);
  @override
  Future<bool> simpanBerkas(String nama, String mime, Uint8List isi) async => await _k.invokeMethod<bool>('simpanBerkas', {'nama': nama, 'mime': mime, 'isi': isi}) ?? false;
  @override
  Future<({String android, String baterai})> keadaanHp() async {
    final m = (await _k.invokeMapMethod<String, String>('keadaanHp'))!;
    return (android: m['android']!, baterai: m['baterai']!);
  }

  @override
  Future<void> setelanApp() => _k.invokeMethod('setelanApp');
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
  Future<bool> papanBisa() async => await _k.invokeMethod<bool>('papanBisa') ?? false;
  @override
  Future<bool> pasangPapan(String jenis, [Map<String, Object?>? atur]) async => await _k.invokeMethod<bool>('pasangPapan', {'jenis': jenis, 'atur': atur == null ? null : jsonEncode(atur)}) ?? false;
  @override
  Future<List<PapanTerpasang>> papanTerpasang() async => [for (final x in await _k.invokeListMethod<Map<Object?, Object?>>('papanTerpasang') ?? const []) PapanTerpasang(x['id']! as int, x['jenis']! as String, switch (x['atur']) { final String s => (jsonDecode(s) as Map).cast(), _ => null })];
  @override
  Future<void> aturPapan(int id, Map<String, Object?> atur) => _k.invokeMethod('aturPapan', {'id': id, 'atur': jsonEncode(atur)});
  @override
  Future<void> keLayarUtama() => _k.invokeMethod('keLayarUtama');
  @override
  Future<void> papan(Map<String, Object?> isi) => _k.invokeMethod('papan', isi);
  @override
  Future<List<String>> kabarAktif() async => await _k.invokeListMethod<String>('kabarAktif') ?? const [];
  @override
  Future<void> jagaKerja(bool nyala, {String judul = '', String isi = '', bool bangun = true, Map<String, Object?>? pulau}) => _k.invokeMethod('jagaKerja', {'nyala': nyala, 'judul': judul, 'isi': isi, 'bangun': bangun, 'pulau': pulau});
  @override
  Future<void> periksaJadwal(int? pada) => _k.invokeMethod('periksaJadwal', pada);
  @override
  Future<void> periksaUsai() => _k.invokeMethod('periksaUsai');
  @override
  Future<void> ingat(String isi) => _k.invokeMethod('ingat', isi);
  @override
  Future<void> aturIngat(int? cek, String siap) => _k.invokeMethod('aturIngat', {'cek': cek, 'siap': siap});
  @override
  Future<List<String>> aksiIngat() async => (await _k.invokeListMethod<String>('aksiIngat')) ?? const [];
  @override
  Future<void> tutupIngat(String kunci) => _k.invokeMethod('tutupIngat', kunci);
  @override
  Future<void> ingatUsai() => _k.invokeMethod('ingatUsai');
  @override
  Future<({String kini, int turun, int naik})> ikon() async {
    final m = (await _k.invokeMapMethod<String, Object?>('ikon'))!;
    return (kini: m['kini']! as String, turun: m['turun']! as int, naik: m['naik']! as int);
  }

  @override
  Future<void> aturIkon(String mau, {bool segera = false, int? cek}) => _k.invokeMethod('aturIkon', {'mau': mau, 'segera': segera, 'cek': cek});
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
