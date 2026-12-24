/// Sisi HP dari pairing: menyambung dengan kunci sekali pakai di tautan, mencocokkan empat kata, lalu menyerahkan kunci
/// tetapnya. Urutannya sama dengan `klien-pairing.ts` di layanan.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import '../protokol/pesan.dart';
import '../protokol/sidik.dart';
import '../protokol/tautan.dart';
import 'jalur.dart';
import 'jalur_ssh.dart';
import 'server.dart';

enum GagalPairing { basi, beda, alamat, versi, lain }

class PairingGagal implements Exception {
  const PairingGagal(this.sebab, [this.teks]);
  final GagalPairing sebab;

  /// Kalimat dari server, kalau ada.
  final String? teks;
}

class HasilPairing {
  const HasilPairing({required this.tujuan, required this.perangkat, required this.namaHp, required this.namaServer});
  final Tujuan tujuan;
  final String perangkat, namaHp, namaServer;
}

class Pairing {
  Pairing(this.tautan, {required this.kunci, required this.namaHp, required this.bahasa, required this.versiApp, Pembuka Function(Tujuan)? pembuka}) : _pembuka = pembuka ?? ((t) => PembukaSsh(t, identitasSekali(tautan.benih), batas: const Duration(seconds: 15)));
  final Tautan tautan;

  /// Kunci publik tetap HP ini.
  final String kunci;
  final String namaHp, bahasa, versiApp;
  final Pembuka Function(Tujuan) _pembuka;

  Jalur? _jalur;
  Pembuka? _buka;
  final _pesan = StreamController<Isi>();
  late final _baca = StreamIterator(_pesan.stream);
  bool _batal = false;

  Tujuan get tujuan => Tujuan(alamat: tautan.alamat, port: tautan.port, akun: tautan.akun, host: tautan.host);

  /// [cocok] menampilkan empat kata dan selesai saat pengguna menjawab. [menunggu] dipanggil setelah HP ini setuju.
  Future<HasilPairing> jalankan({required Future<bool> Function(List<String> kata, String server) cocok, void Function()? menunggu}) async {
    if (tautan.basi(DateTime.now())) throw const PairingGagal(GagalPairing.basi);
    try {
      final buka = _buka = _pembuka(tujuan);
      final jalur = _jalur = await buka.buka();
      final sisa = BytesBuilder(copy: false);
      jalur.masuk.listen((d) {
        var dari = 0;
        for (var i = 0; i < d.length; i++) {
          if (d[i] != 10) continue;
          sisa.add(Uint8List.sublistView(d, dari, i));
          dari = i + 1;
          final b = sisa.takeBytes();
          if (b.isEmpty || b.first != 0x7b) continue;
          final Isi m;
          try {
            m = bacaServer(utf8.decode(b));
          } catch (_) {
            continue;
          }
          m['t'] == 'ping' ? _kirim(const {'t': 'pong'}) : _pesan.add(m);
        }
        if (dari < d.length) sisa.add(Uint8List.sublistView(d, dari));
      }, onDone: () => unawaited(_pesan.close()));

      final acak = heksa([for (var i = 0, r = Random.secure(); i < 32; i++) r.nextInt(256)]);
      _kirim({'t': 'pair.hello', 'id': 1, 'v': versiBahasa, 'app': versiApp, 'lang': bahasa, 'name': namaHp, 'commit': ikatan(acak, kunci)});
      final server = await _tunggu('pair.nonce');
      _kirim({'t': 'pair.reveal', 'id': 2, 'nonce': acak, 'key': kunci});
      await _tunggu('ok');
      final sekali = 'ssh-ed25519 ${base64.encode(identitasSekali(tautan.benih).toPublicKey().encode())}';
      final kata = empatKata(host: tautan.host, sekali: sekali, hp: kunci, acakHp: acak, acakServer: server['nonce']! as String);
      var setuju = false;
      Object? beda;
      final jawab = cocok(kata, server['nama']! as String).then((ok) {
        if (_batal) return;
        _kirim({'t': 'pair.same', 'id': 3, 'ok': ok});
        if (!ok) {
          beda = const PairingGagal(GagalPairing.beda);
          // Beri waktu penolakannya sampai ke server sebelum ditutup.
          Timer(const Duration(milliseconds: 400), batal);
          return;
        }
        setuju = true;
        menunggu?.call();
      });
      final Isi selesai;
      try {
        selesai = await _tunggu('pair.done');
      } catch (e) {
        throw beda ?? e;
      }
      if (!setuju) throw const PairingGagal(GagalPairing.lain);
      await jawab;
      return HasilPairing(tujuan: tujuan, perangkat: selesai['device']! as String, namaHp: selesai['name']! as String, namaServer: server['nama']! as String);
    } on PairingGagal {
      rethrow;
    } on KunciDitolak {
      // Baris sementaranya sudah dihapus: kodenya sudah dipakai atau sudah lewat waktunya.
      throw const PairingGagal(GagalPairing.basi);
    } on TidakSampai {
      throw const PairingGagal(GagalPairing.alamat);
    } on IdentitasBeda {
      throw const PairingGagal(GagalPairing.beda);
    } finally {
      _jalur?.tutup();
    }
  }

  void _kirim(Isi m) => _jalur?.kirim(utf8.encode('${tulisHp(m)}\n'));

  Future<Isi> _tunggu(String t) async {
    while (await _baca.moveNext()) {
      final m = _baca.current;
      if (m['t'] == 'error') {
        final teks = m['text'] as String?;
        throw PairingGagal(
            switch ((m['code'], m['kind'])) {
              ('version', _) => GagalPairing.versi,
              ('pair', 'differs' || 'refused') => GagalPairing.beda,
              ('pair', _) => GagalPairing.basi,
              _ => GagalPairing.lain,
            },
            teks);
      }
      if (m['t'] == t) return m;
    }
    throw const PairingGagal(GagalPairing.lain);
  }

  void batal() {
    _batal = true;
    _buka?.batal();
    _jalur?.tutup();
  }
}
