/// Isi satu chat sebagai daftar barang yang digambar satu per satu dari atas ke bawah. Tidak memakai jam atau jaringan.
library;

import 'dart:math';

import '../data/simpanan.dart' show Foto;
import '../protokol/pesan.dart';
import 'gambar.dart';
import 'jadwal.dart';
import 'reduksi.dart';
import 'uraian.dart';

enum KeadaanLangkah { selesai, gagal, ditolak, dihentikan, jalan, menunggu }

enum KeadaanPesan { terkirim, mengirim, tertahan, menyusul, antre }

sealed class Barang {
  const Barang(this.kunci);

  /// Tetap sama untuk barang yang sama, supaya gulir tidak melompat.
  final String kunci;

  /// Berdiri sendiri: garis rel tidak melewatinya.
  bool get lepas => false;
}

/// Pemisah di antara dua giliran: hari berganti, atau mulai dari sini belum pernah dilihat di HP ini.
class BarangTanda extends Barang {
  const BarangTanda(super.kunci, this.hari);

  /// Waktu entri pertama di hari itu; null berarti penanda yang baru.
  final int? hari;
  @override
  bool get lepas => true;
}

class BarangPesan extends Barang {
  const BarangPesan(super.kunci, this.teks, {this.gambar = 0, this.berkas = const [], this.lokal = const [], this.keadaan = KeadaanPesan.terkirim, this.ref, this.e, this.waktu, this.jadwal, this.persen});

  /// Bagian lampirannya yang sudah sampai di server.
  final int? persen;

  /// Dikirim jadwal, dan kapan mestinya.
  final ({String nama, int pada})? jadwal;

  /// Kapan server menerimanya.
  final int? waktu;
  @override
  bool get lepas => true;

  /// Pesan yang ditulis di HP ini dan belum menjadi entri.
  BarangPesan.sendiri(String ref, String teks, List<Foto> foto, KeadaanPesan keadaan, {int? persen})
      : this('ref:$ref', teks,
            gambar: foto.where((f) => !f.berkas).length,
            berkas: [for (final f in foto) if (f.nama case final n?) (nama: n, ukuran: f.ukuran)],
            lokal: [for (final f in foto) if (!f.berkas) f.jalur],
            persen: persen,
            keadaan: keadaan,
            ref: ref);
  final String teks;
  final int gambar;
  final List<({String nama, int ukuran})> berkas;

  /// Letak gambarnya di HP ini, kalau masih ada.
  final List<String> lokal;
  List<AsalGambar> get asal => [for (var i = 0; i < gambar; i++) if (e != null || ref != null) AsalGambar(e: e, i: i, ref: ref, jalur: lokal.elementAtOrNull(i))];
  final KeadaanPesan keadaan;
  final String? ref, e;
}

class BarangLangkah extends Barang {
  const BarangLangkah(super.kunci, {required this.call, required this.judul, required this.alat, required this.keadaan, this.samping = '', this.mulai, this.keluaran = '', this.arahan, this.dilewati = false, this.beda, this.bisaDibuka = true, this.jumlah = 1, this.terbuka = false, this.gambar = const []});

  /// Gambar yang dibaca langkah ini; kalau digabung, dari semuanya.
  final List<AsalGambar> gambar;
  final String call, judul, alat, samping, keluaran;
  final KeadaanLangkah keadaan;
  final int? mulai;

  /// Arahan yang menyertai penolakannya.
  final String? arahan;

  /// Butuh izin di giliran jadwal yang tidak ditunggui, jadi ditolak tanpa bertanya.
  final bool dilewati;
  final List<int>? beda;
  final bool bisaDibuka;

  /// Lebih dari satu: beberapa pembacaan berurutan digabung.
  final int jumlah;

  /// Gabungannya sedang dibuka, jadi berkasnya terdaftar satu per satu di bawahnya.
  final bool terbuka;
}

/// Semua langkah satu giliran yang sudah selesai, dalam satu baris.
class BarangLipat extends Barang {
  const BarangLipat(super.kunci, this.jumlah, this.ms, this.terbuka, this.gagal);
  final int jumlah;
  final int? ms;
  final bool terbuka;
  final bool gagal;
}

class BarangBlok extends Barang {
  const BarangBlok(super.kunci, this.blok, {this.awal = false, this.akhir = false, this.mengalir = false, this.md = ''});
  final Blok blok;

  /// Seluruh tulisan yang memuat blok ini, untuk disalin utuh.
  final String md;

  /// Blok pertama dan terakhir dari satu tulisan.
  final bool awal, akhir;
  final bool mengalir;
}

/// Sepuluh baris dari satu blok kode. Kode panjang dipecah supaya satu gambar tidak pernah menyusun semuanya.
class BarangKode extends Barang {
  const BarangKode(super.kunci, this.blok, this.baris, {required this.dari, required this.atas, required this.bawah, required this.lebar, this.sisa = 0, required this.kunciBlok, this.md = ''});
  final BlokKode blok;

  /// Seluruh tulisan yang memuat blok ini.
  final String md;
  final List<String> baris;
  final int dari;
  final bool atas, bawah;

  /// Huruf di baris terpanjang seluruh blok.
  final int lebar;

  /// Baris yang belum ditampilkan, untuk tombol Buka semua.
  final int sisa;
  final String kunciBlok;
}

/// Sejauh mana pikiran sudah digulirkan. Disimpan di luar widgetnya, karena barisnya dibuat ulang saat entrinya tiba.
class Gulungan {
  double tampak = 0;

  /// Detik yang tersisa untuk menghabiskannya, sejak modelnya selesai berpikir.
  double? sisa;
  bool selesai = false;
}

class BarangPikiran extends Barang {
  const BarangPikiran(super.kunci, this.ms, this.teks, {this.jalan = false, this.gulungan});

  /// Ada kalau pikirannya terlihat selagi ditulis. Yang dibuka dari riwayat tidak digulirkan.
  final Gulungan? gulungan;
  final int ms;
  final String teks;
  final bool jalan;
}

enum Nada { biasa, baik, awas, buruk }

/// Satu baris kabar di rel: model berganti, chat diringkas, galat, dan sejenisnya.
class BarangKabar extends Barang {
  const BarangKabar(super.kunci, this.jenis, {this.isi, this.teks = '', this.nada = Nada.biasa, this.waktu, this.sebab});

  /// `compact`, `model`, `undo`, `redo`, `news`, `note`, `error`, `stopped`, `notice`, `ask`, `dijawab` (pertanyaan agent beserta jawabannya), `laporan` (subagent yang tidak ditunggu).
  final String jenis;
  final Balok? isi;
  final String teks;
  final Nada nada;
  final int? waktu;

  /// Tugas dari pengguna di laporan ini yang bisa diurungkan, seperti sebuah pesan.
  ({String e, String judul})? get tugas {
    if (jenis != 'laporan') return null;
    for (final x in (isi?.j['agents'] as List? ?? const []).cast<Isi>()) {
      if (x['undo'] case final String e) return (e: e, judul: x['title']! as String);
    }
    return null;
  }

  /// Jenis galat dari server, hanya kalau masih bisa ditindaklanjuti: gilirannya yang terakhir dan agent sedang diam.
  final String? sebab;
}

class BerkasUbah {
  const BerkasUbah(this.path, this.tambah, this.kurang);
  final String path;
  final int tambah, kurang;
}

class BarangHasil extends Barang {
  const BarangHasil(super.kunci, this.ringkas, this.tes, this.berkas, {required this.terakhir, this.jawaban = '', this.e, this.waktu, this.jadwal});
  final int? waktu;

  /// Id jadwal yang memulai giliran ini.
  final String? jadwal;
  final Ringkasan ringkas;
  final HasilTes? tes;
  final List<BerkasUbah> berkas;

  /// Hasil terbaru di chat ini; hanya yang ini punya tombol.
  final bool terakhir;

  /// Markdown jawaban akhirnya: tulisan sesudah langkah terakhir.
  final String jawaban;

  /// Entri terakhir gilirannya, tempat chat baru bisa bercabang.
  final String? e;
}

const barisSekode = 10, kodePanjang = 200, kodePendek = 40;

typedef Terbuka = Set<String>;

/// Yang sudah tetap disusun sekali per giliran lalu disimpan; hanya giliran terakhir yang disusun ulang.
class Susunan {
  final _simpan = <String, (List<Entri>, bool, int, List<Barang>, bool)>{};
  final _urai = <String, (String, List<Blok>)>{};
  int _versiBuka = 0;
  Terbuka _terbuka = {};

  /// Lipatan dan kode panjang yang dibuka pengguna.
  Terbuka get terbuka => _terbuka;
  void tukar(String kunci) {
    _terbuka = {..._terbuka};
    if (!_terbuka.remove(kunci)) _terbuka.add(kunci);
    _versiBuka++;
  }

  /// Banyaknya langkah yang tampil: `ringkas`, `sedang`, atau `lengkap`.
  String _rincian = 'sedang';
  String get rincian => _rincian;
  set rincian(String x) {
    if (x == _rincian) return;
    _rincian = x;
    _versiBuka++;
  }

  /// Entri di antara keduanya belum pernah dilihat di HP ini. Batas akhirnya saat chat dibuka: yang tiba selagi dibaca
  /// tidak ditandai baru.
  (int, int)? baru;
  bool _isBaru(int waktu) => waktu > baru!.$1 && waktu <= baru!.$2;
  static bool _sehari(int a, int b) {
    final x = DateTime.fromMillisecondsSinceEpoch(a), y = DateTime.fromMillisecondsSinceEpoch(b);
    return x.year == y.year && x.month == y.month && x.day == y.day;
  }

  /// Hasil urai yang sudah dikerjakan di jalur lain. Kuncinya id entri dan nomor bagiannya.
  void simpanUraian(String kunci, String md, List<Blok> blok) => _urai[kunci] = (md, blok);

  List<Blok> _uraian(String kunci, String md) {
    final ada = _urai[kunci];
    if (ada != null && ada.$1 == md) return ada.$2;
    final b = uraikan(md);
    _urai[kunci] = (md, b);
    return b;
  }

  /// Barang dari entri yang sudah tetap.
  List<Barang> susun(KeadaanChat k) {
    final giliran = <List<Entri>>[];
    var kini = <Entri>[];
    var selesai = false;
    for (final x in k.tampak()) {
      final ringkas = x.isi.any((b) => b.k == 'turn');
      // Pesan berikutnya memulai giliran baru. Hasil yang disempurnakan tetap milik giliran yang sama.
      if (selesai && !ringkas) {
        giliran.add(kini);
        kini = [];
        selesai = false;
      }
      kini.add(x);
      selesai = selesai || ringkas;
    }
    if (kini.isNotEmpty) giliran.add(kini);

    final dipakai = <String>{};
    final out = <Barang>[];
    var hasilTerakhir = -1;
    for (var i = giliran.length - 1; i >= 0; i--) {
      if (giliran[i].any((x) => x.isi.any((b) => b.k == 'turn'))) {
        hasilTerakhir = i;
        break;
      }
    }
    var tertanda = baru == null;
    for (var i = 0; i < giliran.length; i++) {
      final g = giliran[i];
      final kunci = g.first.e;
      if (i > 0 && !_sehari(giliran[i - 1].last.waktu, g.first.waktu)) out.add(BarangTanda('hari:$kunci', g.first.waktu));
      // Yang sudah terlihat sebagian ditandai di bawah pesanmu, karena yang baru adalah jawabannya.
      var tengah = false;
      if (!tertanda && _isBaru(g.first.waktu)) {
        out.add(const BarangTanda('baru', null));
        tertanda = true;
      } else if (!tertanda && _isBaru(g.last.waktu) && g.any((x) => x.isi.any((b) => b.k == 'turn'))) {
        tertanda = tengah = true;
      }
      void isikan(List<Barang> b) {
        final n = tengah ? b.lastIndexWhere((x) => x is BarangPesan) + 1 : 0;
        if (!tengah) return out.addAll(b);
        out
          ..addAll(b.take(n))
          ..add(const BarangTanda('baru', null))
          ..addAll(b.skip(n));
      }

      dipakai.add(kunci);
      final akhir = i == hasilTerakhir;
      final ada = _simpan[kunci];
      final hidup = i == giliran.length - 1;
      // Giliran yang baru saja digantikan disusun sekali lagi, supaya tombol tindakannya hilang.
      if (!hidup && ada != null && !ada.$5 && ada.$2 == akhir && ada.$3 == _versiBuka && _sama(ada.$1, g)) {
        isikan(ada.$4);
        continue;
      }
      final b = _giliran(g, k, akhir: akhir, hidup: hidup);
      _simpan[kunci] = (g, akhir, _versiBuka, b, hidup);
      isikan(b);
    }
    _simpan.removeWhere((x, _) => !dipakai.contains(x));
    return out;
  }

  static bool _sama(List<Entri> a, List<Entri> b) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (!identical(a[i].j, b[i].j)) {
        // Entri yang memuat ringkasan disalin oleh tampak(), jadi dibandingkan menurut isinya.
        if (a[i].e != b[i].e || a[i].isi.length != b[i].isi.length) return false;
        for (var n = 0; n < a[i].isi.length; n++) {
          if (!identical(a[i].isi[n].j, b[i].isi[n].j)) return false;
        }
      }
    }
    return true;
  }

  List<Barang> _giliran(List<Entri> g, KeadaanChat k, {required bool akhir, required bool hidup}) {
    final hasil = <String, Balok>{};
    Ringkasan? ringkas;
    HasilTes? tes;
    for (final x in g) {
      for (final b in x.isi) {
        if (b.k == 'result') hasil[b.call] = b;
        if (b.k == 'turn') ringkas = Ringkasan(b.j);
        if (b.k == 'tests') tes = HasilTes(b.j);
      }
    }
    final out = <Barang>[];
    // Bagian di antara dua pesan pengguna dilipat sendiri-sendiri.
    var ruas = <Barang>[];
    var langkah = 0;
    var gagal = false;
    var teksAkhir = -1;
    void tutup(bool terakhir) {
      // Jawaban terakhir tetap terlihat; langkah dan tulisan sebelumnya dilipat.
      var batas = terakhir && teksAkhir >= 0 ? teksAkhir : ruas.length;
      if (_rincian == 'ringkas' && ringkas == null) {
        // Selagi bekerja, langkah yang sedang dikerjakan tidak ikut terlipat.
        while (batas > 0 && ruas[batas - 1] is BarangLangkah && const {KeadaanLangkah.jalan, KeadaanLangkah.menunggu}.contains((ruas[batas - 1] as BarangLangkah).keadaan)) {
          batas--;
          langkah--;
        }
      }
      final lipat = switch (_rincian) { 'lengkap' => false, 'ringkas' => langkah >= 1 && batas > 0, _ => ringkas != null && langkah >= 2 };
      if (!lipat) {
        out.addAll(ruas);
      } else {
        final kunci = 'lipat:${ruas.first.kunci}';
        final buka = _terbuka.contains(kunci);
        out.add(BarangLipat(kunci, langkah, terakhir ? ringkas?.ms : null, buka, gagal));
        if (buka) out.addAll(ruas.take(batas));
        out.addAll(ruas.skip(batas));
      }
      ruas = [];
      langkah = 0;
      gagal = false;
      teksAkhir = -1;
    }

    final berkas = <String, (int, int)>{};
    final bacaan = <Balok>[];
    final jawaban = <String>[];
    void tutupBacaan() {
      if (bacaan.isEmpty) return;
      final b = bacaan.first;
      final kunci = 'call:${b.call}', buka = bacaan.length > 1 && _terbuka.contains(kunci);
      BarangLangkah satu(String kunci, Balok b, [int jumlah = 1]) => BarangLangkah(kunci, call: b.call, judul: b.judul, alat: b.alat, keadaan: KeadaanLangkah.selesai, samping: hasil[b.call]!.samping ?? '', jumlah: jumlah, terbuka: buka, gambar: [for (final x in jumlah > 1 ? (buka ? const <Balok>[] : bacaan) : [b]) ..._gambar(x.call, hasil[x.call])]);
      ruas.add(satu(kunci, b, bacaan.length));
      if (buka) ruas.addAll([for (final x in bacaan) satu('baca:${x.call}', x)]);
      bacaan.clear();
    }

    for (final x in g) {
      for (var n = 0; n < x.isi.length; n++) {
        final b = x.isi[n];
        final kunci = '${x.e}:$n';
        if (b.k != 'call' && b.k != 'result') tutupBacaan();
        switch (b.k) {
          case 'user':
            if (ruas.isNotEmpty) tutup(false);
            out.add(BarangPesan(b.ref == null ? 'user:${x.e}' : 'ref:${b.ref}', b.teks, gambar: b.jumlahGambar, berkas: b.berkas, ref: b.ref, e: x.e, waktu: x.waktu, jadwal: b.jadwal));
          case 'text':
            teksAkhir = ruas.length;
            jawaban.add(b.md);
            ruas.addAll(_tulisan(_nama['teks:$kunci'] ?? 'teks:$kunci', _uraian(kunci, b.md), b.md));
          case 'thought':
            if (_rincian == 'ringkas') continue;
            ruas.add(BarangPikiran(_nama['pikir:$kunci'] ?? 'pikir:$kunci', b.ms ?? 0, b.teks, gulungan: _gulungan[_nama['pikir:$kunci']]));
          case 'call':
            langkah++;
            jawaban.clear();
            final h = hasil[b.call];
            final buka = k.buka[b.call];
            if (h != null && !h.ok && h.keadaan == null) gagal = true;
            if (h?.beda case [final int a, final int c] when b.alat == 'edit' || b.alat == 'write') {
              final path = b.judul.substring(b.judul.indexOf(' ') + 1);
              final (p, q) = berkas[path] ?? (0, 0);
              berkas[path] = (p + a, q + c);
            }
            if (b.alat == 'read' && h != null && h.ok) {
              if (_rincian == 'lengkap') tutupBacaan();
              bacaan.add(b);
              continue;
            }
            tutupBacaan();
            ruas.add(BarangLangkah(
              'call:${b.call}',
              call: b.call,
              judul: b.judul,
              alat: b.alat,
              samping: h?.samping ?? '',
              mulai: buka?.waktu,
              keluaran: buka?.keluaran ?? '',
              arahan: h?.j['why'] as String?,
              dilewati: h?.j['auto'] == true,
              beda: h?.beda,
              gambar: _gambar(b.call, h),
              keadaan: h != null
                  ? (h.ok ? KeadaanLangkah.selesai : switch (h.keadaan) { 'denied' => KeadaanLangkah.ditolak, 'stopped' => KeadaanLangkah.dihentikan, _ => KeadaanLangkah.gagal })
                  : (buka != null ? KeadaanLangkah.jalan : (hidup && ringkas == null && k.bekerja ? KeadaanLangkah.menunggu : KeadaanLangkah.dihentikan)),
            ));
          case 'compact' || 'model' || 'undo' || 'redo':
            // Undo hanya bisa dibatalkan selama belum ada yang terjadi sesudahnya.
            ruas.add(BarangKabar('kabar:$kunci', b.k, isi: b, sebab: b.k == 'undo' && hidup && !k.bekerja && x == g.last && n == x.isi.length - 1 ? 'undo' : null));
          case 'news':
            ruas.add(BarangKabar('kabar:$kunci', b.k, isi: b, nada: b.j['state'] == 'done' ? Nada.baik : Nada.buruk));
          case 'note':
            if (b.j['ask'] != null) {
              ruas.add(BarangKabar('kabar:$kunci', 'dijawab', isi: b, teks: b.teks));
            } else if (b.j['agents'] case final List l when l.isNotEmpty) {
              ruas.add(BarangKabar('kabar:$kunci', 'laporan', isi: b, teks: b.teks));
            } else if (b.teks.isNotEmpty) {
              ruas.add(BarangKabar('kabar:$kunci', b.k, teks: b.teks));
            }
          default:
            break;
        }
      }
    }
    tutupBacaan();
    if (ruas.isNotEmpty) tutup(true);
    if (ringkas != null) {
      final galat = ringkas.galat;
      if (galat != null) {
        out.add(BarangKabar('galat:${ringkas.waktu}', 'error', teks: galat.teks, nada: Nada.buruk, waktu: g.last.waktu, sebab: hidup && !k.bekerja ? galat.jenis : null));
      } else if (ringkas.dihentikan) {
        out.add(BarangKabar('henti:${ringkas.waktu}', 'stopped', waktu: g.last.waktu));
      }
      out.add(BarangHasil('hasil:${ringkas.waktu}', ringkas, tes, [for (final MapEntry(:key, value: (a, b)) in berkas.entries) BerkasUbah(key, a, b)], terakhir: akhir, jawaban: jawaban.join('\n\n').trim(), e: g.last.e, waktu: g.last.waktu, jadwal: ringkas.jadwal == null ? null : idJadwal([for (final x in g) for (final b in x.isi) if (b.k == 'user' && b.jadwal != null) b.ref].lastOrNull)));
    }
    return out;
  }

  static List<AsalGambar> _gambar(String call, Balok? h) => h == null ? const [] : [for (var i = 0; i < h.jumlahGambar; i++) AsalGambar(call: call, i: i)];

  Iterable<Barang> _tulisan(String kunci, List<Blok> blok, String md, {bool mengalir = false, int dari = 0}) sync* {
    for (var i = 0; i < blok.length; i++) {
      final b = blok[i];
      final sendiri = '$kunci/${dari + i}';
      if (b is BlokKode) {
        yield* pecahKode(sendiri, b, terbuka: mengalir || _terbuka.contains(sendiri), md: md);
      } else {
        yield BarangBlok(sendiri, b, awal: dari + i == 0, akhir: i == blok.length - 1, mengalir: mengalir && i == blok.length - 1, md: md);
      }
    }
  }

  static Iterable<BarangKode> pecahKode(String kunci, BlokKode b, {required bool terbuka, String md = ''}) sync* {
    final semua = b.teks.split('\n');
    final lebar = semua.fold(0, (a, x) => max(a, lebarKode(x)));
    final n = !terbuka && semua.length > kodePanjang ? kodePendek : semua.length;
    for (var i = 0; i < n; i += barisSekode) {
      final sampai = min(i + barisSekode, n);
      yield BarangKode('$kunci#$i', b, semua.sublist(i, sampai), dari: i, atas: i == 0, bawah: sampai == n, lebar: lebar, sisa: sampai == n ? semua.length - n : 0, kunciBlok: kunci, md: md);
    }
  }

  final _alir = UraianMengalir();

  /// Tulisan yang tadi mengalir memakai nama yang sama setelah menjadi entri, supaya tidak hilang lalu muncul lagi.
  final _nama = <String, String>{};
  int _ke = 0;
  final _gulungan = <String, Gulungan>{};
  void mendarat(Entri x) {
    var pikir = false, teks = false;
    for (final (n, b) in x.isi.indexed) {
      if (b.k == 'thought' && !pikir) {
        pikir = true;
        _nama['pikir:${x.e}:$n'] = 'pikir:hidup$_ke';
      } else if (b.k == 'text' && !teks) {
        teks = true;
        _nama['teks:${x.e}:$n'] = 'alir$_ke';
      }
    }
    if (pikir || teks) _ke++;
  }

  /// Yang masih berjalan: pikiran, tulisan yang mengalir, dan langkah yang belum punya entri.
  /// [tulisan] adalah bagian yang sudah boleh tampil.
  List<Barang> hidup(KeadaanChat k, [String? tulisan]) {
    final teks = tulisan ?? k.tulisan;
    final ada = <String>{};
    if (k.buka.isNotEmpty) {
      for (final x in k.entri.reversed.take(60)) {
        for (final b in x.isi) {
          if (b.k == 'call') ada.add(b.call);
        }
      }
    }
    _alir.isi(teks);
    return [
      if (k.pikiran.isNotEmpty || k.hidup.fase == 'thinking') BarangPikiran('pikir:hidup$_ke', 0, k.pikiran, jalan: teks.isEmpty && k.buka.isEmpty, gulungan: _gulungan['pikir:hidup$_ke'] ??= Gulungan()),
      if (teks.isNotEmpty) ...[
        ..._tulisan('alir$_ke', _alir.tetap, teks),
        ..._tulisan('alir$_ke', _alir.ekor, teks, mengalir: true, dari: _alir.tetap.length),
      ],
      for (final MapEntry(key: c, value: o) in k.buka.entries)
        if (!ada.contains(c)) BarangLangkah('call:$c', call: c, judul: o.judul, alat: o.alat, keadaan: KeadaanLangkah.jalan, mulai: o.waktu, keluaran: o.keluaran),
      if (k.tes case final t?) BarangLangkah('tes:hidup', call: '', judul: t.perintah, alat: 'tests', keadaan: KeadaanLangkah.jalan, mulai: null, keluaran: t.ekor, bisaDibuka: false),
      if (k.tanya != null) BarangKabar('tanya:hidup', 'ask', nada: Nada.awas, sebab: k.tanya!.jenis),
    ];
  }
}

/// Lebar satu baris kode dalam huruf. Tab dihitung dua, huruf lebar dihitung dua.
int lebarKode(String s) {
  var n = 0;
  for (final c in s.runes) {
    n += c == 9 || (c >= 0x1100 && (c <= 0x115f || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || c >= 0x1f300)) ? 2 : 1;
  }
  return n;
}
