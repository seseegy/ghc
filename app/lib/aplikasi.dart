/// Keadaan seluruh app: server yang dikenal, setelan tampilan, dan hidup-matinya sambungan mengikuti app.
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import 'bahasa/teks.dart';
import 'data/simpanan.dart';
import 'hp.dart';
import 'keadaan/papan.dart';
import 'keadaan/rilis.dart';
import 'keadaan/chat.dart';
import 'keadaan/pengabar.dart';
import 'keadaan/server.dart';
import 'protokol/pesan.dart' show Batas;
import 'sambungan/pairing.dart';
import 'sambungan/penghubung.dart';

const versiApp = String.fromEnvironment('VERSI', defaultValue: '0.2.0');
const alamatRilis = 'https://github.com/seseegy/ghc/releases';

/// Pesan yang belum sempat terkirim saat HP ini dicabut.
class Dicabut {
  const Dicabut(this.pesan);
  final List<String> pesan;
}

class Aplikasi extends ChangeNotifier with WidgetsBindingObserver {
  Aplikasi({required this.hp, required this.simpanan, Map<String, String> setelan = const {}, this._penghubung}) : _setelan = Map.of(setelan);
  final Hp hp;
  final Simpanan? simpanan;
  final Map<String, String> _setelan;
  final Penghubung Function(ServerKenal, SetelanKerja)? _penghubung;

  Server? server;
  late final pengabar = Pengabar(this);
  late final rilis = PemeriksaRilis(this);
  late final papan = PenulisPapan(hp, () => isiPapan(teks, server?.baris.values, nama: server?.kenal.nama ?? '', rahasia: kunciApp));

  /// Pintasan ikon atau widget yang ditekan: `baru` atau `cari`, menunggu dikerjakan oleh layar.
  final pintasan = ValueNotifier<String?>(null);

  /// Versi app yang baru saja menggantikan yang lama, sampai kabarnya dibaca atau ditutup.
  String? get baruTerpasang => baca('versi:kabar') == versiApp ? versiApp : null;
  void segarkan() => notifyListeners();

  /// Chat dari notifikasi yang ditekan, menunggu dibuka oleh layar.
  final bukaChat = ValueNotifier<String?>(null);
  StreamSubscription<void>? _aksi;
  Dicabut? dicabut;
  StreamSubscription<KabarJaringan>? _jaringan;
  String? _idJaringan;

  /// Null sebelum Android mengabarkan apa pun; sambungan pertama tidak perlu diulang karena kabar pertama itu.
  bool? _adaJaringan;
  Timer? _keBelakang;
  Uint8List? _titik;
  bool _diBelakang = false;

  /// Kalimat singkat di atas dok selama beberapa detik.
  final kabar = ValueNotifier<String?>(null);
  Timer? _kabar;
  void beriTahu(String s) {
    kabar.value = s;
    _kabar?.cancel();
    _kabar = Timer(Duration(milliseconds: 2200 + s.length * 40), () => kabar.value = null);
  }

  // --- setelan ---

  String? baca(String k) => _setelan[k];
  void tulis(String k, String? v) {
    if (_setelan[k] == v) return;
    v == null ? _setelan.remove(k) : _setelan[k] = v;
    simpanan?.simpanSetelan(k, v);
    if (k == 'bahasa') server?.gantiBahasa(teks);
    notifyListeners();
  }

  String get tema => baca('tema') ?? 'ikut';
  bool gelap(Brightness hp) => switch (tema) { 'gelap' => true, 'terang' => false, _ => hp == Brightness.dark };
  bool get kurangiGerak => baca('gerak') == 'kurang';
  Teks get teks => Teks.untuk(baca('bahasa') ?? (PlatformDispatcher.instance.locale.languageCode == 'en' ? 'en' : (const {'id', 'in', 'ms', 'jv', 'su'}.contains(PlatformDispatcher.instance.locale.languageCode) ? 'id' : 'en')));

  // --- kunci app ---

  bool get kunciApp => baca('kunci') == 'ya';
  late bool terkunci = kunciApp;
  int _memeriksa = 0;
  int? _pergi;
  @visibleForTesting
  static Duration lamaTerbuka = const Duration(seconds: 30);

  /// Meminta kunci layar HP. Selama menunggu, app yang sempat tertutup layar PIN tidak dianggap ditinggalkan.
  Future<bool?> periksaKunci(String alasan) async {
    _memeriksa++;
    bool? ya = false;
    try {
      return ya = await hp.kunciLayar(alasan);
    } finally {
      _memeriksa--;
      // Baru saja membuktikan diri. Kalau tidak, app yang ditinggalkan di tengahnya tetap harus terkunci.
      if (ya == true) _pergi = null;
      _kunciKalauLama();
    }
  }

  void _kunciKalauLama() {
    final p = _pergi;
    if (p == null || _memeriksa > 0 || WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) return;
    _pergi = null;
    final lama = DateTime.now().millisecondsSinceEpoch - p;
    // Jam yang dimundurkan tidak boleh membuat app tetap terbuka.
    if (!kunciApp || lama >= 0 && lama < lamaTerbuka.inMilliseconds) return;
    terkunci = true;
    FocusManager.instance.primaryFocus?.unfocus();
    notifyListeners();
  }

  Future<void> bukaKunci() async {
    if (!terkunci || _memeriksa > 0) return;
    final ya = await periksaKunci(teks.kunciAlasan);
    if (ya == false) return;
    // Kunci layar HP-nya sudah dimatikan, jadi tidak ada lagi yang bisa diperiksa.
    if (ya == null) {
      tulis('kunci', null);
      _rahasiakan(false);
      beriTahu(teks.kunciTakAda);
    }
    terkunci = false;
    notifyListeners();
  }

  /// Menyalakan maupun mematikan sama-sama perlu kunci layar.
  Future<void> aturKunci(bool nyala) async {
    if (nyala == kunciApp || _memeriksa > 0) return;
    final ya = await periksaKunci(teks.kunciAlasan);
    if (ya == false) return;
    if (ya == null) beriTahu(teks.kunciTakAda);
    final jadi = nyala && ya == true;
    tulis('kunci', jadi ? 'ya' : null);
    _rahasiakan(jadi);
    papan.berubah();
  }

  void _rahasiakan(bool ya) => unawaited(hp.rahasiakan(ya).catchError((Object _) {}));

  // --- server ---

  Future<void> mulai() async {
    WidgetsBinding.instance.addObserver(this);
    if (kunciApp) _rahasiakan(true);
    final s = await simpanan?.server();
    if (s != null) await _pasang(s);
    // Di sini dan bukan di layar: tombol notifikasi bisa menghidupkan app tanpa layarnya.
    _aksi = hp.aksiKabar.listen((x) async {
      if (x['pintasan'] case final p?) {
        pintasan.value = p;
        return;
      }
      bukaChat.value = await pengabar.aksi(x) ?? bukaChat.value;
    });
    if (baca('versi') != versiApp) {
      // Yang baru memasang app tidak perlu diberi tahu apa yang berubah.
      if (s != null) tulis('versi:kabar', versiApp);
      tulis('versi', versiApp);
    }
    papan.tulis();
    unawaited(rilis.kalauPerlu());
    // Sisa gambar dari pesan yang batal ditulis sebelum app ditutup.
    unawaited(hp.bersihkanGambar([for (final p in server?.keluar ?? const <Pesanan>[]) for (final f in p.foto) f.sha]).catchError((Object _) {}));
    unawaited(simpanan?.batasi());
  }

  Future<void> _pasang(ServerKenal s) async {
    final setelan = SetelanKerja(versiApp: versiApp, bahasa: teks.kode, zona: DateTime.now().timeZoneName);
    final hub = _penghubung?.call(s, setelan) ?? PenghubungIsolate(tujuan: s.tujuan, titik: _titik ??= await hp.kunciPublik(), tanda: hp.tanda, setelan: setelan);
    final baru = server = Server(kenal: s, hub: hub, simpanan: simpanan, teks: teks, versiApp: versiApp, saatDicabut: _dicabut, saatKabar: beriTahu);
    notifyListeners();
    await baru.mulai();
    pengabar.pasang(baru);
    baru.addListener(papan.berubah);
    papan.berubah();
    _jaringan ??= hp.jaringan.listen((j) {
      final ganti = j.ada && _idJaringan != null && j.id != _idJaringan;
      final kembali = j.ada && _adaJaringan == false;
      _adaJaringan = j.ada;
      _idJaringan = j.id;
      final h = server?.hub;
      if (h == null) return;
      if (ganti || kembali) h.jaringan(ada: true, berganti: ganti || server!.fase != FaseSambung.tersambung);
      if (!j.ada) h.jaringan(ada: false);
      if (j.siap) h.jaringan(ada: true, siap: true);
    });
  }

  /// Dipanggil setelah empat kata disetujui di kedua sisi.
  Future<void> dipasangkan(HasilPairing h) async {
    await _lepas();
    final s = ServerKenal(nama: h.namaServer, tujuan: h.tujuan, perangkat: h.perangkat, namaHp: h.namaHp);
    await simpanan?.simpanServer(s);
    dicabut = null;
    await _pasang(s);
  }

  Future<void> _lepas() async {
    final s = server;
    pengabar.lepas();
    server = null;
    // Gambar yang belum terkirim ikut hilang bersama salinan lainnya.
    for (final f in [...?s?.fotoBaru, for (final p in s?.keluar ?? const <Pesanan>[]) ...p.foto, for (final r in s?.ruang.values ?? const <RuangChat>[]) ...r.foto]) {
      File(f.jalur).delete().ignore();
    }
    s?.dispose();
    await simpanan?.hapusSemua();
  }

  void _dicabut(List<Pesanan> tertahan, String? _) {
    dicabut = Dicabut([for (final p in tertahan) p.teks]);
    unawaited(_hapus());
  }

  Future<void> _hapus() async {
    await server?.gambar.kosongkan();
    await _lepas();
    await hp.hapusKunci();
    _titik = null;
    papan.tulis();
    notifyListeners();
  }

  /// Memutus HP ini sendiri: dicabut di server kalau bisa, lalu semua salinannya dihapus.
  Future<void> putuskan() async {
    final s = server;
    if (s != null && s.tersambung) {
      try {
        await s.minta('device.remove', {'device': s.kenal.perangkat}).timeout(const Duration(seconds: 5));
      } catch (_) {
        // Server menutup sambungan ini begitu dicabut, jadi jawabannya sering tidak sempat tiba.
      }
    }
    if (server != null) await _hapus();
  }

  /// Pesan yang menunggu di kolom tulis beranda, misalnya dari fork di pesan pertama sebuah chat.
  String? titipan;
  void titipkan(String teksPesan, String folder) {
    titipan = teksPesan;
    _setelan['baru:folder'] = folder;
    simpanan?.simpanSetelan('baru:folder', folder);
    notifyListeners();
  }

  /// Gambar [baru] di belakang yang sudah ada: tidak dobel, tidak lewat batas, dan yang tidak ikut disebutkan.
  List<Foto> tambahFoto(List<Foto> lama, List<Foto?> baru, {bool berkas = false}) {
    final ada = {for (final f in lama) f.sha};
    final semua = [...lama, for (final f in baru.nonNulls) if (ada.add(f.sha)) f];
    if (baru.any((x) => x == null)) beriTahu(berkas ? teks.berkasTakTerbaca : teks.gambarTakTerbaca);
    if (semua.length > Batas.gambarSekali) beriTahu(teks.lampiranPaling(Batas.gambarSekali));
    return semua.take(Batas.gambarSekali).toList();
  }

  /// Dibagikan dari app lain: menunggu di kolom tulis beranda, dan tidak pernah terkirim sendiri.
  void terimaBagikan(String isi, List<Foto?> foto) {
    final s = server;
    if (s == null) return beriTahu(teks.bagikanBelum);
    s.fotoBaru = tambahFoto(s.fotoBaru, foto, berkas: foto.any((x) => x?.berkas ?? false));
    if (isi.isNotEmpty) titipan = isi.length > Batas.teks ? isi.substring(0, Batas.teks) : isi;
    notifyListeners();
  }

  // --- depan dan belakang ---

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    switch (s) {
      case AppLifecycleState.resumed:
        _keBelakang?.cancel();
        _keBelakang = null;
        pengabar.keDepan();
        _kunciKalauLama();
        unawaited(rilis.kalauPerlu());
        final h = server?.hub;
        if (h == null) return;
        if (_diBelakang) {
          _diBelakang = false;
          h.mulai();
        } else {
          h.bangun();
        }
      case AppLifecycleState.paused || AppLifecycleState.hidden:
        unawaited(simpanan?.siram());
        if (kunciApp && !terkunci) _pergi ??= DateTime.now().millisecondsSinceEpoch;
        if (!pengabar.keBelakang()) lepasJaga();
      default:
        break;
    }
  }

  bool get diDepan => WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;

  /// Tidak ada lagi yang dijaga. Sebentar berpindah app tidak perlu menyambung ulang, jadi baru diputus setelah semenit.
  void lepasJaga() {
    if (diDepan) return;
    _keBelakang?.cancel();
    _keBelakang = Timer(const Duration(seconds: 60), () {
      if (pengabar.menjaga) return;
      _diBelakang = true;
      server?.hub.berhenti();
    });
  }

  /// Menyambung lagi dari belakang, untuk menjawab lewat notifikasi.
  void sambungkan() {
    _keBelakang?.cancel();
    _keBelakang = null;
    final h = server?.hub;
    if (!_diBelakang || h == null) return;
    _diBelakang = false;
    h.mulai();
  }

  /// Mulai chat baru dengan pilihan terakhir. Layarnya terbuka sebelum server menjawab.
  RuangChat chatBaru(String teksPesan, String folder, {List<Foto> foto = const []}) {
    final s = server!;
    final p = Pesanan(ref: Server.refBaru(), teks: teksPesan, dibuat: DateTime.now().millisecondsSinceEpoch, folder: folder, model: baca('baru:model'), berpikir: baca('baru:berpikir'), mode: baca('baru:mode'), foto: foto);
    final r = s.ruang[p.kunciChat] = RuangChat(s, pertama: p)..dimuat = true;
    unawaited(s.kirim(p));
    unawaited(pengabar.tawarkan());
    return r;
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _kabar?.cancel();
    _keBelakang?.cancel();
    pengabar.lepas();
    unawaited(_aksi?.cancel());
    unawaited(_jaringan?.cancel());
    server?.dispose();
    bukaChat.dispose();
    pintasan.dispose();
    papan.lepas();
    kabar.dispose();
    super.dispose();
  }
}

class Lingkup extends InheritedNotifier<Aplikasi> {
  const Lingkup({super.key, required Aplikasi app, required super.child}) : super(notifier: app);
  static Aplikasi of(BuildContext c) => c.dependOnInheritedWidgetOfExactType<Lingkup>()!.notifier!;
  static Aplikasi baca(BuildContext c) => c.getInheritedWidgetOfExactType<Lingkup>()!.notifier!;
}
