/// Satu chat yang terbuka di layar: salinan isinya, kolom tulisnya, dan yang bisa dilakukan di sana.
library;

import 'dart:async';
import 'dart:math';

import 'package:flutter/widgets.dart';

import '../bagian/barang.dart' show Berjalan;
import '../data/simpanan.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../protokol/sidik.dart';
import '../sambungan/penghubung.dart' show KabarPesan;
import 'reduksi.dart';
import 'server.dart';
import 'susunan.dart';

/// Pertanyaan yang baru saja ditutup dari tempat lain.
/// Jawaban yang sedang disusun untuk satu kartu pertanyaan agent.
class DrafJawab {
  DrafJawab(int n) : dipilih = List.generate(n, (_) => []), tulisan = List.filled(n, null);

  /// Pertanyaan yang sedang dibuka. Sama dengan jumlahnya berarti ringkasan.
  int di = 0;
  final List<List<int>> dipilih;
  final List<String?> tulisan;

  bool ada(int i) => dipilih[i].isNotEmpty || tulisan[i] != null;
  void centang(int i, int n) => dipilih[i].remove(n) ? null : (dipilih[i]..add(n)..sort());
  void satu(int i, int n) {
    dipilih[i] = [n];
    tulisan[i] = null;
  }

  void tulis(int i, String teks, {required bool banyak}) {
    tulisan[i] = teks.isEmpty ? null : teks;
    if (teks.isNotEmpty && !banyak) dipilih[i] = [];
  }

  Isi kirim(int i) => {'picked': dipilih[i], 'own': ?tulisan[i]};
}

class DitutupLain {
  const DitutupLain(this.label, this.nama);
  final String? label, nama;
}

/// Memisahkan tulisan dan tempelannya di draf. Tidak pernah diketik orang.
const pemisahTempelan = '\u241e';

/// Satu tempelan sepanjang ini atau lebih menjadi kartu.
const tempelanPanjang = 1500;

String gabungTempelan(String teks, List<String> tempelan) => [teks.trim(), for (final x in tempelan) x.trim()].where((x) => x.isNotEmpty).join('\n\n');

class Alir extends ChangeNotifier {
  void beri() => notifyListeners();
}

/// Satu tempat di chat: entrinya, langkahnya, dan pesan pengguna yang memulai giliran itu.
class TitikChat {
  TitikChat(Isi x) : e = x['e']! as String, call = x['call'] as String?, u = x['u'] as String?;
  final String e;
  final String? call, u;
}

class RuangChat extends ChangeNotifier {
  RuangChat(this.server, {this.chat, this.pertama}) : k = KeadaanChat(chat ?? '');
  final Server server;

  /// Null selama chat barunya belum dibuat server.
  String? chat;

  /// Pesan yang membuat chat ini. Bisa diganti bila pesan itu ditarik/ditolak sebelum sempat dibuat.
  Pesanan? pertama;
  KeadaanChat k;
  final susunan = Susunan();
  final tulisan = TextEditingController();
  final fokus = FocusNode();

  /// Gambar yang akan ikut pesan berikutnya.
  List<Foto> foto = const [];

  /// Teks panjang yang ditempel, ditampilkan sebagai kartu dan digabung ke pesannya saat dikirim.
  List<String> tempelan = const [];

  /// Kapan pesan berikutnya dibaca agent: steer atau queue.
  String cara = 'steer';
  bool dilihat = false, hilang = false, dimuat = false, memuatLama = false, menonton = false;
  GalatServer? galat;

  /// Pesan yang ditolak server, menunggu keputusan pengguna.
  Pesanan? ditolak;
  DitutupLain? ditutup;
  Timer? _tutupLain, _draf;

  /// Jawaban yang sudah ditekan dan belum dibalas server.
  ({String q, String pilihan})? menjawab;
  String? galatJawab;

  (String, DrafJawab)? _drafJawab;
  DrafJawab drafJawab(Tanya t) {
    if (_drafJawab?.$1 != t.q) _drafJawab = (t.q, DrafJawab(t.kartu.soal.length));
    return _drafJawab!.$2;
  }

  BarisChat? get baris => chat == null ? null : server.baris[chat];
  String get kunci => chat ?? pertama!.kunciChat;
  String get folder => baris?.folder ?? pertama?.folder ?? '';
  String get judul => baris?.judul ?? (pertama == null ? '' : _judulDari(pertama!.teks));
  static String _judulDari(String s) {
    final a = s.trim().split('\n').first;
    return a.length > 80 ? '${a.substring(0, 80)}…' : a;
  }

  // --- isi yang digambar ---

  int _versi = 0, _disusun = -1;

  /// Riwayatnya berubah, bukan hanya tulisan yang sedang mengalir.
  bool _riwayat = true;
  List<Barang> _tetap = const [], _hidup = const [];

  void beri() {
    _versi++;
    _lain = false;
    notifyListeners();
  }

  /// Sejak kabar terakhir ada yang berubah selain tulisan yang mengalir.
  bool _lain = false;

  /// Untuk yang menggambar isi chat saja: berbunyi saat hanya tulisannya bertambah, belasan kali setiap detik.
  final alir = Alir();

  void beriPesan() {
    if (_lain) return beri();
    _versi++;
    alir.beri();
  }

  /// Dinyalakan layar chat, kecuali saat gerak dikurangi.
  bool halus = false;
  String _tampak = '';
  Timer? _detik;

  /// Tulisan tiba dalam potongan yang tidak rata. Yang tampil mengejarnya sedikit demi sedikit, jadi terlihat
  /// mengalir dan bukan melompat. Selisihnya habis dalam seperempat detik, dan entri yang sudah jadi langsung tampil utuh.
  String _kejar() {
    final ke = k.tulisan;
    if (!halus || !ke.startsWith(_tampak)) _tampak = halus && ke.length > _tampak.length ? '' : ke;
    if (_tampak.length == ke.length) {
      _detik?.cancel();
      _detik = null;
    } else {
      if (_tampak.isEmpty) _majukan();
      _detik ??= Timer.periodic(const Duration(milliseconds: 33), (_) {
        _majukan();
        _versi++;
        alir.beri();
      });
    }
    return _tampak;
  }

  void _majukan() {
    final ke = k.tulisan;
    if (!ke.startsWith(_tampak)) return;
    var n = min<int>(ke.length, _tampak.length + max<int>(3, ((ke.length - _tampak.length) / 4).ceil()));
    // Emoji dua satuan tidak dipotong di tengahnya.
    if (n < ke.length && (ke.codeUnitAt(n) & 0xFC00) == 0xDC00) n++;
    _tampak = ke.substring(0, n);
  }

  void _susun() {
    if (_disusun == _versi) return;
    _disusun = _versi;
    if (_riwayat) _tetap = susunan.susun(k);
    _riwayat = false;
    final ref = <String>{
      for (final x in k.entri.reversed.take(40))
        for (final b in x.isi)
          if (b.k == 'user') ?b.ref,
    };
    final antre = {for (final a in k.antrean) a.ref};
    _hidup = [
      ...susunan.hidup(k, _kejar()),
      for (final a in k.antrean) if (!ref.contains(a.ref)) _antre(a.ref, a.teks, a.gambar, a.menyusul ? KeadaanPesan.menyusul : KeadaanPesan.antre),
      for (final p in milikku)
        if (!p.lanjut && !ref.contains(p.ref) && !antre.contains(p.ref)) BarangPesan.sendiri(p.ref, p.teks, p.foto, server.tersambung || p.diterima ? KeadaanPesan.mengirim : KeadaanPesan.tertahan, persen: p.persen),
    ];
  }

  /// Lampirannya hanya dikenal kalau pesannya ditulis di HP ini; dari tempat lain cukup jumlah gambarnya.
  BarangPesan _antre(String ref, String teks, int gambar, KeadaanPesan keadaan) {
    final p = milikku.where((x) => x.ref == ref).firstOrNull;
    return p == null ? BarangPesan('ref:$ref', teks, gambar: gambar, keadaan: keadaan, ref: ref) : BarangPesan.sendiri(ref, teks, p.foto, keadaan, persen: p.persen);
  }

  /// Yang sudah tetap, urut dari atas; dan yang masih berubah, di bawahnya.
  List<Barang> get tetap {
    _susun();
    return _tetap;
  }

  List<Barang> get hidup {
    _susun();
    return _hidup;
  }

  Iterable<Pesanan> get milikku => [...server.keluar.where((p) => p.kunciChat == kunci), ..._singgah];

  final _ditarik = <String>{};

  /// Sudah dibaca agent, tetapi entrinya belum tiba.
  final _singgah = <Pesanan>[];

  // --- yang belum dilihat ---

  /// Sejak sini isinya belum pernah tampil di HP ini.
  void _tandaiBaru() {
    final dari = server.terlihat[kunci];
    susunan.baru = dari == null ? null : (dari, Berjalan.kiniServer.millisecondsSinceEpoch);
    _riwayat = true;
  }

  void catatTerlihat() {
    if (chat == null || k.entri.isEmpty) return;
    final kini = k.entri.last.waktu;
    if (server.terlihat[chat] == kini) return;
    server.terlihat[chat!] = kini;
    server.simpanan?.simpanSetelan('lihat:$chat', '$kini');
  }

  /// App kembali ke depan dengan chat ini di layar.
  void kembaliDilihat() {
    _tandaiBaru();
    beri();
  }

  void aturRincian(String x) {
    if (susunan.rincian == x) return;
    susunan.rincian = x;
    _riwayat = true;
    _versi++;
  }

  void tukar(String kunci) {
    susunan.tukar(kunci);
    _riwayat = true;
    beri();
  }

  // --- membuka ---

  Future<void> muat() async {
    final s = server.simpanan, c = kunci;
    if (s != null) {
      final (isi, draf, lihat) = await (s.entri(c), s.draf(c), s.satu('lihat:$c')).wait;
      if (int.tryParse(lihat ?? '') case final n?) server.terlihat[c] ??= n;
      if (k.entri.isEmpty && isi.entri.isNotEmpty) {
        k.entri = isi.entri;
        k.adaLama = isi.entri.first.induk != null;
        _riwayat = true;
        _uraian(isi.uraian);
      }
      if (tulisan.text.isEmpty && tempelan.isEmpty && draf.isNotEmpty) {
        final [teks, ...lain] = draf.split(pemisahTempelan);
        tulisan.text = teks;
        tempelan = lain;
      }
    }
    dimuat = true;
    if (dilihat) _tandaiBaru();
    tulisan.addListener(_catatDraf);
    beri();
    if (dilihat) unawaited(tonton());
  }

  void _uraian(Map<String, (String, List)> u) {
    for (final MapEntry(key: n, value: (md, b)) in u.entries) {
      susunan.simpanUraian(n, md, b.cast());
    }
  }

  /// Minta server mengirim isi dan perubahannya, mulai dari yang terakhir dipunya.
  Future<void> tonton() async {
    if (chat == null || !dimuat || !server.tersambung) return;
    final ujung = k.ujung;
    // Untuk notifikasi atau widget, bukan dibaca orang: chatnya tetap belum dibaca, jadi kabar selesainya tetap datang.
    final intip = (!dilihat || server.istirahat) && server.bisa.contains('peek');
    try {
      await server.minta('chat.open', {'chat': chat, 'after': ?ujung, if (intip) 'peek': true});
      menonton = true;
    } on GalatServer catch (e) {
      if (e.kode == Kode.tanpaChat) hilang = true;
      galat = e;
      beri();
    } on Terputus {
      // Diulang setelah tersambung lagi.
    }
  }

  /// Layar yang sedang menampilkan chat ini. Saat dibuka lagi dari notifikasi, layar lamanya baru dibuang setelah yang baru
  /// tampil, dan itu tidak boleh menghentikan isi yang mengalir ke layar baru.
  int _layar = 0;

  void lihat() {
    _layar++;
    dilihat = true;
    if (dimuat) _tandaiBaru();
    unawaited(tonton());
  }

  void tinggalkan() {
    catatTerlihat();
    if (_layar > 0 && --_layar > 0) return;
    dilihat = menonton = halus = false;
    _detik?.cancel();
    _detik = null;
    _simpanDraf();
    if (chat != null && server.tersambung) server.minta('chat.close', {'chat': chat}).ignore();
  }

  /// Entrinya sudah ada di HP, jadi bisa dituju.
  bool memuat(TitikChat x) => k.entri.any((y) => y.e == x.e);

  /// Barang yang memuat [x]. Langkah yang sedang terlipat diwakili pesanmu yang memulainya.
  String? kunciDi(TitikChat x) {
    String? cari(bool Function(Barang b) f) => tetap.where(f).firstOrNull?.kunci;
    return cari((b) => switch (b) { BarangPesan() => b.e == x.e, BarangLangkah() => x.call != null && b.call == x.call, _ => b.kunci.startsWith('teks:${x.e}:') }) ?? cari((b) => b is BarangPesan && b.e == x.u);
  }

  Future<void> muatLama() async {
    if (memuatLama || !k.adaLama || k.entri.isEmpty || !server.tersambung) return;
    memuatLama = true;
    beri();
    try {
      final d = await server.minta('chat.older', {'chat': chat, 'before': k.entri.first.e, 'limit': 100}) as Isi;
      k.tambahLama((d['entries']! as List).cast<Isi>().map(Entri.new).toList(), d['more'] == true);
      _riwayat = true;
    } catch (_) {
      // Dicoba lagi saat digulir ke atas berikutnya.
    }
    memuatLama = false;
    beri();
  }

  // --- pesan dari server ---

  void terapkan(Isi m, KabarPesan kabar) {
    final s = server.simpanan;
    switch (m['t']) {
      case 'entry':
        final e = m['e']! as String;
        final n = kabar.uraian;
        for (var i = 0; i < (m['v']! as List).length; i++) {
          if (n['$e:$i'] case (final md, final b)) susunan.simpanUraian('$e:$i', md, b);
        }
        if ((k.tulisan.isNotEmpty || k.pikiran.isNotEmpty || k.hidup.fase == 'thinking') && !k.entri.any((x) => x.e == e)) susunan.mendarat(Entri(m));
        if (kabar.mentah[e] case final x?) s?.simpanEntri(chat!, e, x);
        for (final b in (m['v']! as List).cast<Isi>()) {
          if (b['k'] == 'user' && b['ref'] != null) _singgah.removeWhere((p) => p.ref == b['ref']);
          if (b['k'] == 'turn') s?.rapikanEntri(chat!);
        }
      case 'reset':
        s?.potong(chat!, m['tip'] as String?);
      case 'question.closed':
        if (menjawab?.q == m['q']) {
          menjawab = null;
          galatJawab = null;
        } else if (k.tanya?.q == m['q'] && m['by'] != null) {
          _ditutup(DitutupLain(m['label'] as String?, (m['by']! as Isi)['name'] as String?));
        }
      case 'question':
        menjawab = null;
        galatJawab = null;
      case 'notice':
        server.saatKabar?.call(m['text']! as String);
    }
    if (k.terapkan(m) != Berubah.tulisan) _riwayat = _lain = true;
    if (k.hidup.saran.isEmpty) _saranLewat = false;
  }

  void _ditutup(DitutupLain d) {
    ditutup = d;
    _tutupLain?.cancel();
    _tutupLain = Timer(const Duration(seconds: 4), () {
      ditutup = null;
      beri();
    });
  }

  void jadi(String id) {
    final lama = k;
    chat = id;
    k = KeadaanChat(id)..setelan = lama.setelan;
    _riwayat = true;
    unawaited(tonton());
    beri();
  }

  /// [p] hanya ada untuk pesan yang ditulis di HP ini.
  void tahapPesan(Isi m, Pesanan? p) {
    if (p == null) return;
    switch (m['stage']) {
      case 'read':
        // Entrinya kadang tiba lebih dulu daripada kabar ini.
        if (!p.lanjut && !k.entri.any((e) => e.isi.any((b) => b.k == 'user' && b.ref == p.ref))) _singgah.add(p);
      case 'returned' when !_ditarik.remove(p.ref):
        _kembalikan(p.teks, p.foto);
        server.saatKabar?.call(server.teks.pesanKembali);
    }
  }

  void _kembalikan(String teks, [List<Foto> gambar = const []]) {
    if (gambar.isNotEmpty) foto = [...foto, for (final g in gambar) if (!foto.any((x) => x.sha == g.sha)) g];
    if (teks.isEmpty) return;
    final kini = tulisan.text;
    final jadi = kini.trim().isEmpty ? teks : '$teks\n$kini';
    tulisan.value = TextEditingValue(text: jadi, selection: TextSelection.collapsed(offset: jadi.length));
  }

  void tolakKirim(Pesanan p, GalatServer e, {List<Pesanan> lain = const []}) {
    galat = e;
    ditolak = p;
    // Dua sebab ini punya kartu sendiri dan pesannya bisa diteruskan apa adanya.
    if (e.kode != Kode.folderDipakai) {
      final semua = [p, ...lain];
      _kembalikan(
        semua.map((x) => x.teks).where((x) => x.isNotEmpty).join('\n'),
        [for (final x in semua) ...x.foto],
      );
      ditolak = null;
    } else if (lain.isNotEmpty) {
      // Pesan pembuka ditahan di kartu folder; pesan sesudahnya kembali ke kolom tulis.
      _kembalikan(
        lain.map((x) => x.teks).where((x) => x.isNotEmpty).join('\n'),
        [for (final x in lain) ...x.foto],
      );
    }
    beri();
  }

  void tutupGalat() {
    galat = null;
    if (ditolak case final p?) _kembalikan(p.teks, p.foto);
    ditolak = null;
    beri();
  }

  // --- yang dilakukan pengguna ---

  /// Isi kolom tulis sudah tersimpan di tempat lain: di kotak keluar, atau sebagai jadwal.
  void kosongkanTulisan() {
    tulisan.clear();
    foto = const [];
    tempelan = const [];
    _simpanDraf();
    beri();
  }

  Future<void> kirim([String? teks]) async {
    final isi = teks ?? gabungTempelan(tulisan.text, tempelan);
    final gambar = teks == null ? foto : const <Foto>[];
    if (isi.isEmpty && gambar.isEmpty) return;
    if (teks == null) kosongkanTulisan();
    susunan.baru = null;
    _riwayat = true;
    galat = null;
    final induk = chat == null ? pertama : null;
    final masih = induk != null && server.keluar.contains(induk);
    final p = Pesanan(
      ref: Server.refBaru(),
      chat: chat ?? (masih ? induk.kunciChat : null),
      teks: isi,
      dibuat: DateTime.now().millisecondsSinceEpoch,
      cara: k.bekerja ? cara : 'steer',
      folder: chat == null ? (induk?.folder ?? folder) : null,
      model: chat == null ? induk?.model : null,
      berpikir: chat == null ? induk?.berpikir : null,
      mode: chat == null ? induk?.mode : null,
      bersama: chat == null ? (induk?.bersama ?? false) : false,
      foto: gambar,
    );
    if (chat == null && !masih) {
      // Pembuka lama sudah ditarik/ditolak. Pesan ini menjadi pembuka baru; jangan memakai kunci `baru:` yang yatim.
      String? lama;
      for (final e in server.ruang.entries) {
        if (e.value == this) {
          lama = e.key;
          break;
        }
      }
      pertama = p;
      if (lama != null) server.ruang.remove(lama);
      server.ruang[p.kunciChat] = this;
    }
    await server.kirim(p);
  }

  /// `!perintah` atau `!!perintah`: dijalankan di server setelah disetujui di kartu. Tidak pernah diantrekan: kalau tidak
  /// bisa sekarang, tulisannya tetap di kolom.
  Future<void> shell(String isi) async {
    final diam = isi.startsWith('!!'), perintah = isi.substring(diam ? 2 : 1).trim();
    if (perintah.isEmpty) return;
    final t = server.teks;
    final sebab = !server.bisa.contains('shell') ? t.seruBelum : (!server.tersambung ? t.putusJudul : (chat == null ? t.seruDiChat : (k.terminal ? t.tutupTerminal : (k.bekerja ? t.hentikanDulu : null))));
    if (sebab != null) return server.saatKabar?.call(sebab);
    tulisan.clear();
    _simpanDraf();
    galat = null;
    beri();
    try {
      await server.minta('shell', {'chat': chat, 'command': perintah, if (diam) 'silent': true});
    } on GalatServer catch (e) {
      galat = e;
      _kembalikan(isi);
      beri();
    } on Terputus {
      // Sudah sampai atau belum tidak diketahui, jadi tidak dikirim ulang. Hasilnya terlihat di chat setelah tersambung.
      server.saatKabar?.call(t.putusJudul);
    }
  }

  /// Tetap memakai folder yang juga dipakai chat lain.
  Future<void> tetapKirim() async {
    final p = ditolak;
    galat = null;
    ditolak = null;
    if (p != null) await server.kirim(p..bersama = true);
  }

  Future<void> lanjutkan() => server.kirim(Pesanan(ref: Server.refBaru(), chat: chat, teks: '', dibuat: DateTime.now().millisecondsSinceEpoch, lanjut: true));

  Future<void> jawab(Tanya t, Pilihan p, {String? catatan, List<Isi>? jawaban}) async {
    if (menjawab != null) return;
    menjawab = (q: t.q, pilihan: p.id);
    galatJawab = null;
    beri();
    try {
      await server.minta('answer', {'chat': chat, 'q': t.q, 'choice': p.id, 'note': ?catatan, 'answers': ?jawaban, 'seen': sidikKartu(t.kartu)});
    } on GalatServer catch (e) {
      menjawab = null;
      if (e.kode == Kode.berubah && e.data?['question'] is Map) k.tanya = Tanya(e.data!['question']! as Isi);
      if (e.kode == Kode.ditutup && k.tanya?.q == t.q) {
        k.tanya = null;
        _ditutup(const DitutupLain(null, null));
      }
      galatJawab = e.teks;
    } on Terputus {
      // Tidak tahu apakah sempat sampai: pertanyaannya dikirim ulang kalau masih terbuka.
      menjawab = null;
    }
    beri();
  }

  void henti([String apa = 'turn', String? yang]) => _lakukan('stop', {'what': apa, 'which': ?yang});

  /// Pesan untuk satu subagent: disisipkan bila ia sedang bekerja, atau menjadi tugas susulan. Tanpa [teks], yang terputus
  /// dilanjutkan. Salah kalau gagal; sebabnya sudah dikabarkan.
  Future<bool> kirimAgent(String id, [String? teks]) async => await _lakukan('agent.send', {'which': id, 'text': ?teks}) != null;

  /// Memberi tugas langsung ke satu subagent bernama; mengembalikan id-nya. Tanpa [tugas], peninjau memeriksa perubahan.
  Future<String?> mulaiAgent(String jenis, [String? tugas]) async => switch (await _lakukan('agent.start', {'kind': jenis, 'task': ?tugas})) { {'which': final String id} => id, _ => null };

  Future<void> atur({String? model, String? berpikir, String? mode}) => _lakukan('set', {'model': ?model, 'thinking': ?berpikir, 'mode': ?mode});

  /// Untuk pesan yang masih antre di server.
  Future<bool> ubahAntrean(String ref, String apa) async {
    final d = await _lakukan('queue.change', {'ref': ref, 'do': apa});
    return d is Map && d['done'] == true;
  }

  /// Mengembalikan null kalau gagal; sebabnya sudah dikabarkan.
  Future<Object?> _lakukan(String t, Isi isi) => server.coba(t, {'chat': chat, ...isi});

  /// Kembali ke sebelum pesan [e]: `both`, `files`, atau `chat`. Pesannya kembali ke kolom tulis kalau chatnya ikut.
  Future<void> urungkan(String e, String apa, String? rencana) async {
    final d = await server.minta('undo', {'chat': chat, 'e': e, 'what': apa, if (apa != 'chat') 'plan': ?rencana});
    if (d case {'text': final String teks}) _kembalikan(teks);
    beri();
  }

  Future<void> batalUrungkan(String? rencana) => server.minta('redo', {'chat': chat, 'plan': ?rencana});

  /// Meringkas isinya sekarang, supaya konteksnya lega lagi.
  Future<void> ringkas() async {
    try {
      await server.minta('chat.compact', {'chat': chat});
    } on GalatServer catch (e) {
      // Mesinnya menolak chat yang masih pendek, dan server menyebutnya galat biasa.
      server.saatKabar?.call(e.kode == Kode.dalam ? server.teks.belumRingkas : e.teks);
    } on Terputus {
      server.saatKabar?.call(server.teks.putusJudul);
    }
  }

  /// Semua isinya diambil lagi dari server. Salinan lama baru dibuang begitu server mulai mengirim yang baru, jadi
  /// sinyal yang putus di tengahnya tidak menghilangkan apa pun.
  Future<bool> muatUlang() async => await _lakukan('chat.open', const {'after': 'muat-ulang'}) != null;

  /// Menarik pesan yang belum dibaca kembali ke kolom tulis, atau menghapusnya.
  Future<void> tarik(BarangPesan b, {required bool ubah}) async {
    final p = server.keluar.where((x) => x.ref == b.ref).firstOrNull;
    if (p != null && !p.diterima && !p.dikirim) {
      server.tarik(p, foto: !ubah);
    } else {
      // Server ikut mengabarkan pesannya kembali; yang ditarik dari sini sudah diurus di bawah.
      _ditarik.add(b.ref!);
      final beres = await ubahAntrean(b.ref!, 'remove');
      if (!beres) _ditarik.remove(b.ref);
      if (!beres) return server.saatKabar?.call(server.teks.sudahDibaca);
      if (p != null) server.tarik(p, foto: !ubah);
      k.antrean = [for (final a in k.antrean) if (a.ref != b.ref) a];
    }
    if (ubah) {
      _kembalikan(b.teks, p?.foto ?? const []);
      fokus.requestFocus();
    }
    beri();
  }

  // --- draf ---

  void aturTempelan(List<String> x) {
    tempelan = x;
    _catatDraf();
    beri();
  }

  /// Sudah menulis yang lain sejak saran ini datang. Berlaku sampai giliran berikutnya.
  bool _saranLewat = false;

  /// Saran pesan berikutnya yang masih layak ditawarkan.
  List<Saran> get saran => _saranLewat || k.bekerja || k.tanya != null || server.putusTampak ? const [] : k.hidup.saran;

  /// Balasan dari notifikasi yang tidak sampai, disimpan di kolom tulis chat ini di belakang yang sudah ada.
  Future<void> titip(String teks) async {
    for (var i = 0; i < 40 && !dimuat; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    if (teks.trim().isEmpty) return;
    tulisan.text = [if (tulisan.text.trim().isNotEmpty) tulisan.text, teks].join('\n');
    _simpanDraf();
  }

  void _catatDraf() {
    if (tulisan.text.isNotEmpty && !k.hidup.saran.any((x) => x.teks == tulisan.text)) _saranLewat = true;
    _draf?.cancel();
    _draf = Timer(const Duration(seconds: 1), _simpanDraf);
  }

  void _simpanDraf() {
    _draf?.cancel();
    _draf = null;
    server.simpanan?.simpanDraf(kunci, [tulisan.text, ...tempelan].join(pemisahTempelan));
  }

  @override
  void dispose() {
    _tutupLain?.cancel();
    _detik?.cancel();
    alir.dispose();
    if (_draf != null) _simpanDraf();
    tulisan.dispose();
    fokus.dispose();
    super.dispose();
  }
}
