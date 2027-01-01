/// Pengingat: kapan muncul, apa isinya, dan apa yang menahannya. Di sini hanya hitungan dari yang sudah diketahui HP, tanpa
/// jaringan dan tanpa Android; yang menjalankannya `pengatur_ingat.dart`. Semua jam menurut WIB.
library;

import 'dart:convert';
import 'dart:math';

import '../bahasa/teks.dart';
import '../protokol/pesan.dart';
import 'aktivitas.dart';
import 'jadwal.dart';

const _menit = 60000, _jam = 60 * _menit, _hari = 24 * _jam;

/// Satu saluran notifikasi Android per kelompok.
enum KelompokIngat { kerja, jeda, aman, rekap }

/// Urutannya juga urutan pentingnya, untuk yang berebut jatah harian. [nyala]: bawaannya. [lunak]: paling banyak satu per
/// hari dari semuanya, dan tidak sesaat setelah app dibuka.
enum JenisIngat {
  izin(KelompokIngat.kerja, nyala: true),
  buatan(KelompokIngat.kerja, nyala: true),
  jadwal(KelompokIngat.kerja, nyala: true),
  kunci(KelompokIngat.aman, nyala: true),
  server(KelompokIngat.aman, nyala: true),
  kuota(KelompokIngat.kerja, lunak: true),
  kredit(KelompokIngat.kerja, lunak: true),
  tinjau(KelompokIngat.kerja, lunak: true),
  rekap(KelompokIngat.rekap, lunak: true),
  lanjut(KelompokIngat.kerja, lunak: true),
  cadangan(KelompokIngat.aman, lunak: true),
  versi(KelompokIngat.aman, lunak: true),
  biaya(KelompokIngat.aman, lunak: true),
  sesi(KelompokIngat.jeda),
  tunggu(KelompokIngat.jeda),
  malam(KelompokIngat.jeda);

  const JenisIngat(this.kelompok, {this.nyala = false, this.lunak = false});
  final KelompokIngat kelompok;
  final bool nyala, lunak;
  bool get jeda => kelompok == KelompokIngat.jeda;
}

// --- angka bawaan --------------------------------------------------------------------------------------------------------

const lunakSehari = 1, jedaSehari = 2;
const lamaIzin = 30 * _menit, setelahBuka = 30 * _menit, lamaJeda = 15 * _menit;
const lamaSesi = 90 * _menit, lamaTunggu = 10 * _menit, lamaCadangan = 30 * _hari;
const tenangBawaan = JamTenang('22:00', '07:00');

/// Dari [mulai] sampai [usai] WIB, boleh melewati tengah malam.
class JamTenang {
  const JamTenang(this.mulai, this.usai);
  final String mulai, usai;
  static int _ke(String j) => int.parse(j.substring(0, 2)) * 60 + int.parse(j.substring(3));

  /// Saat jam tenang yang menaungi [ms] berakhir, atau [ms] sendiri kalau tidak sedang tenang.
  int setelah(int ms) {
    final a = _ke(mulai), b = _ke(usai), h = wib(ms), m = h.hour * 60 + h.minute;
    if (a == b) return ms;
    final di = a < b ? m >= a && m < b : m >= a || m < b;
    if (!di) return ms;
    final n = saatWib(h, usai);
    return n > ms ? n : n + _hari;
  }

  static JamTenang? baca(String? x) => switch (x) {
        null => tenangBawaan,
        'mati' => null,
        _ => switch (x.split('-')) { [final a, final b] when bacaJam(a) == a && bacaJam(b) == b => JamTenang(a, b), _ => tenangBawaan },
      };
  @override
  String toString() => '$mulai-$usai';
}

/// Pilihan pengguna.
class AturanIngat {
  const AturanIngat({this.pilihan = const {}, this.tenang = tenangBawaan});

  /// Yang pernah diubah saja; selebihnya mengikuti bawaan jenisnya.
  final Map<JenisIngat, bool> pilihan;
  final JamTenang? tenang;
  bool nyala(JenisIngat j) => pilihan[j] ?? j.nyala;
}

/// Yang sudah dikirim dan yang ditunda, menurut kuncinya.
class CatatanIngat {
  CatatanIngat({Map<String, int>? sudah, Map<String, int>? tunda}) : sudah = sudah ?? {}, tunda = tunda ?? {};
  factory CatatanIngat.baca(String? x) {
    try {
      final j = jsonDecode(x ?? '{}') as Map;
      Map<String, int> peta(String k) => (j[k] as Map? ?? const {}).cast<String, int>();
      return CatatanIngat(sudah: Map.of(peta('sudah')), tunda: Map.of(peta('tunda')));
    } on Object {
      return CatatanIngat();
    }
  }
  final Map<String, int> sudah, tunda;

  /// Yang lama dibuang. Yang terlama mengingat adalah biaya, sekali sebulan.
  String tulis(int kini) {
    sudah.removeWhere((_, at) => at < kini - 60 * _hari);
    tunda.removeWhere((_, at) => at < kini - 2 * _hari);
    return jsonEncode({'sudah': sudah, 'tunda': tunda});
  }

  void kirim(String kunci, int kini) {
    sudah[kunci] = kini;
    tunda.remove(kunci);
  }

  int _hariIni(bool Function(JenisIngat) yang, int kini) {
    final awal = saatWib(wib(kini), '00:00');
    return sudah.entries.where((x) => x.value >= awal && x.value <= kini && switch (JenisIngat.values.asNameMap()[x.key.split(':').first]) { final j? => yang(j), _ => false }).length;
  }

  int lunak(int kini) => _hariIni((j) => j.lunak, kini);
  int jeda(int kini) => _hariIni((j) => j.jeda, kini);
}

/// Satu pengingat yang mungkin muncul.
class Ingat {
  const Ingat(this.jenis, String apa, {required this.mulai, this.habis, this.ulang, this.wajib = false, this.coba = false, required this.kejadian, required this.isi, this.tujuan = 'buka', this.chat, this.server = ''}) : _apa = apa;
  final JenisIngat jenis;
  final String _apa;
  /// Garis tegak memisahkan kolom di catatan Android (`Hp.aksiIngat`).
  String get kunci => '${jenis.name}:${_apa.replaceAll('|', '/')}';

  /// Paling cepat muncul, dan sejak kapan tidak berguna lagi.
  final int mulai;
  final int? habis;

  /// Kejadian yang sama boleh diingatkan lagi setelah selama ini. Null: sekali saja.
  final int? ulang;

  /// Tidak ditampilkan sebelum keadaannya dipastikan ke server, atau dipastikan kalau bisa.
  final bool wajib, coba;

  /// Kapan kejadiannya, supaya yang telat tidak terdengar seperti baru saja.
  final int kejadian;
  final ({String judul, String isi, String? aksi}) Function(Teks t, int kini) isi;

  /// Yang dibuka saat ditekan; diurus `app.dart`.
  final String tujuan;
  final String? chat;
  final String server;
}

// --- bahan ---------------------------------------------------------------------------------------------------------------

/// Chat yang disebut pengingat, seperti dikirim server. Judulnya kosong kalau memuat rahasia.
extension type const ChatIngat(Isi j) implements Object {
  String get chat => j['chat']! as String;
  String? get judul => switch (j['title']) { final String x when x.trim().isNotEmpty => x, _ => null };
  String get proyek => namaTerakhir(j['folder']! as String);
  int angka(String k) => (j[k]! as num).round();
}

/// Pengingat buatan sendiri.
extension type const PengingatBuatan(Isi j) implements Object {
  String get id => j['id']! as String;
  String get teks => j['text']! as String;
  String? get chat => j['chat'] as String?;
  String? get judul => j['title'] as String?;
  WaktuJadwal get waktu => WaktuJadwal.dari((j['when']! as Map).cast());
  bool get dariAgent => j['by'] == 'agent';

  /// Yang terakhir jatuh sebelum atau tepat pada [kini], paling lama sehari yang lalu; atau yang berikutnya.
  int? jatuh(int kini) {
    final w = waktu;
    if (w.at case final x?) return x;
    final lalu = w.berikut(kini - _hari);
    return lalu != null && lalu <= kini ? lalu : w.berikut(kini);
  }
}

/// Jawaban `reminders` dari server.
class FaktaIngat {
  FaktaIngat(this.mentah, this.pada);
  static FaktaIngat? baca(String? x) {
    try {
      final j = jsonDecode(x!) as Isi;
      return FaktaIngat((j['isi']! as Map).cast(), j['pada']! as int);
    } on Object {
      return null;
    }
  }

  final Isi mentah;

  /// Kapan diambil.
  final int pada;
  String tulis() => jsonEncode({'isi': mentah, 'pada': pada});
  List<ChatIngat> _chat(String k) => [for (final x in mentah[k] as List? ?? const []) ChatIngat((x as Map).cast())];
  List<ChatIngat> get belumCommit => _chat('work');
  List<ChatIngat> get kunci => _chat('keys');
  List<ChatIngat> get berhenti => _chat('stopped');
  ChatIngat? get terakhir => switch (mentah['last']) { final Map x => ChatIngat(x.cast()), _ => null };
  ({int dari, int sampai})? get sesi => switch (mentah['session']) { {'from': final int a, 'to': final int b} => (dari: a, sampai: b), _ => null };
  num? get rataRata => mentah['average'] as num?;
  ({num sisa, num semua})? get disk => switch (mentah['disk']) { {'free': final num a, 'total': final num b} when b > 0 => (sisa: a, semua: b), _ => null };
  List<int> get mati => (mentah['deaths'] as List? ?? const []).cast();
  ({int? terakhir, int pertama, int baru})? get cadangan => switch (mentah['backup']) { {'last': final int? a, 'first': final int b, 'since': final int c} => (terakhir: a, pertama: b, baru: c), _ => null };
  ({String model, num bagian, String ganti, num kali})? get biaya => switch (mentah['cost']) { {'model': final String a, 'share': final num b, 'instead': final String c, 'times': final num d} => (model: a, bagian: b, ganti: c, kali: d), _ => null };
  String? get versi => mentah['latest'] as String?;
  bool get khusus => mentah['custom'] == true;
  List<PengingatBuatan> get buatan => [for (final x in mentah['items'] as List? ?? const []) PengingatBuatan((x as Map).cast())];
}

/// Yang diketahui HP tentang satu server saat ini.
class BahanServer {
  const BahanServer({required this.id, required this.nama, this.fakta, this.baris = const [], this.akun, this.jadwal = const [], this.aktivitas, this.tersambung = false, this.sampai, this.putusSejak});
  final String id, nama;
  final FaktaIngat? fakta;
  final Iterable<BarisChat> baris;
  final Akun? akun;
  final List<PesanTerjadwal> jadwal;
  final Aktivitas? aktivitas;
  final bool tersambung;

  /// Kapan terakhir tersambung, kalau sedang putus.
  final int? sampai;

  /// Sejak kapan server ini tidak menjawab padahal jaringan HP ada dan ada yang ditunggu darinya.
  final int? putusSejak;

  /// Rentang giliran terakhir tanpa jeda 15 menit, menurut server dan yang terlihat di daftar chat.
  ({int dari, int sampai})? sesi(int kini) {
    final tahu = tersambung ? kini : (sampai ?? 0);
    final semua = [
      ?fakta?.sesi,
      for (final b in baris)
        if (b.keadaan == 'running' && b.sejak != null && tahu >= b.sejak!) (dari: b.sejak!, sampai: tahu) else if (b.keadaan == 'done') (dari: b.waktu, sampai: b.waktu),
    ]..sort((a, b) => b.sampai.compareTo(a.sampai));
    if (semua.isEmpty) return null;
    var dari = semua.first.dari;
    for (final x in semua) {
      if (x.sampai >= dari - lamaJeda) dari = min(dari, x.dari);
    }
    return (dari: dari, sampai: semua.first.sampai);
  }
}

String _ket(Iterable<String?> x) => [for (final s in x) if (s != null && s.isNotEmpty) s].join(' · ');

/// Pukul 09.00 WIB di hari setelah [ms].
int _besokPagi(int ms) => saatWib(wib(ms + _hari), '09:00');

/// Semua yang mungkin diingatkan. [versiApp]: versi app yang lebih baru, kalau ada. [dikabari]: chat yang selesai memang
/// akan dikabarkan, menurut pilihan notifikasinya.
List<Ingat> calonIngat(List<BahanServer> servers, int kini, {String? versiApp, bool dikabari = true}) {
  final hasil = <Ingat>[], banyak = servers.length > 1;
  for (final s in servers) {
    final f = s.fakta, di = banyak ? s.nama : null;
    void tambah(JenisIngat j, String apa, {required int mulai, int? habis, int? ulang, bool wajib = false, bool coba = false, required int kejadian, required ({String judul, String isi, String? aksi}) Function(Teks, int) isi, required String tujuan, String? chat}) =>
        hasil.add(Ingat(j, s.id.isEmpty ? apa : '${s.id}/$apa', mulai: mulai, habis: habis, ulang: ulang, wajib: wajib, coba: coba, kejadian: kejadian, isi: isi, tujuan: tujuan, chat: chat, server: s.id));

    for (final b in s.baris) {
      if (b.bisu || b.arsip) continue;
      if (b.keadaan == 'waiting') {
        tambah(JenisIngat.izin, '${b.chat}/${b.waktu}', mulai: b.waktu + lamaIzin, habis: b.waktu + 6 * _jam, wajib: true, kejadian: b.waktu, tujuan: 'chat:${b.chat}', chat: b.chat, //
            isi: (t, k) => (judul: t.ingatIzin, isi: _ket([t.sejakPukul(b.waktu, k), b.namaFolder, b.judul]), aksi: t.ingatBuka));
      }
      if (b.keadaan == 'running' && b.sejak != null) {
        tambah(JenisIngat.tunggu, '${b.chat}/${b.sejak}', mulai: b.sejak! + lamaTunggu, habis: s.tersambung ? null : (s.sampai ?? 0) + lamaJeda, wajib: true, kejadian: b.sejak!, tujuan: 'chat:${b.chat}', chat: b.chat, //
            isi: (t, k) => (judul: t.ingatTunggu, isi: _ket([if (dikabari) t.ingatTungguIsi, b.namaFolder, b.judul]), aksi: null));
      }
    }

    for (final x in s.jadwal) {
      // Yang dilewati, atau gagal sebelum chatnya ada, tidak punya chat yang bisa mengabarkannya.
      if (x.terakhir case final h? when h.chat == null && (h.hasil == 'skipped' || h.hasil == 'failed')) {
        final dilewati = h.hasil == 'skipped';
        tambah(JenisIngat.jadwal, '${x.id}/luput/${h.waktu}', mulai: h.waktu, habis: h.waktu + 7 * _hari, kejadian: h.waktu, tujuan: 'jadwal', //
            isi: (t, k) => (judul: t.ingatJadwalLuput(x.nama, dilewati: dilewati), isi: _ket([t.saatWibLalu(h.waktu, k), namaTerakhir(x.folder), h.teks, di]), aksi: t.ingatBuka));
      }
      if (x.macet case final m?) {
        tambah(JenisIngat.jadwal, '${x.id}/macet/${m.waktu}', mulai: m.waktu, habis: m.waktu + 7 * _hari, kejadian: m.waktu, tujuan: 'jadwal', //
            isi: (t, k) => (judul: t.ingatMcpMacet(x.nama), isi: _ket([t.saatWibLalu(m.waktu, k), namaTerakhir(x.folder), m.teks, di]), aksi: t.ingatBuka));
      }
      final n = x.berikut;
      if (!x.nyala || n == null || !jadwalBesar(x, khusus: f?.khusus ?? false)) continue;
      tambah(JenisIngat.jadwal, '${x.id}/$n', mulai: n - 10 * _menit, habis: n, kejadian: n, tujuan: 'jadwal', //
          isi: (t, k) => (judul: t.ingatJadwal(x.nama, t.jamWib(n)), isi: _ket([namaTerakhir(x.folder), t.ingatJadwalIsi(f?.khusus ?? false, x), di]), aksi: t.ingatBuka));
    }

    final sesi = s.sesi(kini);
    if (sesi != null) {
      final habis = sesi.sampai + lamaJeda;
      // Selagi masih berjalan, saatnya sudah bisa dipasang dari sekarang.
      final jalan = s.tersambung && s.baris.any((b) => b.keadaan == 'running');
      tambah(JenisIngat.sesi, '${sesi.dari}', mulai: sesi.dari + lamaSesi, habis: jalan ? null : habis, wajib: jalan, kejadian: sesi.dari, tujuan: 'buka', //
          isi: (t, k) => (judul: t.ingatSesi(((max(k, sesi.sampai) - sesi.dari) / _menit).round()), isi: t.ingatSesiIsi, aksi: null));
      final h = wib(kini), awal = saatWib(h, '00:00');
      if (h.hour < 4 && sesi.sampai >= awal) {
        final chat = (s.baris.where((b) => !b.arsip).toList()..sort((a, b) => b.waktu.compareTo(a.waktu))).firstOrNull;
        tambah(JenisIngat.malam, tulisHari(DateTime.utc(h.year, h.month, h.day)), mulai: awal, habis: habis, kejadian: awal, tujuan: chat == null ? 'buka' : 'nanti:${chat.chat}', chat: chat?.chat, //
            isi: (t, k) => (judul: t.ingatMalam, isi: t.ingatMalamIsi, aksi: chat == null ? null : t.jadwalkan));
      }
    }

    if (s.putusSejak case final p?) {
      tambah(JenisIngat.server, 'putus/$p', mulai: p + _jam, habis: p + 12 * _jam, coba: true, kejadian: p, tujuan: 'periksa', //
          isi: (t, k) => (judul: t.ingatPutus(s.nama, t.saatWibLalu(p, k)), isi: t.ingatPutusIsi, aksi: t.periksaMasalah));
    }

    if (s.aktivitas case final a? when !a.kosong) {
      final h = wib(kini), senin = saatWib(DateTime.utc(h.year, h.month, h.day - (h.weekday - 1)), '08:00');
      final hari = tulisHari(wib(senin));
      final lalu = [for (var i = 7; i > 0; i--) ?a.hari[geserHari(hari, -i)]];
      final giliran = lalu.fold(0, (n, x) => n + x.giliran), berkas = lalu.fold(0, (n, x) => n + x.berkas), kredit = lalu.fold<num>(0, (n, x) => n + (x.kredit ?? 0));
      final sisa = s.baris.where((b) => !b.arsip && const {'waiting', 'cut'}.contains(b.keadaan)).length;
      if (giliran > 0) {
        tambah(JenisIngat.rekap, hari, mulai: senin, habis: senin + 2 * _hari, coba: true, kejadian: senin, tujuan: 'aktivitas', //
            isi: (t, k) => (judul: t.ingatRekap(giliran, berkas), isi: _ket([if (a.ukuran.contains('credits') && kredit > 0) t.kreditSebanyak(kredit), if (sisa > 0) t.ingatRekapSisa(sisa), di]), aksi: t.ingatLihatAktivitas));
      }
      // Yang berikutnya sudah dipasang, supaya app dibangunkan Senin pagi.
      tambah(JenisIngat.rekap, geserHari(hari, 7), mulai: senin + 7 * _hari, coba: true, kejadian: senin + 7 * _hari, tujuan: 'aktivitas', isi: (t, k) => (judul: t.ingatRekap(0, 0), isi: '', aksi: null));
    }

    if (f == null) continue;
    for (final x in f.buatan) {
      final n = x.jatuh(kini);
      if (n == null) continue;
      tambah(JenisIngat.buatan, '${x.id}/$n', mulai: n, habis: n + (x.waktu.at == null ? _hari : 7 * _hari), kejadian: n, tujuan: x.chat == null ? 'buka' : 'chat:${x.chat}', chat: x.chat, //
          isi: (t, k) => (judul: x.teks, isi: _ket([k - n > 10 * _menit ? t.seharusnya(t.saatWibLalu(n, k)) : t.ingatPukul(t.jamWib(n)), x.judul]), aksi: x.chat == null ? null : t.ingatBukaChat));
    }
    for (final x in f.kunci) {
      final at = x.angka('at');
      tambah(JenisIngat.kunci, x.j['id']! as String, mulai: _besokPagi(at), habis: at + 8 * _hari, kejadian: at, tujuan: 'chat:${x.chat}', chat: x.chat, //
          isi: (t, k) => (judul: t.ingatKunci(t.jenisKunci(x.j['kind']! as String)), isi: t.ingatKunciIsi(t.saatWibLalu(at, k), x.judul, x.proyek), aksi: t.ingatBukaChat));
    }
    for (final x in f.belumCommit) {
      final at = x.angka('since'), n = x.angka('files');
      tambah(JenisIngat.tinjau, '${x.j['folder']}/$at', mulai: at + _hari, ulang: 3 * _hari, coba: true, kejadian: at, tujuan: 'tinjau:${x.chat}', chat: x.chat, //
          isi: (t, k) => (judul: t.ingatTinjau(n, x.proyek), isi: _ket([t.sejakPukul(at, k), x.judul, di]), aksi: t.ingatTinjauAksi));
    }
    for (final x in f.berhenti) {
      final at = x.angka('at'), sampai = x.j['until'] as int?, siap = x.j['ready'] == true;
      if (sampai == null && !siap) continue;
      tambah(JenisIngat.kuota, '${x.chat}/$at', mulai: siap ? min(sampai ?? kini, kini) : sampai!, habis: at + 3 * _hari, coba: true, kejadian: at, tujuan: 'lanjut:${x.chat}', chat: x.chat, //
          isi: (t, k) => (judul: t.ingatKuota(x.judul), isi: _ket([x.proyek, t.ingatKuotaIsi(t.saatWibLalu(at, k)), di]), aksi: t.ingatLanjutkan));
    }
    if (!f.khusus && s.akun != null) {
      final a = s.akun!, r = f.rataRata, hari = tulisHari(wib(f.pada));
      if (a.saldo case final saldo? when r != null && r > 0 && saldo < 5 * r) {
        tambah(JenisIngat.kredit, 'saldo', mulai: f.pada, habis: f.pada + 3 * _hari, ulang: 7 * _hari, coba: true, kejadian: f.pada, tujuan: 'kredit', //
            isi: (t, k) => (judul: t.ingatKredit(max(0, (saldo / r).floor())), isi: _ket([t.ingatKreditIsi(saldo, r), if (k - f.pada > _jam) t.menurutData(t.saatWibLalu(f.pada, k)), di]), aksi: t.ingatLihatKredit));
      } else if (a.batas > 0 && a.hariIni >= a.batas * .8 && hari == tulisHari(wib(kini))) {
        tambah(JenisIngat.kredit, 'batas/$hari', mulai: f.pada, habis: saatWib(wib(kini + _hari), '00:00'), coba: true, kejadian: f.pada, tujuan: 'kredit', //
            isi: (t, k) => (judul: t.ingatBatas((a.hariIni / a.batas * 100).floor()), isi: _ket([t.ingatBatasIsi(a.hariIni, a.batas), if (k - f.pada > _jam) t.menurutData(t.saatWibLalu(f.pada, k)), di]), aksi: t.ingatLihatKredit));
      }
    }
    if (f.terakhir case final x? when s.baris.every((b) => b.waktu <= x.angka('at') + _hari)) {
      final at = x.angka('at');
      tambah(JenisIngat.lanjut, '$at', mulai: _besokPagi(at + _hari), habis: at + 5 * _hari, coba: true, kejadian: at, tujuan: 'lanjut:${x.chat}', chat: x.chat, //
          isi: (t, k) => (judul: t.ingatLanjut(x.judul, x.proyek), isi: _ket([t.ingatLanjutIsi(t.saatWibLalu(at, k)), if (x.judul != null) x.proyek, di]), aksi: t.ingatLanjutkan));
    }
    if (f.disk case final d? when d.sisa < d.semua * .1) {
      tambah(JenisIngat.server, 'disk', mulai: f.pada, habis: f.pada + 2 * _hari, ulang: 7 * _hari, coba: true, kejadian: f.pada, tujuan: 'server', //
          isi: (t, k) => (judul: t.ingatDisk(s.nama, max(1, (d.sisa / d.semua * 100).floor())), isi: _ket([t.ingatDiskIsi(d.sisa.round()), t.menurutData(t.saatWibLalu(f.pada, k))]), aksi: t.ingatCaraServer));
    }
    if (f.mati.length > 3) {
      final at = f.mati.last;
      tambah(JenisIngat.server, 'mati', mulai: at, habis: at + _hari, ulang: _hari, coba: true, kejadian: at, tujuan: 'server', //
          isi: (t, k) => (judul: t.ingatMati(s.nama, f.mati.length), isi: t.ingatMatiIsi(t.saatWibLalu(at, k)), aksi: t.ingatCaraServer));
    }
    if (f.cadangan case final c? when c.baru > 0) {
      final sejak = c.terakhir ?? c.pertama;
      tambah(JenisIngat.cadangan, 'cadangan', mulai: _besokPagi(sejak + lamaCadangan - _hari), ulang: 30 * _hari, coba: true, kejadian: sejak, tujuan: 'cadangan', //
          isi: (t, k) => (judul: c.terakhir == null ? t.ingatBelumCadangan : t.ingatCadangan((k - sejak) ~/ _hari), isi: _ket([t.ingatCadanganIsi(c.baru), di]), aksi: t.ingatCaraCadangan));
    }
    if (f.versi case final v?) {
      tambah(JenisIngat.versi, 'griphub/$v', mulai: f.pada, coba: true, kejadian: f.pada, tujuan: 'versi', //
          isi: (t, k) => (judul: t.ingatVersi('griphub $v'), isi: _ket([t.ingatVersiServer, di]), aksi: t.ingatLihatVersi));
    }
    if (f.biaya case final b? when !f.khusus) {
      tambah(JenisIngat.biaya, 'biaya', mulai: f.pada, habis: f.pada + 3 * _hari, ulang: 30 * _hari, coba: true, kejadian: f.pada, tujuan: 'model', //
          isi: (t, k) => (judul: t.ingatBiaya(b.model, (b.bagian * 100).round()), isi: _ket([t.ingatBiayaIsi(b.ganti, b.kali), di]), aksi: t.ingatPilihModel));
    }
  }
  if (versiApp != null) {
    hasil.add(Ingat(JenisIngat.versi, 'app/$versiApp', mulai: kini, kejadian: kini, tujuan: 'versi', isi: (t, k) => (judul: t.ingatVersi('GripHub Code $versiApp'), isi: t.ingatVersiApp, aksi: t.ingatLihatVersi)));
  }
  return hasil..sort((a, b) => a.jenis.index - b.jenis.index);
}

/// Jadwal yang layak diberi tahu sebelum mulai: batasnya di atas dua kali bawaan, atau jalan tanpa bertanya.
/// Yang memakai selang tidak: pengingatnya akan datang berkali-kali sehari. Yang hanya menjalankan perintah tidak memakai apa pun.
bool jadwalBesar(PesanTerjadwal x, {required bool khusus}) => !x.perintahSaja && x.waktu.jenis != 'every' && (x.izin == 'bypass' || (khusus ? x.menit >= 2 * menitJadwal : x.kredit >= 2 * kreditJadwal));

// --- keputusan -----------------------------------------------------------------------------------------------------------

/// [kini]: yang boleh muncul sekarang. [nanti]: yang masih menunggu, dengan saatnya masing-masing.
typedef PutusanIngat = ({List<Ingat> kini, List<({Ingat ingat, int pada})> nanti});

/// [terbuka]: kapan app terakhir dilihat. Jam tenang hanya dilewati izin dan pertanyaan pada kerjaan yang sedang jalan.
PutusanIngat putuskanIngat(Iterable<Ingat> calon, AturanIngat a, CatatanIngat c, int kini, {int terbuka = 0}) {
  final muncul = <Ingat>[], nanti = <({Ingat ingat, int pada})>[];
  var lunak = c.lunak(kini), jeda = c.jeda(kini);
  int tenang(int ms) => a.tenang?.setelah(ms) ?? ms;
  final besok = saatWib(wib(kini + _hari), '00:00');
  for (final x in calon) {
    if (!a.nyala(x.jenis)) continue;
    final sudah = c.sudah[x.kunci], tunda = c.tunda[x.kunci];
    var pada = x.mulai;
    if (tunda != null) {
      pada = max(pada, tunda);
    } else if (sudah != null) {
      if (x.ulang == null) continue;
      pada = max(pada, sudah + x.ulang!);
    }
    // Yang ditunda pengguna sendiri tidak memakai jatah lagi.
    if (x.jenis.lunak && tunda == null) pada = max(pada, terbuka + setelahBuka);
    // Yang waktunya sudah lewat pun menunggu, kalau sekarang jam tenang.
    if (x.jenis != JenisIngat.izin) pada = tenang(max(pada, kini));
    final penuh = tunda == null && pada <= kini && ((x.jenis.lunak && lunak >= lunakSehari) || (x.jenis.jeda && jeda >= jedaSehari));
    if (penuh) pada = tenang(besok);
    if (x.habis != null && max(pada, kini) >= x.habis!) continue;
    if (pada > kini) {
      nanti.add((ingat: x, pada: pada));
      continue;
    }
    muncul.add(x);
    if (tunda != null) continue;
    if (x.jenis.lunak) lunak++;
    if (x.jenis.jeda) jeda++;
  }
  return (kini: muncul, nanti: nanti);
}

/// Isi notifikasinya. [rahasia]: kunci app menyala, jadi tidak ada judul chat, nama proyek, atau isi apa pun.
({String judul, String isi, String? aksi}) isiIngat(Ingat x, Teks t, int kini, {required bool rahasia}) => rahasia ? (judul: 'GripHub Code', isi: t.punyaPengingat, aksi: x.isi(t, kini).aksi == null ? null : t.ingatBuka) : x.isi(t, kini);
