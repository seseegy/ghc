import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:sqflite/sqflite.dart';

import 'app.dart';
import 'aplikasi.dart';
import 'data/simpanan.dart';
import 'hp.dart';
import 'laporan.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(AppGriphub(await siapkan()));
}

/// Semua yang harus ada sebelum layar pertama digambar. Dipakai juga oleh uji di emulator.
Future<Aplikasi> siapkan() async {
  LicenseRegistry.addLicense(() async* {
    for (final (nama, berkas) in const [('Plus Jakarta Sans', 'huruf/PlusJakartaSans-OFL.txt'), ('JetBrains Mono', 'huruf/JetBrainsMono-OFL.txt'), ('Lucide', 'huruf/Lucide-ISC.txt'), ('ZXing', 'huruf/ZXing-Apache-2.0.txt')]) {
      yield LicenseEntryWithLineBreaks([nama], await rootBundle.loadString(berkas));
    }
  });
  unawaited(SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge));
  final hp = HpAndroid();
  final folder = await hp.folder();
  final simpanan = await Simpanan.buka(databaseFactory, '$folder/griphub.db');
  final app = Aplikasi(
    hp: hp,
    simpanan: simpanan,
    setelan: await simpanan.setelan(),
    bukaSimpanan: (id) => Simpanan.buka(databaseFactory, '$folder/griphub-$id.db'),
    hapusSimpanan: (id) => databaseFactory.deleteDatabase('$folder/griphub-$id.db'),
  )..pasangPenangkap();
  await app.mulai();
  return app;
}
