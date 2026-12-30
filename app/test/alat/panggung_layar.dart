/// Menggambar layar tanpa server: pesan dari layanan disuapkan langsung ke [Server].
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/app.dart';
import 'package:griphub_code/aplikasi.dart';
import 'package:griphub_code/bagian/barang.dart';
import 'package:griphub_code/bahasa/lokal.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/hp.dart';
import 'package:griphub_code/keadaan/rilis.dart';
import 'package:griphub_code/keadaan/server.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/rupa/rupa.dart';
import 'package:griphub_code/sambungan/penghubung.dart';
import 'package:griphub_code/sambungan/server.dart';
import 'package:material_ui/material_ui.dart';

class HpTiruan implements Hp {
  /// Ikon yang aktif, dan yang diminta app. [tukarIkon] menirukan Android yang menukarnya setelah app ditinggalkan.
  ({String kini, int turun, int naik}) ikonKini = (kini: 'semangat', turun: 0, naik: 0);
  final ikonDiminta = <({String mau, bool segera, int? cek})>[];
  @override
  Future<({String kini, int turun, int naik})> ikon() async => ikonKini;
  @override
  Future<void> aturIkon(String mau, {bool segera = false, int? cek}) async => ikonDiminta.add((mau: mau, segera: segera, cek: cek));
  void tukarIkon() {
    final m = ikonDiminta.lastOrNull;
    if (m == null || m.mau == ikonKini.kini) return;
    const urut = ['semangat', 'lesu', 'ngantuk', 'pingsan'];
    final n = Berjalan.jam(), turun = urut.indexOf(m.mau) > urut.indexOf(ikonKini.kini);
    ikonKini = (kini: m.mau, turun: turun && !m.segera ? n : ikonKini.turun, naik: !turun && !m.segera ? n : ikonKini.naik);
    aksi.add({'ikon': m.mau});
  }

  /// Pengingat yang ditampilkan, yang dititipkan ke Android, kapan app minta dibangunkan, dan yang terjadi selagi app mati.
  final ingatTampil = <Map<String, Object?>>[];
  List<Map<String, Object?>> ingatSiap = const [];
  int? ingatCek;
  int ingatDiatur = 0, ingatSelesai = 0;
  final ingatAksi = <String>[], ingatDitutup = <String>[];
  @override
  Future<void> ingat(String isi) async => ingatTampil.add((jsonDecode(isi) as Map).cast());
  @override
  Future<void> aturIngat(int? cek, String siap) async {
    ingatDiatur++;
    ingatCek = cek;
    ingatSiap = [for (final x in jsonDecode(siap) as List) (x as Map).cast()];
    // Yang sudah waktunya ditampilkan Android saat itu juga, sekali saja.
    for (final x in ingatSiap) {
      if ((x['pada']! as int) > Berjalan.jam() || ingatTampil.any((y) => y['nomor'] == x['nomor'])) continue;
      ingatTampil.add(x);
      ingatAksi.add('tampil|${x['kunci']}|${x['pada']}');
    }
  }

  @override
  Future<List<String>> aksiIngat() async {
    final x = [...ingatAksi];
    ingatAksi.clear();
    return x;
  }

  @override
  Future<void> tutupIngat(String kunci) async => ingatDitutup.add(kunci);
  @override
  Future<void> ingatUsai() async => ingatSelesai++;

  bool? kunci = kunciAwal;
  @override
  Future<bool?> kunciLayar(String alasan) async {
    await sela?.call();
    return kunci;
  }

  /// Yang terjadi selagi pengguna memasukkan PIN.
  Future<void> Function()? sela;
  static bool? kunciAwal = true;

  /// Yang dikembalikan pemilih gambar berikutnya.
  List<Foto?> gambar = const [];
  final diminta = <int>[];
  @override
  Future<List<Foto?>> pilihGambar(int paling) async {
    diminta.add(paling);
    return gambar;
  }

  /// Null: izin kameranya ditolak.
  List<Foto?>? foto = const [];
  @override
  Future<List<Foto?>?> potret() async => foto;
  List<Foto?> tempelan = const [];
  @override
  Future<bool> adaGambarTempelan() async => tempelan.isNotEmpty;
  @override
  Future<List<Foto?>> gambarTempelan(int paling) async => tempelan;

  /// Gambar yang bisa dibaca dari alamat keyboard; yang tidak ada di sini izinnya sudah dicabut.
  final dariUri = <String, Foto>{};
  final uriDiminta = <String>[];
  @override
  Future<Foto?> gambarDariUri(String uri) async {
    uriDiminta.add(uri);
    return dariUri[uri] ?? (throw PlatformException(code: 'gagal', message: 'SecurityException'));
  }

  /// Null: isinya bukan gambar.
  Foto? Function(Uint8List isi) dariIsi = (_) => null;
  @override
  Future<Foto?> gambarDariIsi(Uint8List isi) async => dariIsi(isi);

  /// Yang dikembalikan pemilih berkas berikutnya.
  List<Foto?> berkas = const [];
  @override
  Future<List<Foto?>> pilihBerkas(int paling) async => berkas;
  final keluar = <(String cara, String nama, String mime, int ukuran)>[];
  bool jadiSimpan = true;
  Uint8List tersimpan = Uint8List(0);
  @override
  Future<void> bagikanBerkas(String nama, String mime, Uint8List isi) async => keluar.add(('bagikan', nama, mime, isi.length));
  final teksDibagikan = <String>[];
  @override
  Future<void> bagikanTeks(String teks) async => teksDibagikan.add(teks);
  @override
  Future<bool> simpanBerkas(String nama, String mime, Uint8List isi) async {
    tersimpan = isi;
    keluar.add(('simpan', nama, mime, isi.length));
    return jadiSimpan;
  }

  /// Notifikasi yang sedang tampil, menurut chatnya, dan semua yang pernah dikirim.
  final kabarTampil = <String, Map<String, Object?>>{};
  final kabarSemua = <Map<String, Object?>>[];
  final penjaga = <(bool, String, String)>[];
  void Function(String url)? saatBuka;
  @override
  Future<void> bukaAlamat(String url) async => saatBuka?.call(url);
  /// Android 12 ke atas menolak menjaga sambungan yang dimulai dari belakang.
  bool tolakJaga = false;
  final periksa = <int?>[];
  int usaiPeriksa = 0;
  @override
  Future<void> periksaJadwal(int? pada) async => periksa.add(pada);
  @override
  Future<void> periksaUsai() async => usaiPeriksa++;
  bool izinKabar = true;
  String baterai = 'bebas';
  int setelanDibuka = 0;
  @override
  Future<({String android, String baterai})> keadaanHp() async => (android: '15', baterai: baterai);
  @override
  Future<void> setelanApp() async => setelanDibuka++;
  int dimintaKabar = 0;
  final aksi = StreamController<Map<String, String?>>.broadcast();
  @override
  Future<bool> kabarBoleh() async => izinKabar;
  @override
  Future<bool> kabarMinta() async {
    dimintaKabar++;
    return izinKabar;
  }

  @override
  Future<void> kabar(Map<String, Object?> isi) async {
    kabarSemua.add(isi);
    kabarTampil[isi['chat']! as String] = isi;
  }

  @override
  Future<void> tutupKabar(String chat) async => kabarTampil.remove(chat);
  int kunciDihapus = 0;
  @override
  Future<void> hapusKunci() async => kunciDihapus++;
  final tautanMasuk = StreamController<String>.broadcast();
  @override
  Stream<String> get tautan => tautanMasuk.stream;
  Map<String, Object?>? papanKini;
  @override
  Future<bool> papanBisa() async => papanMau;
  bool papanMau = false;
  final papanDiminta = <(String, Map<String, Object?>?)>[];
  final papanDiatur = <(int, Map<String, Object?>)>[];
  List<PapanTerpasang> papanAda = [];
  int keLuar = 0;
  @override
  Future<bool> pasangPapan(String jenis, [Map<String, Object?>? atur]) async {
    papanDiminta.add((jenis, atur));
    return papanMau;
  }

  @override
  Future<List<PapanTerpasang>> papanTerpasang() async => papanAda;
  @override
  Future<void> aturPapan(int id, Map<String, Object?> atur) async => papanDiatur.add((id, atur));
  @override
  Future<void> keLayarUtama() async => keLuar++;
  @override
  Future<void> papan(Map<String, Object?> isi) async => papanKini = isi;
  @override
  Future<List<String>> kabarAktif() async => kabarTampil.keys.toList();
  @override
  Future<void> jagaKerja(bool nyala, {String judul = '', String isi = '', bool bangun = true, Map<String, Object?>? pulau}) async {
    if (nyala && tolakJaga) throw PlatformException(code: 'gagal', message: 'ForegroundServiceStartNotAllowedException');
    penjaga.add((nyala, judul, isi));
    pulauJaga = pulau;
  }

  /// Seperti HP tanpa Hyper Island, kecuali diubah.
  String keadaanPulau = 'tidak';
  Map<String, Object?>? pulauJaga;
  final pulauDicoba = <List<Map<String, Object?>>>[];
  @override
  Future<String> pulau() async => keadaanPulau;
  @override
  Future<void> cobaPulau(List<Map<String, Object?>> contoh) async => pulauDicoba.add(contoh);
  @override
  Stream<Map<String, String?>> get aksiKabar => aksi.stream;

  @override
  Stream<KabarJaringan> get jaringan => const Stream.empty();
  final dibagikan = StreamController<({String teks, List<Foto?> foto})>.broadcast();
  @override
  Stream<({String teks, List<Foto?> foto})> get bagikan => dibagikan.stream;
  @override
  Stream<String> get pindaian => const Stream.empty();
  @override
  Future<List<List<bool>>> qr(String teks) async => [for (var y = 0; y < 21; y++) [for (var x = 0; x < 21; x++) (x * y + x + y) % 3 == 0]];
  @override
  dynamic noSuchMethod(Invocation i) => Future<void>.value();
}

class HubTiruan extends Penghubung {
  final terkirim = <Isi>[];

  /// Jawaban otomatis menurut jenis permintaan; null berarti dibiarkan menunggu.
  Object? Function(Isi)? jawab;
  @override
  void kirim(Isi p) {
    terkirim.add(p);
    final d = jawab?.call(p);
    if (d != null) scheduleMicrotask(() => pesan([d is Isi && d.containsKey('t') ? d : {'t': 'ok', 're': p['id'], 'data': d}]));
  }

  void fase(FaseSambung f, {int? lagi, String? teks}) => saatKabar(KabarSambung(f, lagi: lagi, teks: teks));
  void pesan(List<Isi> m) => saatKabar(KabarPesan(m, const {}, const {}));
  @override
  void mulai() {}
  @override
  void berhenti() {}
  @override
  void cobaSekarang() {}
  @override
  void bangun() {}
  @override
  void jaringan({required bool ada, bool berganti = false, bool siap = false}) {}
  @override
  void setelan(SetelanKerja s) {}
  @override
  Future<void> tutup() async {}
}

/// Rabu, 23 Desember 2026, 21.04.
final kiniUji = DateTime(2026, 12, 23, 21, 4);
int jam(int j, int m, [int d = 0]) => DateTime(2026, 12, 23, j, m, d).millisecondsSinceEpoch;

class Panggung {
  Panggung({Map<String, String> setelan = const {}, bool en = false, Simpanan? simpanan}) {
    Berjalan.jam = () => kiniUji.millisecondsSinceEpoch;
    // Tes tidak pernah menghubungi GitHub.
    PemeriksaRilis.ambil = (_) async => '[]';
    Berjalan.selisih = 0;
    app = Aplikasi(hp: hp, simpanan: simpanan, setelan: {'bahasa': en ? 'en' : 'id', ...setelan});
    server = app.server = Server(
      kenal: const ServerKenal(nama: 'vps-utama', perangkat: 'd_1', namaHp: 'Pixel', tujuan: Tujuan(alamat: 'vps.contoh.id', port: 22, akun: 'kamu', host: 'ssh-ed25519 AAAA')),
      hub: hub, simpanan: simpanan, teks: app.teks, versiApp: '0.1.0', saatKabar: app.beriTahu,
    );
    server.dimuat = true;
    hub.fase(FaseSambung.tersambung);
    Berjalan.selisih = 0;
  }
  final hp = HpTiruan();
  final hub = HubTiruan();
  late final Aplikasi app;
  late final Server server;

  void pesan(List<Isi> m) => hub.pesan(m);

  /// Seperti server yang menguasai semua yang disebut di [kuasa].
  void sapa(Iterable<String> kuasa) => pesan([
        {'t': 'welcome', 'hp': 1, 'versi': '0.5.0', 'nama': 'vps-utama', 'can': kuasa.toList(), 'now': kiniUji.millisecondsSinceEpoch, 'lang': 'id'},
      ]);
}

bool _huruf = false;
Future<void> siapkanHuruf() async {
  if (_huruf) return;
  _huruf = true;
  Future<ByteData> b(String f) async => ByteData.sublistView(File('huruf/$f.ttf').readAsBytesSync());
  await (FontLoader('Jakarta')..addFont(b('PlusJakartaSans-Medium'))..addFont(b('PlusJakartaSans-SemiBold'))..addFont(b('PlusJakartaSans-Bold'))..addFont(b('PlusJakartaSans-ExtraBold'))).load();
  await (FontLoader('JetBrains')..addFont(b('JetBrainsMono-Medium'))).load();
}

/// Membungkus [layar] seperti di app sungguhan, dengan ukuran HP yang diminta.
Future<void> pasang(WidgetTester t, Panggung p, Widget layar, {bool gelap = true, Size ukuran = const Size(390, 844), double huruf = 1, bool diam = true, double papan = 0}) async {
  await t.runAsync(siapkanHuruf);
  t.view
    ..physicalSize = ukuran * 2
    ..devicePixelRatio = 2
    ..padding = const FakeViewPadding(top: 88, bottom: 60)
    ..viewPadding = const FakeViewPadding(top: 88, bottom: 60)
    ..viewInsets = FakeViewPadding(bottom: papan * 2);
  addTearDown(t.view.reset);
  t.platformDispatcher.textScaleFactorTestValue = huruf;
  t.platformDispatcher.accessibilityFeaturesTestValue = FakeAccessibilityFeatures(disableAnimations: diam);
  addTearDown(t.platformDispatcher.clearAllTestValues);
  await t.pumpWidget(
    Builder(
      builder: (context) => MediaQuery.fromView(
        view: t.view,
        child: Lingkup(
          app: p.app,
          child: Pembungkus(
            app: p.app,
            gelap: gelap,
            child: (context) => WidgetsApp(
              color: context.w.aksi,
              debugShowCheckedModeBanner: false,
              localizationsDelegates: const [LokalMaterial(), LokalWidget()],
              supportedLocales: const [Locale('id'), Locale('en')],
              pageRouteBuilder: <T>(s, b) => PageRouteBuilder<T>(settings: s, pageBuilder: (c, _, _) => b(c)),
              builder: (context, anak) => Dasar(app: p.app, child: anak!),
              home: layar,
            ),
          ),
        ),
      ),
    ),
  );
  await t.pump();
  await t.pump(const Duration(milliseconds: 700));
  await t.pump(const Duration(milliseconds: 700));
}

/// Membuang semuanya supaya pewaktu layar tidak tertinggal di akhir tes.
Future<void> bongkar(WidgetTester t) async {
  await t.pumpWidget(const SizedBox());
  await t.pump(const Duration(seconds: 6));
}
