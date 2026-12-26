/// Warna kode menurut bahasanya. Komentar dan teks yang panjangnya beberapa baris diingat dari baris ke baris.
library;

import 'package:flutter/painting.dart';

import '../keadaan/uraian.dart';
import '../rupa/rupa.dart';

Set<String> _k(String s) => s.split(' ').toSet();

final _js = _k('abstract as async await break case catch class const continue debugger declare default delete do else enum export extends false finally for from function get if implements import in instanceof interface keyof let namespace new null of override private protected public readonly return satisfies set static super switch this throw true try type typeof undefined var void while with yield');
final _py = _k('and as assert async await break case class continue def del elif else except False finally for from global if import in is lambda match None nonlocal not or pass raise return self True try while with yield');
final _go = _k('break case chan const continue default defer else fallthrough false for func go goto if import interface iota map nil package range return select struct switch true type var');
final _rs = _k('as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while');
final _jvm = _k('abstract actual as assert async await base boolean break byte case catch char class companion const continue covariant data def default delete do double dynamic else enum export extends extension external factory false final finally float for fun func get guard if implements import in init inline inner int interface internal is late lateinit let long mixin namespace native new nil null object open operator out override package part private protected public readonly record required rethrow return sealed self set short static string struct super suspend switch synchronized this throw throws trait transient true try typealias typedef typename using val var virtual void volatile when where while with yield');
final _c = _k('auto bool break case char class const constexpr continue default delete do double else enum explicit extern false float for friend goto if inline int long namespace new noexcept nullptr NULL operator private protected public register return short signed sizeof static struct switch template this throw true try typedef typename union unsigned using virtual void volatile while');
final _sh = _k('case do done echo elif else esac exit export fi for function if in local return select set shift source then trap unset until while');
final _rb = _k('alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or raise redo require rescue retry return self super then true undef unless until when while yield');
final _php = _k('abstract and array as break case catch class clone const continue default do echo else elseif endforeach endif enum extends false final finally fn for foreach function global if implements include instanceof interface match namespace new null or private protected public readonly require require_once return self static switch this throw trait true try use var while yield');
final _lua = _k('and break do else elseif end false for function goto if in local nil not or repeat return then true until while');
final _sql = _k('add all alter and as asc begin between by case cascade check column commit constraint create cross default delete desc distinct drop else end exists false foreign from full group having if in index inner insert into is join key left like limit not null offset on or order outer primary references returning right rollback select set table then true union unique update using values view when where with');
final _css = _k('important media supports keyframes import font-face from to and not only');
final _datar = _k('true false null yes no on off');

class _Bahasa {
  const _Bahasa(this.kata, {this.garis = const [], this.blok = const [], this.panjang = const [], this.kunci = false, this.besar = false, this.html = false, this.umur = false, this.petik = '"\'`'});
  final Set<String> kata;

  /// Awal komentar sampai akhir baris.
  final List<String> garis;

  /// Komentar yang bisa beberapa baris.
  final List<(String, String)> blok;

  /// Tanda petik yang isinya bisa beberapa baris.
  final List<String> panjang;
  final String petik;

  /// Nama di depan `:` atau `=` adalah kunci. Kata kuncinya tidak membedakan huruf besar. Penanda HTML. Petik tunggal bisa berarti umur (Rust).
  final bool kunci, besar, html, umur;
}

const _bintang = [('/*', '*/')];
final _semua = <String, _Bahasa>{
  for (final x in ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'javascript', 'typescript']) x: _Bahasa(_js, garis: const ['//'], blok: _bintang, panjang: const ['`']),
  for (final x in ['vue', 'svelte', 'astro']) x: _Bahasa(_js, garis: const ['//'], blok: const [('/*', '*/'), ('<!--', '-->')], panjang: const ['`']),
  for (final x in ['py', 'python', 'python3', 'pyi']) x: _Bahasa(_py, garis: const ['#'], panjang: const ['"""', "'''"]),
  for (final x in ['go', 'golang']) x: _Bahasa(_go, garis: const ['//'], blok: _bintang, panjang: const ['`']),
  for (final x in ['rs', 'rust']) x: _Bahasa(_rs, garis: const ['//'], blok: _bintang, umur: true, petik: '"\''),
  for (final x in ['dart']) x: _Bahasa(_jvm, garis: const ['//'], blok: _bintang, panjang: const ["'''", '"""']),
  for (final x in ['java', 'kt', 'kts', 'kotlin', 'swift', 'scala', 'cs', 'csharp', 'groovy', 'gradle', 'proto', 'zig']) x: _Bahasa(_jvm, garis: const ['//'], blok: _bintang, panjang: const ['"""']),
  for (final x in ['c', 'h', 'cc', 'cpp', 'hpp', 'c++', 'cxx', 'm', 'mm', 'ino']) x: _Bahasa(_c, garis: const ['//'], blok: _bintang),
  for (final x in ['sh', 'bash', 'shell', 'zsh', 'fish', 'console', 'shell-session']) x: _Bahasa(_sh, garis: const ['#']),
  for (final x in ['rb', 'ruby']) x: _Bahasa(_rb, garis: const ['#'], blok: const [('=begin', '=end')]),
  'php': _Bahasa(_php, garis: const ['//', '#'], blok: _bintang),
  'lua': _Bahasa(_lua, garis: const ['--'], blok: const [('--[[', ']]')]),
  for (final x in ['sql', 'mysql', 'pgsql', 'postgres', 'postgresql', 'sqlite']) x: _Bahasa(_sql, garis: const ['--'], blok: _bintang, besar: true),
  'css': _Bahasa(_css, blok: _bintang, kunci: true),
  for (final x in ['scss', 'less']) x: _Bahasa(_css, garis: const ['//'], blok: _bintang, kunci: true),
  for (final x in ['json', 'jsonc', 'json5']) x: _Bahasa(_datar, garis: const ['//'], blok: _bintang, kunci: true),
  for (final x in ['yaml', 'yml', 'env', 'dotenv', 'properties', 'ini', 'conf', 'cfg']) x: _Bahasa(_datar, garis: const ['#', ';'], kunci: true),
  'toml': _Bahasa(_datar, garis: const ['#'], panjang: const ['"""', "'''"], kunci: true),
  for (final x in ['dockerfile', 'docker']) x: _Bahasa(_k('add arg cmd copy entrypoint env expose from as healthcheck label run shell user volume workdir'), garis: const ['#'], besar: true),
  for (final x in ['makefile', 'make', 'mk']) x: _Bahasa(_sh, garis: const ['#'], kunci: true),
  for (final x in ['html', 'htm', 'xml', 'svg', 'xhtml', 'plist']) x: const _Bahasa({}, blok: [('<!--', '-->')], html: true),
};

/// Bahasa yang belum dikenal: hanya yang hampir selalu berarti sama.
final _lain = _Bahasa({..._js, ..._py, ..._go}, garis: const ['//', '#'], blok: _bintang);
const _polos = {'', 'text', 'txt', 'plain', 'plaintext', 'md', 'markdown', 'mdx', 'output', 'log', 'diff', 'patch', 'csv'};

/// Keadaan di awal sebuah baris: 0 biasa, 1.. di dalam komentar blok, 10.. di dalam teks panjang, 99 di dalam penanda HTML.
const _dalamTanda = 99;
const barisTerpanjang = 400;

/// Keadaan di awal setiap baris, supaya potongan mana pun bisa digambar sendiri.
List<int> awalBaris(List<String> baris, String bahasa) {
  final b = _polos.contains(bahasa) ? null : (_semua[bahasa] ?? _lain);
  if (b == null || b.blok.isEmpty && b.panjang.isEmpty && !b.html) return const [];
  final out = <int>[];
  var s = 0;
  for (final x in baris) {
    out.add(s);
    s = _pindai(x, b, s, null);
  }
  return out;
}

final _blok = Expando<List<int>>();

/// [awalBaris] untuk satu blok, dihitung sekali saja.
List<int> awalBlok(BlokKode b) => _blok[b] ??= awalBaris(b.teks.split('\n'), b.bahasa);

/// Satu baris kode berwarna. Baris yang sangat panjang tidak diwarnai supaya tetap ringan.
TextSpan warnaiKode(String baris, String bahasa, Warna w, {Color? dasar, int awal = 0}) {
  final polos = TextStyle(color: dasar ?? w.teks);
  if (bahasa == 'diff' || bahasa == 'patch') {
    return TextSpan(text: baris, style: TextStyle(color: baris.startsWith('+') ? w.berhasil : (baris.startsWith('-') ? w.gagal : (baris.startsWith('@') ? w.tautan : w.redup))));
  }
  if (_polos.contains(bahasa) || baris.length > barisTerpanjang) return TextSpan(text: baris, style: polos);
  final out = <TextSpan>[];
  var i = 0;
  _pindai(baris, _semua[bahasa] ?? _lain, awal, (a, z, jenis) {
    if (a > i) out.add(TextSpan(text: baris.substring(i, a), style: polos));
    out.add(TextSpan(
        text: baris.substring(a, z),
        style: TextStyle(
            color: switch (jenis) {
          _Jenis.komentar => w.redup,
          _Jenis.teks => w.berhasil,
          // Di tema terang warna inti terlalu muda untuk dibaca, jadi angka memakai warna tautan.
          _Jenis.angka => w.gelap ? w.inti : w.tautan,
          _Jenis.kata => w.kunci,
          _Jenis.kunci => w.tautan,
        })));
    i = z;
  });
  if (i < baris.length) out.add(TextSpan(text: baris.substring(i), style: polos));
  return TextSpan(children: out, style: polos);
}

enum _Jenis { komentar, teks, angka, kata, kunci }

bool _huruf(int c) => c >= 97 && c <= 122 || c >= 65 && c <= 90 || c == 95 || c == 36 || c > 127;
bool _angka(int c) => c >= 48 && c <= 57;
final _kunciDepan = RegExp(r'^[ \t]*(?:-[ \t]+)*(?:export[ \t]+)?([\w.$@/-]+)(?=[ \t]*[:=](?:[ \t]|$)|=)');
final _kunciJson = RegExp(r'^[ \t]*:');

/// Membaca satu baris mulai dari keadaan [s], dan mengembalikan keadaan di akhirnya.
int _pindai(String x, _Bahasa b, int s, void Function(int a, int z, _Jenis j)? lapor) {
  final n = x.length;
  var i = 0;

  /// Dari [dari], isinya dicari penutupnya mulai [isi]. Mengembalikan keadaan baru.
  int sampai(int dari, int isi, String tutup, int keadaan, _Jenis j, {bool lolos = false}) {
    var p = x.indexOf(tutup, isi);
    while (lolos && p > 0 && _terlolos(x, p, isi)) {
      p = x.indexOf(tutup, p + 1);
    }
    final z = p < 0 ? n : p + tutup.length;
    if (z > dari) lapor?.call(dari, z, j);
    i = z;
    return p < 0 ? keadaan : 0;
  }

  if (s == _dalamTanda) {
    // Penanda HTML yang atributnya beberapa baris.
  } else if (s >= 10) {
    s = sampai(0, 0, b.panjang[s - 10], s, _Jenis.teks, lolos: true);
  } else if (s > 0) {
    s = sampai(0, 0, b.blok[s - 1].$2, s, _Jenis.komentar);
  }
  if (b.kunci && i == 0) {
    if (_kunciDepan.firstMatch(x) case final m?) {
      final a = m.end - m[1]!.length;
      lapor?.call(a, m.end, _Jenis.kunci);
      i = m.end;
    }
  }
  utama:
  while (i < n) {
    final c = x.codeUnitAt(i);
    if (c == 32 || c == 9) {
      i++;
      continue;
    }
    for (final (k, (buka, tutup)) in b.blok.indexed) {
      if (x.startsWith(buka, i)) {
        s = sampai(i, i + buka.length, tutup, k + 1, _Jenis.komentar);
        if (s != 0) return s;
        continue utama;
      }
    }
    if (b.html) {
      if (s != _dalamTanda) {
        final p = x.indexOf('<', i);
        if (p < 0) return 0;
        if (p > i) {
          i = p;
          continue;
        }
        var z = i + 1;
        while (z < n && (x[z] == '/' || x[z] == '!' || x[z] == '?')) {
          z++;
        }
        final a = z;
        while (z < n && (_huruf(x.codeUnitAt(z)) || _angka(x.codeUnitAt(z)) || x[z] == '-' || x[z] == ':')) {
          z++;
        }
        if (z == a) {
          i = z;
          continue;
        }
        lapor?.call(a, z, _Jenis.kata);
        i = z;
        s = _dalamTanda;
        continue;
      }
      if (c == 62) {
        s = 0;
        i++;
        continue;
      }
    }
    for (final g in b.garis) {
      if (x.startsWith(g, i) && (i == 0 || g == '--' || ' \t;{}(),'.contains(x[i - 1]))) {
        lapor?.call(i, n, _Jenis.komentar);
        return 0;
      }
    }
    for (final (k, p) in b.panjang.indexed) {
      if (x.startsWith(p, i)) {
        s = sampai(i, i + p.length, p, 10 + k, _Jenis.teks, lolos: true);
        if (s != 0) return s;
        continue utama;
      }
    }
    if (b.petik.contains(x[i])) {
      // Umur di Rust, misalnya &'a str, bukan awal sebuah teks.
      if (b.umur && c == 39 && !(i + 2 < n && (x[i + 1] == r'\' || x[i + 2] == "'"))) {
        i++;
        continue;
      }
      var p = x.indexOf(x[i], i + 1);
      while (p > 0 && _terlolos(x, p, i + 1)) {
        p = x.indexOf(x[i], p + 1);
      }
      // Petik tanpa pasangan di baris ini biasanya apostrof.
      if (p < 0) {
        i++;
        continue;
      }
      lapor?.call(i, p + 1, b.kunci && _kunciJson.hasMatch(x.substring(p + 1)) ? _Jenis.kunci : _Jenis.teks);
      i = p + 1;
      continue;
    }
    if (_angka(c)) {
      var z = i + 1;
      while (z < n && (_huruf(x.codeUnitAt(z)) || _angka(x.codeUnitAt(z)) || x[z] == '.' && z + 1 < n && _angka(x.codeUnitAt(z + 1)))) {
        z++;
      }
      lapor?.call(i, z, _Jenis.angka);
      i = z;
      continue;
    }
    if (_huruf(c)) {
      var z = i + 1;
      while (z < n && (_huruf(x.codeUnitAt(z)) || _angka(x.codeUnitAt(z)))) {
        z++;
      }
      final k = x.substring(i, z);
      // Nama setelah titik adalah milik sebuah benda, bukan kata kunci.
      if (!(i > 0 && x[i - 1] == '.' && !(i > 1 && x[i - 2] == '.')) && b.kata.contains(b.besar ? k.toLowerCase() : k)) lapor?.call(i, z, _Jenis.kata);
      i = z;
      continue;
    }
    i++;
  }
  return s;
}

/// Tanda di [p] didahului garis miring terbalik yang ganjil jumlahnya.
bool _terlolos(String x, int p, int awal) {
  var g = 0;
  while (p - 1 - g >= awal && x.codeUnitAt(p - 1 - g) == 92) {
    g++;
  }
  return g.isOdd;
}
