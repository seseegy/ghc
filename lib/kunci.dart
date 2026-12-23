/// Kunci P-256 dari chip HP untuk dartssh2, dan baris yang ditempel di server.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dartssh2/dartssh2.dart';

const jenisKunci = 'ecdsa-sha2-nistp256';
const tandaKunci = 'griphub-uji-tahap0';

/// Satu-satunya perintah yang boleh dijalankan kunci uji: memantulkan apa yang dikirim, paling lama dua jam.
const perintahUji = 'timeout 7200 cat';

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

/// Alamat yang hanya berlaku di dalam jaringan server: privat, CGNAT dan Tailscale, link-local, loopback.
const _polaInternal = '""|10.*|127.*|169.254.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[01].*|100.6[4-9].*|100.[7-9][0-9].*|100.1[01][0-9].*|100.12[0-7].*|::1|[fF][cCdD]*:*|[fF][eE][89abAB]*:*';

/// Satu perintah untuk server. Hanya menambah satu baris di akhir berkas; kunci lain tidak dibaca ulang atau diubah.
///
/// Di balik NAT server hanya mengenal IP internalnya. Kalau alamat dari SSH ternyata internal, IP publiknya ditanyakan ke
/// layanan luar, paling lama 4 detik masing-masing. Kalau tetap tidak ketahuan, alamatnya kosong dan diketik di app.
String perintahPasang(Uint8List titik, DateTime kini) {
  final baris = barisKunci(titik, kini);
  return "(umask 077; mkdir -p ~/.ssh; f=~/.ssh/authorized_keys; touch \"\$f\"; "
      "[ -z \"\$(tail -c1 \"\$f\")\" ] || echo >> \"\$f\"; "
      "grep -qF '${kunciPublik(titik)}' \"\$f\" || echo '$baris' >> \"\$f\"; "
      "a=\$(echo \"\$SSH_CONNECTION\" | awk '{print \$3}'); a=\${a#::ffff:}; "
      "for u in https://api.ipify.org https://icanhazip.com; do "
      "case \"\$a\" in $_polaInternal) a=\$(curl -4fsS -m 4 \$u 2>/dev/null || wget -4qO- -T 4 -t 1 \$u 2>/dev/null); "
      "echo \"\$a\" | grep -qxE '[0-9]{1,3}([.][0-9]{1,3}){3}' || a= ;; esac; done; "
      "echo \"GRIPHUBUJI|\$a|\$(echo \"\$SSH_CONNECTION\" | awk '{print \$4}')|\$(whoami)|"
      "\$(for k in /etc/ssh/ssh_host_*_key.pub; do ssh-keygen -lf \"\$k\"; done | awk '{printf \"%s,\",\$2}')|SELESAI\")";
}

/// Alamat yang tidak bisa dicapai HP dari luar jaringan server.
bool alamatInternal(String alamat) {
  final ip = InternetAddress.tryParse(alamat);
  if (ip == null) return alamat == 'localhost' || alamat.endsWith('.local');
  final b = ip.rawAddress;
  if (ip.type == InternetAddressType.IPv6) return ip.isLoopback || ip.isLinkLocal || (b[0] & 0xfe) == 0xfc;
  return b[0] == 10 || b[0] == 127 || (b[0] == 169 && b[1] == 254) || (b[0] == 192 && b[1] == 168) || (b[0] == 172 && b[1] >> 4 == 1) || (b[0] == 100 && b[1] >> 6 == 1);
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
