/// Pesan terjadwal: isi yang dikirim server, dan hitungan waktunya. Semua waktu jadwal menurut WIB, di mana pun HP ini berada.
library;

import '../protokol/pesan.dart';

const _menit = 60000, _jam = 60 * _menit, _hari = 24 * _jam, _wib = 7 * _jam;

/// Dipakai kalau pengguna tidak mengubahnya; sama dengan bawaan server.
const kreditJadwal = 10, menitJadwal = 30;

/// Tanggal dan jam WIB, sebagai [DateTime] yang bagian-bagiannya bisa langsung dibaca.
DateTime wib(int ms) => DateTime.fromMillisecondsSinceEpoch(ms + _wib, isUtc: true);

/// Saat [hari] di WIB pukul [jam] (`02:00`).
int saatWib(DateTime hari, String jam) => DateTime.utc(hari.year, hari.month, hari.day, int.parse(jam.substring(0, 2)), int.parse(jam.substring(3))).millisecondsSinceEpoch - _wib;

final _bentukJam = RegExp(r'^(\d{1,2})(?:[.:](\d{2}))?$');

/// `7`, `07.00`, `7:30`, atau `0730` menjadi `07:30`. Null kalau bukan jam.
String? bacaJam(String tulisan) {
  var s = tulisan.trim();
  if (RegExp(r'^\d{3,4}$').hasMatch(s)) s = '${s.substring(0, s.length - 2)}.${s.substring(s.length - 2)}';
  final m = _bentukJam.firstMatch(s);
  if (m == null) return null;
  final j = int.parse(m[1]!), d = int.parse(m[2] ?? '0');
  return j > 23 || d > 59 ? null : '${'$j'.padLeft(2, '0')}:${'$d'.padLeft(2, '0')}';
}

/// Kapan dikirim: `once` pada [at], atau `daily`, `workdays`, dan `weekly` ([hari] 0 = Minggu) pukul [jam].
class WaktuJadwal {
  const WaktuJadwal.sekali(int this.at) : jenis = 'once', jam = null, hari = null;
  const WaktuJadwal.rutin(this.jenis, String this.jam, [this.hari]) : at = null;
  factory WaktuJadwal.dari(Isi j) => j['kind'] == 'once' ? WaktuJadwal.sekali(j['at']! as int) : WaktuJadwal.rutin(j['kind']! as String, j['time']! as String, j['day'] as int?);
  final String jenis;
  final int? at, hari;
  final String? jam;

  Isi get isi => {'kind': jenis, 'at': ?at, 'time': ?jam, 'day': ?hari};

  /// Yang pertama setelah [kini], atau null kalau sudah lewat.
  int? berikut(int kini) {
    if (at case final x?) return x > kini ? x : null;
    for (var i = 0; i < 8; i++) {
      final h = wib(kini + i * _hari), n = saatWib(h, jam!), ke = h.weekday % 7;
      if (n <= kini || (jenis == 'workdays' && (ke == 0 || ke == 6)) || (jenis == 'weekly' && ke != hari)) continue;
      return n;
    }
    return null;
  }
}

/// Pilihan di **Kirim nanti**. `pulih`: batas kredit harian mulai lagi di tengah malam WIB, satu-satunya pemulihan yang pasti.
List<(String, int)> waktuCepat(int kini, {required bool batasHarian}) {
  final h = wib(kini), besok = wib(kini + _hari), malam = saatWib(h, '22:00');
  return [('sejam', kini + _jam), if (malam > kini) ('malam', malam), ('pagi', saatWib(besok, '07:00')), if (batasHarian) ('pulih', saatWib(besok, '00:05'))];
}

/// Satu kali jalan sebuah jadwal.
extension type const Jalan(Isi j) implements Object {
  int get waktu => j['at']! as int;
  String get hasil => j['over']! as String;
  String? get chat => j['chat'] as String?;
  String? get teks => j['text'] as String?;
  bool get sendiri => j['manual'] == true;
  num get kredit => j['credits'] as num? ?? 0;
  int get ms => (j['ms'] as num?)?.round() ?? 0;
  List<({String apa, String? izin})> get ditolak => [for (final x in (j['refused'] as List? ?? const []).cast<Map<Object?, Object?>>()) (apa: x['what']! as String, izin: x['rule'] as String?)];
}

/// Id jadwal dari tanda pesan yang ia kirim: `j_ab12_mk3f` dari `j_ab12`.
String? idJadwal(String? ref) => ref == null || !ref.contains('_') ? null : ref.substring(0, ref.lastIndexOf('_'));

/// Satu jadwal seperti yang dikirim server.
extension type const PesanTerjadwal(Isi j) implements Object {
  String get id => j['id']! as String;
  String get nama => j['name']! as String;
  String get teks => j['text']! as String;
  String? get chat => j['chat'] as String?;
  String? get judul => j['title'] as String?;
  String get folder => j['folder']! as String;
  WaktuJadwal get waktu => WaktuJadwal.dari((j['when']! as Map).cast());
  num get kredit => j['credits']! as num;
  int get menit => (j['minutes']! as num).round();
  String get izin => j['perm']! as String;
  List<String> get izinkan => (j['allow'] as List? ?? const []).cast();
  int? get jawab => (j['answer'] as num?)?.round();
  bool get susulkan => j['late'] == 'run';
  bool get cabang => j['branch'] == true;
  String? get model => j['model'] as String?;
  String? get berpikir => j['thinking'] as String?;
  bool get nyala => j['on'] == true;

  /// Kenapa berhenti sendiri: `failed` atau `chat`.
  String? get sebab => j['why'] as String?;
  int? get berikut => j['next'] as int?;

  /// Sudah waktunya, tetapi masih menunggu `terminal` atau `folder`.
  String? get tunggu => j['wait'] as String?;

  /// Batas kredit semua jalannya dalam sehari.
  num? get kreditSehari => j['perDay'] as num?;

  /// Yang butuh izin ditunggu jawabannya, bukan dilewati.
  bool get menunggu => j['need'] == 'wait';
  ({num kredit, int kali}) get hariIni => switch (j['today']) { final Map m => (kredit: m['credits'] as num, kali: m['runs'] as int), _ => (kredit: 0, kali: 0) };

  /// Pertanyaan yang sedang menunggu jawaban pengguna.
  ({String chat, int sejak, String baris})? get tanya => switch (j['asks']) { final Map m => (chat: m['chat'] as String, sejak: m['at'] as int, baris: m['line'] as String? ?? ''), _ => null };
  Jalan? get jalan => switch (j['last']) { final Map m => Jalan(m.cast()), _ => null };

  /// Ada yang harus dilihat: sedang bertanya, atau izinnya tidak sempat dijawab.
  bool get perluKamu => tanya != null || (menunggu && (jalan?.ditolak.isNotEmpty ?? false));
  ({int waktu, String hasil, String? chat, String? teks})? get terakhir => switch (j['last']) { final Map m => (waktu: m['at'] as int, hasil: m['over'] as String, chat: m['chat'] as String?, teks: m['text'] as String?), _ => null };

  /// Yang sekali dan sudah lewat tidak bisa dinyalakan lagi tanpa waktu baru.
  bool bisaDinyalakan(int kini) => waktu.berikut(kini) != null;

  /// Namanya dibuat server dari baris pertama pesannya, jadi ikut berubah kalau pesannya diubah.
  bool get namaSendiri => !teks.replaceAll(RegExp(r'\s+'), ' ').trim().startsWith(nama);
}

/// Semua jadwal di server, dan yang berlaku untuk jadwal baru.
extension type const DaftarJadwal(Isi j) implements Object {
  List<PesanTerjadwal> get isi => [for (final x in j['items']! as List) PesanTerjadwal((x as Map).cast())];

  /// Endpoint sendiri tidak memakai kredit, jadi yang berlaku batas menitnya.
  bool get khusus => j['custom'] == true;
  bool get bypass => j['bypass'] == true;
  num get kredit => j['credits'] as num? ?? kreditJadwal;
  int get menit => (j['minutes'] as num?)?.round() ?? menitJadwal;
}
