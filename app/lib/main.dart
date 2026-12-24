import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:sqflite/sqflite.dart';

import 'app.dart';
import 'aplikasi.dart';
import 'data/simpanan.dart';
import 'hp.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  LicenseRegistry.addLicense(() async* {
    for (final (nama, berkas) in const [('Plus Jakarta Sans', 'huruf/PlusJakartaSans-OFL.txt'), ('JetBrains Mono', 'huruf/JetBrainsMono-OFL.txt'), ('Lucide', 'huruf/Lucide-ISC.txt')]) {
      yield LicenseEntryWithLineBreaks([nama], await rootBundle.loadString(berkas));
    }
  });
  unawaited(SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge));
  final hp = HpAndroid();
  final simpanan = await Simpanan.buka(databaseFactory, '${await hp.folder()}/griphub.db');
  final app = Aplikasi(hp: hp, simpanan: simpanan, setelan: await simpanan.setelan());
  await app.mulai();
  runApp(AppGriphub(app));
}
