/// Penjaga sambungan: membuka jalur, menyapa, memotong baris, mengurai JSON, dan menyambung lagi sendiri. Berjalan di
/// isolate supaya layar tidak pernah menunggu, tetapi tidak bergantung padanya, jadi bisa diuji langsung.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import '../keadaan/uraian.dart';
import '../protokol/pesan.dart';
import 'jalur.dart';
import 'jalur_ssh.dart' show jejak;

enum FaseSambung {
  /// Sengaja tidak tersambung.
  mati,
  menyambung,
  tersambung,

  /// Tidak ada jaringan di HP.
  tanpaJaringan,

  /// Menunggu percobaan berikutnya; lihat [KabarSambung.lagi].
  jeda,

  /// Berhenti sampai pengguna berbuat sesuatu.
  layananMati, identitasBeda, dicabut, appLama, serverLama, memperbarui,
}

/// Semua yang dikirim penjaga ke layar.
sealed class Kabar {
  const Kabar();
}

class KabarSambung extends Kabar {
  const KabarSambung(this.fase, {this.lagi, this.teks});
  final FaseSambung fase;

  /// Kapan dicoba lagi, dalam milidetik epoch.
  final int? lagi;

  /// Kalimat dari server, kalau ada.
  final String? teks;
}

/// Beberapa pesan yang tiba bersama, supaya layar hanya digambar sekali.
class KabarPesan extends Kabar {
  const KabarPesan(this.pesan, this.uraian, this.mentah);
  final List<Isi> pesan;

  /// Tulisan yang sudah diuraikan, menurut `e:nomor`.
  final Map<String, (String, List<Blok>)> uraian;

  /// Baris asli tiap entri, untuk disimpan tanpa menyusunnya lagi.
  final Map<String, String> mentah;
}

class SetelanKerja {
  const SetelanKerja({required this.versiApp, required this.bahasa, this.zona});
  final String versiApp, bahasa;
  final String? zona;
}

/// Nomor permintaan milik penjaga sendiri, jauh di atas nomor milik layar.
const _nomorSendiri = 1 << 40;

class Kerja {
  Kerja({required this.pembuka, required this.setelan, required this.kabar, this.jeda = const [1, 2, 4, 8, 16, 30], this.diam = const Duration(seconds: 22), DateTime Function()? jam}) : _jamDinding = jam ?? DateTime.now;

  final Pembuka Function() pembuka;
  SetelanKerja setelan;
  final void Function(Kabar) kabar;

  /// Detik di antara rangkaian percobaan yang gagal.
  final List<int> jeda;

  /// Layanan menyapa setiap 15 detik; lebih sepi dari ini patut dicurigai.
  final Duration diam;
  final DateTime Function() _jamDinding;

  FaseSambung fase = FaseSambung.mati;
  final _jam = Stopwatch()..start();
  Pembuka? _buka;
  Jalur? _jalur;
  StreamSubscription<Uint8List>? _dengar;
  Timer? _ulang, _periksa, _tenggat, _kirimTimer;
  int _giliran = 0, _gagal = 0, _nomor = _nomorSendiri, _sapa = 0, _rusak = 0, _layananGagal = 0;
  int _terakhir = 0, _bolakBalik = 200, _masukPada = 0;
  final _ketukan = <int, int>{};
  bool _jalan = false, _adaJaringan = true, _mulaiBicara = false;
  FaseSambung? _nantinya;

  int get _kini => _jam.elapsedMilliseconds;

  void _ubah(FaseSambung f, {int? lagi, String? teks}) {
    fase = f;
    kabar(KabarSambung(f, lagi: lagi, teks: teks));
  }

  // --- perintah dari layar ---

  void mulai() {
    _jalan = true;
    _gagal = 0;
    _sambung();
  }

  void berhenti() {
    _jalan = false;
    _bongkar();
    _ubah(FaseSambung.mati);
  }

  /// "Coba" ditekan, atau app dibuka lagi setelah berhenti karena sebab yang bisa berubah.
  void cobaSekarang() {
    if (!_jalan) return mulai();
    if (fase == FaseSambung.tersambung) return bangun();
    _gagal = _layananGagal = _rusak = 0;
    _sambung();
  }

  /// App dibangunkan. Sambungannya diperiksa saat itu juga, karena pewaktu tidak berjalan selama HP tidur.
  void bangun() {
    if (!_jalan) return;
    if (fase == FaseSambung.tersambung) return _uji(max(1500, min(2500, _bolakBalik * 5)));
    if (_boleh) {
      _gagal = 0;
      if (_buka == null && _jalur == null) {
        _sambung();
      } else {
        _buka?.siap();
      }
    }
  }

  /// Yang berhenti total tidak dicoba lagi sendiri.
  bool get _boleh => const {FaseSambung.jeda, FaseSambung.menyambung, FaseSambung.tanpaJaringan, FaseSambung.memperbarui}.contains(fase);

  /// Jaringan (kembali) ada, atau berganti. Percobaan di jaringan lama dibuang.
  void jaringanAda({bool berganti = true}) {
    _adaJaringan = true;
    if (!_jalan) return;
    if (fase == FaseSambung.tersambung) {
      if (!berganti) return;
      return _putus(cepat: true, sebab: 'jaringan berganti');
    }
    if (_boleh && (berganti || fase == FaseSambung.tanpaJaringan || fase == FaseSambung.jeda)) {
      _gagal = 0;
      _sambung();
    }
  }

  /// Android sudah memeriksa bahwa internet di jaringan ini benar-benar bisa dipakai.
  void jaringanSiap() {
    if (!_jalan || !_boleh) return;
    if (_buka == null && _jalur == null) {
      _gagal = 0;
      _sambung();
    } else {
      _buka?.siap();
    }
  }

  void jaringanHilang() {
    _adaJaringan = false;
    if (!_jalan || !(_boleh || fase == FaseSambung.tersambung)) return;
    _bongkar();
    _ubah(FaseSambung.tanpaJaringan);
    // Kabar jaringan dari sistem bisa keliru, jadi tetap dicoba sesekali.
    _ulang = Timer(const Duration(seconds: 30), _sambung);
  }

  void kirim(Isi pesan) => _tulis(tulisHp(pesan));

  // --- sambungan ---

  void _bongkar() {
    _giliran++;
    for (final t in [_ulang, _periksa, _tenggat, _kirimTimer]) {
      t?.cancel();
    }
    _tenggat = null;
    _kirimTimer = null;
    _kumpul.clear();
    _ketukan.clear();
    _buka?.batal();
    _buka = null;
    unawaited(_dengar?.cancel());
    _dengar = null;
    _jalur?.tutup();
    _jalur = null;
    _potongan.clear();
    _bagian.clear();
    _mulaiBicara = false;
  }

  void _putus({bool cepat = false, String sebab = 'ditutup dari sana'}) {
    // ignore: avoid_print
    if (jejak) print('JEJAK| putus: $sebab, diam ${_kini - _terakhir} ms');
    _bongkar();
    if (!_jalan) return;
    // Sambungan yang selalu mati beberapa saat setelah masuk tidak boleh diulang tanpa jeda.
    if (_kini - _masukPada > 5000 || cepat) _gagal = 0;
    if (_gagal == 0) {
      _sambung();
    } else {
      _tunggu();
    }
  }

  void _tunggu([FaseSambung f = FaseSambung.jeda, String? teks]) {
    final dtk = f == FaseSambung.memperbarui ? min(3, 1 + _gagal) : jeda[min(_gagal, jeda.length) - (_gagal > 0 ? 1 : 0)];
    _gagal++;
    _ubah(f, lagi: _jamDinding().millisecondsSinceEpoch + dtk * 1000, teks: teks);
    _ulang = Timer(Duration(seconds: dtk), _sambung);
  }

  void _berhentiKarena(FaseSambung f, [String? teks]) {
    _bongkar();
    _ubah(f, teks: teks);
  }

  Future<void> _sambung() async {
    final memperbarui = fase == FaseSambung.memperbarui || _nantinya == FaseSambung.memperbarui;
    _nantinya = memperbarui ? FaseSambung.memperbarui : null;
    _bongkar();
    if (!_jalan) return;
    final giliran = _giliran;
    if (!memperbarui) _ubah(FaseSambung.menyambung);
    final buka = _buka = pembuka();
    final Jalur jalur;
    try {
      jalur = await buka.buka();
    } catch (e) {
      if (giliran != _giliran) return;
      _buka = null;
      return switch (e) {
        IdentitasBeda() => _berhentiKarena(FaseSambung.identitasBeda),
        KunciDitolak() => _berhentiKarena(FaseSambung.dicabut),
        _ => !_adaJaringan ? jaringanHilang() : _tunggu(memperbarui && _gagal < 40 ? FaseSambung.memperbarui : FaseSambung.jeda),
      };
    }
    if (giliran != _giliran) return jalur.tutup();
    _buka = null;
    _jalur = jalur;
    _bolakBalik = jalur.lamaBolakBalik;
    _terakhir = _kini;
    _dengar = jalur.masuk.listen(_terima, onDone: () {
      if (giliran != _giliran) return;
      if (fase == FaseSambung.tersambung) {
        _putus();
      } else {
        _bongkar();
        _tunggu(_nantinya ?? FaseSambung.jeda);
      }
    });
    _sapa = ++_nomor;
    kirim({'t': 'hello', 'id': _sapa, 'v': versiBahasa, 'app': setelan.versiApp, 'lang': setelan.bahasa, 'tz': ?setelan.zona});
    _tungguSambutan(giliran, jalur);
  }

  /// Layanan boleh perlu belasan detik untuk menyala. Selama itu yang diperiksa adalah sshd-nya, bukan layanannya.
  void _tungguSambutan(int giliran, Jalur jalur) {
    final mulai = _kini;
    void ketuk() {
      if (giliran != _giliran || fase == FaseSambung.tersambung) return;
      if (_kini - mulai > 25000) return _putusDiSapaan();
      final kirimPada = _kini;
      var dijawab = false;
      unawaited(jalur.ketuk().then((_) => dijawab = true, onError: (Object _) {}));
      _tenggat = Timer(Duration(milliseconds: max(1500, _bolakBalik * 6)), () {
        if (giliran != _giliran || fase == FaseSambung.tersambung) return;
        if (!dijawab && _terakhir < kirimPada) return _putusDiSapaan();
        ketuk();
      });
    }

    ketuk();
  }

  void _putusDiSapaan() {
    _bongkar();
    if (_gagal == 0) {
      _gagal++;
      unawaited(_sambung());
    } else {
      _tunggu(_nantinya ?? FaseSambung.jeda);
    }
  }

  // --- denyut ---

  void _jadwalPeriksa() {
    _periksa?.cancel();
    final seharusnya = _jamDinding().millisecondsSinceEpoch + 5000;
    _periksa = Timer(const Duration(seconds: 5), () {
      if (fase != FaseSambung.tersambung) return;
      // Pewaktu yang jauh terlambat menurut jam dinding berarti HP baru bangun dari tidur.
      final terlambat = _jamDinding().millisecondsSinceEpoch - seharusnya > 4000;
      if (terlambat) {
        bangun();
      } else if (_kini - _terakhir > diam.inMilliseconds) {
        _uji(5000);
      }
      _jadwalPeriksa();
    });
  }

  /// Meminta jawaban dari layanan dalam [batas] milidetik; kalau tidak ada byte apa pun, sambungannya dianggap mati.
  void _uji(int batas) {
    if (_tenggat != null) return;
    final n = ++_nomor, pada = _kini, giliran = _giliran;
    _ketukan[n] = pada;
    kirim({'t': 'ping', 'id': n});
    _tenggat = Timer(Duration(milliseconds: batas), () {
      _tenggat = null;
      if (giliran != _giliran || fase != FaseSambung.tersambung) return;
      // Jawaban bisa tiba di milidetik yang sama dengan ketukannya.
      if (_terakhir <= pada && _ketukan.containsKey(n)) _putus(cepat: true, sebab: 'tidak menjawab dalam $batas ms');
    });
  }

  // --- masuk ---

  final _potongan = BytesBuilder(copy: false);
  final _kumpul = <Isi>[];
  final _uraian = <String, (String, List<Blok>)>{};
  final _mentah = <String, String>{};
  final _bagian = <int, List<String?>>{};

  void _terima(Uint8List data) {
    _terakhir = _kini;
    var dari = 0;
    for (var i = 0; i < data.length; i++) {
      if (data[i] != 10) continue;
      _potongan.add(Uint8List.sublistView(data, dari, i));
      dari = i + 1;
      final baris = _potongan.takeBytes();
      if (baris.isNotEmpty) _baris(baris);
      if (_jalur == null) return;
    }
    if (dari < data.length) _potongan.add(Uint8List.sublistView(data, dari));
    if (_potongan.length > 64 * 1024 * 1024) _barisRusak();
  }

  void _baris(Uint8List b) {
    // `.bashrc` di sebagian server mencetak tulisan sebelum programnya jalan.
    if (!_mulaiBicara && b.first != 0x7b) return;
    final Isi m;
    final String teks;
    try {
      teks = utf8.decode(b);
      m = bacaServer(teks);
    } catch (_) {
      return _mulaiBicara ? _barisRusak() : null;
    }
    _mulaiBicara = true;
    switch (m['t']) {
      case 'ping':
        kirim(const {'t': 'pong'});
        return;
      case 'welcome':
        _tersambung(m);
      case 'bye':
        return _pamit(m['why']! as String, m['text'] as String?);
      case 'error' when fase != FaseSambung.tersambung:
        return _ditolakLayanan(m);
      case 'ok' when _ketukan.containsKey(m['re']):
        final lama = _kini - _ketukan.remove(m['re'])!;
        _bolakBalik = (_bolakBalik + lama) ~/ 2;
        return;
      case 'part':
        final gabung = _gabung(m);
        if (gabung == null) return;
        _masuk(gabung);
        return;
      case 'entry':
        final e = m['e']! as String;
        _mentah[e] = teks;
        _uraikan(m, e);
    }
    _masuk(m);
  }

  void _uraikan(Isi m, String e) {
    final v = (m['v']! as List).cast<Isi>();
    for (var i = 0; i < v.length; i++) {
      if (v[i]['k'] == 'text') {
        final md = v[i]['md']! as String;
        _uraian['$e:$i'] = (md, uraikan(md));
      }
    }
  }

  /// Potongan jawaban panjang. Hasilnya tampil seperti satu `ok` biasa.
  Isi? _gabung(Isi m) {
    final re = m['re']! as int, n = m['n']! as int;
    final semua = _bagian[re] ??= List.filled(n, null);
    final i = m['i']! as int;
    if (i < 0 || i >= semua.length) return null;
    semua[i] = m['data']! as String;
    if (semua.contains(null)) return null;
    _bagian.remove(re);
    try {
      return {'t': 'ok', 're': re, 'data': jsonDecode(semua.join())};
    } catch (_) {
      _barisRusak();
      return null;
    }
  }

  void _masuk(Isi m) {
    _kumpul.add(m);
    // Pesan yang tiba berdekatan dikirim sekali; yang pertama tidak menunggu lama.
    _kirimTimer ??= Timer(const Duration(milliseconds: 8), _siram);
  }

  void _siram() {
    _kirimTimer?.cancel();
    _kirimTimer = null;
    if (_kumpul.isEmpty) return;
    kabar(KabarPesan(List.of(_kumpul), Map.of(_uraian), Map.of(_mentah)));
    _kumpul.clear();
    _uraian.clear();
    _mentah.clear();
  }

  void _tersambung(Isi m) {
    if (_lebihBaru(m['minApp']! as String, setelan.versiApp)) {
      return _berhentiKarena(FaseSambung.appLama);
    }
    _tenggat?.cancel();
    _tenggat = null;
    _masukPada = _kini;
    _nantinya = null;
    _layananGagal = 0;
    _gagal = max(_gagal, 1);
    _ubah(FaseSambung.tersambung);
    _jadwalPeriksa();
  }

  void _pamit(String sebab, String? teks) {
    _siram();
    switch (sebab) {
      case 'updating':
        _bongkar();
        _gagal = 0;
        _tunggu(FaseSambung.memperbarui, teks);
      case 'stopping':
        _bongkar();
        _gagal = 1;
        _tunggu();
      case 'revoked':
        _berhentiKarena(FaseSambung.dicabut, teks);
      default:
        // `replaced`: sambungan baru dari HP ini juga sudah menggantikannya. Kalau tidak ada, sambung lagi pelan-pelan.
        _bongkar();
        _gagal = 2;
        _tunggu();
    }
  }

  /// Galat sebelum disambut: dari jembatan (layanan mati) atau dari sapaan (dicabut, versi).
  void _ditolakLayanan(Isi m) {
    final teks = m['text'] as String?;
    switch (m['code']) {
      case 'revoked':
        _berhentiKarena(FaseSambung.dicabut, teks);
      case 'version':
        final v = switch (m['data']) { {'v': final int v} => v, _ => versiBahasa };
        _berhentiKarena(v < versiBahasa ? FaseSambung.serverLama : FaseSambung.appLama, teks);
      case 'stopped':
        _berhentiKarena(FaseSambung.layananMati, teks);
      default:
        // Jembatan sudah mencoba menyalakannya; sekali lagi, lalu serahkan ke pengguna.
        if (_layananGagal++ < 1) {
          _bongkar();
          _gagal = 1;
          _tunggu();
        } else {
          _berhentiKarena(FaseSambung.layananMati, teks);
        }
    }
  }

  void _barisRusak() {
    if (_rusak++ < 1) {
      _bongkar();
      _gagal = 1;
      _tunggu();
    } else {
      _berhentiKarena(FaseSambung.layananMati);
    }
  }

  void _tulis(String baris) => _jalur?.kirim(utf8.encode('$baris\n'));
}

bool _lebihBaru(String a, String b) {
  List<int> n(String s) => [for (final x in s.split('-').first.split('.')) int.tryParse(x) ?? 0];
  final (x, y) = (n(a), n(b));
  for (var i = 0; i < max(x.length, y.length); i++) {
    final d = (i < x.length ? x[i] : 0) - (i < y.length ? y[i] : 0);
    if (d != 0) return d > 0;
  }
  return false;
}
