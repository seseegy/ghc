/// Markdown menjadi blok yang bisa digambar satu per satu. Hanya bentuk yang dipakai agent: paragraf, judul, daftar,
/// kutipan, kode, tabel, gambar, dan garis. Yang tidak dikenal tampil sebagai tulisan biasa, tidak pernah hilang.
library;

import 'dart:math';

import 'diagram.dart';
import 'rumus.dart';

/// Sepotong tulisan dengan satu gaya.
class Run {
  const Run(this.teks, {this.tebal = false, this.miring = false, this.kode = false, this.coret = false, this.tautan, this.rumus = false});
  final String teks;

  /// [teks] adalah LaTeX yang sudah pasti bisa digambar.
  final bool rumus;
  final bool tebal, miring, kode, coret;
  final String? tautan;
  bool get polos => !tebal && !miring && !kode && !coret && !rumus && tautan == null;

  @override
  bool operator ==(Object other) => other is Run && other.teks == teks && other.tebal == tebal && other.miring == miring && other.kode == kode && other.coret == coret && other.tautan == tautan && other.rumus == rumus;
  @override
  int get hashCode => Object.hash(teks, tebal, miring, kode, coret, tautan, rumus);
  @override
  String toString() => '${tebal ? 'b' : ''}${miring ? 'i' : ''}${kode ? 'k' : ''}${coret ? 's' : ''}${rumus ? 'r' : ''}“$teks”${tautan == null ? '' : '($tautan)'}';
}

sealed class Blok {
  const Blok();

  /// Isinya sebagai tulisan biasa, untuk disalin.
  String get polos;
}

String _polos(List<Run> r) => r.map((x) => x.rumus ? '\$${x.teks}\$' : x.teks).join();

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
  const Kutipan(this.anak, {this.jenis});

  /// Kutipan bisa memuat daftar, kode, dan kutipan lain.
  final List<Blok> anak;

  /// `note`, `tip`, `important`, `warning`, atau `caution`, dari `> [!NOTE]` seperti di GitHub.
  final String? jenis;
  @override
  String get polos => anak.map((x) => x.polos).join('\n');
}

/// Gambar yang berdiri sendiri. Tidak pernah dimuat sendiri: alamatnya ditulis agent.
class BlokGambar extends Blok {
  const BlokGambar(this.nama, this.alamat);
  final String nama, alamat;
  bool get web => alamat.startsWith('https://') || alamat.startsWith('http://');
  @override
  String get polos => nama.isEmpty ? alamat : '$nama ($alamat)';
}

enum Rata { kiri, tengah, kanan }

class BlokKode extends Blok {
  const BlokKode(this.bahasa, this.teks);
  final String bahasa, teks;
  @override
  String get polos => teks;
}

class Tabel extends Blok {
  const Tabel(this.baris, [this.rata = const []]);

  /// Perataan setiap kolom, dari titik dua di garis batasnya.
  final List<Rata> rata;

  /// Baris pertama adalah kepala.
  final List<List<List<Run>>> baris;
  @override
  String get polos => baris.map((b) => b.map(_polos).join('\t')).join('\n');
}

/// Rumus yang berdiri sendiri.
class BlokRumus extends Blok {
  const BlokRumus(this.teks);
  final String teks;
  @override
  String get polos => '\$\$\n$teks\n\$\$';
}

class BlokDiagram extends Blok {
  const BlokDiagram(this.teks, this.diagram);

  /// Kode Mermaid-nya.
  final String teks;
  final Diagram diagram;
  @override
  String get polos => teks;
}

class Pemisah extends Blok {
  const Pemisah();
  @override
  String get polos => '---';
}

// Pagar boleh menjorok sejauh apa pun: di dalam langkah bernomor, agent biasa menjorokkannya empat spasi atau lebih.
final _pagar = RegExp(r'^([ \t]*)(`{3,}|~{3,})\s*([^`\s]*)[^`]*$');
final _judul = RegExp(r'^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$');
final _garisJudul = RegExp(r'^ {0,3}(=+|-{2,})\s*$');
final _butir = RegExp(r'^(\s*)([-*+]|\d{1,9}[.)])(?:\s+(.*))?$');
final _garis = RegExp(r'^ {0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$');
final _kutip = RegExp(r'^\s*>\s?(.*)$');
final _batasTabel = RegExp(r'^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$');
final _sebutan = RegExp(r'^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$', caseSensitive: false);
final _gambar = RegExp(r'^!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)$');
final _imgTag = RegExp(r'^<img\s[^>]*>$', caseSensitive: false);
final _rujukan = RegExp(r'^ {0,3}\[([^\]^][^\]]*)\]:\s+<?(https?://[^\s>]+)>?(?:\s+"[^"]*")?\s*$');
final _catatanKaki = RegExp(r'^ {0,3}\[\^([^\]\s]+)\]:\s+(.*)$');

/// Baris yang hanya berisi tag pembungkus. Isinya tetap tampil, tagnya tidak.
final _bungkusTag = RegExp(r'^\s*(?:</?(?:details|summary|p|div|center|picture|br)(?:\s[^<>]*)?/?>\s*)+$', caseSensitive: false);
final _detailAwal = RegExp(r'^\s*<details(?:\s[^<>]*)?>\s*(?=<summary)', caseSensitive: false);
final _ringkasanTag = RegExp(r'^\s*<summary(?:\s[^<>]*)?>(.*?)</summary>\s*$', caseSensitive: false);
final _komentar = RegExp(r'^\s*<!--.*?-->\s*$');

RegExp _penutup(String pagar) => RegExp('^[ \\t]*${RegExp.escape(pagar[0])}{${pagar.length},}\\s*\$');

List<Blok> uraikan(String md) => _uraikan(md.replaceAll('\r\n', '\n').split('\n'), null, 0);

List<Blok> _uraikan(List<String> asal, Map<String, String>? rujukanLuar, int dalam) {
  final baris = List.of(asal);
  final rujukan = rujukanLuar ?? _kumpulkanRujukan(baris);
  final out = <Blok>[];
  final par = <String>[];

  /// Lekuk daftar yang masih terbuka, dari yang terluar.
  final tumpuk = <int>[];
  List<Run> urai(String s) => uraiBaris(s, rujukan: rujukan);
  void tutup() {
    if (par.isEmpty) return;
    out.add(Paragraf(urai(_sambung(par))));
    par.clear();
  }

  var i = 0;
  while (i < baris.length) {
    var b = baris[i];
    if (b.trim().isEmpty) {
      tutup();
      i++;
      continue;
    }
    final pagar = _pagar.firstMatch(b);
    if (pagar != null) {
      tutup();
      final penutup = _penutup(pagar[2]!);
      final isi = <String>[];
      i++;
      while (i < baris.length && !penutup.hasMatch(baris[i])) {
        isi.add(_tanpaLekuk(baris[i], pagar[1]!.length));
        i++;
      }
      final selesai = i++ < baris.length, bahasa = pagar[3]!.toLowerCase(), teks = isi.join('\n');
      // Yang pagarnya belum ditutup masih ditulis, jadi tetap kode.
      final diagram = selesai && bahasa == 'mermaid' ? uraikanDiagram(teks) : null;
      out.add(diagram != null ? BlokDiagram(teks, diagram) : (selesai && bahasa == 'math' && uraikanRumus(teks) != null ? BlokRumus(teks.trim()) : BlokKode(bahasa, teks)));
      continue;
    }
    if (_awalRumus.firstMatch(b) case final m?) {
      final (teks, akhir) = _rumusDari(baris, i, m);
      if (teks != null) {
        tutup();
        out.add(uraikanRumus(teks) == null ? BlokKode('latex', teks) : BlokRumus(teks));
        i = akhir;
        continue;
      }
    }
    if (b.contains('<')) {
      if (_komentar.hasMatch(b) || _bungkusTag.hasMatch(b)) {
        tutup();
        i++;
        continue;
      }
      b = b.replaceFirst(_detailAwal, '');
      if (_ringkasanTag.firstMatch(b) case final m?) {
        tutup();
        out.add(Paragraf(uraiBaris(m[1]!.trim(), tebal: true, rujukan: rujukan)));
        i++;
        continue;
      }
    }
    if (_gambarDari(b.trim()) case final x?) {
      tutup();
      out.add(x);
      i++;
      continue;
    }
    final judul = _judul.firstMatch(b);
    if (judul != null) {
      tutup();
      tumpuk.clear();
      out.add(Judul(judul[1]!.length, urai(judul[2]!)));
      i++;
      continue;
    }
    // Judul yang digarisbawahi. Hanya satu baris, supaya garis pemisah di bawah paragraf panjang tetap garis.
    if (par.length == 1 && _garisJudul.hasMatch(b) && (b.contains('=') || !RegExp(r'[.:;,!?]\s*$').hasMatch(par.single))) {
      final teks = par.single;
      par.clear();
      out.add(Judul(b.contains('=') ? 1 : 2, urai(teks.trim())));
      i++;
      continue;
    }
    if (_garis.hasMatch(b)) {
      tutup();
      out.add(const Pemisah());
      i++;
      continue;
    }
    if (rujukan.isNotEmpty && _rujukan.hasMatch(b)) {
      tutup();
      i++;
      continue;
    }
    if (_catatanKaki.firstMatch(b) case final m?) {
      tutup();
      out.add(Butiran(0, '${m[1]}.', urai(m[2]!)));
      i++;
      continue;
    }
    if (b.contains('|') && i + 1 < baris.length && baris[i + 1].contains('-') && _batasTabel.hasMatch(baris[i + 1])) {
      final kepala = _sel(b);
      final batas = _sel(baris[i + 1]);
      if (kepala.length == batas.length) {
        tutup();
        final semua = [[for (final x in kepala) urai(x)]];
        i += 2;
        while (i < baris.length && baris[i].contains('|') && baris[i].trim().isNotEmpty) {
          final s = _sel(baris[i]);
          semua.add([for (var k = 0; k < kepala.length; k++) k < s.length ? urai(s[k]) : const []]);
          i++;
        }
        out.add(Tabel(semua, [for (final x in batas) !x.endsWith(':') ? Rata.kiri : (x.startsWith(':') ? Rata.tengah : Rata.kanan)]));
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
      final sebutan = _sebutan.firstMatch(isi.first);
      if (sebutan != null) isi.removeAt(0);
      // Kutipan yang bersarang tanpa akhir tidak boleh menghabiskan tumpukan.
      out.add(Kutipan(dalam > 6 ? [Paragraf(urai(_sambung(isi)))] : _uraikan(isi, rujukan, dalam + 1), jenis: sebutan?[1]!.toLowerCase()));
      continue;
    }
    final butir = _butir.firstMatch(b);
    // Angka selain 1 di tengah paragraf biasanya kalimat yang kebetulan patah di sana. Tanda tanpa isi bukan butir di sana.
    if (butir != null && (par.isEmpty || butir[3] != null && (!RegExp(r'^\d').hasMatch(butir[2]!) || butir[2]!.startsWith('1')))) {
      tutup();
      final lekuk = butir[1]!.replaceAll('\t', '    ').length;
      while (tumpuk.isNotEmpty && tumpuk.last > lekuk) {
        tumpuk.removeLast();
      }
      // Selagi mengalir, daftar terluarnya bisa sudah dikunci di potongan sebelumnya; dalamnya lalu ditaksir dari lekuknya.
      if (tumpuk.isEmpty) {
        for (var k = 0; k < (lekuk + 1) ~/ 3; k++) {
          tumpuk.add(k);
        }
      }
      if (tumpuk.isEmpty || tumpuk.last < lekuk) tumpuk.add(lekuk);
      final angka = RegExp(r'^\d').hasMatch(butir[2]!);
      var tanda = angka ? butir[2]!.replaceAll(')', '.') : '•';
      final kedalaman = min(tumpuk.length - 1, 5);
      final awal = butir[3] ?? '';
      if (_pagar.hasMatch(awal)) {
        // `- ```sh`: kodenya mulai di baris yang sama dengan butirnya.
        out.add(Butiran(kedalaman, tanda, const []));
        baris[i] = ' ' * (b.length - awal.length) + awal;
        continue;
      }
      final isi = [awal];
      i++;
      while (i < baris.length) {
        final l = baris[i];
        if (l.trim().isEmpty || _butir.hasMatch(l) || _pagar.hasMatch(l) || _judul.hasMatch(l) || _garis.hasMatch(l) || _kutip.hasMatch(l) || _gambarDari(l.trim()) != null || _bukaRumus(baris, i) || !RegExp(r'^\s').hasMatch(l) && l.contains('|')) break;
        isi.add(l.trim());
        i++;
      }
      var teks = _sambung(isi);
      final tugas = RegExp(r'^\[([ xX])\]\s+').firstMatch(teks);
      if (tugas != null) {
        tanda = tugas[1] == ' ' ? '☐' : '☑';
        teks = teks.substring(tugas.end);
      }
      out.add(Butiran(kedalaman, tanda, urai(teks)));
      continue;
    }
    if (par.isEmpty && !b.startsWith(' ')) tumpuk.clear();
    par.add(b.trimLeft());
    i++;
  }
  tutup();
  return out;
}

final _awalRumus = RegExp(r'^\s*(\$\$|\\\[)(.*)$');

bool _bukaRumus(List<String> baris, int i) {
  final m = _awalRumus.firstMatch(baris[i]);
  return m != null && _rumusDari(baris, i, m).$1 != null;
}

/// Isi rumus yang dibuka di baris [i] dan baris sesudah penutupnya. Null kalau penutupnya tidak ada di dekatnya, atau
/// masih ada kalimat di belakangnya.
(String?, int) _rumusDari(List<String> baris, int i, RegExpMatch m) {
  final penutup = m[1] == r'$$' ? r'$$' : r'\]', isi = <String>[];
  for (var j = i; j < baris.length && j < i + 60; j++) {
    final b = j == i ? m[2]! : baris[j];
    if (j > i && (b.trim().isEmpty || _pagar.hasMatch(b))) break;
    final k = b.indexOf(penutup);
    if (k < 0) {
      isi.add(b.trim());
      continue;
    }
    if (!RegExp(r'^\s*[.,;]?\s*$').hasMatch(b.substring(k + 2))) break;
    isi.add(b.substring(0, k).trim());
    final teks = isi.join('\n').trim();
    return (teks.isEmpty ? null : teks, j + 1);
  }
  return (null, i);
}

/// Rumus di tengah kalimat: `$…$`, `$$…$$`, atau `\(…\)`. Harga dan nama variabel shell tidak memenuhi syaratnya.
final _rumusBaris = RegExp(r'\$\$([^$\n]+?)\$\$|\$(?![\s$])((?:[^$\\\n]|\\.)+?)(?<!\s)\$(?![\d$])|\\\(([^\n]+?)\\\)');

/// Alamat yang disebut di tempat lain: `[nama]: https://…`. Yang ada di dalam kode bukan rujukan.
Map<String, String> _kumpulkanRujukan(List<String> baris) {
  final out = <String, String>{};
  RegExp? penutup;
  for (final b in baris) {
    if (penutup != null) {
      if (penutup.hasMatch(b)) penutup = null;
    } else if (_pagar.firstMatch(b) case final m?) {
      penutup = _penutup(m[2]!);
    } else if (b.contains(']:')) {
      if (_rujukan.firstMatch(b) case final m?) out[m[1]!.toLowerCase()] = m[2]!;
    }
  }
  return out;
}

BlokGambar? _gambarDari(String b) {
  if (b.startsWith('![')) {
    final m = _gambar.firstMatch(b);
    return m == null ? null : BlokGambar(m[1]!, m[2]!);
  }
  if (!b.startsWith('<') || !_imgTag.hasMatch(b)) return null;
  String? ambil(String n) => RegExp('\\s$n\\s*=\\s*["\']([^"\']*)["\']', caseSensitive: false).firstMatch(b)?[1];
  final src = ambil('src');
  return src == null || src.isEmpty ? null : BlokGambar(ambil('alt') ?? '', src);
}

String _tanpaLekuk(String s, int n) {
  var i = 0;
  while (i < n && i < s.length && (s[i] == ' ' || s[i] == '\t')) {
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

List<String> _sel(String b) {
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
  return [for (final x in out) x.trim()];
}

final _alamat = RegExp(r'https?://[^\s<>"`]+[^\s<>"`.,;:!?)\]}]');

const _entitas = {
  'amp': '&', 'lt': '<', 'gt': '>', 'quot': '"', 'apos': "'", 'nbsp': '\u00a0', 'copy': '©', 'reg': '®', 'trade': '™', 'hellip': '…', 'mdash': '—', 'ndash': '–', 'bull': '•', 'middot': '·', //
  'larr': '←', 'rarr': '→', 'uarr': '↑', 'darr': '↓', 'times': '×', 'check': '✓', 'laquo': '«', 'raquo': '»', 'deg': '°', 'plusmn': '±', 'le': '≤', 'ge': '≥', 'ne': '≠',
};
final _kodeEntitas = RegExp(r'&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]{2,8}));');
final _tagBaris = RegExp(r'<br\s*/?>', caseSensitive: false);
final _tagGaya = RegExp(r'<(b|strong|i|em|s|del|strike|code|kbd|samp|tt|u|ins|mark|small|sub|sup)>', caseSensitive: false);
final _tagTautan = RegExp(r"""<a\s[^<>]*?href\s*=\s*["']([^"']*)["'][^<>]*>(.*?)</a>""", caseSensitive: false, dotAll: true);
final _tautan = RegExp(r'\[((?:[^\[\]\\]|\\.|\[[^\]]*\])*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)');
final _gambarBaris = RegExp(r'!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)');
final _tautanRujukan = RegExp(r'\[((?:[^\[\]\\]|\\.)+)\](?:\[([^\[\]]*)\])?');
final _web = RegExp('^https?://');

/// Gaya di dalam satu baris: kode, tebal, miring, coret, tautan, dan tag HTML sederhana.
/// [rujukan] berisi alamat yang disebut di tempat lain di tulisan yang sama.
List<Run> uraiBaris(String s, {bool tebal = false, bool miring = false, bool coret = false, Map<String, String> rujukan = const {}}) {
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
    if ((c == r'$' && !kata(i - 1)) || (c == r'\' && i + 1 < s.length && s[i + 1] == '(')) {
      final m = _rumusBaris.matchAsPrefix(s, i), isi = (m?[1] ?? m?[2] ?? m?[3])?.trim();
      if (isi != null && sepertiRumus(isi) && uraikanRumus(isi) != null) {
        tutup();
        out.add(Run(isi, rumus: true, tebal: tebal, miring: miring, coret: coret));
        i = m!.end;
        continue;
      }
    }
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
          out.addAll(uraiBaris(dalam, tebal: tebal || (c != '~' && ganda), miring: miring || (c != '~' && !ganda), coret: coret || c == '~', rujukan: rujukan));
          i = j + n;
          continue;
        }
      }
      kini.write(tanda);
      i += n;
      continue;
    }
    void tautkan(String isi, String alamat, int akhir) {
      tutup();
      for (final r in uraiBaris(isi, tebal: tebal, miring: miring, coret: coret, rujukan: rujukan)) {
        // Hanya alamat web yang bisa ditekan; rujukan berkas cukup terbaca.
        out.add(_web.hasMatch(alamat) ? Run(r.teks, tebal: r.tebal, miring: r.miring, kode: r.kode, coret: r.coret, tautan: alamat) : r);
      }
      i = akhir;
    }

    if (c == '!' && i + 1 < s.length && s[i + 1] == '[') {
      // Gambar di tengah kalimat cukup namanya; yang berdiri sendiri menjadi blok.
      final m = _gambarBaris.matchAsPrefix(s, i);
      if (m != null) {
        tautkan(m[1]!.isEmpty ? m[2]! : m[1]!, m[2]!, m.end);
        continue;
      }
    }
    if (c == '[') {
      final m = _tautan.matchAsPrefix(s, i);
      if (m != null) {
        tautkan(m[1]!, m[2]!, m.end);
        continue;
      }
      if (rujukan.isNotEmpty) {
        final r = _tautanRujukan.matchAsPrefix(s, i);
        final alamat = r == null ? null : rujukan[(r[2] == null || r[2]!.isEmpty ? r[1]! : r[2]!).toLowerCase()];
        if (alamat != null) {
          tautkan(r![1]!, alamat, r.end);
          continue;
        }
      }
      // Rujukan catatan kaki: `[^1]` menjadi `[1]`.
      if (i + 2 < s.length && s[i + 1] == '^') {
        kini.write('[');
        i += 2;
        continue;
      }
    }
    if (c == '&') {
      final m = _kodeEntitas.matchAsPrefix(s, i);
      final angka = m == null ? null : (m[1] != null ? int.parse(m[1]!) : (m[2] != null ? int.parse(m[2]!, radix: 16) : null));
      final jadi = m == null ? null : (angka != null ? (angka >= 32 && angka <= 0x10FFFF && (angka < 0xD800 || angka > 0xDFFF) ? String.fromCharCode(angka) : null) : _entitas[m[3]]);
      if (jadi != null) {
        kini.write(jadi);
        i = m!.end;
        continue;
      }
    }
    if (c == '<') {
      if (_tagBaris.matchAsPrefix(s, i) case final m?) {
        kini.write('\n');
        i = m.end;
        // Spasi dari baris yang patah tepat sesudahnya.
        if (i < s.length && s[i] == ' ') i++;
        continue;
      }
      if (_tagTautan.matchAsPrefix(s, i) case final m?) {
        tautkan(m[2]!, m[1]!, m.end);
        continue;
      }
      if (_tagGaya.matchAsPrefix(s, i) case final m?) {
        final nama = m[1]!.toLowerCase();
        final j = s.toLowerCase().indexOf('</$nama>', m.end);
        // Tanpa penutup, tagnya dibiarkan terbaca: mungkin memang tag itu yang dibicarakan.
        if (j >= 0) {
          tutup();
          final isi = s.substring(m.end, j);
          if (const {'code', 'kbd', 'samp', 'tt'}.contains(nama)) {
            out.add(Run(isi.replaceAllMapped(_kodeEntitas, (e) => _entitas[e[3]] ?? e[0]!), kode: true, tebal: tebal, miring: miring));
          } else {
            out.addAll(uraiBaris(isi, tebal: tebal || nama == 'b' || nama == 'strong', miring: miring || nama == 'i' || nama == 'em', coret: coret || nama == 's' || nama == 'del' || nama == 'strike', rujukan: rujukan));
          }
          i = j + nama.length + 3;
          continue;
        }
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
        if (_penutup(pagar).hasMatch(b)) {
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
