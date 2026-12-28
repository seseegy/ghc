/// Isi widget di layar utama HP. Di sini diputuskan apa yang tampil; Android hanya menggambarnya (`Papan.kt`), juga
/// setelah app ditutup. Karena itu setiap isi membawa waktunya: yang sudah lama tidak ditampilkan seolah masih berlaku.
library;

import 'dart:async';

import '../aplikasi.dart';
import '../bahasa/teks.dart';
import '../hp.dart';
import '../protokol/pesan.dart';
import '../sambungan/penghubung.dart' show FaseSambung;
import 'aktivitas.dart';
import 'chat.dart';
import 'pengabar.dart';
import 'server.dart';
import 'susunan.dart';

/// Semua widget, menurut urutan di layar Widget.
const jenisPapan = ['chat', 'izin', 'tulis', 'pantau', 'nempel', 'aktivitas', 'kredit', 'server', 'proyek'];

/// Widget yang isinya dipilih saat dipasang.
const papanDiatur = {'tulis', 'pantau', 'proyek'};

/// Setelan app: `hp` kalau warnanya ikut warna HP.
const kunciWarnaPapan = 'papan:warna';

/// Kreditnya tidak berlaku di endpoint khusus, jadi widgetnya tidak ditawarkan.
bool tanpaKredit(Server s) => s.aktivitas == null ? s.akun != null && s.akun!.saldo == null : !s.aktivitas!.ukuran.contains('credits');

/// Penolakan dari widget yang sudah diterima server.
typedef Ditolak = ({String q, String chat, String kode, int pada});

Map<String, String> kataPapan(Teks t) => {
      'belum': t.papanBelum, 'belum_isi': t.papanBelumIsi, 'menunggu': t.papanMenungguN, 'jalan': t.papanJalanN, 'tenang': t.papanTenangSaja, 'tak_kerja': t.papanTenang, //
      'dtk': t.papanDtk, 'mnt': t.papanMnt, 'jam': t.papanJam, 'hari': t.papanHari, 'titik': t.id ? '.' : ':', 'lalu': t.papanLalu, 'pada': t.papanPada, 'memperbarui': t.papanMemperbarui, 'perbarui': t.papanPerbarui, 'lama': t.papanLama, //
      'putus': t.papanPutus, 'terakhir': t.papanTerakhir, 'tadi_menunggu': t.papanTadiMenunggu, 'tadi_jalan': t.papanTadiJalan, 'antre': t.papanAntre, 'menunggu_izin': t.papanMenungguIzin, 'baru': t.papanBaru, //
      'tersembunyi': t.papanTersembunyi, 'n_menunggu': t.papanNMenunggu, 'n_jalan': t.papanNJalan, 'belum_chat': t.papanBelumChat, 'belum_chat_isi': t.papanBelumChatIsi, //
      'sudah_ditolak': t.papanSudahDitolak, 'menolak': t.papanMenolak, 'berikutnya': t.papanBerikutnya, 'lanjut_tanpa': t.papanLanjutTanpa, 'buka_chat': t.papanBukaChat, 'server_putus': t.papanServerPutus, 'putus_izin': t.papanPutusIzin, 'buka_app': t.papanBukaApp, //
      'tak_menunggu': t.papanTakMenunggu, 'tak_menunggu_isi': t.papanTakMenungguIsi, 'n_izin': t.papanNIzin, 'izin_rahasia': t.papanIzinRahasia, 'buka_kunci': t.papanBukaKunci, 'mungkin_dijawab': t.papanMungkinDijawab, 'periksa': t.papanPeriksa, //
      'lainnya': t.papanLainnya, 'minta_izin': t.papanMintaIzin, 'lihat': t.papanLihat, 'menunggu_lama': t.papanMenungguLama, 'lihat_izinkan': t.papanLihatIzinkan, 'tolak': t.papanTolak, //
      'lampirkan': t.lampirkan, 'lanjut': t.dokLanjut, 'pilih_proyek': t.papanPilihProyek, 'pilih_proyek_pendek': t.papanPilihProyekPendek, 'tulis': t.papanTulis, 'pilih_chat': t.papanPilihChat, 'pilih_chat_isi': t.papanPilihChatIsi, 'chat_dihapus': t.papanChatDihapus, 'satu_dipantau': t.papanSatuDipantau, //
      'pantau_rahasia': t.papanPantauRahasia, 'sedang_jalan': t.papanSedangJalan, 'selesai': t.papanSelesai, 'gagal': t.papanGagal, 'tetap_bekerja': t.papanTetapBekerja, 'langkah_terakhir': t.papanLangkahTerakhir, 'kredit': t.kredit, //
      'aktivitas': t.aktivitas, 'aktivitas_belum': t.papanAktivitasBelum, 'aktivitas_kosong': t.papanAktivitasKosong, 'tersisa': t.kreditTersisa, 'tanpa_kredit': t.papanTanpaKredit, 'tanpa_kredit_isi': t.papanTanpaKreditIsi, 'saldo_belum': t.papanSaldoBelum, //
      'server': t.papanNama('server'), 'proyek_rahasia': t.papanProyekRahasia, 'proyek_rahasia_isi': t.papanProyekRahasiaIsi, 'belum_proyek': t.papanBelumProyek, 'belum_proyek_isi': t.papanBelumProyekIsi, //
    };

const _urutan = {'waiting': 0, 'running': 1, 'queued': 2};
const _sibuk = {'waiting', 'running', 'queued'};
String _keadaan(BarisChat b) => switch (b.keadaan) { 'waiting' => 'tanya', 'running' => 'jalan', 'queued' => 'antre', 'cut' => 'gagal', _ => b.akhir == 'failed' ? 'gagal' : 'selesai' };

/// Kapan yang sekarang mulai: menunggu dihitung sejak bertanya, bekerja sejak gilirannya mulai.
int _sejak(BarisChat b) => b.keadaan == 'waiting' ? b.waktu : (b.sejak ?? b.waktu);

/// `/home/kamu/toko` menjadi `~/toko`, tanpa bertanya ke server di mana foldernya.
String folderPendek(String f) => f.replaceFirst(RegExp(r'^(/home/[^/]+|/Users/[^/]+|/root)(?=/|$)'), '~');

/// [terpasang] menentukan yang dikumpulkan: yang perlu dicari hanya ikut kalau widgetnya ada di layar utama.
///
/// Dengan kunci app menyala, judul chat, nama proyek, dan isi izin tidak pernah meninggalkan app: layar utama terlihat
/// siapa pun yang memegang HP-nya.
Map<String, Object?> isiPapan(Aplikasi app, {required DateTime kini, List<PapanTerpasang> terpasang = const [], Map<String, Tanya> tanya = const {}, Ditolak? ditolak}) {
  final t = app.teks, semua = app.servers, rahasia = app.kunciApp;
  final sambung = [for (final s in semua) if (s.tersambung) s];
  final dasar = <String, Object?>{'pada': kini.millisecondsSinceEpoch, 'rahasia': rahasia, 'hp': app.baca(kunciWarnaPapan) == 'hp', 'kata': kataPapan(t)};
  if (semua.isEmpty) return {...dasar, 'belum': true};
  if (sambung.isEmpty) {
    // Yang tampil keadaan terakhir yang benar-benar diketahui, dengan waktunya.
    final terakhir = int.tryParse(app.baca('papan:pada') ?? '') ?? [0, for (final s in semua) for (final b in s.baris.values) b.waktu].reduce((a, b) => a > b ? a : b);
    dasar['pada'] = terakhir;
    // Setelah app ditinggalkan dan tidak ada yang bekerja, sambungannya memang dilepas. Itu bukan server yang hilang.
    final dijaga = app.diDepan || app.pengabar.menjaga;
    if (dijaga && terakhir > 0 && semua.any((s) => s.putusTampak && s.fase != FaseSambung.mati)) dasar['putus'] = terakhir;
  }
  // Selama masih ada server lain yang tersambung, chat di server yang putus tidak dihitung bekerja.
  bool hidup(Server s) => sambung.isEmpty || s.tersambung;
  final chat = [for (final s in semua) for (final b in s.baris.values) if (!b.arsip) (s, b)]
    ..sort((x, y) {
      int nilai((Server, BarisChat) z) => hidup(z.$1) ? (_urutan[z.$2.keadaan] ?? 3) : 3;
      final u = nilai(x).compareTo(nilai(y));
      return u != 0 ? u : y.$2.waktu.compareTo(x.$2.waktu);
    });
  final menunggu = [for (final (s, b) in chat) if (b.keadaan == 'waiting' && hidup(s)) (s, b)];
  final punya = {for (final p in terpasang) p.jenis};
  final aktif = app.server ?? semua.first;
  return {
    ...dasar,
    'judul': semua.length == 1 ? semua.single.kenal.nama : 'GripHub Code',
    'menunggu': menunggu.length,
    'jalan': chat.where((x) => const {'running', 'queued'}.contains(x.$2.keadaan) && hidup(x.$1)).length,
    'chat': rahasia
        ? const <Object>[]
        : [
            for (final (s, b) in chat.take(12))
              {
                'chat': b.chat, 'judul': b.judul, 'proyek': b.namaFolder, 'ket': b.baris.trim().split('\n').first, //
                if (_sibuk.contains(b.keadaan) && !hidup(s)) ...{'k': 'lama', 'kanan': b.keadaan == 'waiting' ? t.papanTadiMenunggu : t.papanTadiJalan} else 'k': _keadaan(b),
                if (_sibuk.contains(b.keadaan)) 'sejak': _sejak(b) else 'kanan': t.kapan(b.waktu, kini),
              },
          ],
    'izin': _izin(t, menunggu, tanya, rahasia: rahasia),
    if (ditolak != null && !rahasia) 'ditolak': {'q': ditolak.q, 'chat': ditolak.chat, 'kode': ditolak.kode, 'pada': ditolak.pada},
    if (punya.contains('pantau')) 'pantau': {for (final p in terpasang) if (p.jenis == 'pantau') if (p.atur?['chat'] case final String c) c: _pantau(t, app, c, kini, rahasia: rahasia)},
    if (aktif.aktivitas case final a?) 'aktivitas': _aktivitas(t, a),
    'kredit': _kredit(t, aktif),
    'server': [
      for (final s in semua)
        {
          'id': s.id, 'nama': s.kenal.nama, 'k': s.tersambung ? 'sambung' : (sambung.isEmpty && !dasar.containsKey('putus') ? 'lama' : 'putus'), //
          'ket': s.tersambung || s.terakhir == null ? (s.versi.isEmpty ? '' : 'griphub ${s.versi}') : t.papanTerakhir.replaceFirst('{x}', t.kapan(s.terakhir!, kini)), //
          ...switch (s) {
            _ when !s.tersambung => {'kanan': sambung.isEmpty && !dasar.containsKey('putus') ? '' : t.papanPutus, 'nada': 'gagal'},
            _ when s.kelompok(const {'waiting'}).isNotEmpty => {'kanan': t.papanMenungguN.replaceFirst('{n}', '${s.kelompok(const {'waiting'}).length}'), 'nada': 'tanya'},
            _ when s.yangJalan > 0 => {'kanan': t.jalan(s.yangJalan), 'nada': 'jalan'},
            _ => {'kanan': t.papanTenangSaja},
          },
        },
    ],
    'server_ket': t.papanTersambung(sambung.length, semua.length),
    'proyek': rahasia ? const <Object>[] : [for (final p in proyekSering(semua).take(8)) {'server': p.server.id, 'folder': p.folder, 'nama': namaTerakhir(p.folder), 'tempat': p.server.kenal.nama}],
  };
}

/// Folder yang paling sering dipakai untuk chat, lalu yang terakhir dipakai.
List<({Server server, String folder, int kali, int waktu})> proyekSering(Iterable<Server> semua) {
  final hitung = <(Server, String), (int, int)>{};
  for (final s in semua) {
    for (final b in s.baris.values) {
      final (n, w) = hitung[(s, b.folder)] ?? (0, 0);
      hitung[(s, b.folder)] = (n + 1, b.waktu > w ? b.waktu : w);
    }
  }
  return [for (final MapEntry(key: (s, f), value: (n, w)) in hitung.entries) (server: s, folder: f, kali: n, waktu: w)]..sort((a, b) => a.kali != b.kali ? b.kali - a.kali : b.waktu.compareTo(a.waktu));
}

/// Yang paling lama menunggu dulu.
Map<String, Object?> _izin(Teks t, List<(Server, BarisChat)> menunggu, Map<String, Tanya> tanya, {required bool rahasia}) {
  if (menunggu.isEmpty) return const {'jumlah': 0};
  final b = menunggu.map((x) => x.$2).reduce((a, b) => a.waktu <= b.waktu ? a : b);
  if (rahasia) return {'jumlah': menunggu.length};
  final q = tanya[b.chat];
  final tolak = q == null ? null : Pengabar.aksiKartuSaja(t, q).where((a) => a['aman'] == true).firstOrNull;
  return {
    'jumlah': menunggu.length, 'chat': b.chat, 'judul': q?.kartu.judul ?? t.papanMintaIzin, 'proyek': b.namaFolder, 'sejak': b.waktu, //
    'kode': q == null ? b.baris : Pengabar.isiKartu(q.kartu).split('\n').where((x) => x.trim().isNotEmpty).take(4).join('\n'),
    'di': t.papanDi(folderPendek(b.folder)),
    'q': ?q?.q,
    if (tolak != null) 'tolak': {'id': tolak['id'], 'tanya': tolak['tanya'], 'sidik': tolak['sidik']},
  };
}

Map<String, Object?> _pantau(Teks t, Aplikasi app, String chat, DateTime kini, {required bool rahasia}) {
  final s = app.servers.where((s) => s.baris.containsKey(chat)).firstOrNull, b = s?.baris[chat];
  if (s == null || b == null) return {'hilang': app.servers.every((s) => s.tersambung && s.dimuat)};
  final keadaan = _keadaan(b), sibuk = _sibuk.contains(b.keadaan);
  if (rahasia) return {'k': keadaan, 'sejak': _sejak(b)};
  final r = s.ruang[chat];
  final semua = r == null || !r.dimuat ? const <Barang>[] : [...r.tetap, ...r.hidup];
  final hasil = semua.whereType<BarangHasil>().lastOrNull;
  final langkah = <Map<String, Object?>>[];
  var biaya = '', model = '', akhir = '', angka = '';
  if (sibuk) {
    // Hanya langkah giliran yang sedang jalan.
    final dari = semua.lastIndexWhere((x) => x is BarangHasil || x is BarangPesan) + 1;
    for (final x in semua.skip(dari).whereType<BarangLangkah>()) {
      if (x.keadaan == KeadaanLangkah.jalan || x.keadaan == KeadaanLangkah.menunggu) continue;
      langkah.add({'t': x.jumlah > 1 ? '${x.judul} +${x.jumlah - 1}' : x.judul, 'kanan': x.beda == null ? '' : _beda(x.beda!), 'k': x.keadaan == KeadaanLangkah.selesai ? 'selesai' : 'gagal'});
    }
    langkah.add({'t': b.keadaan == 'waiting' ? (r?.k.tanya?.jenis == 'ask' ? t.agentBertanya : t.papanMenungguIzin) : (b.baris.trim().isEmpty ? t.pulauBerpikir : b.baris.trim().split('\n').first), 'k': b.keadaan == 'waiting' ? 'tanya' : 'jalan'});
    final h = r?.k.hidup;
    if (h != null && h.kredit > 0) {
      angka = '~${t.angka(h.kredit)}';
      biaya = '$angka ${t.kredit}';
    }
    model = h?.model ?? '';
  } else {
    if (hasil != null) {
      final x = hasil.ringkas;
      final n = semua.whereType<BarangLipat>().lastOrNull?.jumlah ?? 0;
      if (n > 0) langkah.add({'t': t.langkah(n), 'k': 'selesai'});
      final ubah = [if (hasil.berkas.isNotEmpty) t.berkasBerubah(hasil.berkas.length), if (hasil.tes?.bersih ?? false) t.tesLulus].join(', ');
      if (ubah.isNotEmpty) langkah.add({'t': ubah, 'k': 'selesai'});
      if (x.kredit > 0) angka = '${x.pasti ? '' : '~'}${t.angka(x.kredit)}';
      akhir = [keadaan == 'gagal' ? t.papanGagal : t.papanSelesai, t.lama(x.ms < 1000 ? 1000 : x.ms), if (angka.isNotEmpty) '$angka ${t.kredit}'].join(' · ');
      model = x.model.join(', ');
    }
    if (langkah.isEmpty) langkah.add({'t': b.baris.trim().isEmpty ? (keadaan == 'gagal' ? t.papanGagal : t.papanSelesai) : b.baris.trim().split('\n').first, 'k': keadaan});
  }
  return {
    'judul': b.judul, 'tempat': '${b.namaFolder} · ${s.kenal.nama}', 'k': keadaan, 'sejak': _sejak(b), 'langkah': langkah.length > 8 ? langkah.sublist(langkah.length - 8) : langkah, //
    'model': model, 'biaya': biaya, 'angka': angka, 'hasil': akhir, //
    'tombol': b.keadaan == 'waiting' ? t.papanLihat : (!sibuk && (hasil?.berkas.isNotEmpty ?? false) ? t.papanTinjau : ''),
  };
}

String _beda(List<int> x) => [if (x.isNotEmpty && x[0] > 0) '+${x[0]}', if (x.length > 1 && x[1] > 0) '−${x[1]}'].join(' ');

Map<String, Object?> _aktivitas(Teks t, Aktivitas a) {
  final tingkat = StringBuffer(), bulan = <List<Object>>[];
  var kini = -1;
  for (var i = 0; i < a.minggu * 7; i++) {
    final h = geserHari(a.dari, i);
    if (h == a.kini) kini = i;
    // Hari yang belum lewat tidak digambar.
    tingkat.write(h.compareTo(a.kini) > 0 ? ' ' : '${a.tingkat(h, 'turns')}');
    if (i % 7 == 0 && i > 0 && !geserHari(h, -7).startsWith(h.substring(0, 7))) bulan.add([i ~/ 7, t.bulanPendek(uraiHari(h).month)]);
  }
  final r = a.ringkas['turns'], beda = r == null ? 0 : r.minggu - r.lalu;
  return {
    'tingkat': '$tingkat', 'kini': kini, 'bulan': bulan, 'hari': [for (final i in const [0, 2, 4]) t.hariPendek[i]], 'kosong': a.kosong, //
    'minggu': '${t.mingguIni} ${t.nilaiAktif(r?.minggu ?? 0, 'turns')}', 'angka': t.nilaiAktif(r?.minggu ?? 0, 'turns'), 'naik': beda == 0 ? '' : '${beda > 0 ? '↑' : '↓'} ${t.nilaiAktif(beda.abs(), 'turns')}', 'turun': beda < 0,
  };
}

Map<String, Object?> _kredit(Teks t, Server s) {
  final a = s.akun, saldo = a?.saldo;
  if (tanpaKredit(s)) return const {'khusus': true};
  if (a == null || saldo == null) return const {};
  final bagian = a.batas > 0 ? a.hariIni / a.batas : null, batas = t.angka(a.batas);
  final habis = bagian != null && bagian >= 1;
  return {
    'sisa': t.angka(saldo, 1), 'hari': habis ? t.papanBatasHabis : t.hariIni(t.angka(a.hariIni)), //
    'dari': bagian == null ? t.tanpaBatas : (habis ? t.papanBesok : (bagian > .8 ? t.papanPersen((bagian * 100).floor(), batas) : t.papanDariBatas(batas))),
    'batas': bagian == null ? '' : t.papanBatas(batas), 'nada': habis ? 'gagal' : (bagian != null && bagian > .8 ? 'tanya' : 'aksi'), if (bagian != null) 'bagian': (bagian.clamp(0, 1) * 1000).round(),
  };
}

/// Menulis isinya saat ada yang berubah, dan mengumpulkan yang dibutuhkan widget yang terpasang.
class PenulisPapan {
  PenulisPapan(this.app);
  final Aplikasi app;
  List<PapanTerpasang> terpasang = const [];
  String? _lama;
  int _ditulis = 0;
  Timer? _jam, _detak;

  /// Pertanyaan yang sedang menunggu, menurut chatnya, dan tanda baris saat diambil.
  final _tanya = <String, (String, Tanya?)>{};
  Ditolak? _ditolak;
  final _selesaiTerakhir = <Server, int>{};

  /// Daftar chat bisa berubah belasan kali sedetik; widgetnya cukup sesekali.
  void berubah() => _jam ??= Timer(const Duration(seconds: 1), tulis);

  bool ada(String jenis) => terpasang.any((p) => p.jenis == jenis);

  /// Dipanggil saat widget dipasang, dilepas, atau diatur ulang.
  Future<void> segarkanTerpasang() async {
    try {
      terpasang = await app.hp.papanTerpasang();
    } catch (_) {
      return;
    }
    tulis(paksa: true);
  }

  /// [usai]: penolakan dari widget untuk pertanyaan itu sudah selesai diurus, berhasil atau tidak.
  void tulis({bool paksa = false, String? usai}) {
    _jam?.cancel();
    _jam = null;
    if (app.dibuang) return;
    _kumpulkan();
    final kini = DateTime.now();
    final x = isiPapan(app, kini: kini, terpasang: terpasang, tanya: {for (final MapEntry(key: c, value: (_, q)) in _tanya.entries) c: ?q}, ditolak: _ditolak);
    final sambung = app.servers.any((s) => s.tersambung);
    // Selama tersambung isinya benar walau tidak ada yang berubah, jadi waktunya diperbarui sesekali.
    if (sambung && terpasang.isNotEmpty) {
      _detak ??= Timer.periodic(const Duration(minutes: 1), (_) => tulis(paksa: true));
    } else {
      _detak?.cancel();
      _detak = null;
    }
    final isi = '${{...x, 'pada': sambung ? 0 : x['pada']}}';
    if (!paksa && isi == _lama && kini.millisecondsSinceEpoch - _ditulis < 55000) return;
    _lama = isi;
    _ditulis = kini.millisecondsSinceEpoch;
    if (sambung) app.catatPapan(_ditulis);
    unawaited(app.hp.papan({...x, 'usai': ?usai}).catchError((Object _) {}));
  }

  void _kumpulkan() {
    for (final s in app.servers) {
      if (!s.tersambung || !s.dimuat) continue;
      if (ada('aktivitas') && identical(s, app.server)) {
        final akhir = [0, for (final b in s.baris.values) if (!_sibuk.contains(b.keadaan)) b.waktu].reduce((a, b) => a > b ? a : b);
        if (_selesaiTerakhir[s] != akhir) {
          _selesaiTerakhir[s] = akhir;
          unawaited(s.ambilAktivitas());
        }
      }
      for (final p in terpasang) {
        if (p.jenis != 'pantau') continue;
        final c = p.atur?['chat'];
        if (c is! String || !s.baris.containsKey(c) || app.kunciApp) continue;
        final r = s.buka(c);
        if (!_dipantau.contains(r)) {
          _dipantau.add(r);
          r.addListener(berubah);
        }
        // Isinya mengalir hanya selama chat itu bekerja.
        // Server lama akan menganggap chatnya sedang dibaca, dan kabar selesainya hilang. Di sana cukup yang ada di daftar.
        if (s.bisa.contains('peek') && r.dimuat && !r.menonton && (_sibuk.contains(s.baris[c]!.keadaan) || r.k.entri.isEmpty)) unawaited(r.tonton());
      }
    }
    _dipantau.removeWhere((r) => !app.servers.any((s) => s.ruang.containsValue(r)));
    if (!ada('izin') || app.kunciApp) return _tanya.clear();
    final menunggu = {for (final s in app.servers) for (final b in s.baris.values) if (b.keadaan == 'waiting') b.chat: b};
    _tanya.removeWhere((c, _) => !menunggu.containsKey(c));
    for (final b in menunggu.values) {
      final tanda = '${b.waktu}:${b.baris}';
      if (_tanya[b.chat]?.$1 == tanda || !(app.serverUntuk(b.chat)?.tersambung ?? false)) continue;
      _tanya[b.chat] = (tanda, null);
      unawaited(app.pengabar.ambilTanya(b.chat).then((q) {
        if (_tanya[b.chat]?.$1 != tanda) return;
        // Yang belum sempat diambil dicoba lagi pada perubahan berikutnya.
        q == null ? _tanya.remove(b.chat) : _tanya[b.chat] = (tanda, q);
        if (q != null) berubah();
      }).catchError((Object _) {
        _tanya.remove(b.chat);
      }));
    }
  }

  final _dipantau = <RuangChat>{};

  /// Server sudah menerima penolakannya. Kartunya diganti dulu, supaya izin berikutnya tidak ikut tertekan.
  void ditolak(String chat, Tanya q) {
    _ditolak = (q: q.q, chat: chat, kode: Pengabar.isiKartu(q.kartu).split('\n').first, pada: DateTime.now().millisecondsSinceEpoch);
    // Barisnya masih menunggu sampai server mengabarkan perubahannya; kartu yang sama tidak diambil lagi.
    final b = app.serverUntuk(chat)?.baris[chat];
    b == null ? _tanya.remove(chat) : _tanya[chat] = ('${b.waktu}:${b.baris}', null);
    tulis(paksa: true);
  }

  void lepas() {
    _jam?.cancel();
    _detak?.cancel();
    _jam = _detak = null;
  }
}
