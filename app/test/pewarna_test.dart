// Warna kode: komentar dan teks beberapa baris, nama kunci, dan tanda yang mirip komentar.
library;

import 'package:flutter/painting.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/pewarna.dart';
import 'package:griphub_code/keadaan/uraian.dart';
import 'package:griphub_code/rupa/rupa.dart';

const w = Warna.malam;

/// Potongan berwarna setiap baris: k kata, t teks, c komentar, a angka, n nama kunci.
List<String> warna(String bahasa, String kode) {
  final baris = kode.split('\n'), awal = awalBaris(baris, bahasa);
  final nama = {w.kunci: 'k', w.berhasil: 't', w.redup: 'c', w.inti: 'a', w.tautan: 'n'};
  return [
    for (final (i, x) in baris.indexed)
      [for (final s in warnaiKode(x, bahasa, w, awal: awal.elementAtOrNull(i) ?? 0).children ?? const <InlineSpan>[]) if (nama[(s as TextSpan).style!.color] case final j?) '$j:${s.text}'].join(' | '),
  ];
}

void main() {
  test('komentar blok berakhir di baris yang benar', () {
    expect(warna('ts', '/* satu\n  const dua\n tiga */ const x = 1\nlet y'), ['c:/* satu', 'c:  const dua', 'c: tiga */ | k:const | a:1', 'k:let']);
  });
  test('teks beberapa baris', () {
    expect(warna('js', 'const q = `SELECT\n  from \\` x\n`; return'), ['k:const | t:`SELECT', r't:  from \` x', 't:` | k:return']);
    expect(warna('py', '"""Isi\nif bukan\n"""\nif x: pass'), ['t:"""Isi', 't:if bukan', 't:"""', 'k:if | k:pass']);
    expect(warna('py', "x = '''a''' + 'b'"), ["t:'''a''' | t:'b'"]);
  });
  test('kata kunci milik bahasanya sendiri', () {
    expect(warna('ts', 'end not elif'), ['']);
    expect(warna('rb', 'end not elif'), ['k:end | k:not']);
    expect(warna('sql', 'select id From t -- semua'), ['k:select | k:From | c:-- semua']);
    expect(warna('js', 'a.default = b.type'), ['']);
  });
  test('yang mirip komentar atau petik', () {
    expect(warna('js', 'fetch(https://a.id) // b'), ['c:// b']);
    expect(warna('js', 'x = "https://a.id"; // b'), ['t:"https://a.id" | c:// b']);
    expect(warna('sh', r'echo $# "a # b" # c'), [r'k:echo | t:"a # b" | c:# c']);
    expect(warna('rs', "fn a<'a>(x: &'a str) -> char { 'x' }"), ["k:fn | t:'x'"]);
    expect(warna('sh', "echo don't if"), ['k:echo | k:if']);
    expect(warna('js', r'"a \" b" 1'), [r't:"a \" b" | a:1']);
    expect(warna('js', r'"a \\" 1'), [r't:"a \\" | a:1']);
  });
  test('nama kunci di JSON, YAML, dan env', () {
    expect(warna('json', '{"port": 80, "on": true, "x": ["a"]}'), ['n:"port" | a:80 | n:"on" | k:true | n:"x" | t:"a"']);
    expect(warna('yaml', '- name: "ci" # x\n  uses: a/b@v5\n  url: https://a.id'), ['n:name | t:"ci" | c:# x', 'n:uses', 'n:url']);
    expect(warna('env', 'API_KEY=abc'), ['n:API_KEY']);
    expect(warna('css', '/* a\n b */\n  color: #fff;'), ['c:/* a', 'c: b */', startsWith('n:color')]);
  });
  test('HTML: nama penanda dan atribut, juga yang beberapa baris', () {
    expect(warna('html', '<div class="a"\n  id="b">don\'t if</div>\n<!-- c\n d --><p>'), ['k:div | t:"a"', 't:"b" | k:div', 'c:<!-- c', 'c: d --> | k:p']);
  });
  test('teks polos, bahasa asing, dan baris yang sangat panjang', () {
    expect(warna('text', 'if "a"'), ['']);
    expect(warna('entahapa', 'return "a"'), ['k:return | t:"a"']);
    expect(warna('js', 'x' * 500), ['']);
  });
  test('isinya selalu utuh, apa pun tulisannya', () {
    const aneh = ['"', "'", '`', '/*', '*/', '"""', r'\', '<', '>', '<!--', '-->', '#', '//', '--', '=', ':', ' ', 'if', '9.', '.5', 'é', '\u{1F600}', '&', r'$', '-'];
    var a = 7;
    int acak(int n) => (a = (a * 1103515245 + 12345) & 0x7fffffff) % n;
    for (final bahasa in ['js', 'py', 'rs', 'html', 'yaml', 'sql', 'lua', 'php', 'sh', 'json', 'css', 'rb', 'lain']) {
      for (var i = 0; i < 300; i++) {
        final baris = [for (var b = 0; b < 4; b++) [for (var k = 0; k < acak(9); k++) aneh[acak(aneh.length)]].join()];
        final awal = awalBaris(baris, bahasa);
        for (final (n, x) in baris.indexed) {
          expect(warnaiKode(x, bahasa, w, awal: awal.elementAtOrNull(n) ?? 0).toPlainText(), x, reason: bahasa);
        }
      }
    }
  });
  test('cepat untuk blok yang besar', () {
    final baris = List.filled(5000, 'export const nilai = await ambil("/api/v1", { ulang: 3 }); // sekali');
    final j = Stopwatch()..start();
    awalBaris(baris, 'ts');
    expect(j.elapsedMilliseconds, lessThan(600));
    final b = uraikan('```ts\n/* a\nb */\n```').whereType<BlokKode>().single;
    expect(awalBlok(b), [0, 1]);
  });
}
