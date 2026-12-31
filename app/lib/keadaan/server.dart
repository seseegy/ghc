/// Server yang tersambung: daftar chat, saldo, permintaan, dan kotak keluar. Layar hanya membaca dari sini.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';

import '../bagian/barang.dart' show Berjalan;
import '../bahasa/teks.dart';
import '../data/simpanan.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../sambungan/penghubung.dart';
import 'aktivitas.dart';
import 'chat.dart';
import 'gambar.dart';
import 'tautan.dart';
import 'jadwal.dart';
import 'pengingat.dart';

/// Sambungan putus sebelum jawabannya tiba.
class Terputus implements Exception {
  const Terputus();
}

class PermintaanPairing {
  const PermintaanPairing(this.pairing, this.nama, this.kata);
  final String pairing, nama;
  final List<String> kata;
}

class Server extends ChangeNotifier {
  Server({required this._kenal, required this.hub, required this.simpanan, required this._teks, required this.versiApp, this.id = '', this.saatDicabut, this.saatKabar}) {
    hub.saatKabar = _kabar;
  }

  /// Nama simpanannya di HP ini. Kosong: yang pertama, di simpanan utama.
  final String id;

  /// Pilihan yang hanya berlaku di server ini, misalnya folder terakhir. Null: di setelan app.
  Map<String, String>? setelan;
  final Penghubung hub;
  final Simpanan? simpanan;
  final String versiApp;

  /// Dipanggil sekali, dengan pesan yang belum sempat terkirim.
  final void Function(List<Pesanan> tertahan, String? teks)? saatDicabut;

  /// Kabar singkat untuk seluruh app, misalnya ada perangkat baru.
  final void Function(String teks)? saatKabar;

  ServerKenal _kenal;
  ServerKenal get kenal => _kenal;
  Teks _teks;
  Teks get teks => _teks;

  FaseSambung fase = FaseSambung.mati;
  int? lagi;
  String? teksFase;

  /// Putus sekejap tidak ditampilkan; ini baru benar setelah 1,5 detik.
  bool putusTampak = false;
  Timer? _tampakPutus;
  bool get tersambung => fase == FaseSambung.tersambung;

  /// Berhenti sampai ada yang diperbaiki; dok menampilkan sebabnya.
  bool get berhentiTotal => const {FaseSambung.layananMati, FaseSambung.identitasBeda, FaseSambung.dicabut, FaseSambung.appLama, FaseSambung.serverLama}.contains(fase);

  final baris = <String, BarisChat>{};
  bool chatLagi = false;
  String? _chatBerikut;
  Akun? akun;

  /// Grafik semua proyek yang terakhir diterima; disimpan supaya beranda langsung utuh saat app dibuka.
  Aktivitas? aktivitas;
  /// Semua pesan terjadwal di server ini, untuk mengetahui kapan hasilnya perlu dikabarkan.
  List<PesanTerjadwal> jadwal = const [];

  /// Bahan pengingat yang terakhir diterima; disimpan supaya pengingatnya bisa dihitung tanpa sambungan.
  FaktaIngat? ingat;
  String versi = '';

  /// Yang dikuasai server ini. Diingat antarsambungan, supaya layarnya tidak berubah-ubah saat app baru dibuka.
  Set<String> bisa = const {};
  late final gambar = PemuatGambar(this);
  late final tautan = PemuatTautan(this);
  PermintaanPairing? pairing;
  final kabarPairing = StreamController<({String pairing, bool ok, String? nama})>.broadcast();

  final ruang = <String, RuangChat>{};
  final keluar = <Pesanan>[];

  /// Pesan dari app lama yang chatnya tidak pernah ada dan foldernya tidak tercatat, jadi tidak bisa dikirim. Tetap di
  /// simpanan sampai [ambilTersangkut], supaya tulisannya tidak hilang walau app mati sebelum sempat dilihat.
  final tersangkut = <Pesanan>[];
  List<Pesanan> ambilTersangkut() {
    final l = [...tersangkut];
    tersangkut.clear();
    for (final p in l) {
      unawaited(simpanan?.hapusKeluar(p.ref));
    }
    return l;
  }

  /// Gambar di kolom tulis beranda, untuk chat yang belum dibuat.
  List<Foto> fotoBaru = const [];

  /// Bypass untuk satu chat berikutnya. Hanya di ingatan, jadi tidak pernah menjadi bawaan.
  bool bypassBaru = false;
  bool dimuat = false;

  int _n = 0;
  final _tunggu = <int, (Completer<Object?>, String)>{};
  static final _acak = Random.secure();
  static String refBaru() => 'h_${List.generate(18, (_) => 'abcdefghijklmnopqrstuvwxyz0123456789'[_acak.nextInt(36)]).join()}';

  /// Membaca simpanan, lalu tersambung di belakang.
  Future<void> mulai() async {
    final s = simpanan;
    if (s != null) {
      final (c, k, b, g, i) = await (s.chat(), s.keluar(), s.satu('bisa'), s.satu('aktivitas:isi'), s.satu('ingat:isi')).wait;
      ingat ??= FaktaIngat.baca(i);
      aktivitas ??= Aktivitas.baca(g);
      if (bisa.isEmpty && b != null) bisa = b.split(' ').toSet();
      for (final b in c) {
        baris.putIfAbsent(b.chat, () => b);
      }
      keluar.insertAll(0, k);
      _rapikanKeluar();
    }
    dimuat = true;
    notifyListeners();
    hub.mulai();
  }

  /// Urutan beranda: menunggu, jalan, antre, lalu selesai menurut waktu.
  List<BarisChat> kelompok(Set<String> keadaan) => [for (final b in baris.values) if (keadaan.contains(b.keadaan) && !b.arsip) b]..sort((a, b) => b.waktu.compareTo(a.waktu));
  int get yangJalan => baris.values.where((b) => b.keadaan == 'running').length;

  RuangChat buka(String chat) => ruang[chat] ??= RuangChat(this, chat: chat)..muat();

  // --- permintaan ---

  /// Selesai dengan `data`, atau melempar [GalatServer] atau [Terputus].
  Future<Object?> minta(String t, [Isi isi = const {}]) {
    if (!tersambung) return Future.error(const Terputus());
    final id = ++_n;
    final c = Completer<Object?>();
    _tunggu[id] = (c, t);
    hub.kirim({'t': t, 'id': id, ...isi});
    return c.future;
  }

  void _jawab(int id, Object? data) => _tunggu.remove(id)?.$1.complete(data);

  // --- kabar dari penjaga sambungan ---

  void _kabar(Kabar k) {
    switch (k) {
      case KabarSambung():
        _sambung(k);
      case KabarPesan():
        final kena = <RuangChat>{};
        var saya = false;
        for (final m in k.pesan) {
          final (a, b) = _pesan(m, k);
          saya = saya || a;
          if (b != null) kena.add(b);
        }
        for (final r in kena) {
          r.beriPesan();
        }
        if (saya) notifyListeners();
    }
  }

  void _sambung(KabarSambung k) {
    final dulu = fase;
    fase = k.fase;
    lagi = k.lagi;
    teksFase = k.teks;
    if (fase == FaseSambung.tersambung) {
      if (dulu != fase) sejak = DateTime.now().millisecondsSinceEpoch;
      _tampakPutus?.cancel();
      _tampakPutus = null;
      putusTampak = false;
      _susul();
    } else {
      if (dulu == FaseSambung.tersambung) {
        sejak = null;
        terakhir = DateTime.now().millisecondsSinceEpoch;
        // Server melupakan siapa yang menonton begitu sambungannya putus.
        for (final r in ruang.values) {
          r.menonton = false;
        }
      }
      if (dulu == FaseSambung.tersambung || _tunggu.isNotEmpty) {
        final semua = _tunggu.values.toList();
        _tunggu.clear();
        for (final (c, _) in semua) {
          c
            ..future.ignore()
            ..completeError(const Terputus());
        }
      }
      if (berhentiTotal || fase == FaseSambung.memperbarui) {
        _tampakPutus?.cancel();
        putusTampak = true;
      } else if (!putusTampak) {
        _tampakPutus ??= Timer(const Duration(milliseconds: 1500), () {
          putusTampak = true;
          _semua();
        });
      }
    }
    _semua();
    if (fase == FaseSambung.dicabut) saatDicabut?.call([for (final p in [...keluar, ...tersangkut]) if (!p.diterima && !p.lanjut) p], k.teks);
  }

  void _semua() {
    notifyListeners();
    for (final r in ruang.values) {
      r.beri();
    }
  }

  /// Waktu entri terakhir yang pernah tampil di HP ini, menurut chatnya.
  final terlihat = <String, int>{};

  /// App di belakang: chat yang terbuka di layar tidak lagi dianggap sedang dibaca, dan isinya tidak dialirkan.
  bool _istirahat = false;
  bool get istirahat => _istirahat;
  set istirahat(bool ya) {
    if (ya == _istirahat) return;
    _istirahat = ya;
    for (final r in ruang.values) {
      if (!r.dilihat || r.chat == null) continue;
      ya ? r.catatTerlihat() : r.kembaliDilihat();
      if (!ya) {
        unawaited(r.tonton());
      } else if (r.menonton) {
        r.menonton = false;
        if (tersambung) minta('chat.close', {'chat': r.chat}).ignore();
      }
    }
  }

  void _susul() {
    for (final r in ruang.values) {
      if (r.dilihat && r.chat != null && !_istirahat) unawaited(r.tonton());
    }
    _rapikanKeluar();
    // Yang sudah diterima juga: tahapnya bisa berubah selama putus, dan server mengenali ref yang sama.
    for (final p in List.of(keluar)) {
      p.dikirim = false;
      _pos(p);
    }
  }

  (bool, RuangChat?) _pesan(Isi m, KabarPesan k) {
    switch (m['t']) {
      case 'welcome':
        versi = m['versi']! as String;
        bisa = (m['can']! as List).cast<String>().toSet();
        simpanan?.simpanSetelan('bisa', bisa.join(' '));
        Berjalan.selisih = (m['now']! as int) - DateTime.now().millisecondsSinceEpoch;
        if (bisa.contains('schedule')) unawaited(ambilJadwal());
        unawaited(ambilIngat());
        final nama = m['nama']! as String;
        if (nama != _kenal.nama) {
          _kenal = _kenal.ganti(nama: nama);
          unawaited(simpanan?.simpanServer(_kenal));
        }
        return (true, null);
      case 'ok':
        _jawab(m['re']! as int, m['data']);
        return (false, null);
      case 'error':
        final e = GalatServer.dari(m);
        final re = m['re'];
        if (re is int) _tunggu.remove(re)?.$1.completeError(e);
        return (false, null);
      case 'chats':
        _daftarBaru(m);
        return (true, null);
      case 'chat.meta':
        final b = BarisChat(m['row']! as Isi);
        _catat(b);
        return (true, ruang[b.chat]);
      case 'chat.gone':
        final c = m['chat']! as String;
        baris.remove(c);
        simpanan?.hapusChat(c);
        ruang[c]?.hilang = true;
        return (true, ruang[c]);
      case 'account':
        akun = Akun(m);
        return (true, null);
      case 'pair.ask':
        pairing = PermintaanPairing(m['pairing']! as String, m['name']! as String, (m['words']! as List).cast());
        return (true, null);
      case 'pair.over':
        if (pairing?.pairing == m['pairing']) pairing = null;
        kabarPairing.add((pairing: m['pairing']! as String, ok: m['ok'] == true, nama: m['name'] as String?));
        return (true, null);
      case 'notice' when m['chat'] == null:
        saatKabar?.call(m['text']! as String);
        if ((m['code'] as String? ?? '').startsWith('schedule')) unawaited(ambilJadwal());
        return (false, null);
      case 'prompt.ack':
        return (true, _terima(m));
    }
    final r = ruang[m['chat']];
    if (r == null) return (false, null);
    r.terapkan(m, k);
    return (false, r);
  }

  void _daftarBaru(Isi m) {
    final rows = (m['rows']! as List).cast<Isi>().map(BarisChat.new).toList();
    // Daftar pertama berisi yang terbaru; yang seharusnya ada di rentang itu tetapi tidak disebut sudah dihapus.
    final batas = m['more'] == true && rows.isNotEmpty ? rows.map((b) => b.waktu).reduce(min) : 0;
    final ada = rows.map((b) => b.chat).toSet();
    baris.removeWhere((id, b) {
      final hilang = !ada.contains(id) && !b.arsip && (m['more'] != true || b.waktu > batas);
      if (hilang) simpanan?.hapusChat(id);
      return hilang;
    });
    rows.forEach(_catat);
    chatLagi = m['more'] == true;
    _chatBerikut = m['next'] as String?;
  }

  /// Daftar chat dan saldo diambil lagi dari server. Selagi putus, yang dicoba sambungannya.
  Future<void> segarkan() async {
    if (!tersambung) return hub.cobaSekarang();
    try {
      final [d, a] = await Future.wait([minta('chats.list'), minta('account')]).timeout(const Duration(seconds: 15));
      _daftarBaru(d! as Isi);
      akun = Akun(a! as Isi);
      notifyListeners();
    } on GalatServer catch (e) {
      saatKabar?.call(e.teks);
    } on Terputus {
      saatKabar?.call(teks.putusJudul);
    } on TimeoutException {
      saatKabar?.call(teks.putusJudul);
    }
  }

  /// Saldo beserta paket dan tanggal hangusnya.
  Future<Isi> ambilKredit() async {
    final d = await minta('account') as Isi;
    akun = Akun(d);
    notifyListeners();
    return d;
  }

  /// Aktivitas setahun, dari semua proyek atau satu [folder].
  Future<Aktivitas> mintaAktivitas([String? folder]) async {
    final a = Aktivitas(await minta('activity', {'folder': ?folder}) as Isi);
    if (folder == null) {
      aktivitas = a;
      simpanan?.simpanSetelan('aktivitas:isi', jsonEncode(a.mentah));
      notifyListeners();
    }
    return a;
  }

  /// Untuk kartu di beranda: gagal berarti yang lama tetap tampil.
  Future<void> ambilAktivitas() async {
    if (!bisa.contains('activity')) return;
    try {
      await mintaAktivitas();
    } on GalatServer catch (_) {
    } on Terputus catch (_) {}
  }

  /// Gagal berarti yang lama tetap dipakai.
  Future<bool> ambilJadwal() async {
    if (!bisa.contains('schedule')) return true;
    try {
      jadwal = DaftarJadwal(await minta('schedules') as Isi).isi;
      notifyListeners();
      return true;
    } on GalatServer catch (_) {
    } on Terputus catch (_) {}
    return false;
  }

  /// Gagal berarti yang lama tetap dipakai.
  Future<bool> ambilIngat() async {
    if (!bisa.contains('remind')) return false;
    try {
      final f = FaktaIngat(await minta('reminders') as Isi, Berjalan.kiniServer.millisecondsSinceEpoch);
      ingat = f;
      simpanan?.simpanSetelan('ingat:isi', f.tulis());
      notifyListeners();
      return true;
    } on GalatServer catch (_) {
    } on Terputus catch (_) {}
    return false;
  }

  /// Chat yang cocok dengan [cari], dari server. Tidak masuk ke beranda.
  Future<({List<BarisChat> baris, String? berikut})> cariChat({String cari = '', String? folder, bool arsip = false, String? sesudah}) async {
    final d = await minta('chats.list', {if (cari.isNotEmpty) 'q': cari, 'folder': ?folder, if (arsip) 'archived': true, 'after': ?sesudah}) as Isi;
    return (baris: [for (final x in (d['rows']! as List).cast<Isi>()) BarisChat(x)], berikut: d['more'] == true ? d['next'] as String? : null);
  }

  /// Mengenali chat yang ditemukan lewat pencarian, supaya judul dan foldernya ada saat dibuka.
  void kenali(BarisChat b) {
    if (!baris.containsKey(b.chat)) _catat(b);
  }

  /// Seperti [minta], tetapi sebab gagalnya langsung dikabarkan dan hasilnya null.
  Future<Object?> coba(String t, Isi isi) async {
    try {
      return await minta(t, isi) ?? const <String, Object?>{};
    } on GalatServer catch (e) {
      saatKabar?.call(e.teks);
    } on Terputus {
      saatKabar?.call(teks.putusJudul);
    }
    return null;
  }

  void _catat(BarisChat b) {
    baris[b.chat] = b;
    simpanan?.simpanBaris(b);
  }

  /// Halaman berikutnya dari daftar chat.
  Future<void> muatLagi() async {
    final s = _chatBerikut;
    if (s == null) return;
    final d = await minta('chats.list', {'after': s}) as Isi;
    for (final x in (d['rows']! as List).cast<Isi>()) {
      _catat(BarisChat(x));
    }
    chatLagi = d['more'] == true;
    _chatBerikut = d['next'] as String?;
    notifyListeners();
  }

  // --- kotak keluar ---

  /// Disimpan dulu, baru dikirim, supaya pesan tidak hilang walau app mati saat itu juga.
  Future<void> kirim(Pesanan p) async {
    keluar.add(p);
    notifyListeners();
    ruang[p.kunciChat]?.beri();
    await simpanan?.pindahKeluar(p);
    _pos(p);
  }

  void _pos(Pesanan p) {
    if (!tersambung || p.dikirim || !keluar.contains(p)) return;
    var chat = p.chat;
    // Chatnya sendiri belum dibuat server; dikirim setelah pesan pertamanya diterima.
    if (chat != null && chat.startsWith('baru:')) {
      final kunci = chat;
      final induk = kunci.substring(5);
      if (keluar.any((x) => x.ref == induk)) return;
      final ganti = _lepasDariInduk(p, asal: ruang[kunci]?.pertama);
      if (ganti == null) return notifyListeners();
      p = ganti;
      chat = p.chat;
    }
    // Pesan sesudahnya tidak boleh mendahului pesan yang gambarnya masih diunggah.
    if (chat != null && keluar.takeWhile((x) => x != p).any((x) => x.mengunggah && x.chat == chat)) return;
    p.dikirim = true;
    final isi = <String, Object?>{'ref': p.ref, 'text': p.teks, if (p.foto.any((f) => !f.berkas)) 'images': [for (final f in p.foto) if (!f.berkas) {'sha': f.sha, 'mime': f.mime}], if (p.foto.any((f) => f.berkas)) 'files': [for (final f in p.foto) if (f.nama case final n?) {'sha': f.sha, 'name': n, 'size': f.ukuran}], if (p.bersama) 'shared': true};
    Future<Object?> pesan() => p.lanjut
        ? minta('chat.continue', {'chat': chat, 'ref': p.ref, if (p.bersama) 'shared': true})
        : (chat == null
            ? minta('chat.new', {'folder': p.folder, ...isi, 'model': ?p.model, 'thinking': ?p.berpikir, 'mode': ?p.mode})
            : minta('prompt', {'chat': chat, ...isi, 'how': p.cara}));
    (p.foto.isEmpty ? pesan() : _unggah(p, pesan)).then((_) {}, onError: (Object e) {
      p.dikirim = false;
      // Putus: tetap di kotak keluar dan dikirim lagi. Ditolak: pengguna yang memutuskan.
      if (e is! GalatServer) return;
      final followers = p.chat == null ? keluar.where((q) => q != p && q.chat == 'baru:${p.ref}').toList() : const <Pesanan>[];
      for (final q in followers) {
        _buang(q, foto: false);
      }
      _buang(p, foto: false);
      final r = ruang[p.kunciChat];
      r?.tolakKirim(p, e, lain: followers);
      if (r == null) saatKabar?.call(e.teks);
      notifyListeners();
      if (p.foto.isNotEmpty) _posBelakang(p);
    });
  }

  /// Melepas pesan dari kelompok chat baru yang pesan pembukanya sudah tidak ada. Mengembalikan penggantinya, atau null
  /// bila pesan itu menunggu dikembalikan ke kolom tulis ([tersangkut]). Pesan seperti ini tidak akan pernah dikirim dan
  /// dulu menahan penjaga sambungan selamanya.
  Pesanan? _lepasDariInduk(Pesanan p, {Pesanan? asal}) {
    final chat = p.chat;
    if (chat == null || !chat.startsWith('baru:')) return p;
    final r = ruang.remove(chat);
    final Pesanan ganti;
    if (p.folder != null) {
      p.chat = null;
      unawaited(simpanan?.simpanKeluar(p));
      ganti = p;
    } else if (asal != null && asal.folder != null) {
      ganti = Pesanan(
        ref: p.ref,
        teks: p.teks,
        dibuat: p.dibuat,
        cara: p.cara,
        folder: asal.folder,
        model: asal.model,
        berpikir: asal.berpikir,
        mode: asal.mode,
        bersama: p.bersama || asal.bersama,
        lanjut: p.lanjut,
        foto: p.foto,
      );
      final i = keluar.indexOf(p);
      if (i >= 0) keluar[i] = ganti;
      unawaited(simpanan?.simpanKeluar(ganti));
    } else {
      if (p.teks.isEmpty && p.foto.isEmpty) {
        _buang(p);
      } else {
        keluar.remove(p);
        tersangkut.add(p);
      }
      return null;
    }
    if (r != null) {
      r.pertama = ganti;
      ruang[ganti.kunciChat] = r;
    }
    // Pesan sesudahnya di kelompok yang sama ikut pindah ke pembuka baru ini.
    for (final q in keluar) {
      if (q != ganti && q.chat == chat) {
        q.chat = 'baru:${ganti.ref}';
        unawaited(simpanan?.simpanKeluar(q));
      }
    }
    return ganti;
  }

  /// Membetulkan pesan yatim dari data lama: pembuka chat barunya sudah hilang, jadi pesan itu tidak pernah terkirim.
  void _rapikanKeluar() {
    var ulang = true;
    while (ulang) {
      ulang = false;
      for (final p in List.of(keluar)) {
        final chat = p.chat;
        if (chat == null || !chat.startsWith('baru:')) continue;
        if (keluar.any((x) => x.ref == chat.substring(5))) continue;
        final asal = ruang[chat]?.pertama;
        _lepasDariInduk(p, asal: asal);
        ulang = true;
      }
    }
  }

  /// Gambarnya dikirim lebih dulu, sepotong demi sepotong. Yang sudah ada di server tidak dikirim dua kali.
  Future<Object?> _unggah(Pesanan p, Future<Object?> Function() pesan) async {
    p.mengunggah = true;
    try {
      // Server lama tidak mengenal berkas, dan akan mengirim pesannya tanpa lampiran itu.
      if (p.foto.any((f) => f.berkas) && !bisa.contains('file')) throw GalatServer(Kode.pesanSalah, teks.perluServer(teks.kirimBerkas));
      if (!bisa.contains('attach.any') && (p.foto.length > Batas.lampiranSekaliLama || p.foto.any((f) => f.ukuran > Batas.lampiranLama))) throw GalatServer(Kode.pesanSalah, teks.perluServer(teks.kirimBesar));
      final semua = p.foto.fold(0, (n, f) => n + f.ukuran);
      var ke = 0, sudah = 0;
      for (final f in p.foto) {
        // Dibaca sepotong demi sepotong, supaya berkas besar tidak memenuhi memori HP.
        final RandomAccessFile dari;
        final int besar;
        try {
          dari = File(f.jalur).openSync();
          besar = dari.lengthSync();
        } on FileSystemException {
          throw GalatServer(Kode.pesanSalah, teks.gambarHilang);
        }
        try {
          if (!f.berkas) {
            gambar.ingat('ref:${p.ref}:${ke++}', dari.readSync(besar));
          }
          final n = max(1, (besar / Batas.potongGambar).ceil());
          for (var i = 0; i < n;) {
            dari.setPositionSync(i * Batas.potongGambar);
            final d = await minta('blob.put', {'sha': f.sha, 'size': besar, 'i': i, 'n': n, 'data': base64Encode(dari.readSync(Batas.potongGambar))});
            if (d is Map && d['have'] == true) break;
            // Server menyebut potongan yang masih kurang, jadi unggahan yang terputus tidak mulai dari awal.
            i = switch (d) { {'next': final int k} when k > i && k < n => k, _ => i + 1 };
            _terunggah(p, sudah + min(besar, i * Batas.potongGambar), semua);
          }
          sudah += besar;
          _terunggah(p, sudah, semua);
        } on FileSystemException {
          throw GalatServer(Kode.pesanSalah, teks.gambarHilang);
        } finally {
          dari.closeSync();
        }
      }
    } finally {
      p.mengunggah = false;
      p.persen = null;
    }
    // Pesannya sendiri lebih dulu, baru yang ditahan di belakangnya.
    final f = pesan();
    _posBelakang(p);
    return f;
  }

  /// Persennya hanya disebut untuk lampiran yang butuh waktu, dan hanya dikabarkan saat angkanya berubah.
  void _terunggah(Pesanan p, int sudah, int semua) {
    if (semua < 2 * 1024 * 1024) return;
    final persen = (sudah * 100 / semua).floor().clamp(0, 100);
    if (persen == p.persen) return;
    p.persen = persen;
    ruang[p.kunciChat]?.beri();
  }

  void _posBelakang(Pesanan p) {
    for (final q in List.of(keluar)) {
      if (q != p && q.chat == p.chat) _pos(q);
    }
  }

  /// [foto] false: gambarnya kembali ke kolom tulis, jadi berkasnya jangan dihapus.
  void _buang(Pesanan p, {bool foto = true}) {
    keluar.remove(p);
    unawaited(simpanan?.hapusKeluar(p.ref));
    if (foto) buangFoto(p.foto);
  }

  /// Kapan sambungan yang sekarang mulai, dan kapan terakhir kali tersambung.
  int? sejak, terakhir;

  /// Waktu bolak-balik ke layanan di server, dalam milidetik. Diukur tiga kali dan diambil yang tercepat.
  Future<int?> ukurJawab() async {
    int? cepat;
    try {
      for (var i = 0; i < 3; i++) {
        final j = Stopwatch()..start();
        await minta('ping');
        cepat = min(cepat ?? j.elapsedMilliseconds, j.elapsedMilliseconds);
      }
    } catch (_) {
      // Putus di tengah: yang sudah terukur tetap berguna.
    }
    return cepat;
  }

  /// Membuang salinan isi chat di HP. Chat yang sedang tidak dipakai dibaca lagi dari server saat dibuka.
  Future<void> kosongkanSalinan() async {
    final s = simpanan;
    if (s == null) return;
    // Ruang yang tidak dipakai dilepas dulu, supaya entri yang menyusul tidak tersimpan sebagai salinan yang bolong.
    final dipakai = <String, RuangChat>{};
    for (final MapEntry(key: id, value: r) in ruang.entries.toList()) {
      if (r.chat == null) continue;
      if (r.dilihat || r.foto.isNotEmpty || r.ditolak != null || r.tulisan.text.isNotEmpty || r.milikku.isNotEmpty) {
        dipakai[id] = r;
      } else {
        ruang.remove(id);
        r.dispose();
      }
    }
    await (s.kosongkan(), gambar.kosongkan()).wait;
    for (final MapEntry(key: id, value: r) in dipakai.entries) {
      for (final e in r.k.entri) {
        s.simpanEntri(id, e.e, jsonEncode(e.j));
      }
    }
  }

  /// Berkas gambar yang tidak dipakai pesan lain dihapus dari HP.
  void buangFoto(Iterable<Foto> l) {
    for (final f in l) {
      final dipakai = [for (final x in [...keluar, ...tersangkut]) x.foto, for (final r in ruang.values) ...[r.foto, r.ditolak?.foto ?? const <Foto>[]], fotoBaru];
      if (dipakai.any((l) => l.any((y) => y.sha == f.sha))) continue;
      File(f.jalur).delete().ignore();
    }
  }

  RuangChat? _terima(Isi m) {
    final re = m['re'];
    if (re is int) _jawab(re, m);
    final ref = m['ref']! as String, chat = m['chat']! as String;
    final p = keluar.where((x) => x.ref == ref).firstOrNull;
    if (p == null) return ruang[chat]?..tahapPesan(m, null);
    if (p.chat == null) _jadi(p, chat);
    p.diterima = true;
    final r = ruang[chat];
    if (m['stage'] != 'saved') _buang(p, foto: m['stage'] != 'returned');
    r?.tahapPesan(m, p);
    return r;
  }

  /// Chat baru sudah punya id: ruang yang terbuka dan pesan sesudahnya pindah ke id itu.
  void _jadi(Pesanan p, String chat) {
    final lama = p.kunciChat;
    p.chat = chat;
    unawaited(simpanan?.simpanKeluar(p));
    final r = ruang.remove(lama);
    if (r != null) {
      ruang[chat] = r;
      r.jadi(chat);
    }
    for (final q in keluar) {
      if (q.chat == lama) {
        q.chat = chat;
        unawaited(simpanan?.simpanKeluar(q));
        _pos(q);
      }
    }
  }

  /// Menarik kembali pesan yang belum sampai ke server.
  void tarik(Pesanan p, {bool foto = true}) {
    _buang(p, foto: foto);
    notifyListeners();
    ruang[p.kunciChat]?.beri();
  }

  // --- lain-lain ---

  void gantiBahasa(Teks t) {
    if (t == _teks) return;
    _teks = t;
    hub.setelan(SetelanKerja(versiApp: versiApp, bahasa: t.kode));
    // Kalimat dari server mengikuti bahasa saat menyapa, jadi perlu menyapa lagi.
    if (tersambung) {
      hub
        ..berhenti()
        ..mulai();
    }
  }

  void jawabPairing(PermintaanPairing p, bool ok) {
    pairing = null;
    notifyListeners();
    minta('pair.approve', {'pairing': p.pairing, 'ok': ok}).then((_) {}, onError: (Object e) {
      if (e is GalatServer) saatKabar?.call(e.teks);
    });
  }

  @override
  void dispose() {
    _tampakPutus?.cancel();
    unawaited(hub.tutup());
    unawaited(kabarPairing.close());
    // Chat yang dimulai di HP ini terdaftar dengan dua nama: sebelum dan sesudah server membuatnya.
    for (final r in ruang.values.toSet()) {
      r.dispose();
    }
    super.dispose();
  }
}
