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
import 'keadaan/pengatur_ingat.dart';
import 'keadaan/pengatur_suasana.dart';
import 'keadaan/server.dart';
import 'protokol/pesan.dart' show Batas;
import 'sambungan/pairing.dart';
import 'sambungan/penghubung.dart';

const versiApp = String.fromEnvironment('VERSI', defaultValue: '0.21.1');
const alamatRilis = 'https://github.com/seseegy/ghc/releases';

/// Pesan yang belum sempat terkirim saat HP ini dicabut.
class Dicabut {
  const Dicabut(this.pesan, [this.nama]);
  final List<String> pesan;

  /// Diisi kalau masih ada server lain, supaya jelas yang mana yang dicabut.
  final String? nama;
}

class Aplikasi extends ChangeNotifier with WidgetsBindingObserver {
  Aplikasi({required this.hp, required this.simpanan, Map<String, String> setelan = const {}, this._penghubung, this.bukaSimpanan, this.hapusSimpanan}) : _setelan = Map.of(setelan);
  final Hp hp;
  final Simpanan? simpanan;
  final Map<String, String> _setelan;
  final Penghubung Function(ServerKenal, SetelanKerja)? _penghubung;

  /// Simpanan untuk server kedua dan seterusnya. Yang pertama memakai [simpanan], bersama setelan app.
  final Future<Simpanan> Function(String id)? bukaSimpanan;
  final Future<void> Function(String id)? hapusSimpanan;

  /// Yang sedang tampil.
  Server? server;
  final _semua = <Server>[];

  /// Semua server yang dikenal HP ini. Semuanya tersambung selama app terbuka, jadi statusnya selalu benar.
  List<Server> get servers => _semua.isEmpty ? [?server] : List.unmodifiable(_semua);
  Server? serverUntuk(String chat) => servers.where((s) => s.baris.containsKey(chat)).firstOrNull ?? server;

  @visibleForTesting
  void tambahUji(List<Server> s) => _semua.addAll(s);

  void pindah(Server s) {
    if (identical(s, server)) return;
    server = s;
    tulis('server:aktif', s.id);
    papan.berubah();
    notifyListeners();
  }

  late final pengabar = Pengabar(this);
  late final rilis = PemeriksaRilis(this);
  late final papan = PenulisPapan(this);
  late final ingat = PengaturIngat(this);
  late final ikon = PengaturSuasana(this);

  /// Seperti [tulis], untuk catatan yang tidak mengubah layar mana pun, jadi tidak dikabarkan.
  void catat(String k, String? v) {
    if (_setelan[k] == v) return;
    v == null ? _setelan.remove(k) : _setelan[k] = v;
    simpanan?.simpanSetelan(k, v);
  }

  /// Kapan isi widget terakhir benar.
  void catatPapan(int ms) => catat('papan:pada', '$ms');

  /// Pintasan ikon atau widget yang ditekan, menunggu dikerjakan oleh layar: `baru`, `lampir`, `cari`, atau tujuan lain
  /// yang diurus `app.dart`.
  final pintasan = ValueNotifier<String?>(null);

  /// Versi app yang baru saja menggantikan yang lama, sampai kabarnya dibaca atau ditutup.
  String? get baruTerpasang => baca('versi:kabar') == versiApp ? versiApp : null;
  bool _dibuang = false;
  bool get dibuang => _dibuang;
  void segarkan() => notifyListeners();

  /// Chat dari notifikasi yang ditekan, menunggu dibuka oleh layar.
  final bukaChat = ValueNotifier<String?>(null);
  StreamSubscription<void>? _aksi;
  Dicabut? dicabut;
  StreamSubscription<KabarJaringan>? _jaringan;
  String? _idJaringan;

  /// Null sebelum Android mengabarkan apa pun; sambungan pertama tidak perlu diulang karena kabar pertama itu.
  bool? _adaJaringan;
  bool get adaJaringan => _adaJaringan != false;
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

  /// Folder, model, dan mode terakhir berbeda di setiap server.
  Map<String, String> _tempat(String k) => (k.startsWith('baru:') ? server?.setelan : null) ?? _setelan;
  String? baca(String k) => _tempat(k)[k];
  void tulis(String k, String? v) {
    final m = _tempat(k);
    if (m[k] == v) return;
    v == null ? m.remove(k) : m[k] = v;
    (identical(m, _setelan) ? simpanan : server?.simpanan)?.simpanSetelan(k, v);
    if (k == 'bahasa') {
      for (final s in servers) {
        s.gantiBahasa(teks);
      }
    }
    notifyListeners();
  }

  String get tema => baca('tema') ?? 'ikut';
  bool gelap(Brightness hp) => switch (tema) { 'gelap' => true, 'terang' => false, _ => hp == Brightness.dark };
  /// Judul dan status tautan di bawah jawaban. Menyala dari awal.
  bool get pratinjauTautan => baca('pratinjau') != 'mati';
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
    await _muat();
    // Di sini dan bukan di layar: tombol notifikasi bisa menghidupkan app tanpa layarnya.
    _aksi = hp.aksiKabar.listen((x) async {
      if (x['pintasan'] case final p?) {
        pintasan.value = p;
        return;
      }
      if (x['jadwal'] != null) return pengabar.periksaJadwal();
      if (x['ingat'] case final p?) return p == 'periksa' ? ingat.dibangunkan(lalu: ikon.dibangunkan) : ingat.terimaAksi();
      if (x['ikon'] != null) return ikon.berganti();
      if (x['papan'] case final p?) return p == 'segarkan' ? pengabar.segarkanPapan() : papan.segarkanTerpasang();
      bukaChat.value = await pengabar.aksi(x) ?? bukaChat.value;
    });
    if (baca('versi') != versiApp) {
      // Yang baru memasang app tidak perlu diberi tahu apa yang berubah.
      if (server != null) tulis('versi:kabar', versiApp);
      tulis('versi', versiApp);
    }
    papan.tulis();
    unawaited(papan.segarkanTerpasang());
    unawaited(ingat.mulai());
    unawaited(ikon.mulai());
    unawaited(rilis.kalauPerlu());
    // Sisa gambar dari pesan yang batal ditulis sebelum app ditutup.
    unawaited(hp.bersihkanGambar([for (final s in servers) for (final p in s.keluar) for (final f in p.foto) f.sha]).catchError((Object _) {}));
    unawaited(simpanan?.batasi());
  }

  /// Nama simpanan server kedua dan seterusnya, menurut urutan ditambahkannya.
  List<String> get _lain => [for (final x in (baca('server:lain') ?? '').split(' ')) if (x.isNotEmpty) x];

  Future<void> _muat() async {
    final semua = <(ServerKenal, String, Simpanan?)>[];
    if (await simpanan?.server() case final s?) semua.add((s, '', simpanan));
    for (final id in bukaSimpanan == null ? const <String>[] : _lain) {
      final d = await bukaSimpanan!(id), s = await d.server();
      if (s != null) {
        semua.add((s, id, d));
      } else {
        // Berkasnya rusak lalu dibuat ulang kosong, jadi tidak ada lagi yang bisa disambungkan.
        await d.tutup();
        await _lupakan(id);
      }
    }
    final aktif = baca('server:aktif') ?? '';
    for (final (s, id, d) in semua) {
      await _pasang(s, id, d, tampil: false);
    }
    if (_semua.isEmpty) return;
    server = _semua.where((s) => s.id == aktif).firstOrNull ?? _semua.first;
    notifyListeners();
  }

  Future<Server> _pasang(ServerKenal s, String id, Simpanan? d, {bool tampil = true}) async {
    final setelan = SetelanKerja(versiApp: versiApp, bahasa: teks.kode, zona: DateTime.now().timeZoneName);
    final hub = _penghubung?.call(s, setelan) ?? PenghubungIsolate(tujuan: s.tujuan, titik: _titik ??= await hp.kunciPublik(), tanda: hp.tanda, setelan: setelan);
    late final Server baru;
    baru = Server(kenal: s, id: id, hub: hub, simpanan: d, teks: teks, versiApp: versiApp, saatDicabut: (p, _) => _dicabut(baru, p), saatKabar: beriTahu);
    if (id.isNotEmpty) baru.setelan = await d?.setelan() ?? {};
    _semua
      ..add(baru)
      ..sort((a, b) => a.id.isEmpty || b.id.isEmpty ? a.id.length - b.id.length : _lain.indexOf(a.id) - _lain.indexOf(b.id));
    if (tampil) {
      server = baru;
      notifyListeners();
    }
    await baru.mulai();
    pengabar.pasang(baru);
    baru
      ..addListener(papan.berubah)
      ..addListener(ingat.berubah)
      ..addListener(ikon.berubah);
    papan.berubah();
    _jaringan ??= hp.jaringan.listen((j) {
      final ganti = j.ada && _idJaringan != null && j.id != _idJaringan;
      final kembali = j.ada && _adaJaringan == false;
      _adaJaringan = j.ada;
      _idJaringan = j.id;
      for (final s in servers) {
        if (ganti || kembali) s.hub.jaringan(ada: true, berganti: ganti || s.fase != FaseSambung.tersambung);
        if (!j.ada) s.hub.jaringan(ada: false);
        if (j.siap) s.hub.jaringan(ada: true, siap: true);
      }
    });
    return baru;
  }

  /// Dipanggil setelah empat kata disetujui di kedua sisi. Server yang sama menggantikan yang lama; yang lain ditambahkan.
  Future<void> dipasangkan(HasilPairing h) async {
    final sama = servers.where((s) => s.kenal.tujuan.host == h.tujuan.host && s.kenal.tujuan.akun == h.tujuan.akun).firstOrNull;
    final String id;
    if (sama != null) {
      id = sama.id;
      await _lepas(sama, lupakan: false);
    } else if (simpanan == null || await simpanan!.server() == null) {
      id = '';
    } else {
      id = 's${Server.refBaru().substring(2, 10)}';
      tulis('server:lain', [..._lain, id].join(' '));
    }
    final d = id.isEmpty ? simpanan : await bukaSimpanan!(id);
    final s = ServerKenal(nama: h.namaServer, tujuan: h.tujuan, perangkat: h.perangkat, namaHp: h.namaHp);
    await d?.simpanServer(s);
    dicabut = null;
    tulis('server:aktif', id);
    await _pasang(s, id, d);
  }

  Future<void> _lupakan(String id) async {
    final sisa = _lain.where((x) => x != id).join(' ');
    tulis('server:lain', sisa.isEmpty ? null : sisa);
    await hapusSimpanan?.call(id);
  }

  Future<void> _lepas(Server s, {bool lupakan = true}) async {
    pengabar.lepas(s);
    _semua.remove(s);
    if (identical(server, s)) server = null;
    // Gambar yang belum terkirim ikut hilang bersama salinan lainnya.
    for (final f in [...s.fotoBaru, for (final p in [...s.keluar, ...s.tersangkut]) ...p.foto, for (final r in s.ruang.values) ...r.foto]) {
      File(f.jalur).delete().ignore();
    }
    s.dispose();
    if (s.id.isEmpty) {
      _setelan.removeWhere((k, _) => k.startsWith('baru:'));
      await simpanan?.hapusSemua();
    } else {
      await s.simpanan?.tutup();
      await (lupakan ? _lupakan(s.id) : hapusSimpanan?.call(s.id));
    }
  }

  /// Pesan yang belum terkirim ditampilkan supaya bisa disalin, juga kalau masih ada server lain.
  void _dicabut(Server s, List<Pesanan> tertahan) {
    final sendiri = servers.length <= 1;
    if (sendiri || tertahan.isNotEmpty) {
      dicabut = Dicabut([for (final p in tertahan) p.teks], sendiri ? null : s.kenal.nama);
    } else {
      beriTahu(teks.serverTercabut(s.kenal.nama));
    }
    unawaited(_hapus(s));
  }

  /// Layar pencabutan ditutup, dan yang tampil server yang tersisa.
  void tutupDicabut() {
    dicabut = null;
    notifyListeners();
  }

  /// Diputus dari HP ini membuat server juga mengabarkan pencabutannya, jadi keduanya bisa tiba bersamaan.
  final _menghapus = <Server, Future<void>>{};
  Future<void> _hapus(Server s) => _menghapus[s] ??= _hapusSatu(s).whenComplete(() {
        _menghapus.remove(s);
      });

  Future<void> _hapusSatu(Server s) async {
    await s.gambar.kosongkan();
    await _lepas(s);
    if (_semua.isEmpty) {
      // Kunci SSH-nya satu untuk semua server.
      await hp.hapusKunci();
      _titik = null;
    }
    server ??= _semua.firstOrNull;
    tulis('server:aktif', server?.id);
    papan.tulis();
    notifyListeners();
  }

  /// Memutus HP ini dari server yang tampil: dicabut di server kalau bisa, lalu semua salinannya dihapus.
  Future<void> putuskan() async {
    final s = server;
    if (s == null) return;
    if (s.tersambung) {
      try {
        await s.minta('device.remove', {'device': s.kenal.perangkat}).timeout(const Duration(seconds: 5));
      } catch (_) {
        // Server menutup sambungan ini begitu dicabut, jadi jawabannya sering tidak sempat tiba.
      }
    }
    if (servers.contains(s)) await _hapus(s);
  }

  /// Pesan yang menunggu di kolom tulis beranda, misalnya dari fork di pesan pertama sebuah chat.
  String? titipan;
  void titipkan(String teksPesan, String folder) {
    titipan = teksPesan;
    tulis('baru:folder', folder);
    notifyListeners();
  }

  /// Membuka kolom tulis beranda dengan awal pertanyaan; pengguna yang melanjutkan dan mengirimnya.
  void tanyakan(String awal) {
    titipan = awal;
    pintasan.value = 'baru';
    notifyListeners();
  }

  /// Server lama hanya menerima delapan lampiran per pesan; selain itu jumlahnya bebas.
  int get lampiranSekali => switch (server) { final s? when s.tersambung && !s.bisa.contains('attach.any') => Batas.lampiranSekaliLama, _ => Batas.lampiranSekali };

  /// Gambar [baru] di belakang yang sudah ada: tidak dobel, tidak lewat batas, dan yang tidak ikut disebutkan.
  List<Foto> tambahFoto(List<Foto> lama, List<Foto?> baru, {bool berkas = false}) {
    final ada = {for (final f in lama) f.sha};
    final semua = [...lama, for (final f in baru.nonNulls) if (ada.add(f.sha)) f];
    if (baru.any((x) => x == null)) beriTahu(berkas ? teks.berkasTakTerbaca : teks.gambarTakTerbaca);
    final paling = lampiranSekali;
    if (semua.length > paling) beriTahu(teks.lampiranPaling(paling));
    return semua.take(paling).toList();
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
        ingat.keDepan();
        ikon.keDepan();
        _kunciKalauLama();
        unawaited(rilis.kalauPerlu());
        for (final s in servers) {
          _diBelakang ? s.hub.mulai() : s.hub.bangun();
        }
        _diBelakang = false;
      case AppLifecycleState.paused || AppLifecycleState.hidden:
        unawaited(simpanan?.siram());
        for (final s in servers) {
          if (s.id.isNotEmpty) unawaited(s.simpanan?.siram());
        }
        if (kunciApp && !terkunci) _pergi ??= DateTime.now().millisecondsSinceEpoch;
        if (!pengabar.keBelakang()) lepasJaga();
        ingat.keBelakang();
        ikon.keBelakang();
      default:
        break;
    }
  }

  bool get diDepan => WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed;

  /// Tidak ada lagi yang dijaga. Sebentar berpindah app tidak perlu menyambung ulang, jadi baru diputus setelah semenit.
  void lepasJaga({bool langsung = false}) {
    if (diDepan) return;
    _keBelakang?.cancel();
    _keBelakang = Timer(langsung ? Duration.zero : const Duration(seconds: 60), () {
      if (pengabar.menjaga) return;
      _diBelakang = true;
      for (final s in servers) {
        s.hub.berhenti();
      }
    });
  }

  /// Menyambung lagi dari belakang, untuk menjawab lewat notifikasi.
  void sambungkan() {
    _keBelakang?.cancel();
    _keBelakang = null;
    if (!_diBelakang) return;
    _diBelakang = false;
    for (final s in servers) {
      s.hub.mulai();
    }
  }

  /// Mulai chat baru dengan pilihan terakhir. Layarnya terbuka sebelum server menjawab.
  RuangChat chatBaru(String teksPesan, String folder, {List<Foto> foto = const []}) {
    final s = server!;
    final p = Pesanan(ref: Server.refBaru(), teks: teksPesan, dibuat: DateTime.now().millisecondsSinceEpoch, folder: folder, model: baca('baru:model'), berpikir: baca('baru:berpikir'), mode: s.bypassBaru ? 'bypass' : baca('baru:mode'), foto: foto);
    s.bypassBaru = false;
    final r = s.ruang[p.kunciChat] = RuangChat(s, pertama: p)..dimuat = true;
    unawaited(s.kirim(p));
    unawaited(pengabar.tawarkan());
    return r;
  }

  @override
  void dispose() {
    _dibuang = true;
    WidgetsBinding.instance.removeObserver(this);
    _kabar?.cancel();
    _keBelakang?.cancel();
    pengabar.lepas();
    unawaited(_aksi?.cancel());
    unawaited(_jaringan?.cancel());
    for (final s in servers) {
      s.dispose();
    }
    bukaChat.dispose();
    pintasan.dispose();
    papan.lepas();
    ingat.lepas();
    kabar.dispose();
    super.dispose();
  }
}

class Lingkup extends InheritedNotifier<Aplikasi> {
  const Lingkup({super.key, required Aplikasi app, required super.child}) : super(notifier: app);
  static Aplikasi of(BuildContext c) => c.dependOnInheritedWidgetOfExactType<Lingkup>()!.notifier!;
  static Aplikasi baca(BuildContext c) => c.getInheritedWidgetOfExactType<Lingkup>()!.notifier!;
}
