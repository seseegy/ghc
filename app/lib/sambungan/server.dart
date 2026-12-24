/// Server yang dikenal HP ini, dan sisi HP dari kuncinya.
library;

import 'dart:convert';
import 'dart:typed_data';

import 'package:dartssh2/dartssh2.dart';

/// Tujuan sambungan. Tidak memuat rahasia.
class Tujuan {
  const Tujuan({required this.alamat, required this.port, required this.akun, required this.host});
  final String alamat;
  final int port;
  final String akun;

  /// Jenis dan sidik kunci server, misalnya `ssh-ed25519 AbC…` tanpa `=`.
  final String host;

  String get jenisHost => host.split(' ').first;
  String get sidikHost => 'SHA256:${host.split(' ').last}';
  String get alamatPort => alamat.contains(':') ? '[$alamat]:$port' : (port == 22 ? alamat : '$alamat:$port');

  /// Hanya jenis kunci yang tertulis di kode pairing, supaya kunci lain milik server yang sama tidak membingungkan.
  List<SSHHostkeyType> get algoritma => switch (jenisHost) {
        'ssh-ed25519' => const [SSHHostkeyType.ed25519],
        'ssh-rsa' => const [SSHHostkeyType.rsaSha512, SSHHostkeyType.rsaSha256],
        'ecdsa-sha2-nistp384' => const [SSHHostkeyType.ecdsa384],
        'ecdsa-sha2-nistp521' => const [SSHHostkeyType.ecdsa521],
        _ => const [SSHHostkeyType.ecdsa256],
      };
}

const jenisKunci = 'ecdsa-sha2-nistp256';

Uint8List _rangkai(List<List<int>> bagian) {
  final b = BytesBuilder();
  for (final x in bagian) {
    b
      ..add((ByteData(4)..setUint32(0, x.length)).buffer.asUint8List())
      ..add(x);
  }
  return b.takeBytes();
}

/// Tanda tangan dari Android berbentuk DER (SEQUENCE berisi dua INTEGER); SSH meminta r dan s terpisah.
SSHSignature dariDer(Uint8List der) {
  var i = 0;
  int panjang() {
    final a = der[i++];
    if (a < 0x80) return a;
    if (a != 0x81) throw const FormatException('DER');
    return der[i++];
  }

  // INTEGER di DER dan mpint di SSH sama-sama big-endian bertanda dengan panjang tersingkat, jadi bisa disalin.
  Uint8List angka() {
    if (der[i++] != 0x02) throw const FormatException('DER');
    final n = panjang();
    i += n;
    return Uint8List.sublistView(der, i - n, i);
  }

  if (der[i++] != 0x30) throw const FormatException('DER');
  panjang();
  final r = angka();
  final s = angka();
  return SSHRawSignature(_rangkai([utf8.encode(jenisKunci), _rangkai([r, s])]));
}

Uint8List _blob(Uint8List titik) => _rangkai([utf8.encode(jenisKunci), utf8.encode('nistp256'), titik]);

/// Kunci publik seperti di `authorized_keys`. [titik]: 65 byte (0x04, X, Y).
String kunciPublik(Uint8List titik) => '$jenisKunci ${base64.encode(_blob(titik))}';

typedef Penanda = Future<Uint8List> Function(Uint8List data);

/// Kunci tetap di chip HP. [tanda] menandatangani di chip dan mengembalikan DER.
SSHIdentity identitasChip(Uint8List titik, Penanda tanda) => SSHIdentity.custom(
      type: jenisKunci,
      publicKey: SSHRawHostKey(_blob(titik)),
      signer: (data) async => dariDer(await tanda(data)),
    );
