/// Keadaan semua uji. Disimpan ke berkas app setelah tiap perubahan, supaya hasil tetap ada walau app dimatikan sistem.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';

import 'chat.dart';
import 'hp.dart';
import 'kunci.dart';
import 'sambungan.dart';

const lamaLatar = Duration(minutes: 30);
const targetPesawat = 5;

class Uji extends ChangeNotifier {
  Uji({this.lama = lamaLatar, this.jeda = const Duration(seconds: 12)});
  final Duration lama, jeda;

  Map<String, dynamic> data = {};
  Uint8List? titik;
  String tempatKunci = '';
  Server? server;
  Sambungan? sambungan;
  String? jaringan;
  String? _idJaringan;
  bool ujiPesawat = false;
  Timer? _latar;
  int _gemaTerakhir = 0;
  File? _berkas;
  String? galatHp;

  bool get latarJalan => _latar != null;
  List<dynamic> get pesawat => (data['pesawat'] ??= <dynamic>[]) as List<dynamic>;
  Map<String, dynamic> get latar => (data['latar'] ??= <String, dynamic>{}) as Map<String, dynamic>;
  int get _kini => DateTime.now().millisecondsSinceEpoch;

  /// [layarSiap]: gambar pertama sudah tampil; saat itulah lama membuka app dicatat.
  Future<void> buka({Future<void>? layarSiap}) async {
    try {
      final info = await Hp.info();
      _berkas = File('${info['folder']}/uji.json');
      if (_berkas!.existsSync()) {
        try {
          data = jsonDecode(_berkas!.readAsStringSync()) as Map<String, dynamic>;
        } catch (_) {}
      }
      data['hp'] = {'nama': info['nama'], 'android': info['android'], 'hz': info['hz']};
      if (data['server'] case final Map<String, dynamic> s) server = Server.fromJson(s);
      await layarSiap;
      final lama = await Hp.lamaBuka();
      if (lama != null) ((data['buka'] ??= <dynamic>[]) as List).add(lama);
      for (final MapEntry(:value) in latar.entries) {
        // Uji yang belum selesai dari proses sebelumnya: app dimatikan di tengahnya.
        final u = value as Map<String, dynamic>;
        if (u['selesai'] != true && u['mati'] == null && u['dihentikan'] != true) u['mati'] = await Hp.sebabMati() ?? 'tidak diketahui';
      }
      final k = await Hp.kunci();
      titik = k.titik;
      tempatKunci = k.tempat;
      data['kunci'] ??= {'tempat': tempatKunci, 'lama': await Hp.ukurTanda()};
      Hp.jaringan().listen(_jaringanBerubah);
    } catch (e) {
      galatHp = '$e';
    }
    simpan();
  }

  void simpan() {
    notifyListeners();
    final f = _berkas;
    if (f == null) return;
    // Tulis ke berkas lain lalu ganti nama: tidak ada hasil setengah jadi saat proses dimatikan.
    try {
      File('${f.path}.baru')
        ..writeAsStringSync(jsonEncode(data), flush: true)
        ..renameSync(f.path);
    } on FileSystemException catch (_) {}
  }

  void _jaringanBerubah(({String? jenis, String? id}) j) {
    jaringan = j.jenis;
    if (j.id == null) {
      _idJaringan = null;
      sambungan?.jaringanHilang();
    } else if (j.id != _idJaringan) {
      final pertama = _idJaringan == null && sambungan?.keadaan == Keadaan.tersambung;
      _idJaringan = j.id;
      if (!pertama) sambungan?.jaringanAda();
    }
    notifyListeners();
  }

  void pakaiServer(Server s) {
    server = s;
    data['server'] = s.toJson();
    simpan();
  }

  void sambungkan() {
    final s = server;
    if (s == null || titik == null) return;
    sambungan?.berhenti();
    sambungan = Sambungan(
      server: s,
      identitas: identitas(titik!, Hp.tandaTangan),
      jeda: jeda,
      saatMasuk: _masuk,
      saatGema: _gema,
      saatPutus: (sebab) {
        final u = _latarKini;
        if (u == null) return;
        u['putus'] = (u['putus'] as int) + 1;
        ((u['sebab'] ??= <dynamic>[]) as List).add(sebab);
        simpan();
      },
      saatBerubah: notifyListeners,
    )..mulai();
    notifyListeners();
  }

  void putuskan() {
    sambungan?.berhenti();
    sambungan = null;
    notifyListeners();
  }

  void _masuk(Masuk m) {
    final isi = {'tcp': m.tcp, 'kunci': m.kunci, 'gema': m.gema, 'jaringan': jaringan, 'sejakJaringan': m.sejakJaringan, 'sejakPutus': m.sejakPutus};
    if (m.sejakPutus == null) {
      data['masuk'] = isi;
    } else if (ujiPesawat && m.sejakJaringan != null) {
      pesawat.add(isi);
      if (pesawat.length >= targetPesawat) hentikanPesawat();
    }
    simpan();
  }

  Future<void> mulaiPesawat() async {
    data['pesawat'] = <dynamic>[];
    ujiPesawat = true;
    notifyListeners();
    await Hp.izinNotifikasi();
    await Hp.layanan('Uji mode pesawat sedang berjalan');
  }

  void hentikanPesawat() {
    ujiPesawat = false;
    if (!latarJalan) unawaited(Hp.layananBerhenti());
    notifyListeners();
  }

  Map<String, dynamic>? get _latarKini => _latar == null ? null : latar[data['latarKini']] as Map<String, dynamic>?;

  Future<void> mulaiLatar() async {
    if (sambungan?.keadaan != Keadaan.tersambung || latarJalan) return;
    ujiPesawat = false;
    await Hp.izinNotifikasi();
    await Hp.layanan('Uji layar mati berjalan sampai ${_jamMenit(DateTime.now().add(lama))}');
    final info = await Hp.info();
    final jenis = jaringan ?? 'lainnya';
    data['latarKini'] = jenis;
    _gemaTerakhir = _kini;
    latar[jenis] = <String, dynamic>{
      'mulai': _kini,
      'gema': 0,
      'putus': 0,
      'celah': 0,
      'layarMati': 0,
      'baterai': info['baterai'],
      'mengisi': info['mengisi'],
      'byte': info['byte'],
      'dikecualikan': info['dikecualikan'],
    };
    _latar = Timer.periodic(const Duration(seconds: 5), (_) => _periksaLatar());
    simpan();
  }

  void _catatCelah(Map<String, dynamic> u) {
    final celah = _kini - _gemaTerakhir;
    if (celah > (u['celah'] as int)) u['celah'] = celah;
  }

  void _gema(int _) {
    final u = _latarKini;
    if (u == null) return;
    _catatCelah(u);
    _gemaTerakhir = _kini;
    u['gema'] = (u['gema'] as int) + 1;
    u['lama'] = _kini - (u['mulai'] as int);
    if (jaringan != data['latarKini']) u['gantiJaringan'] = true;
    simpan();
    unawaited(Hp.info().then((i) {
      if (i['layarNyala'] == false) u['layarMati'] = (u['layarMati'] as int) + 1;
      if (i['mengisi'] == true) u['mengisi'] = true;
    }, onError: (_) {}));
  }

  Future<void> _periksaLatar() async {
    final u = _latarKini;
    if (u == null || _kini - (u['mulai'] as int) < lama.inMilliseconds) return;
    _catatCelah(u);
    _latar?.cancel();
    _latar = null;
    u['selesai'] = true;
    u['lama'] = _kini - (u['mulai'] as int);
    final info = await Hp.info();
    u['bateraiAkhir'] = info['baterai'];
    u['byteAkhir'] = info['byte'];
    simpan();
    await Hp.layananBerhenti();
  }

  void hentikanLatar() {
    final u = _latarKini;
    _latar?.cancel();
    _latar = null;
    u?['dihentikan'] = true;
    unawaited(Hp.layananBerhenti());
    simpan();
  }

  void hasilChat({required int muat, required HasilGambar alir, required HasilGambar gulir, required int memori}) {
    data['chat'] = {'muat': muat, 'alir': alir.toJson(), 'gulir': gulir.toJson(), 'memori': memori};
    simpan();
  }

  static String _jamMenit(DateTime t) => '${'${t.hour}'.padLeft(2, '0')}.${'${t.minute}'.padLeft(2, '0')}';

  /// Teks untuk ditempel di chat. Tidak memuat alamat server, akun, sidik, atau kunci.
  String hasil() {
    String n(Object? x, [int koma = 0]) => x == null ? '-' : (x as num).toStringAsFixed(koma).replaceAll('.', ',');
    int tengah(List<int> x) => (x..sort())[x.length ~/ 2];
    final hp = data['hp'] as Map? ?? {};
    final o = <String>['Hasil uji GripHub Code, Tahap 0 (app uji 1)', 'HP: ${hp['nama'] ?? '-'}, Android ${hp['android'] ?? '-'}, layar ${n(hp['hz'])} Hz'];
    if (data['buka'] case final List b when b.isNotEmpty) o.add('Buka app: ${n(tengah(b.cast<int>().toList()))} ms (nilai tengah dari ${b.length} kali)');
    if (data['chat'] case final Map c) {
      o.add('Chat 10.000 baris: siap dalam ${n(c['muat'])} ms, memori ${n(c['memori'])} MB');
      for (final (nama, kunci) in [('Mengalir', 'alir'), ('Digulir', 'gulir')]) {
        final g = c[kunci] as Map;
        o.add('$nama: ${g['lulus'] == true ? 'LULUS' : 'BELUM LULUS'}, ${n(g['lewat16'], 2)}% dari ${g['gambar']} gambar lewat 16 ms '
            '(${n(g['lewatLayar'], 2)}% lewat batas layar), tengah ${n(g['tengah'], 1)}, p99 ${n(g['p99'], 1)} (menyusun ${n(g['susunP99'], 1)}, melukis ${n(g['lukisP99'], 1)}), terlama ${n(g['terlama'], 1)}, utuh p99 ${n(g['utuhP99'], 1)} ms');
      }
    } else {
      o.add('Chat 10.000 baris: belum diuji');
    }
    final k = data['kunci'] as Map?;
    o.add('Kunci di HP: ${k?['tempat'] ?? '-'}; tanda tangan ${[for (final e in (k?['lama'] as Map? ?? {}).entries) '${e.key} ${e.value} ms'].join(', ')}');
    if (data['masuk'] case final Map m) {
      o.add('Tersambung ke server: ya, ${n((m['tcp'] as int) + (m['kunci'] as int) + (m['gema'] as int))} ms lewat ${m['jaringan'] ?? '-'} (jaringan ${m['tcp']}, kunci ${m['kunci']}, gema ${m['gema']})');
    } else {
      o.add('Tersambung ke server: belum');
    }
    if (pesawat.isEmpty) {
      o.add('Mode pesawat: belum diuji');
    } else {
      final x = [for (final p in pesawat) (p as Map)['sejakJaringan'] as int];
      final jenis = {for (final p in pesawat) '${(p as Map)['jaringan'] ?? '-'}'};
      o.add('Mode pesawat: tersambung lagi ${x.length} dari $targetPesawat kali lewat ${jenis.join(' dan ')}, ${x.join(', ')} ms sejak jaringan kembali '
          '(kunci ${[for (final p in pesawat) (p as Map)['kunci']].join(', ')} ms)');
    }
    for (final jenis in {'Wi-Fi', 'data seluler', ...latar.keys}) {
      final u = latar[jenis] as Map<String, dynamic>?;
      if (u == null) {
        o.add('Layar mati, $jenis: belum diuji');
        continue;
      }
      final menit = n(((u['lama'] as int?) ?? 0) / 60000);
      final gema = u['gema'] as int;
      final akhir = u['selesai'] == true
          ? ((u['celah'] as int) <= 30000 ? 'LULUS' : 'BELUM LULUS')
          : (u['mati'] != null ? 'APP DIMATIKAN (${u['mati']})' : (u['dihentikan'] == true ? 'dihentikan sebelum selesai' : 'masih berjalan'));
      o.add('Layar mati, $jenis: $akhir setelah $menit menit, $gema kabar, putus ${u['putus']} kali, jeda terlama ${n((u['celah'] as int) / 1000)} detik, '
          'layar mati ${gema == 0 ? 0 : 100 * (u['layarMati'] as int) ~/ gema}% waktu, baterai ${u['baterai']}% ke ${u['bateraiAkhir'] ?? '-'}%${u['mengisi'] == true ? ' (sambil mengisi)' : ''}, '
          'data ${u['byteAkhir'] == null ? '-' : n(((u['byteAkhir'] as int) - (u['byte'] as int)) / 1024)} KB, '
          'hemat baterai ${u['dikecualikan'] == true ? 'tidak dibatasi' : 'bawaan'}${u['gantiJaringan'] == true ? ', jaringan sempat berganti' : ''}'
          '${u['sebab'] == null ? '' : '. Sebab putus: ${(u['sebab'] as List).toSet().join(', ')}'}');
    }
    if (galatHp != null) o.add('Galat: $galatHp');
    return o.join('\n');
  }
}
