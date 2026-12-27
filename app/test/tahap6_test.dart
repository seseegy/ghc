import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/bagian/kolom.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/layar/bantuan.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:flutter/widgets.dart';

import 'alat/panggung_layar.dart';

void main() {
  test('#24a: skema pesan turn menyimpan writeMs dan outputTokens opsional', () {
    final msg = dariServer({
      't': 'entry',
      'chat': 'c1',
      'e': 'e1',
      'up': null,
      'at': 1000,
      'v': [
        {
          'k': 'turn',
          'ms': 1200,
          'at': 1000,
          'models': ['m1'],
          'auto': true,
          'requests': 1,
          'tokens': 500,
          'writeMs': 800,
          'outputTokens': 120,
          'credits': 0.1,
          'agents': 0,
          'settled': true,
          'aborted': false,
          'changed': false,
        },
      ],
    }, '');
    final ring = Ringkasan(((msg['v']! as List).first as Map).cast());
    expect(ring.writeMs, 800);
    expect(ring.outputTokens, 120);
  });

  testWidgets('#25: sisip gambar dari keyboard mendahulukan isi.data dibanding uri', (t) async {
    final p = Panggung();
    final ctrl = TextEditingController();
    final bytes = Uint8List.fromList([137, 80, 78, 71]);
    var diterima = <Foto>[];
    p.hp.gambarKeyboard = const Foto(
      sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      mime: 'image/png',
      jalur: '/tmp/kb.png',
      ukuran: 4,
    );
    await pasang(
      t,
      p,
      KolomTulis(
        isi: ctrl,
        petunjuk: 'Tulis',
        onKirim: () {},
        onFoto: (x) => diterima = x,
      ),
    );
    final ed = t.widget<EditableText>(find.byType(EditableText));
    ed.contentInsertionConfiguration!.onContentInserted(
      KeyboardInsertedContent.fromJson({'uri': 'content://kb/1', 'mimeType': 'image/png', 'data': bytes}),
    );
    await t.pumpAndSettle();
    expect(p.hp.bytesKeyboard, 1);
    expect(p.hp.uriKeyboard, isEmpty);
    expect(diterima.length, 1);
    ctrl.dispose();
    await bongkar(t);
  });

  testWidgets('#26: hasil pencarian Bantuan bisa dibuka dan kembali mengembalikan hasil pencarian semula', (t) async {
    final p = Panggung();
    await pasang(
      t,
      p,
      const LayarBantuan(
        teksAwal: '## Menyambungkan\nCara pairing dengan server.\n\n## Keamanan\nInfo kunci SSH.',
      ),
    );
    await t.enterText(find.byType(EditableText), 'pairing');
    await t.pumpAndSettle();
    expect(find.text('Menyambungkan'), findsOneWidget);
    expect(find.text('Keamanan'), findsNothing);

    await t.tap(find.text('Menyambungkan'));
    await t.pumpAndSettle();
    expect(find.textContaining('Cara pairing dengan server.', findRichText: true), findsOneWidget);

    await t.tap(find.text('← Hasil pencarian'));
    await t.pumpAndSettle();
    expect(find.text('Menyambungkan'), findsOneWidget);
    expect(find.text('Keamanan'), findsNothing);
    await bongkar(t);
  });
}
