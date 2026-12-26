// Markdown yang biasa ditulis agent, menjadi blok yang benar.
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/keadaan/uraian.dart';

String satu(Blok b) => switch (b) {
      Paragraf(:final isi) => 'p:${isi.join()}',
      Judul(:final tingkat, :final isi) => 'h$tingkat:${isi.join()}',
      Butiran(:final lekuk, :final tanda, :final isi) => '$lekuk$tanda${isi.join()}',
      Kutipan(:final anak, :final jenis) => '>${jenis ?? ''}[${anak.map(satu).join(' ')}]',
      BlokKode(:final bahasa, :final teks) => '```$bahasa|${teks.replaceAll('\n', '⏎')}',
      Tabel(:final baris, :final rata) => 'tabel ${rata.map((x) => x.name).join(',')} ${baris.length}',
      BlokGambar(:final nama, :final alamat) => 'gambar $nama|$alamat',
      BlokRumus(:final teks) => 'rumus|${teks.replaceAll('\n', '⏎')}',
      BlokDiagram(:final diagram) => 'diagram ${diagram.runtimeType}',
      Pemisah() => '---',
    };
List<String> urai(String s) => uraikan(s).map(satu).toList();
String baris(String s) => uraiBaris(s).join();

void main() {
  test('blok kode di dalam daftar, sedalam apa pun lekuknya', () {
    for (final n in [0, 2, 3, 4, 6, 8]) {
      final l = ' ' * n;
      expect(urai('1. Pasang\n$l```sh\n${l}npm ci\n$l  menjorok\n$l```\n2. Jalankan'), ['01.“Pasang”', '```sh|npm ci⏎  menjorok', '02.“Jalankan”'], reason: 'lekuk $n');
    }
    expect(urai('- ```sh\n  ls\n  ```\n- b'), ['0•', '```sh|ls', '0•“b”']);
    expect(urai('- a\n\n\t```\n\tx\n\t```'), ['0•“a”', '```|x']);
  });

  test('kedalaman daftar mengikuti induknya, bukan hitungan spasi', () {
    expect(urai('1. satu\n    - dua\n        - tiga\n    - dua lagi\n2. akhir'), ['01.“satu”', '1•“dua”', '2•“tiga”', '1•“dua lagi”', '02.“akhir”']);
    expect(urai('- a\n  - b\n    - c\n- d'), ['0•“a”', '1•“b”', '2•“c”', '0•“d”']);
    expect(urai('- [ ] belum\n- [x] sudah'), ['0☐“belum”', '0☑“sudah”']);
  });

  test('kutipan memuat daftar, kode, dan kutipan lain', () {
    expect(urai('> Pesan\n> - a\n> - b\n>\n> ```js\n> x()\n> ```\n> > dalam'), ['>[p:“Pesan” 0•“a” 0•“b” ```js|x() >[p:“dalam”]]']);
    expect(urai('> [!WARNING]\n> Hati-hati'), ['>warning[p:“Hati-hati”]']);
    expect(uraikan('${'> ' * 60}x').single, isA<Kutipan>());
  });

  test('gambar berdiri sendiri dan di tengah kalimat', () {
    expect(urai('Lihat:\n![Layar](https://a.id/x.png "judul")\nselesai'), ['p:“Lihat:”', 'gambar Layar|https://a.id/x.png', 'p:“selesai”']);
    expect(urai('<img width="20" src="a.png" alt="Logo">'), ['gambar Logo|a.png']);
    expect(baris('ada ![ikon](https://a.id/i.png) di sini'), '“ada ”“ikon”(https://a.id/i.png)“ di sini”');
    expect(baris('ada ![ikon](i.png) di sini'), '“ada ”“ikon”“ di sini”');
  });

  test('tabel: perataan kolom, dan garis tegak di dalam kode', () {
    expect(urai('| a | b | c |\n|:--|:-:|--:|\n| 1 | `x|y` | 3 |'), ['tabel kiri,tengah,kanan 2']);
    expect((uraikan('|a|b|\n|-|-|\n|`x|y`|2|').single as Tabel).baris[1][0], [const Run('x|y', kode: true)]);
  });

  test('judul bergaris bawah, tetapi garis pemisah tetap garis', () {
    expect(urai('Besar\n===\n\nKecil\n---'), ['h1:“Besar”', 'h2:“Kecil”']);
    expect(urai('Selesai.\n---\nLanjut'), ['p:“Selesai.”', '---', 'p:“Lanjut”']);
    expect(urai('a\nb\n---'), ['p:“a b”', '---']);
  });

  test('HTML sederhana tampil isinya; yang tidak dikenal tetap terbaca', () {
    expect(baris('a &amp; b &lt;T&gt; &#39;x&#39; &#x2714; &tidakada; &'), "“a & b <T> 'x' ✔ &tidakada; &”");
    expect(baris('a<br>b<br/> c'), '“a\nb\nc”');
    expect(baris('<b>tebal</b> <kbd>Ctrl</kbd> H<sub>2</sub>O'), 'b“tebal”“ ”k“Ctrl”“ H”“2”“O”');
    expect(baris('<a href="https://a.id">situs</a>'), '“situs”(https://a.id)');
    expect(baris('pakai <p> dan Map<String, int> lalu <b>'), '“pakai <p> dan Map<String, int> lalu <b>”');
    expect(baris('`&amp; <br>`'), 'k“&amp; <br>”');
    expect(urai('<details>\n<summary>Rincian</summary>\n\nisi\n\n</details>\n<!-- catatan -->'), ['p:b“Rincian”', 'p:“isi”']);
    expect(urai('<details><summary>Rincian</summary>\nisi\n</details>'), ['p:b“Rincian”', 'p:“isi”']);
    expect(urai('```html\n<!-- tetap -->\n<div>\n```'), ['```html|<!-- tetap -->⏎<div>']);
  });

  test('tautan rujukan dan catatan kaki', () {
    expect(urai('Lihat [dokumen][d] dan [d].\n\n[d]: https://a.id/x "Judul"'), ['p:“Lihat ”“dokumen”(https://a.id/x)“ dan ”“d”(https://a.id/x)“.”']);
    expect(urai('Fakta[^1].\n\n[^1]: Sumbernya'), ['p:“Fakta[1].”', '01.“Sumbernya”']);
    expect(baris('arr[0] dan [x]'), '“arr[0] dan [x]”');
    expect(urai('```\n[d]: https://a.id\n```\n[d]'), ['```|[d]: https://a.id', 'p:“[d]”']);
  });

  test('yang mengalir berakhir sama dengan yang sekali jadi, dan tidak pernah gagal', () {
    const md = '1. Pasang\n\n    ```sh\n    npm ci\n\n    npm test\n    ```\n\n2. Lalu\n   - a\n   - b\n\n> [!NOTE]\n> - x\n> ```\n> y\n> ```\n\n![g](https://a.id/g.png)\n\nJudul\n---\n\n<b>x</b> &amp; y<br>z\n\n| a |\n| -: |\n| 1 |\n\nAkhir.';
    final m = UraianMengalir();
    for (var i = 1; i <= md.length; i++) {
      m.isi(md.substring(0, i));
    }
    expect([...m.tetap, ...m.ekor].map(satu).toList(), urai(md));
  });
}
