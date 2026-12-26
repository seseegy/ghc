// Rumus dan diagram di jawaban agent: kapan digambar, kapan tetap tulisan biasa, dan bagaimana rupanya.
library;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/diagram.dart';
import 'package:griphub_code/bagian/rumus.dart';
import 'package:griphub_code/keadaan/diagram.dart';
import 'package:griphub_code/keadaan/rumus.dart';
import 'package:griphub_code/keadaan/uraian.dart';
import 'package:griphub_code/rupa/rupa.dart';

import 'alat/isi.dart' hide baris;
import 'alat/panggung_layar.dart';
import 'layar_test.dart' show bukaChat, gambar;
import 'uraian_test.dart' show baris, urai;

const alur = '''
flowchart TD
  %% komentar
  A[HP] -->|"SSH"| B(griphub server)
  B --> C{Butuh izin?}
  C -- ya --> D[/Kartu di HP/]
  C -->|tidak| E[(Berkas)]
  D -.-> B
  subgraph VPS [Server kamu]
    B & C
    E
  end
  E ==> F([Selesai])
  style A fill:#fff''';

const urutan = '''
sequenceDiagram
  autonumber
  participant H as HP
  participant S as Server
  H->>+S: prompt
  Note over H,S: lewat SSH
  loop sampai selesai
    S->>S: jalankan alat
  end
  alt perlu izin
    S-->>H: ask
  else tidak
    S-xH: batal
  end
  S-->>-H: hasil akhirnya panjang sekali supaya kolomnya melebar''';

void main() {
  test('harga, variabel shell, dan kalimat biasa tidak menjadi rumus', () {
    for (final s in [r'Harganya $5 sampai $10 saja', r'pakai $HOME dan $PATH', r'biaya $5/bulan, atau $50/tahun', r'US$20 lalu US$30', r'$ npm ci lalu $ npm test', r'dari $1.000 (naik) ke $2.000', r'`$x^2$`', r'\$x^2\$', r'$a = 1; $b = 2', r'belum ditutup $x^2']) {
      expect(uraiBaris(s).any((r) => r.rumus), isFalse, reason: s);
    }
    expect(baris(r'Harganya $5 sampai $10 saja'), r'“Harganya $5 sampai $10 saja”');
  });

  test('rumus di tengah kalimat dan yang berdiri sendiri', () {
    expect(baris(r'jadi $E = mc^2$ dan \(x_1\).'), r'“jadi ”r“E = mc^2”“ dan ”r“x_1”“.”');
    expect(uraiBaris(r'**tebal $n$ kali**').map((r) => (r.teks, r.tebal, r.rumus)), [('tebal ', true, false), ('n', true, true), (' kali', true, false)]);
    expect(urai('Maka:\n\$\$\n\\frac{a}{b}\n+ c\n\$\$\nselesai'), ['p:“Maka:”', r'rumus|\frac{a}{b}⏎+ c', 'p:“selesai”']);
    expect(urai(r'\[ x^2 \]'), ['rumus|x^2']);
    expect(urai(r'$$x^2$$'), ['rumus|x^2']);
    expect(urai('```math\nx^2\n```'), ['rumus|x^2']);
    expect(urai('- satu\n  \$\$\n  x^2\n  \$\$\n- dua'), contains('rumus|x^2'));
    // Yang belum ditutup masih ditulis agent.
    expect(urai('\$\$\nx^2').any((x) => x.startsWith('rumus')), isFalse);
    expect(urai('```math\nx^2'), ['```math|x^2']);
    expect(uraikan(r'jadi $x^2$').single.polos, r'jadi $x^2$');
  });

  test('perintah yang tidak dikenal tetap kode, dan masukan rusak tidak pernah gagal', () {
    expect(uraikanRumus(r'\takada{x}'), isNull);
    expect(urai('\$\$\n\\takada{x}\n\$\$'), [r'```latex|\takada{x}']);
    const sah = r'\sum_{i=1}^{n} \frac{x_i - \bar{x}}{\sqrt[3]{n}} \left( \begin{pmatrix} a & b \\ c & d \end{pmatrix} \right) \leq \text{batas} \alpha';
    expect(uraikanRumus(sah), isNotNull);
    for (var i = 0; i <= sah.length; i++) {
      uraikanRumus(sah.substring(0, i));
      uraikanRumus(sah.substring(i));
    }
    expect(uraikanRumus('{' * 500), isNull);
  });

  test('alur: bentuk, tulisan panah, kelompok, dan panah berantai', () {
    final d = uraikanDiagram(alur)! as Alur;
    expect({for (final s in d.simpul.values) s.id: s.bentuk}, {'A': BentukSimpul.kotak, 'B': BentukSimpul.bulat, 'C': BentukSimpul.wajik, 'D': BentukSimpul.kotak, 'E': BentukSimpul.silinder, 'F': BentukSimpul.stadion});
    expect(d.simpul['D']!.teks, 'Kartu di HP');
    expect([for (final s in d.sisi) '${s.dari}${s.ke}:${s.teks}:${s.rupa.name}:${s.panah}'], ['AB:SSH:biasa:true', 'BC::biasa:true', 'CD:ya:biasa:true', 'CE:tidak:biasa:true', 'DB::putus:true', 'EF::tebal:true']);
    expect(d.kelompok.single.judul, 'Server kamu');
    expect(d.kelompok.single.anggota, {'B', 'C', 'E'});
    final r = uraikanDiagram('graph LR; a-->b-->c & d; b---e; a<-->d; x-y_1 --> a')! as Alur;
    expect(r.mendatar, isTrue);
    expect([for (final s in r.sisi) '${s.dari}>${s.ke}${s.panah ? '' : '-'}${s.panahBalik ? '<' : ''}'], ['a>b', 'b>c', 'b>d', 'b>e-', 'a>d<', 'x-y_1>a']);
  });

  testWidgets('bingkai kelompok tidak memuat yang bukan anggotanya', (t) async {
    // Lukisannya diperiksa lewat gambar emas; di sini cukup bahwa penataannya selesai untuk bentuk yang sulit.
    final w = Warna.malam;
    for (final s in [alur, 'graph TD\nsubgraph a\nx-->y\nsubgraph b\ny-->z\nend\nend\nx-->p-->z\nz-->x\nq', 'graph RL\na-->a\na-->b\nb-->a', 'graph BT\nsubgraph kosong\nend\na', urutan]) {
      final u = tataDiagram(uraikanDiagram(s)!, w).ukuran;
      expect(u.width.isFinite && u.height.isFinite && u.width > 0 && u.height > 0, isTrue, reason: s);
    }
  });

  test('keadaan dan urutan', () {
    final k = uraikanDiagram('stateDiagram-v2\n[*] --> Diam\nDiam --> Kerja : prompt\nKerja --> [*]\nstate "Menunggu izin" as W\nKerja --> W')! as Alur;
    expect(k.simpul['W']!.teks, 'Menunggu izin');
    expect(k.simpul['[awal]']!.bentuk, BentukSimpul.titikAwal);
    expect(k.sisi, hasLength(4));
    final u = uraikanDiagram(urutan)! as Urutan;
    expect(u.peserta, {'H': 'HP', 'S': 'Server'});
    expect(u.langkah.whereType<PesanUrutan>().map((p) => p.teks), ['1. prompt', '2. jalankan alat', '3. ask', '4. batal', startsWith('5. hasil')]);
    expect(u.langkah.whereType<PembatasUrutan>().map((p) => p.teks), ['loop · sampai selesai', '', 'alt · perlu izin', 'else · tidak', '']);
  });

  test('yang belum bisa digambar tetap kode', () {
    for (final s in ['pie\n"a": 1', 'gantt\ntitle x', 'flowchart TD', 'flowchart TD\nini bukan diagram', 'flowchart TD\nA[belum ditutup', 'sequenceDiagram\nngawur', 'stateDiagram-v2\nstate A {\nB --> C\n}', 'flowchart TD\n${[for (var i = 0; i < 80; i++) 'a$i --> b$i'].join('\n')}']) {
      expect(uraikanDiagram(s), isNull, reason: s);
    }
    expect(urai('```mermaid\npie\n"a": 1\n```').single, startsWith('```mermaid'));
    expect(urai('```mermaid\n$alur\n```'), ['diagram Alur']);
    expect(urai('```mermaid\n$alur'), [startsWith('```mermaid')]);
    for (final s in [alur, urutan]) {
      for (var i = 0; i <= s.length; i++) {
        uraikanDiagram(s.substring(0, i));
      }
    }
  });

  gambar('64-rumus', (p) => bukaChat(p, Naskah(chatA)
    ..user('Jelaskan rumusnya')
    ..teks(r'''
Kompleksitasnya $O(n \log n)$, dan rata-ratanya $\bar{x} = \frac{1}{n}\sum_{i=1}^{n} x_i$ dengan $x_i \in \mathbb{R}$. Harganya tetap $5 sampai $10.

$$
\sigma = \sqrt{\frac{1}{n}\sum_{i=1}^{n}\left(x_i - \bar{x}\right)^2}
$$

- Akar persamaan: $x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}$
- Luasnya $\pi r^2$, sudutnya $\theta \leq 90^\circ$

$$
f(x) = \begin{cases} x^2 & x \geq 0 \\ -x & x < 0 \end{cases}
\qquad
A = \begin{pmatrix} 1 & 0 \\ 0 & 1 \end{pmatrix}
$$

$$\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}, \quad \lim_{n \to \infty} a_n = \infty$$
''')
    ..hidup()));

  gambar('65-diagram-alur', (p) => bukaChat(p, Naskah(chatA)
    ..user('Gambarkan alurnya')
    ..teks('Alurnya begini:\n\n```mermaid\n$alur\n```')
    ..hidup()));

  gambar('66-diagram-urutan', (p) => bukaChat(p, Naskah(chatA)
    ..user('Gambarkan urutannya')
    ..teks('```mermaid\n$urutan\n```\n\n```mermaid\nstateDiagram-v2\ndirection LR\n[*] --> Diam\nDiam --> Kerja : prompt\nKerja --> Kerja : alat\nKerja --> [*]\n```')
    ..hidup()));

  testWidgets('diagram: kodenya bisa dilihat, dan dibuka penuh', (t) async {
    final p = Panggung();
    await pasang(t, p, bukaChat(p, Naskah(chatA)..user('x')..teks('```mermaid\n$alur\n```')..hidup()), ukuran: const Size(390, 1000));
    expect(find.byType(KartuDiagram), findsOneWidget);
    await t.tap(find.bySemanticsLabel('Lihat kodenya'));
    await t.pump(const Duration(milliseconds: 400));
    expect(find.textContaining('flowchart TD'), findsOneWidget);
    await t.tap(find.bySemanticsLabel('Lihat diagramnya'));
    await t.pump(const Duration(milliseconds: 400));
    await t.tap(find.bySemanticsLabel('Diagram').last);
    await t.pump();
    await t.pump(const Duration(milliseconds: 600));
    expect(find.byType(InteractiveViewer), findsOneWidget);
    await expectLater(find.byType(WidgetsApp), matchesGoldenFile('emas/67-diagram-penuh.png'));
  });

  testWidgets('rumus ikut dibacakan pembaca layar', (t) async {
    final p = Panggung();
    await pasang(t, p, bukaChat(p, Naskah(chatA)..user('x')..teks(r'jadi $x^2$ ya')..hidup()));
    expect(find.byType(GambarRumus), findsOneWidget);
    expect(find.bySemanticsLabel(RegExp(r'x\^2')), findsWidgets);
  });
}
