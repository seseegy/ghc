// Pesan yang ditulis di HP tidak pernah hilang dan tidak pernah terkirim dua kali, walau app dimatikan di titik mana pun.
@Timeout(Duration(minutes: 4))
library;

import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:griphub_code/data/simpanan.dart';
import 'package:griphub_code/keadaan/susunan.dart';
import 'package:griphub_code/protokol/kode.dart';
import 'package:griphub_code/protokol/pesan.dart';
import 'package:griphub_code/sambungan/penghubung.dart';

import 'alat/hp_uji.dart';
import 'alat/panggung.dart';

late Panggung p;
late KunciUji kunci;
late HpUji hp;
var _n = 0;

const kirim = {'prompt', 'chat.new'};
bool ack(Kabar k, String tahap) => k is KabarPesan && k.pesan.any((m) => m['t'] == 'prompt.ack' && m['stage'] == tahap);

/// Titik mati: app dimatikan saat [siapkan] menyelesaikan completer-nya.
final titik = <String, void Function(Completer<void> mati)>{
  'tersimpan, belum dikirim': (c) => hp.hub.saatKirim = (m) {
        if (!kirim.contains(m['t'])) return true;
        if (!c.isCompleted) c.complete();
        return false;
      },
  'terkirim, jawabannya tidak sempat tiba': (c) {
    var sudah = false;
    hp.hub
      ..saatKirim = (m) {
        if (kirim.contains(m['t'])) {
          sudah = true;
          Timer(const Duration(milliseconds: 400), () => c.isCompleted ? null : c.complete());
        }
        return true;
      }
      ..saatTiba = (_) => !sudah;
  },
  'disimpan server': (c) => hp.hub.saatTiba = (k) {
        if (ack(k, 'saved')) scheduleMicrotask(() => c.isCompleted ? null : c.complete());
        return !c.isCompleted;
      },
  'dibaca agent, entrinya belum tiba': (c) => hp.hub.saatTiba = (k) {
        if (ack(k, 'read')) scheduleMicrotask(() => c.isCompleted ? null : c.complete());
        return !c.isCompleted;
      },
};

Future<int> sampaiKeAgent(String teks) async => (((await p.minta('calls'))['users'] as List).cast<String>().where((u) => u.contains(teks))).length;

void main() {
  if (tanpaPanggung != null) return test('kotak keluar', () {}, skip: tanpaPanggung);
  setUpAll(() async {
    p = await Panggung.buka({'limits': {'turns': 8, 'chats': 60}});
    kunci = KunciUji.buat();
    hp = await HpUji.buat(p, kunci);
    await hp.tersambung();
  });
  tearDownAll(() async {
    await hp.tutup();
    await p.tutup();
    kunci.buang();
  });

  for (final MapEntry(key: nama, value: pasang) in titik.entries) {
    for (final chatBaru in [true, false]) {
      test('dimatikan saat $nama (${chatBaru ? 'chat baru' : 'chat lama'})', () async {
        final teks = 'pesan-${++_n}-x';
        String? chat;
        if (!chatBaru) {
          final r = await hp.baru('pembuka $_n');
          await r.selesai();
          await sampai('kotak keluar kosong', () => hp.s.keluar.isEmpty);
          chat = r.chat;
        }
        final mati = Completer<void>();
        pasang(mati);
        if (chatBaru) {
          unawaited(hp.baru(teks));
        } else {
          final r = hp.s.ruang[chat]!..tulisan.text = teks;
          unawaited(r.kirim());
          expect(r.tulisan.text, isEmpty);
        }
        await mati.future.timeout(const Duration(seconds: 10));
        await hp.matikan();
        await hp.nyala();
        await hp.tersambung();
        await sampai('kotak keluar kosong', () => hp.s.keluar.isEmpty);
        List<String> punya() => [for (final b in hp.s.baris.values) if (chatBaru ? b.judul == teks : b.chat == chat) b.chat];
        // Judulnya baru ada setelah server mencatat pesannya, sesaat setelah kabar "dibaca".
        await sampai('chatnya ada di daftar', () => punya().isNotEmpty);
        final r = hp.s.buka(punya().first)..lihat();
        await r.selesai(ke: chatBaru ? 1 : 2);
        expect(punya(), hasLength(1), reason: 'chatnya tetap satu');
        expect(r.isi.where((b) => b.k == 'user' && b.teks == teks), hasLength(1));
        expect(await sampaiKeAgent(teks), 1);
        expect(r.tulisan.text, isEmpty, reason: 'drafnya tidak muncul lagi');
        expect(r.k.lompat, 0);
      });
    }
  }

  test('mati sebelum masuk kotak keluar: tulisannya masih ada sebagai draf', () async {
    final r = await hp.baru('chat draf');
    await r.selesai();
    r.tulisan.text = 'belum dikirim';
    r.tinggalkan();
    await hp.simpanan.siram();
    final chat = r.chat!;
    await hp.matikan();
    await hp.nyala();
    await hp.tersambung();
    final b = hp.s.buka(chat);
    await sampai('draf kembali', () => b.tulisan.text == 'belum dikirim');
    expect(b.isi.any((x) => x.k == 'text'), true, reason: 'isi chat terbaca dari HP sebelum server menjawab');
  });

  test('ditulis selama putus: urutannya tetap, juga pesan kedua untuk chat yang belum ada', () async {
    hp.hub.jaringan(ada: false);
    await sampai('putus', () => !hp.s.tersambung);
    final r = await hp.baru('satu-putus', tunggu: false);
    await r.kirim('dua-putus');
    await r.kirim('tiga-putus');
    expect([for (final b in r.hidup) if (b is BarangPesan) (b.teks, b.keadaan)], [for (final x in ['satu', 'dua', 'tiga']) ('$x-putus', KeadaanPesan.tertahan)]);
    // Dimatikan juga selama putus.
    await hp.matikan();
    await hp.nyala();
    await hp.tersambung();
    await sampai('kotak keluar kosong', () => hp.s.keluar.isEmpty);
    final chat = hp.s.baris.values.singleWhere((b) => b.judul == 'satu-putus').chat;
    final b = hp.s.buka(chat)..lihat();
    await sampai('ketiganya masuk', () => b.isi.where((x) => x.k == 'user').length == 3 && b.diam);
    expect([for (final x in b.isi) if (x.k == 'user') x.teks], ['satu-putus', 'dua-putus', 'tiga-putus']);
  });

  test('menarik pesan pembuka chat baru tidak membuat pesan berikutnya yatim', () async {
    hp.hub.jaringan(ada: false);
    await sampai('putus', () => !hp.s.tersambung);
    final r = await hp.baru('pembuka-ditarik', tunggu: false);
    final b = r.hidup.whereType<BarangPesan>().single;
    expect(b.keadaan, KeadaanPesan.tertahan);
    await r.tarik(b, ubah: true);
    expect(hp.s.keluar, isEmpty);
    r.tulisan.text = 'pengganti';
    await r.kirim();
    expect(hp.s.keluar.single.chat, isNull);
    expect(r.chat, isNull);
    hp.hub.jaringan(ada: true, berganti: true);
    await hp.tersambung();
    await sampai('kotak keluar kosong', () => hp.s.keluar.isEmpty);
    await sampai('chat pengganti ada', () => hp.s.baris.values.any((x) => x.judul == 'pengganti'));
    final baru = hp.s.baris.values.singleWhere((x) => x.judul == 'pengganti');
    final room = hp.s.buka(baru.chat)..lihat();
    await room.selesai();
    expect(room.isi.where((x) => x.k == 'user').map((x) => x.teks), ['pengganti']);
    expect(await sampaiKeAgent('pembuka-ditarik'), 0);
  });

  test('pesan tersangkut dari app lama, tanpa folder: tidak pernah hilang diam-diam', () async {
    await hp.matikan();
    await hp.nyala(sambung: false);
    // Ditulis app lama setelah pembukanya ditarik: menunjuk chat yang tidak pernah ada, tanpa folder.
    await hp.simpanan.simpanKeluar(Pesanan(ref: 'h_yatim', chat: 'baru:h_hilang', teks: 'teks-tersangkut', dibuat: 1));
    // Dibuka dua kali tanpa pernah dilihat, misalnya oleh pengingat di belakang.
    for (var i = 0; i < 2; i++) {
      await hp.matikan();
      await hp.nyala();
      await hp.tersambung();
      expect(hp.s.keluar, isEmpty, reason: 'tidak menahan penjaga sambungan');
      expect([for (final x in hp.s.tersangkut) x.teks], ['teks-tersangkut']);
    }
    expect([for (final x in hp.s.ambilTersangkut()) x.teks], ['teks-tersangkut']);
    expect(hp.s.tersangkut, isEmpty);
    await hp.matikan();
    await hp.nyala();
    await hp.tersambung();
    expect(hp.s.tersangkut, isEmpty, reason: 'sudah kembali ke kolom tulis');
    expect(await sampaiKeAgent('teks-tersangkut'), 0, reason: 'tidak terkirim sendiri');
  });

  test('folder dipakai chat lain: ditolak, lalu diteruskan atas izin pengguna', () async {
    await p.naskah([('lama-sekali', [{'text': 'pelan-pelan saja ' * 40, 'paceMs': 60}])]);
    final a = await hp.baru('lama-sekali');
    await sampai('menulis', () => a.k.hidup.fase == 'writing' || a.k.tulisan.isNotEmpty);
    final b = await hp.baru('nyela', tunggu: false);
    await sampai('ditolak', () => b.galat?.kode == Kode.folderDipakai);
    expect(hp.s.keluar.where((x) => x.teks == 'nyela'), isEmpty);
    expect((await hp.simpanan.keluar()).where((x) => x.teks == 'nyela'), isEmpty);
    await b.tetapKirim();
    await b.selesai();
    a.henti();
    await a.selesai();
    expect(Ringkasan(a.isi.lastWhere((x) => x.k == 'turn').j).dihentikan, true);
  });

  test('menyusul, antre, ditarik, dan dikembalikan saat dihentikan', () async {
    await p.naskah([('kerja-panjang', [{'text': 'pelan ' * 60, 'paceMs': 60}])]);
    final r = await hp.baru('kerja-panjang');
    await sampai('menulis', () => r.k.tulisan.isNotEmpty);
    r.cara = 'queue';
    await r.kirim('nanti-saja');
    await sampai('antre di server', () => r.k.antrean.any((a) => a.teks == 'nanti-saja'));
    final antre = r.hidup.whereType<BarangPesan>().singleWhere((b) => b.teks == 'nanti-saja');
    expect(antre.keadaan, KeadaanPesan.antre);
    await r.tarik(antre, ubah: true);
    expect(r.tulisan.text, 'nanti-saja');
    expect(r.hidup.whereType<BarangPesan>(), isEmpty);
    r.tulisan.clear();
    r.cara = 'steer';
    await r.kirim('susulan');
    await sampai('sampai di server', () => r.k.antrean.any((a) => a.teks == 'susulan'));
    r.henti();
    await sampai('kembali ke kolom tulis', () => r.tulisan.text == 'susulan');
    await r.selesai();
    await sampai('kotak keluar kosong', () => hp.s.keluar.isEmpty);
    expect(await sampaiKeAgent('nanti-saja'), 0);
  });

  test('server menyala ulang di tengah giliran: terputus, lalu Lanjutkan', () async {
    await p.naskah([('akan-putus', [{'text': 'pelan ' * 60, 'paceMs': 60}, {'text': 'sambungannya'}])]);
    final r = await hp.baru('akan-putus');
    await sampai('menulis', () => r.k.tulisan.isNotEmpty);
    await p.minta('down', {'signal': 'SIGKILL'});
    await p.minta('up');
    await hp.tersambung();
    await sampai(() => 'terputus; ${r.k.hidup.fase}', () => r.k.hidup.fase == 'cut');
    await p.naskah([]);
    await r.lanjutkan();
    await sampai('selesai', () => r.diam && r.terakhir.isNotEmpty);
    expect(r.k.lompat, 0);
  });

  test('dicabut: pesan yang belum terkirim diberikan, dan simpanan bisa dikosongkan sampai ke berkasnya', () async {
    hp.hub.jaringan(ada: false);
    await sampai('putus', () => !hp.s.tersambung);
    await hp.baru('jangan-hilang', tunggu: false);
    await p.minta('revoke', {'device': hp.hasil.perangkat});
    hp.hub.jaringan(ada: true, berganti: true);
    await sampai('dicabut', () => hp.tertahan != null);
    expect(hp.tertahan, ['jangan-hilang']);
    await hp.simpanan.hapusSemua();
    expect(await hp.simpanan.chat(), isEmpty);
    expect(await hp.simpanan.keluar(), isEmpty);
    expect(await hp.simpanan.server(), isNull);
  });

  test('entri yang datang lagi tidak menggandakan, dan yang lama dipangkas', () async {
    final s = hp.simpanan;
    for (var i = 0; i < 260; i++) {
      s.simpanEntri('c', 'e${i.toString().padLeft(7, '0')}', '{"t":"entry","chat":"c","e":"e${i.toString().padLeft(7, '0')}","up":null,"at":$i,"v":[{"k":"text","md":"**$i**"}]}');
    }
    s
      ..simpanEntri('c', 'e0000259', '{"t":"entry","chat":"c","e":"e0000259","up":null,"at":1,"v":[{"k":"text","md":"baru"}]}')
      ..rapikanEntri('c');
    var x = await s.entri('c');
    expect(x.entri, hasLength(Simpanan.entriPerChat));
    expect(x.entri.last.isi.single.md, 'baru');
    s.potong('c', 'e0000100');
    x = await s.entri('c');
    expect(x.entri.last.e, 'e0000100');
    s.potong('c', null);
    expect((await s.entri('c')).entri, isEmpty);
  });
}
