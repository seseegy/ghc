/// Cara setiap barang di chat digambar.
library;

import 'dart:async';
import 'dart:math';

import 'package:flutter/gestures.dart';
import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bahasa/teks.dart';
import '../keadaan/gambar.dart';
import '../keadaan/susunan.dart';
import '../keadaan/uraian.dart';
import '../laporan.dart';
import '../layar/berkas.dart' show sebutanBerkas;
import '../protokol/bentuk.dart' show Isi;
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'kode.dart';
import 'lampiran.dart';
import 'pewarna.dart';
import 'diagram.dart';
import 'gambar_jauh.dart';
import 'pikiran.dart';
import 'pratinjau.dart';
import 'rel.dart';
import 'rumus.dart';
import 'salin.dart';
import 'tekan.dart';
import 'tombol.dart';

/// Yang bisa dilakukan dari isi chat. Kosong berarti sedang tidak bisa.
class AksiChat {
  const AksiChat({this.bukaLangkah, this.tukar, this.tinjau, this.perbaiki, this.pesan, this.tautan, this.pilihan, this.bungkus, this.subagent, this.bukaAgent, this.saatGagal, this.pemuat, this.chat, this.gambar, this.berkas, this.rincian, this.izinkan, this.sudahDiizinkan, this.pratinjau});

  /// Judul dan status tautan di bawah jawaban. Null: servernya belum bisa.
  final AksiTautan? pratinjau;

  /// `ringkas`, `sedang`, atau `lengkap`.
  final String Function()? rincian;
  bool get lengkap => rincian?.call() == 'lengkap';

  /// Mengizinkan satu perintah untuk satu jadwal, dan apakah itu sudah dilakukan.
  final void Function(String jadwal, String izin)? izinkan;
  final bool Function(String jadwal, String izin)? sudahDiizinkan;

  /// Membuka berkas yang disebut di jawaban, misalnya `src/bayar.ts:12`.
  final ValueChanged<String>? berkas;
  bool get bisaBerkas => berkas != null && (pemuat?.server.bisa.contains('read') ?? false);

  /// Null, atau servernya belum bisa: yang tampil hanya jumlah gambarnya.
  final PemuatGambar? pemuat;
  final String Function()? chat;
  final void Function(List<AsalGambar> semua, int ke, String? judul)? gambar;
  final ValueChanged<BarangLangkah>? bukaLangkah;
  final ValueChanged<String>? tukar;
  final ValueChanged<String?>? tinjau;
  final VoidCallback? perbaiki;
  final ValueChanged<BarangPesan>? pesan;
  final ValueChanged<String>? tautan;

  /// Menu untuk satu barang: salin, pilih teks, dan fork.
  final ValueChanged<Barang>? pilihan;

  /// Mematahkan baris panjang satu blok kode, atau mengembalikannya.
  final ValueChanged<String>? bungkus;
  final VoidCallback? subagent;

  /// Membuka pekerjaan satu subagent. Null: servernya belum bisa.
  final void Function(String id, String judul)? bukaAgent;

  /// Yang dipilih di bawah galat atau undo: `ulang`, `model`, `ringkas`, `kredit`, atau `redo`.
  final ValueChanged<String>? saatGagal;
}

class GambarBarang extends StatelessWidget {
  const GambarBarang(this.b, {super.key, required this.sebelum, required this.sesudah, required this.aksi, required this.samping, this.baru = false, this.putus = false, required this.buka});
  final Barang b;

  /// Tetangganya, untuk menentukan sambungan garis rel.
  final Barang? sebelum, sesudah;
  final AksiChat aksi;
  final Samping Function(String kunciBlok) samping;
  final bool baru, putus;
  final Set<String> buka;

  static bool _bergaris(Barang? x) => x != null && !x.lepas;

  /// Kalau satu barang gagal digambar, tulisan polosnya yang tampil, bukan layar kosong.
  @override
  Widget build(BuildContext context) {
    try {
      return _gambar(context);
    } catch (e, s) {
      Lingkup.baca(context).catatGalat(e, s, 'chat');
      return Bermasalah(teks: polos(b));
    }
  }

  static String? polos(Barang b) => switch (b) {
        BarangPesan() => b.teks,
        BarangLangkah() => b.judul,
        BarangBlok() => b.blok.polos,
        BarangKode() => b.baris.join('\n'),
        BarangPikiran() => b.teks,
        BarangKabar() => b.teks,
        _ => null,
      };

  Widget _gambar(BuildContext context) {
    final b = this.b;
    if (b is BarangPesan) return _pesan(context, b);
    if (b is BarangTanda) return _tanda(context, b);
    final biasa = putus ? Garis.putus : Garis.biasa;
    final atas = _bergaris(sebelum) ? (sebelum is BarangLangkah && (sebelum! as BarangLangkah).keadaan == KeadaanLangkah.jalan && b is! BarangLangkah ? Garis.jalan : biasa) : Garis.tiada;
    final bawah = (sesudah?.lepas ?? false) ? Garis.tiada : biasa;
    return switch (b) {
      BarangLangkah() => _langkah(context, b, atas, bawah),
      BarangLipat() => _lipat(context, b, atas, bawah),
      BarangBlok() => BarisRel(
          atas: atas,
          bawah: bawah,
          masuk: baru,
          child: Padding(padding: EdgeInsets.only(top: b.awal ? 10 : _jarakAtas(b.blok), bottom: b.akhir && !_sambungTeks(sesudah) ? 12 : _jarakBawah(b.blok)), child: BlokTulisan(b.blok, aksi: aksi, onTahan: _tahan(b))),
        ),
      BarangKode() => BarisRel(atas: atas, bawah: bawah, child: _kode(context, b)),
      BarangPikiran() => _pikiran(context, b, atas, bawah),
      BarangKabar() => _kabar(context, b, atas, bawah),
      BarangHasil() => _hasil(context, b, atas, bawah),
      BarangPesan() || BarangTanda() => const SizedBox(),
    };
  }

  bool _sambungTeks(Barang? x) => x is BarangKode || (x is BarangBlok && !x.awal);
  VoidCallback? _tahan(Barang b) => aksi.pilihan == null ? null : () => aksi.pilihan!(b);
  static double _jarakAtas(Blok b) => switch (b) { Judul() => 10, Butiran() => 2, Kutipan() || BlokGambar() || Tabel() || BlokDiagram() || BlokRumus() => 8, _ => 4 };
  static double _jarakBawah(Blok b) => switch (b) { Butiran() => 2, Judul() => 2, _ => 6 };

  Widget _tanda(BuildContext context, BarangTanda b) {
    final w = context.w, t = context.t, baru = b.hari == null, warna = baru ? w.tautan : w.redup;
    Widget garis() => Expanded(child: Container(height: 1, color: baru ? w.tautan.withValues(alpha: .5) : w.garis));
    return Semantics(
      header: true,
      child: Padding(
        padding: EdgeInsets.fromLTRB(20, sebelum == null ? 12 : 18, 20, sesudah is BarangPesan ? 0 : 10),
        child: Row(children: [
          garis(),
          Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Text(baru ? t.baruSejak : t.hariTanda(b.hari!, Berjalan.kiniServer), style: Huruf.kecil.copyWith(color: warna, fontWeight: baru ? FontWeight.w600 : null))),
          garis(),
        ]),
      ),
    );
  }

  // --- pesanmu ---
  Widget _pesan(BuildContext context, BarangPesan b) {
    final w = context.w, t = context.t;
    final penuh = b.keadaan == KeadaanPesan.terkirim || b.keadaan == KeadaanPesan.mengirim;
    final panjang = b.teks.length > 1200 && !buka.contains(b.kunci);
    final teks = panjang ? '${b.teks.substring(0, 1000).trimRight()}…' : b.teks;
    final ket = switch (b.keadaan) {
      KeadaanPesan.tertahan => t.pesanTahan,
      KeadaanPesan.menyusul => t.pesanMenyusul,
      KeadaanPesan.antre => t.pesanAntre,
      _ => b.persen == null ? null : t.mengunggah(b.persen!),
    };
    final bisa = aksi.pesan != null && (b.keadaan != KeadaanPesan.terkirim && b.keadaan != KeadaanPesan.mengirim);
    final gelembung = Container(
      constraints: const BoxConstraints(minWidth: 64),
      padding: const EdgeInsets.fromLTRB(18, 12, Letak.kanan, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_deret(b.asal, null, kanan: true) case final d?) Padding(padding: EdgeInsets.only(top: 2, bottom: teks.isEmpty && b.berkas.isEmpty ? 2 : 8), child: d) else if (b.gambar > 0) Text(t.gambar(b.gambar), style: Huruf.kecil.w(w.redup)),
          for (final f in b.berkas) Padding(padding: EdgeInsets.only(bottom: teks.isEmpty && f == b.berkas.last ? 0 : 6), child: CipBerkas(f.nama, f.ukuran)),
          if (teks.isNotEmpty) Text(teks, style: Huruf.isi.w(w.teks)),
          if (panjang) Text(t.bukaSemua, style: Huruf.kecil.copyWith(color: w.tautan, fontWeight: FontWeight.w600)),
          if (ket != null) Padding(padding: const EdgeInsets.only(top: 2), child: Text(ket, style: Huruf.kecil.w(w.redup))),
        ],
      ),
    );
    final isi = Align(
      alignment: Alignment.centerRight,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: min(MediaQuery.sizeOf(context).width - 60, 300)),
        child: Tekan(
          tombol: bisa || panjang,
          skala: bisa || panjang ? .985 : 1,
          onTap: bisa ? () => aksi.pesan!(b) : (panjang ? () => aksi.tukar?.call(b.kunci) : null),
          onLongPress: _tahan(b),
          // Begitu server menyimpannya, garis putusnya menjadi gelembung penuh.
          child: TweenAnimationBuilder(
            tween: Tween(end: penuh ? 1.0 : 0.0),
            duration: context.lama(const Duration(milliseconds: 240)),
            child: gelembung,
            builder: (_, x, anak) => CustomPaint(
              foregroundPainter: x == 1 ? null : _TepiPutus(w.redup.withValues(alpha: w.redup.a * (1 - x))),
              child: DecoratedBox(decoration: BoxDecoration(color: w.tombol.withValues(alpha: x), borderRadius: const BorderRadius.horizontal(left: Sudut.kartu)), child: anak),
            ),
          ),
        ),
      ),
    );
    return Semantics(
      container: true,
      label: t.aPesanmu,
      child: Padding(
        padding: EdgeInsets.only(top: sebelum == null ? 12 : 16, bottom: sesudah is BarangPesan ? 0 : 12),
        child: switch ((baru ? PudarMasuk(geser: 40, lama: Gerak.kirim, child: isi) : isi, b.jadwal)) {
          (final x, null) => x,
          (final x, final j?) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
              x,
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 6, Letak.kanan, 0),
                child: Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                  GambarIkon(Ikon.jam, ukuran: 14, warna: w.redup),
                  const SizedBox(width: 6),
                  Flexible(child: Text(t.dikirimTerjadwal(t.jamWib(j.pada)), textAlign: TextAlign.right, style: Huruf.kecil.w(w.redup))),
                ]),
              ),
            ]),
        },
      ),
    );
  }

  Widget? _deret(List<AsalGambar> l, String? judul, {bool kanan = false}) {
    final p = aksi.pemuat;
    if (l.isEmpty || p == null || aksi.gambar == null || !p.bisa) return null;
    return DeretGambar(l, pemuat: p, chat: aksi.chat!(), kanan: kanan, onBuka: (i) => aksi.gambar!(l, i, judul));
  }

  // --- langkah ---
  Widget _langkah(BuildContext context, BarangLangkah b, Garis atas, Garis bawah) {
    final w = context.w, t = context.t;
    final jalan = b.keadaan == KeadaanLangkah.jalan;
    final samping = switch (b.keadaan) {
      KeadaanLangkah.ditolak => t.ditolak,
      KeadaanLangkah.dihentikan => t.dihentikan,
      KeadaanLangkah.jalan => null,
      _ => b.samping.isEmpty && b.keadaan == KeadaanLangkah.gagal ? t.gagal : b.samping,
    };
    final butir = switch (b.keadaan) {
      KeadaanLangkah.jalan => Butir.jalan,
      KeadaanLangkah.gagal => Butir.gagal,
      KeadaanLangkah.ditolak || KeadaanLangkah.dihentikan => Butir.putus,
      KeadaanLangkah.menunggu => Butir.diam,
      KeadaanLangkah.selesai => b.alat == 'subagent' ? Butir.subagent : (b.alat == 'job' ? Butir.latar : Butir.selesai),
    };
    final ekor = jalan ? ekorKeluaran(b.keluaran, switch (aksi.rincian?.call()) { 'ringkas' => 0, 'lengkap' => 12, _ => 4 }) : const <String>[];
    final judul = b.jumlah > 1 ? t.membacaBerkas(b.jumlah) : b.judul;
    final gabung = b.jumlah > 1;
    final tap = gabung ? (aksi.tukar == null ? null : () => aksi.tukar!(b.kunci)) : !b.bisaDibuka || aksi.bukaLangkah == null ? (b.alat == 'subagent' && jalan ? aksi.subagent : null) : () => aksi.bukaLangkah!(b);
    return BarisRel(
      butir: butir,
      atas: atas,
      bawah: jalan ? Garis.jalan : bawah,
      masuk: baru,
      child: Tekan(
        onTap: tap,
        tombol: tap != null,
        petunjuk: gabung ? (b.terbuka ? t.lipat : t.bukaDaftar) : null,
        skala: .985,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _barisJudul(
                context,
                judul,
                warna: jalan ? w.teks : w.redup,
                panah: gabung ? b.terbuka : null,
                kanan: jalan ? (b.mulai == null ? null : Berjalan(b.mulai!, (ms) => Text(t.lama(ms), style: Huruf.monoKecil.w(w.gelap ? w.inti : w.tautan)))) : (samping == null || samping.isEmpty ? null : Text(samping, textAlign: TextAlign.right, style: Huruf.monoKecil.w(b.keadaan == KeadaanLangkah.gagal ? w.gagal : w.redup))),
              ),
              if (b.arahan != null && b.arahan!.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 2), child: Text('“${b.arahan}”', style: Huruf.kecil.w(w.redup))),
              if (b.dilewati) Padding(padding: const EdgeInsets.only(top: 2), child: Text(t.langkahDilewati, style: Huruf.kecil.w(w.tanya))),
              if (_deret(b.gambar, b.jumlah > 1 ? null : b.judul) case final d?) Padding(padding: const EdgeInsets.only(top: 8, bottom: 4), child: d),
              if (ekor.isNotEmpty)
                Container(
                  margin: const EdgeInsets.only(top: 7.5, bottom: 4),
                  padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
                  decoration: BoxDecoration(color: w.kartu, borderRadius: Sudut.diRel),
                  child: Text.rich(warnaiKeluaran(ekor, w, akhirTerang: true), maxLines: aksi.lengkap ? 16 : 6, overflow: TextOverflow.ellipsis, style: Huruf.monoKecil),
                ),
            ],
          ),
        ),
      ),
    );
  }

  static Widget _barisJudul(BuildContext context, String judul, {required Color warna, Widget? kanan, bool? panah, TextStyle gaya = Huruf.isi}) => Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (panah == null)
            Expanded(child: Text(judul, maxLines: 2, overflow: TextOverflow.ellipsis, style: gaya.w(warna)))
          else
            Expanded(
              child: Row(children: [
                Flexible(child: Text(judul, maxLines: 2, overflow: TextOverflow.ellipsis, style: gaya.w(warna))),
                const SizedBox(width: 6),
                RotatedBox(quarterTurns: panah ? 2 : 0, child: const GambarIkon(Ikon.bawah, ukuran: 14)),
              ]),
            ),
          if (kanan != null) ...[
            const SizedBox(width: 12),
            ConstrainedBox(constraints: const BoxConstraints(maxWidth: 130), child: Padding(padding: const EdgeInsets.only(top: 3), child: kanan)),
          ],
        ],
      );

  Widget _lipat(BuildContext context, BarangLipat b, Garis atas, Garis bawah) {
    final w = context.w, t = context.t;
    return BarisRel(
      butir: b.gagal ? Butir.diam : Butir.selesai,
      atas: atas,
      bawah: bawah,
      masuk: baru,
      child: Tekan(
        onTap: aksi.tukar == null ? null : () => aksi.tukar!(b.kunci),
        skala: .985,
        petunjuk: b.terbuka ? t.lipat : t.bukaLangkah,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Row(
            children: [
              Expanded(
                child: Row(children: [
                  Flexible(child: Text(t.langkah(b.jumlah), style: Huruf.isi.w(w.redup))),
                  const SizedBox(width: 6),
                  RotatedBox(quarterTurns: b.terbuka ? 2 : 0, child: const GambarIkon(Ikon.bawah, ukuran: 14)),
                ]),
              ),
              if (b.ms != null) Text(t.lama(b.ms!), style: Huruf.monoKecil.w(w.redup)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _pikiran(BuildContext context, BarangPikiran b, Garis atas, Garis bawah) {
    final w = context.w, t = context.t;
    final terbuka = buka.contains(b.kunci) != (aksi.lengkap && !b.jalan);
    final g = b.gulungan;
    return BarisRel(
      butir: b.jalan ? Butir.jalan : Butir.diam,
      atas: atas,
      bawah: b.jalan ? Garis.jalan : bawah,
      masuk: baru,
      child: Tekan(
        onTap: b.teks.isEmpty || b.jalan || aksi.tukar == null ? null : () => aksi.tukar!(b.kunci),
        tombol: b.teks.isNotEmpty && !b.jalan,
        onLongPress: b.teks.isEmpty ? null : _tahan(b),
        skala: .985,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(b.jalan || b.ms < 1000 ? t.berpikir : t.berpikirLama(t.lama(b.ms)), style: Huruf.isi.w(b.jalan ? w.teks : w.redup)),
              if (terbuka)
                for (final x in uraikan(b.teks.trim())) Padding(padding: EdgeInsets.only(top: _jarakAtas(x), bottom: _jarakBawah(x) / 2), child: BlokTulisan(x, aksi: aksi, gaya: Huruf.kecil, warna: w.redup)),
              if (!terbuka && g != null && b.teks.trim().isNotEmpty) JendelaPikiran(g, b.teks.replaceAll('**', '').replaceAll(RegExp(r'\n{2,}'), '\n').trim(), jalan: b.jalan),
            ],
          ),
        ),
      ),
    );
  }

  // --- kabar di rel ---
  /// Pertanyaan agent dan jawabannya, seperti yang dibaca agent.
  Widget _dijawab(BuildContext context, Isi x) {
    final w = context.w, t = context.t;
    final semua = (x['items']! as List).cast<Isi>();
    final utuh = x['said'] as String? ?? (x['none'] == true ? t.tidakDijawab : null);
    Widget jawab(String s, {bool redup = false}) => Text(s, style: Huruf.isi.copyWith(color: redup ? w.redup : w.teks, fontWeight: redup ? null : FontWeight.w600));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(t.agentBertanya, style: Huruf.isi.w(w.redup)),
        for (final s in semua) ...[
          Padding(padding: const EdgeInsets.only(top: 6), child: Text(s['q']! as String, style: Huruf.kecil.w(w.redup))),
          if (utuh == null) switch ([...(s['a']! as List).cast<String>(), ?s['own'] as String?].join(', ')) { '' => jawab(t.dilewati, redup: true), final a => jawab(a) },
        ],
        if (utuh != null) Padding(padding: const EdgeInsets.only(top: 6), child: jawab(utuh, redup: x['none'] == true)),
        if (x['auto'] == true) Padding(padding: const EdgeInsets.only(top: 2), child: Text(t.dijawabOtomatis, style: Huruf.kecil.w(w.redup))),
      ],
    );
  }

  /// Laporan subagent yang tidak ditunggu, digabung bila datang berdekatan.
  Widget _laporan(BuildContext context, BarangKabar b, Isi j) {
    final w = context.w, t = context.t;
    final semua = (j['agents']! as List).cast<Isi>();
    final biaya = semua.fold<num>(0, (n, x) => n + (x['credits']! as num));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Text(t.subagentMelapor(semua.length), style: Huruf.isi.w(w.redup))),
          if (biaya > 0) Padding(padding: const EdgeInsets.only(left: 12, top: 3), child: Text(t.biaya(t.angka(biaya), true), style: Huruf.monoKecil.w(w.redup))),
        ]),
        Container(
          margin: const EdgeInsets.only(top: 7.5, bottom: 4),
          padding: const EdgeInsets.symmetric(vertical: 6),
          decoration: BoxDecoration(color: w.kartu, borderRadius: Sudut.diRel),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            for (final x in semua)
              Tekan(
                onTap: aksi.bukaAgent == null ? null : () => aksi.bukaAgent!(x['id']! as String, x['title']! as String),
                onLongPress: b.tugas == null ? null : _tahan(b),
                tombol: aksi.bukaAgent != null,
                skala: .985,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(14, 7, 14, 7),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Padding(padding: const EdgeInsets.only(top: 2.5), child: switch (x['state']) {
                      'done' => GambarIkon(Ikon.centang, ukuran: 16, warna: w.berhasil, tebal: 2.4),
                      'partial' || 'stopped' => GambarIkon(Ikon.info, ukuran: 16, warna: w.tanya, tebal: 2.4),
                      _ => GambarIkon(Ikon.silang, ukuran: 16, warna: w.gagal, tebal: 2.4),
                    }),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        Text(x['title']! as String, style: Huruf.kecil.w(w.teks)),
                        if ([if (x['state'] != 'done') t.keadaanAgent(x['state']! as String), ?x['line'] as String?].join(' · ') case final s when s.isNotEmpty) Text(s, maxLines: 2, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.redup)),
                      ]),
                    ),
                  ]),
                ),
              ),
          ]),
        ),
      ],
    );
  }

  Widget _kabar(BuildContext context, BarangKabar b, Garis atas, Garis bawah) {
    final w = context.w, t = context.t;
    final j = b.isi?.j ?? const {};
    if (b.jenis == 'laporan') return BarisRel(butir: Butir.subagent, atas: atas, bawah: bawah, masuk: baru, child: Padding(padding: const EdgeInsets.symmetric(vertical: 7), child: _laporan(context, b, j)));
    if (b.jenis == 'dijawab') return BarisRel(butir: Butir.selesai, atas: atas, bawah: bawah, masuk: baru, child: Padding(padding: const EdgeInsets.symmetric(vertical: 7), child: _dijawab(context, j['ask']! as Isi)));
    final teks = switch (b.jenis) {
      'compact' => t.diringkas(t.token(j['tokens']! as int)),
      'model' => t.pindahModel(j['to']! as String),
      'undo' => t.diurungkan(j['files']! as int, j['what']! as String),
      'redo' => t.diulangi(j['files']! as int),
      'news' => j['state'] == 'done' ? t.latarSelesai(j['title']! as String) : t.latarGagal(j['title']! as String),
      'stopped' => t.giliranHenti,
      'ask' => b.sebab == 'ask' ? t.menungguJawabmu : t.menungguIzin,
      _ => b.teks,
    };
    final sub = b.jenis == 'model' ? j['why'] as String? : null;
    return BarisRel(
      butir: b.jenis == 'ask' ? Butir.izin : switch (b.nada) { Nada.buruk => Butir.gagal, Nada.baik => Butir.selesai, Nada.awas => Butir.izin, Nada.biasa => b.jenis == 'stopped' ? Butir.putus : Butir.diam },
      atas: atas,
      bawah: bawah,
      masuk: baru,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 7),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(teks, style: Huruf.isi.w(b.nada == Nada.buruk ? w.gagal : (b.jenis == 'ask' ? w.teks : w.redup))),
            if (sub != null && sub.isNotEmpty) Text(sub, style: Huruf.kecil.w(w.redup)),
            if (b.sebab case final sebab? when aksi.saatGagal != null && b.jenis != 'ask') _tindakan(context, sebab, b.teks),
          ],
        ),
      ),
    );
  }

  /// Yang masuk akal dilakukan setelah galat ini. Yang mengirim pesan baru selalu ditekan sendiri, karena memakai kredit.
  Widget _tindakan(BuildContext context, String sebab, String teks) {
    final t = context.t;
    Widget cip(String apa, String label, Ikon ikon) => Cip(label, ikon: ikon, onTap: () => aksi.saatGagal!(apa));
    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Wrap(
        spacing: 8,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          if (sebab == 'undo') cip('redo', t.batalkanUndo, Ikon.ulangi),
          if (sebab == 'context_too_long') cip('ringkas', t.ringkasChat, Ikon.ringkas),
          if (const {'credits_exhausted', 'limit'}.contains(sebab)) cip('kredit', t.lihatKredit, Ikon.perisai),
          if (const {'server', 'network', 'rate_limit', 'model_capacity', 'bad_request'}.contains(sebab)) cip('ulang', t.cobaLagi, Ikon.ulangi),
          if (const {'server', 'rate_limit', 'model_capacity', 'not_found', 'forbidden', 'content_policy', 'bad_request', 'context_too_long'}.contains(sebab)) cip('model', t.gantiModel, Ikon.bintang),
          if (sebab != 'undo') TombolSalin(() => teks, label: t.salinGalat),
        ],
      ),
    );
  }

  // --- kode ---
  Widget _kode(BuildContext context, BarangKode b) {
    final w = context.w;
    final skala = MediaQuery.textScalerOf(context);
    final huruf = lebarHuruf(Huruf.monoKecil, skala);
    final patah = buka.contains('bungkus:${b.kunciBlok}');
    final awal = awalBlok(b.blok);
    final kode = Text.rich(
      TextSpan(children: [for (var i = 0; i < b.baris.length; i++) ...[if (i > 0) const TextSpan(text: '\n'), warnaiKode(b.baris[i].replaceAll('\t', '  '), b.blok.bahasa, w, awal: awal.elementAtOrNull(b.dari + i) ?? 0)]]),
      softWrap: patah,
      style: Huruf.monoKecil,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (b.atas) const SizedBox(height: 4),
        if (b.atas) _KepalaKode(b.blok, patah: patah, lebar: b.lebar * huruf + 17, onPatah: aksi.bungkus == null ? null : () => aksi.bungkus!(b.kunciBlok)),
        GestureDetector(
          onLongPress: _tahan(b),
          child: Container(
            padding: EdgeInsets.fromLTRB(16, 0, patah ? 17 : 0, b.bawah && b.sisa == 0 ? 14 : 0),
            decoration: BoxDecoration(
              color: w.kartu,
              borderRadius: BorderRadius.only(
                bottomLeft: b.bawah && b.sisa == 0 ? Sudut.kartu : Radius.zero,
                bottomRight: b.bawah && b.sisa == 0 ? Sudut.kartu : Radius.zero,
              ),
            ),
            child: patah ? kode : GeserSamping(samping: samping(b.kunciBlok), lebar: b.lebar * huruf + 17, child: kode),
          ),
        ),
        if (b.sisa > 0)
          Tekan(
            onTap: aksi.tukar == null ? null : () => aksi.tukar!(b.kunciBlok),
            skala: 1,
            child: Container(
              constraints: const BoxConstraints(minHeight: 44),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              decoration: BoxDecoration(color: w.kartu, borderRadius: const BorderRadius.vertical(bottom: Sudut.kartu)),
              alignment: Alignment.centerLeft,
              child: Text('${context.t.bukaSemua} · ${context.t.barisLagi(b.sisa)}', style: Huruf.kecil.copyWith(color: w.tautan, fontWeight: FontWeight.w600)),
            ),
          ),
        if (b.bawah) const SizedBox(height: 10),
      ],
    );
  }

  // --- hasil ---
  Widget _hasil(BuildContext context, BarangHasil b, Garis atas, Garis bawah) {
    final w = context.w, t = context.t;
    final r = b.ringkas, tes = b.tes;
    final gagal = tes != null && tes.status == 'failed';
    final bersih = r.dihentikan || r.galat != null;
    final kartu = b.berkas.isNotEmpty || (tes != null && const {'passed', 'failed', 'timeout', 'error'}.contains(tes.status));
    final biaya = [if (r.kredit > 0) t.biaya(t.angka(r.kredit), r.pasti), if (r.model.isNotEmpty) r.model.join(', ')].join(' · ');
    final laju = [t.lama(max(1000, r.ms)), if (r.tulis case final x?) t.kecepatan(x)].join(' · ');
    final Widget baris;
    if (b.jawaban.isNotEmpty && aksi.pilihan != null) {
      // Tombolnya di kiri, tepat di bawah tulisan yang disalin.
      baris = _BarisMeta(laju, biaya, tombol: [
        TombolSalin(() => b.jawaban, label: t.salinJawaban),
        TombolIkon(Ikon.titikTiga, label: t.pilihanLain, onTap: () => aksi.pilihan!(b)),
      ]);
    } else {
      baris = biaya.isEmpty ? const SizedBox(height: 8) : Padding(padding: const EdgeInsets.only(top: 10, bottom: 8), child: _BarisMeta(laju, biaya));
    }
    final Widget kaki = switch ((b.jadwal, aksi.izinkan, aksi.pemuat)) {
      (final id?, final izinkan?, final p?) when r.bisaDiizinkan.isNotEmpty => ListenableBuilder(
          // Hilang begitu diizinkan, juga dari layar atau HP lain.
          listenable: p.server,
          builder: (_, anak) {
            final izin = [for (final x in r.bisaDiizinkan) if (!(aksi.sudahDiizinkan?.call(id, x) ?? false)) x];
            return Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
              if (izin.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: DeretCip([for (final x in izin) Cip(t.izinkanPerintah(x), ikon: Ikon.perisai, onTap: () => izinkan(id, x))])),
              ?anak,
            ]);
          },
          child: baris,
        ),
      _ => baris,
    };
    final app = Lingkup.baca(context), tautan = aksi.pratinjau;
    final Widget bawahnya = tautan == null || b.jawaban.isEmpty
        ? kaki
        : Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
            ListenableBuilder(listenable: app, builder: (_, _) => app.pratinjauTautan ? DeretTautan(b.jawaban, aksi: tautan) : const SizedBox()),
            kaki,
          ]);
    if (!kartu) return BarisRel(atas: atas, bawah: bawah, child: bawahnya);
    final judul = [
      if (!gagal && b.berkas.isNotEmpty) t.berkasBerubah(b.berkas.length),
      if (tes != null && tes.bersih) t.tesLulus,
    ].join(', ');
    // Saat tes gagal, yang penting nama tesnya; daftar berkasnya ada di balik Tinjau.
    final tampil = gagal ? const <Never>[] : b.berkas.take(4).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        BarisRel(
          butir: gagal ? Butir.gagal : (bersih ? Butir.putus : Butir.selesai),
          atas: atas,
          bawah: bawah,
          pusat: 23,
          masuk: baru,
          pudar: false,
          tepi: const EdgeInsets.only(left: Letak.isi, right: Letak.tepi),
          child: _naik(Container(
            padding: const EdgeInsets.fromLTRB(16, 12, 14, 14),
            decoration: BoxDecoration(color: w.kartu, borderRadius: Sudut.diRel),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(judul.isEmpty ? tes!.baris : _besar(judul), style: Huruf.subjudul.w(w.teks)),
                if (tes != null && !tes.bersih && judul.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text(tes.baris, style: Huruf.kecil.w(w.tanya))),
                if (tes != null && tes.gagal.isNotEmpty)
                  Container(
                    margin: const EdgeInsets.only(top: 10),
                    padding: const EdgeInsets.fromLTRB(16, 10, 16, 11),
                    decoration: BoxDecoration(color: w.latar, borderRadius: Sudut.diRel),
                    child: Text(tes.gagal.take(5).join('\n'), style: Huruf.monoKecil.copyWith(color: w.redup, height: 1.7)),
                  ),
                for (final x in tes == null ? const <String>[] : tes.catatan) Padding(padding: const EdgeInsets.only(top: 6), child: Text(x, style: Huruf.kecil.w(w.tanya))),
                if (tampil.isNotEmpty) const SizedBox(height: 6),
                for (final x in tampil)
                  Tekan(
                    onTap: aksi.tinjau == null || !b.terakhir ? null : () => aksi.tinjau!(x.path),
                    tombol: b.terakhir,
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(minHeight: 38),
                      child: Row(
                        children: [
                          Expanded(child: Text(x.path.split('/').last, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.monoKecil.copyWith(color: w.teks, fontSize: 13))),
                          const SizedBox(width: 10),
                          AngkaBeda(x.tambah, x.kurang),
                          if (b.terakhir) ...[const SizedBox(width: 8), const GambarIkon(Ikon.kanan, ukuran: 16, tebal: 2.6)],
                        ],
                      ),
                    ),
                  ),
                if (!gagal && b.berkas.length > tampil.length) Padding(padding: const EdgeInsets.only(top: 4), child: Text(t.berkasLagi(b.berkas.length - tampil.length), style: Huruf.kecil.w(w.redup))),
                if (b.terakhir && (b.berkas.isNotEmpty || gagal)) ...[
                  const SizedBox(height: 10),
                  if (gagal) ...[Tombol(t.mintaPerbaiki, jenis: JenisTombol.utama, onTap: aksi.perbaiki, tinggi: 48), if (b.berkas.isNotEmpty) const SizedBox(height: 10)],
                  if (b.berkas.isNotEmpty) Tombol(t.tinjau, jenis: gagal ? JenisTombol.biasa : JenisTombol.utama, onTap: aksi.tinjau == null ? null : () => aksi.tinjau!(null), tinggi: 46),
                ],
              ],
            ),
          )),
        ),
        BarisRel(atas: bawah, bawah: bawah, child: bawahnya),
      ],
    );
  }

  /// Kartu hasil naik dengan pegas setelah langkahnya terlipat.
  Widget _naik(Widget kartu) => baru ? PudarMasuk(geser: 28, lama: const Duration(milliseconds: 400), tunda: const Duration(milliseconds: 160), kurva: Gerak.pegasKartu, child: kartu) : kartu;

  static String _besar(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);
}

class AngkaBeda extends StatelessWidget {
  const AngkaBeda(this.tambah, this.kurang, {super.key});
  final int tambah, kurang;
  @override
  Widget build(BuildContext context) => Text.rich(
        TextSpan(children: [
          if (tambah > 0 || kurang == 0) TextSpan(text: '+$tambah', style: TextStyle(color: context.w.berhasil)),
          if (kurang > 0) TextSpan(text: '${tambah > 0 ? ' ' : ''}-$kurang', style: TextStyle(color: context.w.gagal)),
        ]),
        style: Huruf.monoKecil,
      );
}

/// Beberapa baris terakhir dari keluaran yang masih berjalan.
List<String> ekorKeluaran(String s, int n) {
  final t = s.trimRight();
  if (t.isEmpty) return const [];
  var i = t.length;
  for (var k = 0; k < n && i > 0; k++) {
    i = t.lastIndexOf('\n', i - 1);
    if (i < 0) return t.split('\n');
  }
  return t.substring(i + 1).split('\n');
}

/// Waktu yang terus bertambah, digambar ulang sekali per detik saja.
class Berjalan extends StatefulWidget {
  const Berjalan(this.sejak, this.gambar, {super.key, this.kini});
  final int sejak;
  final Widget Function(int ms) gambar;

  /// Jam tetap, untuk gambar acuan.
  final int Function()? kini;

  /// Selisih jam server dan HP, diisi saat tersambung.
  static int selisih = 0;

  /// Jam server, supaya cocok dengan jam di entri walau jam HP meleset.
  static DateTime get kiniServer => DateTime.fromMillisecondsSinceEpoch(jam() + selisih);
  static int Function() jam = () => DateTime.now().millisecondsSinceEpoch;
  @override
  State<Berjalan> createState() => _BerjalanState();
}

class _BerjalanState extends State<Berjalan> {
  Timer? _t;
  int get _ms => (widget.kini ?? Berjalan.jam)() + Berjalan.selisih - widget.sejak;
  @override
  void initState() {
    super.initState();
    _t = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _t?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ExcludeSemantics(child: widget.gambar(max(0, _ms)));
}

class _TepiPutus extends CustomPainter {
  const _TepiPutus(this.warna);
  final Color warna;
  @override
  void paint(Canvas canvas, Size s) {
    final p = Path()
      ..moveTo(s.width, .5)
      ..lineTo(20, .5)
      ..arcToPoint(const Offset(.5, 20), radius: const Radius.circular(19.5), clockwise: false)
      ..lineTo(.5, s.height - 20)
      ..arcToPoint(Offset(20, s.height - .5), radius: const Radius.circular(19.5), clockwise: false)
      ..lineTo(s.width, s.height - .5);
    final cat = Paint()
      ..color = warna
      ..style = PaintingStyle.stroke;
    for (final m in p.computeMetrics()) {
      for (var d = 0.0; d < m.length; d += 9) {
        canvas.drawPath(m.extractPath(d, min(d + 5, m.length)), cat);
      }
    }
  }

  @override
  bool shouldRepaint(_TepiPutus l) => l.warna != warna;
}

/// Di atas blok kode: bahasanya, lalu patahkan baris dan salin. Selalu terlihat, jadi tidak perlu ditebak.
class _KepalaKode extends StatelessWidget {
  const _KepalaKode(this.b, {this.patah = false, this.lebar = 0, this.onPatah});
  final BlokKode b;
  final bool patah;
  final double lebar;
  final VoidCallback? onPatah;
  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    return Container(
      padding: const EdgeInsets.only(left: 16, right: 4),
      constraints: const BoxConstraints(minHeight: 44),
      decoration: BoxDecoration(color: w.kartu, borderRadius: const BorderRadius.only(topLeft: Sudut.kecil, topRight: Sudut.kartu)),
      child: LayoutBuilder(
        builder: (context, c) => Row(
          children: [
            Expanded(child: Text(b.bahasa.isEmpty ? t.kodeSaja : b.bahasa, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.monoKecil.w(w.redup))),
            if (onPatah != null && (patah || lebar > c.maxWidth + 4)) TombolIkon(Ikon.bungkus, label: patah ? t.kodeGeser : t.kodePatah, warna: patah ? w.tautan : null, onTap: onPatah),
            TombolSalin(() => b.teks, label: t.salinKode),
          ],
        ),
      ),
    );
  }
}

/// Satu blok Markdown. Kode di badan jawaban digambar per potongan oleh [GambarBarang].
class BlokTulisan extends StatelessWidget {
  const BlokTulisan(this.b, {super.key, this.aksi = const AksiChat(), this.gaya = Huruf.isi, this.warna, this.onTahan});
  final Blok b;
  final AksiChat aksi;
  final TextStyle gaya;
  final Color? warna;
  final VoidCallback? onTahan;

  static TextStyle _judul(int tingkat, TextStyle gaya) => switch (tingkat) {
        1 => Huruf.judul.copyWith(fontSize: 20, height: 26 / 20),
        2 => Huruf.subjudul.copyWith(fontSize: 18, height: 25 / 18, fontWeight: FontWeight.w700),
        3 => Huruf.subjudul.copyWith(fontWeight: FontWeight.w700),
        _ => gaya.copyWith(fontWeight: FontWeight.w700),
      };

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final dasar = gaya.w(warna ?? w.teks);
    final berkas = aksi.bisaBerkas ? aksi.berkas : null;
    final isi = switch (b) {
      Paragraf(:final isi) => TeksKaya(isi, gaya: dasar, onTautan: aksi.tautan, onBerkas: berkas),
      Judul(:final tingkat, :final isi) => Semantics(header: true, child: TeksKaya(isi, gaya: _judul(tingkat, gaya).w(w.teks), onTautan: aksi.tautan, onBerkas: berkas)),
      Butiran(:final lekuk, :final tanda, :final isi) => Padding(
          padding: EdgeInsets.only(left: min(lekuk, 4) * 14),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ConstrainedBox(constraints: const BoxConstraints(minWidth: 22), child: Padding(padding: const EdgeInsets.only(right: 6), child: Text(tanda, style: dasar.copyWith(color: w.redup)))),
              Expanded(child: TeksKaya(isi, gaya: dasar, onTautan: aksi.tautan, onBerkas: berkas)),
            ],
          ),
        ),
      Kutipan(:final anak, :final jenis) => _kutipan(context, anak, jenis),
      BlokGambar() => GambarJauh(b as BlokGambar, aksi: aksi),
      Tabel(:final baris, :final rata) => _tabel(context, baris, rata),
      BlokRumus(:final teks) => SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Builder(builder: (context) => GambarRumus(teks, tampil: true, gaya: dasar.copyWith(fontSize: MediaQuery.textScalerOf(context).scale((gaya.fontSize ?? 16) + 1)))),
          ),
        ),
      BlokDiagram() => KartuDiagram(b as BlokDiagram),
      Pemisah() => Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: SizedBox(height: 1, child: ColoredBox(color: w.garis))),
      // Kode di dalam kutipan dan pikiran, dengan kepala dan tombol salin yang sama.
      BlokKode(:final bahasa, :final teks) => Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _KepalaKode(b as BlokKode),
            Container(
              decoration: BoxDecoration(color: w.kartu, borderRadius: const BorderRadius.vertical(bottom: Sudut.kartu)),
              clipBehavior: Clip.antiAlias,
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                child: Text.rich(TextSpan(children: [for (final (i, x) in teks.split('\n').indexed) ...[if (i > 0) const TextSpan(text: '\n'), warnaiKode(x.replaceAll('\t', '  '), bahasa, w, awal: awalBlok(b as BlokKode).elementAtOrNull(i) ?? 0)]]), softWrap: false, style: Huruf.monoKecil),
              ),
            ),
          ],
        ),
    };
    if (onTahan == null) return isi;
    return GestureDetector(behavior: HitTestBehavior.translucent, onLongPress: onTahan, child: isi);
  }

  Widget _kutipan(BuildContext context, List<Blok> anak, String? jenis) {
    final w = context.w;
    final garis = switch (jenis) { 'note' || 'important' => w.tautan, 'tip' => w.berhasil, 'warning' => w.tanya, 'caution' => w.gagal, _ => null };
    return Container(
      padding: const EdgeInsets.only(left: 12),
      decoration: BoxDecoration(border: Border(left: BorderSide(color: garis ?? w.garis, width: 2))),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (jenis != null) Text(context.t.sebutan(jenis), style: Huruf.kecil.copyWith(color: garis, fontWeight: FontWeight.w700)),
          for (final (i, x) in anak.indexed) Padding(padding: EdgeInsets.only(top: i == 0 ? 0 : (x is Butiran && anak[i - 1] is Butiran ? 3 : 8)), child: BlokTulisan(x, aksi: aksi, gaya: gaya, warna: w.redup)),
        ],
      ),
    );
  }

  Widget _tabel(BuildContext context, List<List<List<Run>>> baris, List<Rata> rata) {
    final w = context.w;
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 4),
      decoration: BoxDecoration(color: w.kartu, borderRadius: Sudut.diRel),
      clipBehavior: Clip.antiAlias,
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Table(
          defaultColumnWidth: const _LebarSel(),
          border: TableBorder(horizontalInside: BorderSide(color: w.garis)),
          children: [
            for (var i = 0; i < baris.length; i++)
              TableRow(children: [
                for (final (k, s) in baris[i].indexed)
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
                    child: TeksKaya(s, gaya: Huruf.kecil.copyWith(color: i == 0 ? w.redup : w.teks, fontWeight: i == 0 ? FontWeight.w600 : null), onTautan: aksi.tautan, onBerkas: aksi.bisaBerkas ? aksi.berkas : null, rata: k < rata.length ? switch (rata[k]) { Rata.kiri => null, Rata.tengah => TextAlign.center, Rata.kanan => TextAlign.right } : null),
                  ),
              ]),
          ],
        ),
      ),
    );
  }
}

/// Selebar isinya, tetapi kalimat panjang patah di 220.
class _LebarSel extends TableColumnWidth {
  const _LebarSel();
  @override
  double minIntrinsicWidth(Iterable<RenderBox> cells, double containerWidth) => 40;
  @override
  double maxIntrinsicWidth(Iterable<RenderBox> cells, double containerWidth) {
    var x = 40.0;
    for (final c in cells) {
      x = max(x, c.getMaxIntrinsicWidth(double.infinity));
    }
    return min(x, 220);
  }
}

class TeksKaya extends StatefulWidget {
  const TeksKaya(this.isi, {super.key, required this.gaya, this.onTautan, this.onBerkas, this.rata});

  /// Null: nama berkas di dalam tulisan ini tidak bisa diketuk.
  final ValueChanged<String>? onBerkas;
  final List<Run> isi;
  final TextStyle gaya;
  final ValueChanged<String>? onTautan;
  final TextAlign? rata;
  @override
  State<TeksKaya> createState() => _TeksKayaState();
}

class _TeksKayaState extends State<TeksKaya> {
  final _sentuh = <String, TapGestureRecognizer>{};

  @override
  void dispose() {
    for (final x in _sentuh.values) {
      x.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Text.rich(
      TextSpan(children: [
        for (final r in widget.isi)
          if (r.kode && r.tautan == null && widget.onBerkas != null && sebutanBerkas(r.teks))
            TextSpan(text: r.teks, style: _gaya(r, w).copyWith(color: w.tautan), recognizer: _sentuh['berkas:${r.teks}'] ??= TapGestureRecognizer()..onTap = () => widget.onBerkas!(r.teks))
          else if (r.rumus)
            WidgetSpan(alignment: PlaceholderAlignment.baseline, baseline: TextBaseline.alphabetic, child: GambarRumus(r.teks, gaya: widget.gaya.copyWith(fontWeight: r.tebal ? FontWeight.w700 : null)))
          else
            TextSpan(
              text: r.teks,
              style: r.polos ? null : _gaya(r, w),
              recognizer: r.tautan == null || widget.onTautan == null ? null : (_sentuh[r.tautan!] ??= TapGestureRecognizer()..onTap = () => widget.onTautan!(r.tautan!)),
            ),
      ]),
      style: widget.gaya,
      textAlign: widget.rata,
    );
  }

  TextStyle _gaya(Run r, Warna w) => TextStyle(
        fontFamily: r.kode ? 'JetBrains' : null,
        fontSize: r.kode ? (widget.gaya.fontSize ?? 15) - 1.5 : null,
        fontFeatures: r.kode ? Huruf.mono.fontFeatures : null,
        backgroundColor: r.kode ? w.tombol.withValues(alpha: .7) : null,
        fontWeight: r.tebal ? FontWeight.w700 : null,
        fontStyle: r.miring ? FontStyle.italic : null,
        decoration: r.coret ? TextDecoration.lineThrough : null,
        color: r.tautan != null ? w.tautan : null,
      );
}

/// `12 dtk · 1.580 tok/s · 0,72 kredit · model` di bawah jawaban. Kalau tidak muat, [biaya] turun ke baris kedua. Kalau di
/// sebelah tombolnya pun tidak muat, baris itu memakai seluruh lebar dan mengecil sedikit, supaya nama model tetap utuh.
class _BarisMeta extends StatelessWidget {
  const _BarisMeta(this.laju, this.biaya, {this.tombol = const []});
  final String laju, biaya;
  final List<Widget> tombol;

  /// Lebih kecil dari ini sudah sulit dibaca; lebih baik melipat lagi.
  static const _terkecil = 10.0;

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, c) {
        final gaya = Huruf.kecil.w(context.w.redup), skala = MediaQuery.textScalerOf(context), kiri = tombol.isEmpty;
        final ruang = c.maxWidth - tombol.length * 44;
        double lebar(String s) {
          final p = TextPainter(text: TextSpan(text: s, style: DefaultTextStyle.of(context).style.merge(gaya)), textDirection: TextDirection.ltr, textScaler: skala, maxLines: 1)..layout();
          final l = p.width.ceilToDouble();
          p.dispose();
          return l;
        }

        Widget teks(String s) => Text(s, style: gaya, textAlign: kiri ? TextAlign.left : TextAlign.right);
        Widget selebar(String s) {
          final k = c.maxWidth / lebar(s);
          return k < 1 && skala.scale(gaya.fontSize!) * k >= _terkecil ? FittedBox(fit: BoxFit.scaleDown, child: teks(s)) : teks(s);
        }

        final satu = biaya.isEmpty ? laju : '$laju · $biaya', muat = lebar(satu) <= ruang;
        final bertumpuk = muat || max(lebar(laju), lebar(biaya)) <= ruang, sebelah = bertumpuk || lebar(laju) <= ruang;
        final atas = teks(muat ? satu : (bertumpuk ? '$laju\n$biaya' : laju));
        if (kiri && bertumpuk) return atas;
        final baris = Row(children: [
          Transform.translate(offset: const Offset(-13, 0), child: Row(mainAxisSize: MainAxisSize.min, children: tombol)),
          if (sebelah) Expanded(child: Align(alignment: Alignment.centerRight, child: atas)),
        ]);
        if (bertumpuk) return baris;
        return Column(crossAxisAlignment: kiri ? CrossAxisAlignment.start : CrossAxisAlignment.end, children: [
          if (!kiri) baris,
          if (kiri || !sebelah) selebar(laju),
          Padding(padding: EdgeInsets.only(bottom: kiri ? 0 : 8), child: selebar(biaya)),
        ]);
      });
}
