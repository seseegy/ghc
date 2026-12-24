/// Markdown menjadi blok yang bisa digambar satu per satu. Hanya bentuk yang dipakai agent: paragraf, judul, daftar,
/// kutipan, kode, tabel, dan garis. Yang tidak dikenal tampil sebagai tulisan biasa, tidak pernah hilang.
library;

/// Sepotong tulisan dengan satu gaya.
class Run {
  const Run(this.teks, {this.tebal = false, this.miring = false, this.kode = false, this.coret = false, this.tautan});
  final String teks;
  final bool tebal, miring, kode, coret;
  final String? tautan;
  bool get polos => !tebal && !miring && !kode && !coret && tautan == null;

  @override
  bool operator ==(Object other) => other is Run && other.teks == teks && other.tebal == tebal && other.miring == miring && other.kode == kode && other.coret == coret && other.tautan == tautan;
  @override
  int get hashCode => Object.hash(teks, tebal, miring, kode, coret, tautan);
  @override
  String toString() => '${tebal ? 'b' : ''}${miring ? 'i' : ''}${kode ? 'k' : ''}${coret ? 's' : ''}“$teks”${tautan == null ? '' : '($tautan)'}';
}

sealed class Blok {
  const Blok();

  /// Isinya sebagai tulisan biasa, untuk disalin.
  String get polos;
}

String _polos(List<Run> r) => r.map((x) => x.teks).join();

class Paragraf extends Blok {
  const Paragraf(this.isi);
  final List<Run> isi;
  @override
  String get polos => _polos(isi);
}

class Judul extends Blok {
  const Judul(this.tingkat, this.isi);
  final int tingkat;
  final List<Run> isi;
  @override
  String get polos => _polos(isi);
}

class Butiran extends Blok {
  const Butiran(this.lekuk, this.tanda, this.isi);

  /// Kedalaman, mulai dari 0.
  final int lekuk;

  /// `•`, `1.`, `☐`, atau `☑`.
  final String tanda;
  final List<Run> isi;
  @override
  String get polos => '${'  ' * lekuk}${tanda == '•' ? '-' : tanda} ${_polos(isi)}';
}

class Kutipan extends Blok {
  const Kutipan(this.isi);
  final List<Run> isi;
  @override
  String get polos => _polos(isi);
}

class BlokKode extends Blok {
  const BlokKode(this.bahasa, this.teks);
  final String bahasa, teks;
  @override
  String get polos => teks;
}

class Tabel extends Blok {
  const Tabel(this.baris);

  /// Baris pertama adalah kepala.
  final List<List<List<Run>>> baris;
  @override
  String get polos => baris.map((b) => b.map(_polos).join('\t')).join('\n');
}

class Pemisah extends Blok {
  const Pemisah();
  @override
  String get polos => '---';
}

final _pagar = RegExp(r'^( {0,3})(`{3,}|~{3,})\s*([^`\s]*)[^`]*$');
final _judul = RegExp(r'^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$');
final _butir = RegExp(r'^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$');
final _garis = RegExp(r'^ {0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$');
final _kutip = RegExp(r'^ {0,3}>\s?(.*)$');
final _batasTabel = RegExp(r'^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$');

List<Blok> uraikan(String md) {
  final baris = md.replaceAll('\r\n', '\n').split('\n');
  final out = <Blok>[];
  final par = <String>[];
  void tutup() {
    if (par.isEmpty) return;
    out.add(Paragraf(uraiBaris(_sambung(par))));
    par.clear();
  }

  var i = 0;
  while (i < baris.length) {
    final b = baris[i];
    if (b.trim().isEmpty) {
      tutup();
      i++;
      continue;
    }
    final pagar = _pagar.firstMatch(b);
    if (pagar != null) {
      tutup();
      final tanda = pagar[2]!;
      final penutup = RegExp('^ {0,3}${RegExp.escape(tanda[0])}{${tanda.length},}\\s*\$');
      final isi = <String>[];
      i++;
      while (i < baris.length && !penutup.hasMatch(baris[i])) {
        isi.add(_tanpaLekuk(baris[i], pagar[1]!.length));
        i++;
      }
      i++;
      out.add(BlokKode(pagar[3]!.toLowerCase(), isi.join('\n')));
      continue;
    }
    final judul = _judul.firstMatch(b);
    if (judul != null) {
      tutup();
      out.add(Judul(judul[1]!.length, uraiBaris(judul[2]!)));
      i++;
      continue;
    }
    if (_garis.hasMatch(b)) {
      tutup();
      out.add(const Pemisah());
      i++;
      continue;
    }
    if (b.contains('|') && i + 1 < baris.length && baris[i + 1].contains('-') && _batasTabel.hasMatch(baris[i + 1])) {
      final kepala = _sel(b);
      if (kepala.length == _sel(baris[i + 1]).length) {
        tutup();
        final semua = [kepala];
        i += 2;
        while (i < baris.length && baris[i].contains('|') && baris[i].trim().isNotEmpty) {
          final s = _sel(baris[i]);
          semua.add([for (var k = 0; k < kepala.length; k++) k < s.length ? s[k] : const []]);
          i++;
        }
        out.add(Tabel(semua));
        continue;
      }
    }
    if (_kutip.hasMatch(b)) {
      tutup();
      final isi = <String>[];
      while (i < baris.length && _kutip.hasMatch(baris[i])) {
        isi.add(_kutip.firstMatch(baris[i])![1]!);
        i++;
      }
      out.add(Kutipan(uraiBaris(_sambung(isi))));
      continue;
    }
    final butir = _butir.firstMatch(b);
    // Angka selain 1 di tengah paragraf biasanya kalimat yang kebetulan patah di sana.
    if (butir != null && (par.isEmpty || !RegExp(r'^\d').hasMatch(butir[2]!) || butir[2]!.startsWith('1'))) {
      tutup();
      final lekuk = butir[1]!.replaceAll('\t', '    ').length;
      final isi = [butir[3]!];
      i++;
      while (i < baris.length) {
        final l = baris[i];
        if (l.trim().isEmpty || _butir.hasMatch(l) || _pagar.hasMatch(l) || _judul.hasMatch(l) || _garis.hasMatch(l) || !RegExp(r'^\s').hasMatch(l) && l.contains('|')) break;
        isi.add(l.trim());
        i++;
      }
      var teks = _sambung(isi);
      var tanda = RegExp(r'^\d').hasMatch(butir[2]!) ? butir[2]!.replaceAll(')', '.') : '•';
      final tugas = RegExp(r'^\[([ xX])\]\s+').firstMatch(teks);
      if (tugas != null) {
        tanda = tugas[1] == ' ' ? '☐' : '☑';
        teks = teks.substring(tugas.end);
      }
      out.add(Butiran((lekuk / 2).floor().clamp(0, 5), tanda, uraiBaris(teks)));
      continue;
    }
    par.add(b.trimLeft());
    i++;
  }
  tutup();
  return out;
}

String _tanpaLekuk(String s, int n) {
  var i = 0;
  while (i < n && i < s.length && s[i] == ' ') {
    i++;
  }
  return s.substring(i);
}

/// Baris yang patah di tengah paragraf disambung spasi, kecuali diakhiri dua spasi atau garis miring terbalik.
String _sambung(List<String> b) {
  final s = StringBuffer();
  for (var i = 0; i < b.length; i++) {
    var l = b[i];
    final patah = l.endsWith('  ') || l.endsWith(r'\');
    if (l.endsWith(r'\')) l = l.substring(0, l.length - 1);
    s.write(i == b.length - 1 ? l.trimRight() : l.trimRight() + (patah ? '\n' : ' '));
  }
  return s.toString();
}

List<List<Run>> _sel(String b) {
  var s = b.trim();
  if (s.startsWith('|')) s = s.substring(1);
  if (s.endsWith('|') && !s.endsWith(r'\|')) s = s.substring(0, s.length - 1);
  final out = <String>[];
  final kini = StringBuffer();
  var kode = false;
  for (var i = 0; i < s.length; i++) {
    if (s[i] == r'\' && i + 1 < s.length && s[i + 1] == '|') {
      kini.write('|');
      i++;
    } else if (s[i] == '|' && !kode) {
      out.add(kini.toString());
      kini.clear();
    } else {
      if (s[i] == '`') kode = !kode;
      kini.write(s[i]);
    }
  }
  out.add(kini.toString());
  return [for (final x in out) uraiBaris(x.trim())];
}

final _alamat = RegExp(r'https?://[^\s<>"`]+[^\s<>"`.,;:!?)\]}]');

/// Gaya di dalam satu baris: kode, tebal, miring, coret, dan tautan.
List<Run> uraiBaris(String s, {bool tebal = false, bool miring = false, bool coret = false}) {
  final out = <Run>[];
  final kini = StringBuffer();
  void tutup() {
    if (kini.isEmpty) return;
    out.add(Run(kini.toString(), tebal: tebal, miring: miring, coret: coret));
    kini.clear();
  }

  bool kata(int i) => i >= 0 && i < s.length && RegExp(r'[\p{L}\p{N}]', unicode: true).hasMatch(s[i]);
  bool spasi(int i) => i < 0 || i >= s.length || s[i].trim().isEmpty;

  var i = 0;
  while (i < s.length) {
    final c = s[i];
    if (c == r'\' && i + 1 < s.length && r'\`*_{}[]()#+-.!|~<>'.contains(s[i + 1])) {
      kini.write(s[i + 1]);
      i += 2;
      continue;
    }
    if (c == '`') {
      var n = 1;
      while (i + n < s.length && s[i + n] == '`') {
        n++;
      }
      final tanda = '`' * n;
      var j = s.indexOf(tanda, i + n);
      while (j >= 0 && j + n < s.length && s[j + n] == '`') {
        while (j < s.length && s[j] == '`') {
          j++;
        }
        j = s.indexOf(tanda, j);
      }
      if (j >= 0) {
        tutup();
        var isi = s.substring(i + n, j).replaceAll('\n', ' ');
        if (n > 1 && isi.startsWith(' ') && isi.endsWith(' ') && isi.trim().isNotEmpty) isi = isi.substring(1, isi.length - 1);
        out.add(Run(isi, kode: true, tebal: tebal, miring: miring));
        i = j + n;
        continue;
      }
      kini.write(tanda);
      i += n;
      continue;
    }
    if (c == '*' || c == '_' || (c == '~' && i + 1 < s.length && s[i + 1] == '~')) {
      final ganda = i + 1 < s.length && s[i + 1] == c;
      final n = ganda ? 2 : 1;
      final tanda = c * n;
      // `_` di tengah kata adalah nama, bukan miring.
      final buka = !spasi(i + n) && (c != '_' || !kata(i - 1));
      if (buka) {
        var j = i + n;
        while (true) {
          j = s.indexOf(tanda, j);
          if (j < 0) break;
          final tutupnya = !spasi(j - 1) && s[j - 1] != r'\' && (c != '_' || !kata(j + n)) && j > i + n - 1 && !(n == 1 && ((j + 1 < s.length && s[j + 1] == c) || s[j - 1] == c));
          if (tutupnya && !_diKode(s, i + n, j)) break;
          j += 1;
        }
        if (j > i + n) {
          tutup();
          final dalam = s.substring(i + n, j);
          out.addAll(uraiBaris(dalam, tebal: tebal || (c != '~' && ganda), miring: miring || (c != '~' && !ganda), coret: coret || c == '~'));
          i = j + n;
          continue;
        }
      }
      kini.write(tanda);
      i += n;
      continue;
    }
    if (c == '[') {
      final m = RegExp(r'\[((?:[^\[\]\\]|\\.|\[[^\]]*\])*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)').matchAsPrefix(s, i);
      if (m != null) {
        tutup();
        final alamat = m[2]!;
        for (final r in uraiBaris(m[1]!, tebal: tebal, miring: miring, coret: coret)) {
          // Hanya alamat web yang bisa ditekan; rujukan berkas cukup terbaca.
          out.add(RegExp('^https?://').hasMatch(alamat) ? Run(r.teks, tebal: r.tebal, miring: r.miring, kode: r.kode, coret: r.coret, tautan: alamat) : r);
        }
        i = m.end;
        continue;
      }
    }
    if (c == 'h' || c == '<') {
      final awal = c == '<' ? i + 1 : i;
      final m = kata(i - 1) ? null : _alamat.matchAsPrefix(s, awal);
      if (m != null && (c != '<' || (m.end < s.length && s[m.end] == '>'))) {
        tutup();
        out.add(Run(m[0]!, tebal: tebal, miring: miring, coret: coret, tautan: m[0]));
        i = m.end + (c == '<' ? 1 : 0);
        continue;
      }
    }
    kini.write(c);
    i++;
  }
  tutup();
  return out;
}

bool _diKode(String s, int dari, int di) => '`'.allMatches(s.substring(dari, di)).length.isOdd;

/// Tulisan yang masih mengalir. Bagian yang paragrafnya sudah selesai dikunci dan tidak diuraikan lagi.
class UraianMengalir {
  String _teks = '';
  int _terkunci = 0;
  List<Blok> _jadi = const [];
  List<Blok> _ekor = const [];

  /// Bertambah setiap kali ada blok baru yang dikunci.
  int kunci = 0;

  List<Blok> get tetap => _jadi;
  List<Blok> get ekor => _ekor;
  String get teks => _teks;

  void isi(String teks) {
    if (teks == _teks) return;
    if (!teks.startsWith(_teks)) {
      _terkunci = 0;
      _jadi = const [];
      kunci++;
    }
    _teks = teks;
    final batas = _batas(teks, _terkunci);
    if (batas > _terkunci) {
      _jadi = [..._jadi, ...uraikan(teks.substring(_terkunci, batas))];
      _terkunci = batas;
      kunci++;
    }
    _ekor = uraikan(_tutup(teks.substring(_terkunci)));
  }

  /// Tanda yang belum ada pasangannya ditutup dulu, supaya tebal dan kode tidak tampil sebagai bintang selagi ditulis.
  static String _tutup(String s) {
    if (s.isEmpty || _pagar.hasMatch(s.split('\n').first)) return s;
    final i = s.lastIndexOf(RegExp(r'\n\s*\n|^\s*(```|~~~)', multiLine: true));
    var akhir = i < 0 ? s : s.substring(i);
    if (akhir.contains('```') || akhir.contains('~~~')) return s;
    final depan = s.substring(0, s.length - akhir.length);
    if ('`'.allMatches(akhir).length.isOdd) return akhir.endsWith('`') ? '$depan${akhir.substring(0, akhir.length - 1)}' : '$s`';
    final polos = akhir.replaceAll(RegExp('`[^`]*`'), '');
    if (polos.endsWith('*') && !polos.endsWith('**')) akhir = akhir.substring(0, akhir.length - 1);
    if ('**'.allMatches(polos).length.isOdd) akhir = akhir.endsWith('**') ? akhir.substring(0, akhir.length - 2) : '${akhir.trimRight()}**';
    return '$depan$akhir';
  }

  /// Baris kosong terakhir yang tidak berada di dalam pagar kode.
  static int _batas(String s, int dari) {
    var batas = dari;
    String? pagar;
    var i = dari;
    while (i < s.length) {
      final nl = s.indexOf('\n', i);
      if (nl < 0) break;
      final b = s.substring(i, nl);
      final m = _pagar.firstMatch(b);
      if (pagar != null) {
        if (RegExp('^ {0,3}${RegExp.escape(pagar[0])}{${pagar.length},}\\s*\$').hasMatch(b)) {
          pagar = null;
          batas = nl + 1;
        }
      } else if (m != null) {
        pagar = m[2];
      } else if (b.trim().isEmpty) {
        batas = nl + 1;
      }
      i = nl + 1;
    }
    return batas;
  }
}
