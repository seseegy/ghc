/// Tautan `griphub-code://sambung?…` dari `griphub hp`, pasangan dari `tautan.ts`. Memuat kunci sekali pakai.
library;

import 'dart:convert';
import 'dart:typed_data';

const awalTautan = 'griphub-code://sambung?';

class Tautan {
  const Tautan({required this.alamat, required this.port, required this.akun, required this.jenisHost, required this.sidikHost, required this.nama, required this.sampai, required this.benih});
  final String alamat;
  final int port;
  final String akun, jenisHost;

  /// Base64 tanpa `=`.
  final String sidikHost;
  final String nama;

  /// Detik Unix.
  final int sampai;

  /// 32 byte kunci Ed25519 sekali pakai.
  final Uint8List benih;

  String get host => '$jenisHost $sidikHost';
  bool basi(DateTime kini) => kini.millisecondsSinceEpoch >= sampai * 1000;
  Tautan ke(String alamat, int port) => Tautan(alamat: alamat, port: port, akun: akun, jenisHost: jenisHost, sidikHost: sidikHost, nama: nama, sampai: sampai, benih: benih);

  static final _jenis = RegExp(r'^(?:ssh-ed25519|ecdsa-sha2-nistp256|ecdsa-sha2-nistp384|ecdsa-sha2-nistp521|ssh-rsa)$');
  static final _sidik = RegExp(r'^[A-Za-z0-9+/]{43}$');
  static final _akun = RegExp(r'^[^\s\x00-\x1f\x7f@:/-][^\s\x00-\x1f\x7f@:/]{0,63}$');
  static final _nama = RegExp(r'^(?=.*[A-Za-z0-9])[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$');
  static final _ip6 = RegExp(r'^(?=.*:.*:)[0-9A-Fa-f:.]{2,45}$');

  /// Nama host, IPv4, atau IPv6 tanpa kurung.
  static bool alamatSah(String s) => s.length <= 253 && (_nama.hasMatch(s) || _ip6.hasMatch(s));

  /// Pasangan dari `makeLink`. [benih] dalam base64url, seperti yang dikirim `pair.start`.
  static String susun({required String alamat, required int port, required String akun, required String jenisHost, required String sidikHost, required String nama, required int sampai, required String benih}) {
    String url(String s) => s.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    final q = {'v': '1', 'a': alamat, 'p': '$port', 'u': akun, 'h': jenisHost, 'f': url(sidikHost), 't': '$sampai', 'k': url(benih), 'n': nama};
    return awalTautan + q.entries.map((e) => '${e.key}=${Uri.encodeComponent(e.value)}').join('&');
  }

  /// Null: bukan tautan pairing, terpotong, atau dari versi yang belum dikenal. Batas waktunya diperiksa pemanggil.
  static Tautan? baca(String teks) {
    // Terminal dan papan klip sering menyisipkan baris baru di tengah tautan panjang.
    final s = teks.replaceAll(RegExp(r'\s+'), '');
    if (!s.startsWith(awalTautan) || s.length > 2000) return null;
    final Map<String, List<String>> q;
    try {
      q = Uri.parse('x:?${s.substring(awalTautan.length)}').queryParametersAll;
    } catch (_) {
      return null;
    }
    String satu(String k) => (q[k]?.length ?? 0) == 1 ? q[k]!.first : '';
    String biasa(String k) => satu(k).replaceAll('-', '+').replaceAll('_', '/');
    final port = RegExp(r'^\d{1,5}$').hasMatch(satu('p')) ? int.parse(satu('p')) : 0;
    final sampai = RegExp(r'^\d{9,11}$').hasMatch(satu('t')) ? int.parse(satu('t')) : 0;
    if (!RegExp(r'^[\w-]{43}$').hasMatch(satu('k'))) return null;
    final Uint8List benih;
    try {
      benih = base64.decode('${biasa('k')}=');
    } on FormatException {
      return null;
    }
    final nama = satu('n');
    final t = Tautan(alamat: satu('a'), port: port, akun: satu('u'), jenisHost: satu('h'), sidikHost: biasa('f'), nama: nama.length > 100 ? nama.substring(0, 100) : nama, sampai: sampai, benih: benih);
    final sah = satu('v') == '1' && alamatSah(t.alamat) && port >= 1 && port <= 65535 && _akun.hasMatch(t.akun) && _jenis.hasMatch(t.jenisHost) && _sidik.hasMatch(t.sidikHost) && sampai > 0 && benih.length == 32;
    return sah ? t : null;
  }
}
