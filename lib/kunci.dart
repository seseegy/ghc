/// Kunci P-256 dari chip HP untuk dartssh2, dan baris yang ditempel di server.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dartssh2/dartssh2.dart';

const jenisKunci = 'ecdsa-sha2-nistp256';
const tandaKunci = 'griphub-uji-tahap0';

/// Satu-satunya perintah yang boleh dijalankan kunci uji: memantulkan apa yang dikirim, paling lama 50 menit.
const perintahUji = 'timeout 3000 cat';

Uint8List _rangkai(List<List<int>> bagian) {
  final b = BytesBuilder();
  for (final x in bagian) {
    b.add((ByteData(4)..setUint32(0, x.length)).buffer.asUint8List());
    b.add(x);
  }
  return b.takeBytes();
}

/// Tanda tangan dari Android berbentuk DER (SEQUENCE berisi dua INTEGER); SSH meminta r dan s terpisah.
SSHSignature dariDer(Uint8List der) {
  var i = 0;
  int panjang() {
    final a = der[i++];
    if (a < 0x80) return a;
    if (a != 0x81) throw const FormatException('Panjang DER tidak dikenal');
    return der[i++];
  }

  // INTEGER di DER dan mpint di SSH sama-sama big-endian bertanda dengan panjang tersingkat, jadi bisa disalin.
  Uint8List angka() {
    if (der[i++] != 0x02) throw const FormatException('Bukan INTEGER');
    final n = panjang();
    i += n;
    return Uint8List.sublistView(der, i - n, i);
  }

  if (der[i++] != 0x30) throw const FormatException('Bukan SEQUENCE');
  panjang();
  final r = angka();
  final s = angka();
  return SSHRawSignature(_rangkai([utf8.encode(jenisKunci), _rangkai([r, s])]));
}

Uint8List _blob(Uint8List titik) => _rangkai([utf8.encode(jenisKunci), utf8.encode('nistp256'), titik]);

/// [titik]: kunci publik 65 byte (0x04, X, Y). [tanda] menandatangani di chip dan mengembalikan DER.
SSHIdentity identitas(Uint8List titik, FutureOr<Uint8List> Function(Uint8List) tanda) => SSHIdentity.custom(
      type: jenisKunci,
      publicKey: SSHRawHostKey(_blob(titik)),
      signer: (data) async => dariDer(await tanda(data)),
    );

String kunciPublik(Uint8List titik) => '$jenisKunci ${base64.encode(_blob(titik))}';

String _tanggal(DateTime t) => '${t.year}${'${t.month}'.padLeft(2, '0')}${'${t.day}'.padLeft(2, '0')}';

/// Baris authorized_keys: hanya [perintahUji], tanpa terminal dan penerusan port, mati sendiri setelah 14 hari.
String barisKunci(Uint8List titik, DateTime kini) =>
    'restrict,expiry-time="${_tanggal(kini.add(const Duration(days: 14)))}",command="$perintahUji" ${kunciPublik(titik)} $tandaKunci';

/// Satu perintah untuk server. Hanya menambah satu baris di akhir berkas; kunci lain tidak dibaca ulang atau diubah.
String perintahPasang(Uint8List titik, DateTime kini) {
  final baris = barisKunci(titik, kini);
  return "(umask 077; mkdir -p ~/.ssh; f=~/.ssh/authorized_keys; touch \"\$f\"; "
      "[ -z \"\$(tail -c1 \"\$f\")\" ] || echo >> \"\$f\"; "
      "grep -qF '${kunciPublik(titik)}' \"\$f\" || echo '$baris' >> \"\$f\"; "
      "echo \"GRIPHUBUJI|\$(echo \"\$SSH_CONNECTION\" | awk '{print \$3\"|\"\$4}')|\$(whoami)|"
      "\$(for k in /etc/ssh/ssh_host_*_key.pub; do ssh-keygen -lf \"\$k\"; done | awk '{printf \"%s,\",\$2}')|SELESAI\")";
}

const perintahCopot = "sed -i '/ $tandaKunci\$/d' ~/.ssh/authorized_keys";

class Server {
  const Server({required this.alamat, required this.port, required this.akun, required this.sidik});
  final String alamat;
  final int port;
  final String akun;

  /// Sidik server yang diterima, bentuk `SHA256:...`.
  final List<String> sidik;

  Map<String, Object> toJson() => {'alamat': alamat, 'port': port, 'akun': akun, 'sidik': sidik};
  static Server fromJson(Map<String, dynamic> j) =>
      Server(alamat: j['alamat'] as String, port: j['port'] as int, akun: j['akun'] as String, sidik: (j['sidik'] as List).cast<String>());

  /// Membaca baris GRIPHUBUJI dari teks yang ditempel. tmux memotong baris panjang, jadi semua spasi dibuang dulu.
  static Server? dariTempelan(String teks) {
    final m = RegExp(r'GRIPHUBUJI\|([^|$]*)\|([^|]*)\|([^|$]+)\|([^|$]+)\|SELESAI').allMatches(teks.replaceAll(RegExp(r'\s'), '')).lastOrNull;
    if (m == null) return null;
    final sidik = m[4]!.split(',').where((s) => RegExp(r'^SHA256:[A-Za-z0-9+/]{43}$').hasMatch(s)).toList();
    if (sidik.isEmpty) return null;
    return Server(alamat: m[1]!, port: int.tryParse(m[2]!) ?? 22, akun: m[3]!, sidik: sidik);
  }
}
