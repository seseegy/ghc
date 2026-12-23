import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:tahap0/chat.dart';
import 'package:tahap0/kunci.dart';
import 'package:tahap0/main.dart';
import 'package:tahap0/uji.dart';

late Directory folder;
String? papan;
bool dicolok = false;
final layanan = <String>[];

void pasangHp(WidgetTester t, {String? sebab}) {
  final m = t.binding.defaultBinaryMessenger;
  m.setMockMethodCallHandler(const MethodChannel('uji'), (c) async => switch (c.method) {
        'info' => {'nama': 'Contoh HP', 'android': '16', 'hz': 120.0, 'folder': folder.path, 'layarNyala': false, 'dikecualikan': false, 'baterai': 80, 'dicolok': dicolok, 'doze': false, 'dibatasi': false, 'byte': 4096},
        'kunci' => {'titik': Uint8List.fromList([4, ...List.generate(64, (i) => i)]), 'tempat': 'StrongBox'},
        'ukurTanda' => {'StrongBox': 95, 'TEE': 12},
        'lamaBuka' => 640,
        'memori' => 142,
        'sebabMati' => sebab,
        'layanan' || 'layananBerhenti' => () {
            layanan.add(c.method);
          }(),
        _ => null,
      });
  m.setMockStreamHandler(const EventChannel('uji/jaringan'), MockStreamHandler.inline(onListen: (_, s) => s.success({'id': '1', 'jenis': 'Wi-Fi'})));
  m.setMockMethodCallHandler(SystemChannels.platform, (c) async {
    if (c.method == 'Clipboard.setData') papan = (c.arguments as Map)['text'] as String;
    if (c.method == 'Clipboard.getData') return {'text': papan};
    return null;
  });
}

Future<void> huruf() async {
  final d = Platform.environment['FLUTTER_ROOT'] ?? '';
  for (final (nama, f) in [('Roboto', 'Roboto-Regular.ttf'), ('MaterialIcons', 'MaterialIcons-Regular.otf'), ('monospace', 'Roboto-Regular.ttf')]) {
    final b = File('$d/bin/cache/artifacts/material_fonts/$f');
    if (b.existsSync()) await (FontLoader(nama)..addFont(Future.value(ByteData.sublistView(b.readAsBytesSync())))).load();
  }
}

void main() {
  setUpAll(huruf);
  setUp(() {
    folder = Directory.systemTemp.createTempSync('uji-');
    papan = null;
    dicolok = false;
    layanan.clear();
  });
  tearDown(() => folder.deleteSync(recursive: true));

  test('chat contoh tepat 10.000 baris', () {
    expect(buatChat(10000).fold(0, (s, b) => s + b.baris), 10000);
  });

  test('potongan memuat isi yang sama, dan tulisan yang mengalir dipotong dengan cara yang sama', () {
    final utuh = buatChat(3000);
    final p = potong(utuh);
    expect(p.fold(0, (s, b) => s + b.baris), 3000);
    expect([for (final b in p) if (barisPotongan[b.jenis] case final n?) b.baris <= n], everyElement(isTrue));
    final alir = IsiChat([]);
    for (final b in utuh) {
      for (var i = 0; i < b.isi.length; i += 37) {
        alir.tambah([(baru: i == 0, jenis: b.jenis, isi: b.isi.substring(i, min(i + 37, b.isi.length)))]);
      }
    }
    expect([for (final b in alir.blok) '${b.jenis} ${b.sambung} ${b.lanjut} ${b.isi}'], [for (final b in p) '${b.jenis} ${b.sambung} ${b.lanjut} ${b.isi}']);
  });

  testWidgets('uji layar mati ditolak selama charger terpasang', (t) async {
    pasangHp(t);
    dicolok = true;
    final u = Uji();
    await t.pumpWidget(AppUji(uji: u));
    await t.runAsync(u.buka);
    await t.runAsync(u.periksaCharger);
    await t.pumpAndSettle();
    await t.scrollUntilVisible(find.textContaining('Cabut charger dulu'), 200, scrollable: find.byType(Scrollable).first);
    await u.mulaiLatar();
    expect(u.latarJalan, isFalse);
  });

  test('tanda tangan DER dengan angka pendek dan angka berawalan nol', () {
    final r = Random(1);
    for (final (a, b) in [(32, 33), (31, 32), (33, 33), (1, 32)]) {
      Uint8List angka(int n) => Uint8List.fromList([if (n == 33) 0, ...List.generate(n == 33 ? 32 : n, (i) => i == 0 ? (n == 33 ? 0x80 : 0x12) : r.nextInt(256))]);
      final (x, y) = (angka(a), angka(b));
      final isi = [2, x.length, ...x, 2, y.length, ...y];
      final s = dariDer(Uint8List.fromList([0x30, isi.length, ...isi])).encode();
      final d = ByteData.sublistView(s);
      expect(utf8.decode(s.sublist(4, 23)), jenisKunci);
      expect(d.getUint32(23), 8 + x.length + y.length);
      expect(d.getUint32(27), x.length);
      expect(s.sublist(31, 31 + x.length), x);
      expect(s.sublist(35 + x.length), y);
    }
  });

  testWidgets('beranda: salin perintah, tempel hasil, hasil tidak membocorkan alamat', (t) async {
    t.view.physicalSize = const Size(1080, 6600);
    t.view.devicePixelRatio = 2.625;
    addTearDown(t.view.reset);
    pasangHp(t);
    final u = Uji();
    await t.pumpWidget(AppUji(uji: u));
    await t.runAsync(u.buka);
    await t.pumpAndSettle();
    expect(u.galatHp, isNull);
    await t.tap(find.text('Salin perintah server'));
    await t.pumpAndSettle();
    expect(papan, contains('restrict,expiry-time='));
    papan = 'sampah';
    await t.tap(find.text('Tempel hasil server'));
    await t.pumpAndSettle();
    expect(find.textContaining('tidak ditemukan'), findsOneWidget);
    papan = 'x\nGRIPHUBUJI|203.0.113.7|22|agen|SHA256:${'B' * 43},|SELESAI\n';
    await t.tap(find.text('Tempel hasil server'));
    await t.pumpAndSettle(const Duration(seconds: 5));
    expect(find.text('203.0.113.7'), findsOneWidget);
    await t.enterText(find.widgetWithText(TextField, '203.0.113.7'), '10.0.0.4');
    await t.pump();
    expect(find.textContaining('alamat internal'), findsOneWidget);
    await t.enterText(find.widgetWithText(TextField, '10.0.0.4'), '');
    await t.pump();
    expect(find.textContaining('tidak ketahuan'), findsOneWidget);
    await t.enterText(find.widgetWithText(TextField, 'Alamat, sama seperti di Termux'), '203.0.113.7');
    await t.pump();
    expect(find.textContaining('alamat internal'), findsNothing);
    for (final rahasia in ['203.0.113.7', 'agen', 'BBBB', 'AAAA']) {
      expect(u.hasil(), isNot(contains(rahasia)));
    }
    await expectLater(find.byType(AppUji), matchesGoldenFile('gambar/beranda.png'));
  }, tags: 'gambar');

  testWidgets('app yang dimatikan di tengah uji dilaporkan saat dibuka lagi', (t) async {
    File('${folder.path}/uji.json').writeAsStringSync(jsonEncode({
      'latar': {
        'Wi-Fi': {'mulai': 0, 'lama': 540000, 'gema': 45, 'putus': 1, 'doze': 0, 'celah': 14000, 'layarMati': 45, 'baterai': 80, 'byte': 0}
      }
    }));
    pasangHp(t, sebab: 'dihentikan dari HP atau penghemat baterai');
    final u = Uji();
    await t.pumpWidget(AppUji(uji: u));
    await t.runAsync(u.buka);
    await t.pumpAndSettle();
    expect(u.hasil(), contains('APP DIMATIKAN (dihentikan dari HP atau penghemat baterai) setelah 9 menit'));
    expect(u.hasil(), contains('Buka app: 640 ms'));
  });

  testWidgets('uji chat berjalan sendiri sampai hasilnya tersimpan', (t) async {
    pasangHp(t);
    final u = Uji();
    await t.pumpWidget(AppUji(uji: u));
    await t.runAsync(u.buka);
    await t.pumpAndSettle();
    final nav = t.state<NavigatorState>(find.byType(Navigator));
    unawaited(nav.push(MaterialPageRoute<void>(builder: (_) => UjiChat(uji: u, alir: const Duration(seconds: 2), gulir: const Duration(seconds: 1)))));
    var gambar = false;
    for (var i = 0; i < 300 && u.data['chat'] == null; i++) {
      await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      await t.pump(const Duration(milliseconds: 100));
      if (!gambar && find.text('Tulisan mengalir').evaluate().isNotEmpty && i > 40) {
        gambar = true;
        await expectLater(find.byType(AppUji), matchesGoldenFile('gambar/chat.png'));
      }
    }
    expect(u.data['chat'], isNotNull);
    expect(gambar, isTrue);
    await t.pumpAndSettle();
    expect(find.text('Ulangi uji chat'), findsOneWidget);
  }, tags: 'gambar');
}
