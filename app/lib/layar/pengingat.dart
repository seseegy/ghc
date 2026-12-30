/// Pengaturan > Notifikasi: kabar chat, pengingat per jenis, dan jam tenang. Juga pengingat buatan sendiri.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/halaman.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/tombol.dart';
import '../bagian/waktu.dart';
import '../bahasa/teks.dart';
import '../keadaan/jadwal.dart';
import '../keadaan/pengabar.dart';
import '../keadaan/pengatur_ingat.dart';
import '../keadaan/pengingat.dart';
import '../keadaan/server.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'dok_sambungan.dart';
import 'rute.dart';

const _panah = Padding(padding: EdgeInsets.only(left: 10), child: GambarIkon(Ikon.kanan, ukuran: 18));

class LayarNotifikasi extends StatefulWidget {
  const LayarNotifikasi({super.key, required this.server});
  final Server server;
  @override
  State<LayarNotifikasi> createState() => _LayarNotifikasiState();
}

class _LayarNotifikasiState extends State<LayarNotifikasi> {
  Aplikasi get a => Lingkup.baca(context);

  Future<void> _tingkat(String x) async {
    a.tulis('kabar', x == 'semua' ? null : x);
    if (x != 'mati') {
      a.tulis('kabar:tanya', 'ya');
      a.pengabar.boleh = await a.hp.kabarMinta().catchError((Object _) => false);
      if (!mounted) return;
      // Android hanya bertanya dua kali; sesudahnya hanya bisa lewat setelannya.
      if (!a.pengabar.boleh) unawaited(a.hp.kabarSetelan().catchError((Object _) {}));
      setState(() {});
    }
    unawaited(a.ingat.atur());
  }

  void _pilih(JenisIngat j, bool ya) {
    a.ingat.pilih(j, ya);
    // Tanpa izin notifikasi, sakelar yang menyala tidak ada gunanya.
    if (ya && !a.pengabar.boleh) unawaited(_tingkat(a.pengabar.tingkat == 'mati' ? 'semua' : a.pengabar.tingkat));
  }

  void _tenang() => unawaited(bukaPilihan(context, judul: context.t.jamTenang, isi: (tutup) => [_LembarTenang(awal: a.ingat.aturan.tenang, tutup: tutup, simpan: a.ingat.aturTenang)]));

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, app = Lingkup.of(context), p = app.pengabar, atur = app.ingat.aturan, mati = p.tingkat == 'mati', s = widget.server;
    final bisa = s.bisa.contains('remind');
    Widget jenis(JenisIngat j) {
      final nyala = atur.nyala(j);
      return BarisMenu(judul: t.namaIngat(j), sub: t.namaIngatIsi(j), nyala: nyala && !mati, onTap: mati ? null : () => _pilih(j, !nyala), kanan: Padding(padding: const EdgeInsets.only(left: 12), child: ExcludeSemantics(child: Saklar(nyala: nyala && !mati, onUbah: mati ? null : (x) => _pilih(j, x)))));
    }

    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.notifikasi),
      isi: ListView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 40),
        children: [
          JudulBagian(t.kabarChat, awal: true),
          Padding(padding: const EdgeInsets.fromLTRB(3, 0, 3, 6), child: Text(t.kabarIsi, style: Huruf.kecil.w(w.redup))),
          for (final x in tingkatKabar) BarisMenu(ikon: x == 'mati' ? Ikon.loncengMati : Ikon.lonceng, judul: t.kabarNama(x), sub: x == 'mati' ? t.kabarMatiIsi : t.kabarNamaIsi(x), terpilih: p.tingkat == x, onTap: () => unawaited(_tingkat(x))),
          if (!mati && !p.boleh) BarisMenu(ikon: Ikon.info, warnaIkon: w.tanya, judul: t.kabarDilarang, sub: t.kabarDilarangIsi, kanan: _panah, onTap: () => unawaited(app.hp.kabarSetelan().catchError((Object _) {}))),
          JudulBagian(t.pengingat),
          BarisMenu(ikon: Ikon.jam, judul: t.pengingatmu, sub: bisa ? t.pengingatmuIsi(s.ingat?.buatan.where((x) => x.waktu.berikut(PengaturIngat.kini()) != null).length ?? 0) : t.perluServer(t.pengingat), kanan: _panah, onTap: () => unawaited(buka<void>(context, LayarPengingat(server: s)))),
          BarisMenu(ikon: Ikon.bulan, judul: t.jamTenang, sub: atur.tenang == null ? t.kabarNama('mati') : t.jamTenangSub(atur.tenang!.mulai, atur.tenang!.usai), kanan: _panah, onTap: _tenang),
          for (final k in KelompokIngat.values) ...[
            JudulBagian(t.kelompokIngat(k)),
            if (k == KelompokIngat.jeda) Padding(padding: const EdgeInsets.fromLTRB(3, 0, 3, 4), child: Text(t.jedaIsi, style: Huruf.kecil.w(w.redup))),
            for (final j in JenisIngat.values)
              if (j.kelompok == k) jenis(j),
          ],
          Padding(padding: const EdgeInsets.fromLTRB(3, 18, 3, 0), child: Text(t.pengingatAturan, style: Huruf.kecil.w(w.redup))),
        ],
      ),
      dok: null,
    );
  }
}

class _LembarTenang extends StatefulWidget {
  const _LembarTenang({required this.awal, required this.tutup, required this.simpan});
  final JamTenang? awal;
  final VoidCallback tutup;
  final ValueChanged<JamTenang?> simpan;
  @override
  State<_LembarTenang> createState() => _LembarTenangState();
}

class _LembarTenangState extends State<_LembarTenang> {
  late final Teks _t = Lingkup.baca(context).teks;
  late final _kolom = [for (final x in [(widget.awal ?? tenangBawaan).mulai, (widget.awal ?? tenangBawaan).usai]) TextEditingController(text: _t.jamTulis(x))];
  final _fokus = [FocusNode(), FocusNode()];

  @override
  void dispose() {
    for (final c in _kolom) {
      c.dispose();
    }
    for (final f in _fokus) {
      f.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, a = bacaJam(_kolom.first.text), b = bacaJam(_kolom.last.text), siap = a != null && b != null && a != b;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text(t.jamTenangIsi, style: Huruf.kecil.w(context.w.redup)),
      jarakDok,
      Row(children: [
        for (final (i, nama) in [t.dariJam, t.sampaiJam].indexed) ...[
          if (i > 0) const SizedBox(width: 10),
          Expanded(child: KolomSatu(isi: _kolom[i], fokus: _fokus[i], petunjuk: nama, ikon: i == 0 ? Ikon.bulan : Ikon.matahari, angka: true, onUbah: (_) => setState(() {}), onSelesai: (_) => _fokus[i].unfocus())),
        ],
      ]),
      if (!siap) Padding(padding: const EdgeInsets.fromLTRB(3, 8, 3, 0), child: Text(t.jamTenangSalah, style: Huruf.kecil.w(context.w.tanya))),
      jarakDok,
      TombolBerdua(
        Tombol(t.matikan, onTap: () {
          widget.tutup();
          widget.simpan(null);
        }),
        Tombol(t.simpan, jenis: JenisTombol.utama, onTap: !siap ? null : () {
          widget.tutup();
          widget.simpan(JamTenang(a, b));
        }),
      ),
    ]);
  }
}

/// Pengingat buatan sendiri di satu server.
class LayarPengingat extends StatelessWidget {
  const LayarPengingat({super.key, required this.server, this.kini});
  final Server server;
  final int? kini;

  Future<Object?> _ambil() async {
    final d = await server.minta('reminders');
    unawaited(server.ambilIngat());
    return d;
  }

  Future<void> _atur(BuildContext context, Pengubah lakukan, [PengingatBuatan? x]) async {
    if (await buka<bool>(context, LayarAturPengingat(server: server, awal: x, kini: kini)) == true) await lakukan(_ambil);
  }

  @override
  Widget build(BuildContext context) => HalamanServer(
        server: server,
        judul: context.t.pengingatmu,
        sub: server.kenal.nama,
        perlu: ('remind', context.t.pengingat),
        ambil: _ambil,
        isi: (context, isi, lakukan) {
          final t = context.t, n = kini ?? PengaturIngat.kini(), semua = FaktaIngat(isi, n).buatan..sort((a, b) => (a.waktu.berikut(n) ?? 1 << 53).compareTo(b.waktu.berikut(n) ?? 1 << 53));
          return [
            Padding(padding: const EdgeInsets.fromLTRB(3, 8, 3, 8), child: Text(semua.isEmpty ? t.pengingatKosong : t.pengingatCara, style: Huruf.isi.w(context.w.redup))),
            for (final x in semua)
              BarisMenu(
                ikon: Ikon.jam,
                warnaIkon: x.waktu.berikut(n) == null ? null : context.w.tautan,
                judul: x.teks,
                sub: [
                  [if (x.waktu.berikut(n) == null) t.seharusnya(t.saatWibLalu(x.waktu.at!, n)) else t.waktuJadwal(x.waktu, n), if (x.dariAgent) t.dibuatAgent].join(' · '),
                  if (x.chat != null) t.keChat(x.judul ?? x.chat!),
                ].join('\n'),
                kanan: _panah,
                onTap: () => unawaited(_atur(context, lakukan, x)),
              ),
          ];
        },
        dok: (context, d, lakukan) => IsiDok('pengingat', Tombol(context.t.pengingatBaru, ikon: Ikon.tambah, jenis: JenisTombol.utama, tinggi: 48, onTap: () => unawaited(_atur(context, lakukan)))),
      );
}

/// Menutup diri dengan `true` kalau ada yang berubah di server.
class LayarAturPengingat extends StatefulWidget {
  const LayarAturPengingat({super.key, required this.server, this.awal, this.chat, this.kini});
  final Server server;
  final PengingatBuatan? awal;

  /// Chat yang dibuka saat pengingat barunya ditekan.
  final String? chat;
  final int? kini;
  @override
  State<LayarAturPengingat> createState() => _LayarAturPengingatState();
}

class _LayarAturPengingatState extends State<LayarAturPengingat> {
  PengingatBuatan? get x => widget.awal;
  Server get s => widget.server;
  late final _teks = TextEditingController(text: x?.teks);
  final _fokus = FocusNode();
  late final _waktu = PilihanWaktu(() => widget.kini ?? PengaturIngat.kini(), Lingkup.baca(context).teks, x?.waktu)..addListener(() => setState(() {}));
  bool _sibuk = false;

  @override
  void dispose() {
    _teks.dispose();
    _fokus.dispose();
    _waktu.dispose();
    super.dispose();
  }

  Future<void> _lakukan(Future<Object?> Function() minta, String Function(Teks t) kabar) async {
    final nav = Navigator.of(context);
    setState(() => _sibuk = true);
    final r = await minta();
    if (!mounted) return;
    setState(() => _sibuk = false);
    if (r == null) return;
    unawaited(s.ambilIngat());
    s.saatKabar?.call(kabar(s.teks));
    nav.pop(true);
  }

  void _simpan() {
    final w = _waktu.waktu!, n = _waktu.kini(), a = Lingkup.baca(context), tenang = a.ingat.aturan.tenang, pada = w.berikut(n)!;
    unawaited(a.pengabar.tawarkan());
    unawaited(_lakukan(() => s.coba('reminder.save', {'remind': ?x?.id, 'text': _teks.text.trim(), 'chat': ?x?.chat ?? widget.chat, 'when': w.isi}), (t) {
      final nanti = tenang?.setelah(pada) ?? pada;
      // Jam tenang juga menahan pengingat ini, jadi disebut sekarang dan bukan saat pengingatnya tidak muncul.
      return nanti == pada ? t.pengingatDipasang(t.padaJadwal(pada, n)) : t.pengingatDitahan(t.padaJadwal(nanti, n));
    }));
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, chat = x?.chat ?? widget.chat;
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: x == null ? t.pengingatBaru : t.pengingatUbah, sub: s.kenal.nama),
      isi: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, Kerangka.balik + 24),
        children: [
          JudulBagian(t.pengingatApa, awal: true),
          KolomCatatan(isi: _teks, fokus: _fokus, petunjuk: t.pengingatApaPetunjuk, biasa: true),
          JudulBagian(t.jadwalWaktu),
          BagianWaktu(_waktu),
          if (chat != null) Padding(padding: const EdgeInsets.fromLTRB(3, 18, 3, 14), child: Text(t.pengingatKeChat(s.baris[chat]?.judul ?? x?.judul ?? chat), style: Huruf.isi.w(w.redup))),
          if (x case final x?) ...[
            const GarisMenu(),
            BarisMenu(ikon: Ikon.hapus, warnaIkon: w.gagal, judul: t.pengingatHapus, onTap: _sibuk || !s.tersambung ? null : () => unawaited(_lakukan(() => s.coba('reminder.remove', {'remind': x.id}), (t) => t.pengingatDihapus))),
          ],
        ],
      ),
      dok: IsiDok(
        'simpan-pengingat',
        ListenableBuilder(
          listenable: Listenable.merge([_teks, s]),
          builder: (context, _) => Tombol(x == null ? t.pengingatPasang : t.simpan, jenis: JenisTombol.utama, tinggi: 48, onTap: _teks.text.trim().isEmpty || _waktu.berikut == null || _sibuk || !s.tersambung ? null : _simpan),
        ),
      ),
    );
  }
}
