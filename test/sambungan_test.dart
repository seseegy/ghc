// Sambungan melawan sshd asli di 127.0.0.1. Kunci P-256 dan tanda tangannya dibuat openssl, bentuknya (DER) sama dengan
// Android Keystore. Di antara app dan sshd ada penerus TCP yang bisa membeku atau memutus, sebagai pengganti jaringan HP.
@Timeout(Duration(seconds: 60))
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dartssh2/dartssh2.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tahap0/kunci.dart';
import 'package:tahap0/sambungan.dart';

late Directory dir;
late Uint8List titik;
late int portSshd;
late Server server;
late Process sshd;

ProcessResult jalan(String c, List<String> a, {Map<String, String>? env}) {
  final r = Process.runSync(c, a, environment: env);
  if (r.exitCode != 0) fail('$c ${a.join(' ')}\n${r.stdout}${r.stderr}');
  return r;
}

Future<int> portKosong() async {
  final s = await ServerSocket.bind('127.0.0.1', 0);
  final p = s.port;
  await s.close();
  return p;
}

var tanda = 0;
SSHIdentity kunci() => identitas(titik, (data) async {
      final f = File('${dir.path}/t${tanda++}')..writeAsBytesSync(data);
      final r = await Process.run('openssl', ['dgst', '-sha256', '-sign', '${dir.path}/k.pem', f.path], stdoutEncoding: null);
      return Uint8List.fromList(r.stdout as List<int>);
    });

/// Penerus TCP: [beku] = paket hilang tanpa kabar (sinyal mati), [putus] = semua soket ditutup.
class Jalur {
  late ServerSocket _s;
  final _soket = <Socket>[];
  bool beku = false;
  Duration jeda = Duration.zero;
  int masuk = 0;

  /// Sambungan baru sebanyak ini dibiarkan diam selamanya, seperti paket yang hilang di tengah jabat tangan.
  int diam = 0;
  int get port => _s.port;
  static Future<Jalur> buka() async {
    final j = Jalur();
    j._s = await ServerSocket.bind('127.0.0.1', 0);
    j._s.listen((a) async {
      j.masuk++;
      if (j.diam > 0) {
        j.diam--;
        j._soket.add(a..listen((_) {}, onError: (_) {}));
        return;
      }
      final b = await Socket.connect('127.0.0.1', portSshd);
      j._soket.addAll([a, b]);
      for (final (x, y) in [(a, b), (b, a)]) {
        x.listen((d) => j.beku ? null : (j.jeda == Duration.zero ? y.add(d) : Timer(j.jeda, () => y.add(d))), onDone: () => j.beku ? null : y.destroy(), onError: (_) => y.destroy());
        unawaited(y.done.catchError((_) {}));
      }
    });
    return j;
  }

  void putus() {
    for (final s in _soket) {
      s.destroy();
    }
    _soket.clear();
  }

  Future<void> tutup() async {
    putus();
    await _s.close();
  }
}

Future<void> tunggu(bool Function() ya, [int ms = 8000]) async {
  final w = Stopwatch()..start();
  while (!ya()) {
    if (w.elapsedMilliseconds > ms) fail('terlalu lama menunggu');
    await Future<void>.delayed(const Duration(milliseconds: 5));
  }
}

void main() {
  setUpAll(() async {
    dir = Directory.systemTemp.createTempSync('tahap0-');
    jalan('openssl', ['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', '${dir.path}/k.pem']);
    final der = Process.runSync('openssl', ['ec', '-in', '${dir.path}/k.pem', '-pubout', '-outform', 'DER'], stdoutEncoding: null).stdout as List<int>;
    titik = Uint8List.fromList(der.sublist(der.length - 65));
    jalan('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', '${dir.path}/ssh_host_ed25519_key']);
    portSshd = await portKosong();
    // Berkas yang sudah ada, tanpa baris baru di akhir: kunci lama harus tetap utuh.
    Directory('${dir.path}/.ssh').createSync();
    File('${dir.path}/.ssh/authorized_keys').writeAsStringSync('ssh-ed25519 AAAAkuncilama milik-pengguna');
    // Perintah asli yang akan ditempel pengguna, dengan HOME dan letak kunci server diganti.
    final perintah = perintahPasang(titik, DateTime.now()).replaceAll('/etc/ssh/', '${dir.path}/');
    for (var i = 0; i < 2; i++) {
      final r = jalan('sh', ['-c', perintah], env: {'HOME': dir.path, 'SSH_CONNECTION': '10.0.0.9 5000 203.0.113.1 $portSshd'});
      server = Server.dariTempelan('\$ (umask 077; ... \n${'${r.stdout}'.replaceAllMapped(RegExp('.{40}'), (m) => '${m[0]}\n')}\$ ')!;
    }
    File('${dir.path}/cfg').writeAsStringSync('Port $portSshd\nListenAddress 127.0.0.1\nHostKey ${dir.path}/ssh_host_ed25519_key\nPidFile none\n'
        'AuthorizedKeysFile ${dir.path}/.ssh/authorized_keys\nStrictModes no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nUsePAM no\nPermitRootLogin prohibit-password\nLogLevel ERROR\n');
    Directory('/run/sshd').createSync(recursive: true);
    sshd = await Process.start('/usr/sbin/sshd', ['-D', '-e', '-f', '${dir.path}/cfg']);
    unawaited(stderr.addStream(sshd.stderr));
    for (var i = 0; i < 100; i++) {
      try {
        (await Socket.connect('127.0.0.1', portSshd)).destroy();
        break;
      } catch (_) {
        await Future<void>.delayed(const Duration(milliseconds: 50));
      }
    }
  });
  tearDownAll(() {
    sshd.kill();
    dir.deleteSync(recursive: true);
  });

  Sambungan buat(int port, {Server? s, void Function(Masuk)? masuk, void Function(int)? gema, void Function(String)? putus}) => Sambungan(
        server: Server(alamat: '127.0.0.1', port: port, akun: server.akun, sidik: (s ?? server).sidik),
        identitas: kunci(),
        jeda: const Duration(milliseconds: 200),
        batasGema: const Duration(milliseconds: 1500),
        saatMasuk: masuk,
        saatGema: gema,
        saatPutus: putus,
      );

  test('baris server: kunci lama utuh, satu baris baru walau ditempel dua kali, bisa dicabut', () {
    final f = File('${dir.path}/.ssh/authorized_keys');
    final isi = f.readAsLinesSync();
    expect(isi, hasLength(2));
    expect(isi.first, 'ssh-ed25519 AAAAkuncilama milik-pengguna');
    expect(isi.last, startsWith('restrict,expiry-time="'));
    expect(server.port, portSshd);
    expect(server.sidik, hasLength(1));
    final salinan = Directory('${dir.path}/copot/.ssh')..createSync(recursive: true);
    f.copySync('${salinan.path}/authorized_keys');
    jalan('sh', ['-c', perintahCopot], env: {'HOME': '${dir.path}/copot'});
    expect(File('${salinan.path}/authorized_keys').readAsStringSync(), 'ssh-ed25519 AAAAkuncilama milik-pengguna\n');
  });

  test('masuk dengan kunci P-256, gema berjalan', () async {
    final masuk = <Masuk>[], gema = <int>[];
    final s = buat(portSshd, masuk: masuk.add, gema: gema.add)..mulai();
    await tunggu(() => gema.length >= 5);
    s.berhenti();
    expect(masuk, hasLength(1));
    // ignore: avoid_print
    print('masuk: tcp ${masuk[0].tcp}, sidik ${masuk[0].sidik}, kunci ${masuk[0].kunci}, perintah ${masuk[0].perintah}, gema ${masuk[0].gema} ms; bolak-balik $gema');
  });

  test('kunci ini tidak bisa menjalankan perintah lain, membuka terminal, atau meneruskan port', () async {
    Future<SSHClient> masuk() async => SSHClient(await SSHSocket.connect('127.0.0.1', portSshd), username: server.akun, identities: [kunci()], onVerifyHostKey: (_, _) => true);
    final a = await masuk();
    final bocor = File('${dir.path}/bocor');
    final sesi = await a.execute('touch ${bocor.path}; id');
    sesi.stdin.add(utf8.encode('cek\n'));
    await sesi.stdin.close();
    expect(await utf8.decodeStream(sesi.stdout), 'cek\n');
    expect(bocor.existsSync(), isFalse);
    await expectLater(a.shell(pty: const SSHPtyConfig()), throwsA(anything));
    await expectLater(a.forwardLocal('127.0.0.1', portSshd), throwsA(anything));
    a.close();
  });

  test('sidik server yang salah ditolak, tanpa mencoba lagi', () async {
    final s = buat(portSshd, s: Server(alamat: '', port: 0, akun: '', sidik: ['SHA256:${'A' * 43}']))..mulai();
    await tunggu(() => s.keadaan == Keadaan.ditolak);
    expect(s.galat, contains('Sidik server'));
    s.berhenti();
  });

  test('mode pesawat 20 kali: tersambung lagi setiap kali', () async {
    final j = await Jalur.buka();
    final masuk = <Masuk>[];
    final s = buat(j.port, masuk: masuk.add)..mulai();
    await tunggu(() => masuk.length == 1);
    for (var i = 1; i <= 20; i++) {
      j.beku = true;
      s.jaringanHilang();
      expect(s.keadaan, Keadaan.menyambung);
      await Future<void>.delayed(const Duration(milliseconds: 100));
      j.putus();
      j.beku = false;
      s.jaringanAda();
      await tunggu(() => masuk.length == i + 1);
    }
    s.berhenti();
    await j.tutup();
    final lama = [for (final m in masuk.skip(1)) m.sejakJaringan!]..sort();
    // ignore: avoid_print
    print('sambung ulang: $lama ms');
    expect(lama.last, lessThan(2000));
  });

  test('sinyal mati tanpa kabar ketahuan dari gema, lalu tersambung lagi', () async {
    final j = await Jalur.buka();
    final masuk = <Masuk>[], putus = <String>[];
    final s = buat(j.port, masuk: masuk.add, putus: putus.add)..mulai();
    await tunggu(() => masuk.length == 1);
    j.beku = true;
    await tunggu(() => putus.isNotEmpty);
    expect(putus.single, 'gema tidak datang');
    j.putus();
    j.beku = false;
    await tunggu(() => masuk.length == 2, 15000);
    expect(masuk.last.sejakPutus, isNotNull);
    s.berhenti();
    await j.tutup();
  });

  test('server menutup, dan percobaan yang menggantung dibuang saat jaringan berganti', () async {
    final j = await Jalur.buka();
    final masuk = <Masuk>[];
    final s = buat(j.port, masuk: masuk.add)..mulai();
    await tunggu(() => masuk.length == 1);
    j.putus();
    await tunggu(() => masuk.length == 2);
    j.beku = true;
    s.jaringanAda();
    await tunggu(() => j.masuk >= 3);
    j.beku = false;
    s.jaringanAda();
    await tunggu(() => masuk.length == 3, 3000);
    s.berhenti();
    await Future<void>.delayed(const Duration(milliseconds: 400));
    expect(s.keadaan, Keadaan.mati);
    expect(masuk, hasLength(3));
    await j.tutup();
  });

  test('jabat tangan yang macet disusul percobaan baru, tidak ditunggu', () async {
    final j = await Jalur.buka();
    final masuk = <Masuk>[];
    final s = buat(j.port, masuk: masuk.add)..mulai();
    await tunggu(() => masuk.length == 1);
    for (var i = 1; i <= 2; i++) {
      s.jaringanHilang();
      j.diam = i;
      s.jaringanAda();
      await tunggu(() => masuk.length == i + 1);
      expect(masuk.last.sejakJaringan, lessThan(1200 * i + 900));
      expect(masuk.last.percobaan, greaterThan(i));
    }
    s.berhenti();
    await j.tutup();
  });

  test('jaringan yang berganti-ganti cepat tidak meninggalkan galat', () async {
    final masuk = <Masuk>[];
    final s = buat(portSshd, masuk: masuk.add)..mulai();
    for (var i = 0; i < 200; i++) {
      s.jaringanHilang();
      s.jaringanAda();
      // Jeda berbeda-beda, supaya pembatalan jatuh di setiap tahap membuka soket dan jabat tangan.
      for (var k = 0; k < i % 7; k++) {
        await Future<void>.delayed(Duration.zero);
      }
      if (i % 20 == 0) await Future<void>.delayed(Duration(milliseconds: i));
    }
    final sebelum = masuk.length;
    s
      ..jaringanHilang()
      ..jaringanAda();
    await tunggu(() => masuk.length > sebelum);
    s.berhenti();
    await Future<void>.delayed(const Duration(milliseconds: 200));
  });

  test('perintah server menghasilkan IP publik, juga di balik NAT', () {
    // curl dan wget tiruan: tes tidak keluar ke internet.
    String coba(String nama, {required String ssh, String curl = 'exit 7', String wget = 'exit 1', String shell = 'sh'}) {
      final d = Directory('${dir.path}/ip-$nama-$shell')..createSync();
      final bin = Directory('${d.path}/bin')..createSync();
      for (final (n, isi) in [('curl', curl), ('wget', wget)]) {
        File('${bin.path}/$n').writeAsStringSync('#!/bin/sh\necho "\$@" >> ${d.path}/dipanggil\n$isi\n');
        jalan('chmod', ['+x', '${bin.path}/$n']);
      }
      final r = jalan(shell, ['-c', perintahPasang(titik, DateTime.now()).replaceAll('/etc/ssh/', '${dir.path}/')],
          env: {'HOME': d.path, 'SSH_CONNECTION': ssh, 'PATH': '${bin.path}:${Platform.environment['PATH']}'});
      final s = Server.dariTempelan('${r.stdout}')!;
      expect(File('${d.path}/.ssh/authorized_keys').readAsLinesSync(), hasLength(1));
      expect(s.sidik, hasLength(1));
      final dipanggil = File('${d.path}/dipanggil');
      return '${s.alamat}:${s.port} ${dipanggil.existsSync() ? dipanggil.readAsLinesSync().length : 0}';
    }

    for (final shell in ['sh', 'bash']) {
      expect(coba('publik', ssh: '9.9.9.9 5000 203.0.113.7 22', shell: shell), '203.0.113.7:22 0', reason: 'alamat publik tidak ditanyakan ke luar');
      expect(coba('nat', ssh: '9.9.9.9 5000 10.0.0.4 2222', curl: 'echo 203.0.113.7', shell: shell), '203.0.113.7:2222 1');
      expect(coba('petakan', ssh: '9.9.9.9 5000 ::ffff:172.31.5.4 22', curl: 'echo 203.0.113.7', shell: shell), '203.0.113.7:22 1');
      expect(coba('tailscale', ssh: '9.9.9.9 5000 100.101.2.3 22', wget: 'echo 203.0.113.8', shell: shell), '203.0.113.8:22 2');
      expect(coba('kedua', ssh: '9.9.9.9 5000 192.168.1.4 22', curl: 'case "\$*" in *icanhaz*) echo 203.0.113.9;; *) exit 6;; esac', shell: shell), '203.0.113.9:22 3');
      expect(coba('tmux', ssh: '', curl: 'echo 203.0.113.7', shell: shell), '203.0.113.7:22 1');
      expect(coba('halaman', ssh: '9.9.9.9 5000 10.0.0.4 22', curl: 'echo "<html>masuk dulu | SELESAI</html>"', shell: shell), ':22 2');
      expect(coba('buntu', ssh: '9.9.9.9 5000 10.0.0.4 22', shell: shell), ':22 4');
    }
    for (final (a, ya) in [('10.1.2.3', true), ('172.16.0.1', true), ('172.32.0.1', false), ('100.64.0.1', true), ('100.128.0.1', false), ('192.168.0.1', true), ('203.0.113.7', false), ('fd00::1', true), ('2001:db8::1', false), ('server.contoh.id', false)]) {
      expect(alamatInternal(a), ya, reason: a);
    }
  });
}
