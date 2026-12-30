/// Mengurus satu chat dari daftar maupun dari dalamnya: ganti nama, fork, arsip, dan hapus.
library;

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kolom.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/server.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'chat.dart';
import 'dok_sambungan.dart';
import 'pengingat.dart';
import 'rute.dart';

/// Menu dari daftar chat. [sesudah] dipanggil kalau barisnya berubah, untuk daftar yang tidak mengikuti [Server.baris].
void bukaMenuChat(BuildContext context, Server s, BarisChat b, {VoidCallback? sesudah, VoidCallback? pilih}) {
  unawaited(HapticFeedback.selectionClick());
  unawaited(bukaPilihan(context, judul: b.judul, isi: (tutup) => menuChat(context, s, tutup, chat: b.chat, judul: b.judul, folder: b.folder, ujung: b.ujung, arsip: b.arsip, keadaan: b.keadaan, tanda: b, sesudah: sesudah, pilih: pilih)));
}

List<Widget> menuChat(BuildContext context, Server s, VoidCallback tutup, {required String chat, required String judul, required String folder, required String? ujung, required bool arsip, required String keadaan, bool diDalam = false, BarisChat? tanda, VoidCallback? sesudah, VoidCallback? pilih}) {
  final t = context.t;
  final bekerja = const {'running', 'waiting', 'queued'}.contains(keadaan), terminal = keadaan == 'terminal';
  final sebab = bekerja ? t.hentikanDulu : (terminal ? t.tutupTerminal : null);
  VoidCallback? kalau(bool ya, Future<void> Function() f) => !ya || !s.tersambung
      ? null
      : () {
          tutup();
          unawaited(f());
        };
  Future<void> menandai(Isi apa, String? kabar) async {
    if (await s.coba('chat.mark', {'chat': chat, ...apa}) == null) return;
    if (kabar != null) s.saatKabar?.call(kabar);
    sesudah?.call();
  }

  final bisaTandai = tanda != null && s.bisa.contains('mark');
  return [
    if (bisaTandai) ...[
      BarisMenu(ikon: Ikon.sematkan, judul: tanda.disematkan ? t.lepasSemat : t.sematkan, onTap: kalau(true, () => menandai({'pin': !tanda.disematkan}, null))),
      BarisMenu(ikon: tanda.bisu ? Ikon.lonceng : Ikon.loncengMati, judul: tanda.bisu ? t.bunyikan : t.bisukan, onTap: kalau(true, () => menandai({'mute': !tanda.bisu}, tanda.bisu ? t.dibunyikan : t.dibisukan))),
      if (!diDalam && !tanda.belumDibaca) BarisMenu(ikon: Ikon.bintang, judul: t.tandaiBelum, onTap: kalau(true, () => menandai({'unread': true}, null))),
    ],
    if (s.bisa.contains('remind')) BarisMenu(ikon: Ikon.jam, judul: t.ingatkanAku, onTap: kalau(true, () => buka<void>(context, LayarAturPengingat(server: s, chat: chat)))),
    BarisMenu(ikon: Ikon.pensil, judul: t.gantiNama, onTap: kalau(!terminal, () => gantiNama(context, s, chat, judul, sesudah: sesudah))),
    BarisMenu(ikon: Ikon.cabang, judul: t.forkChat, onTap: kalau(!bekerja && ujung != null, () => forkChat(context, s, chat, ujung!, folder: folder, ganti: diDalam))),
    if (pilih != null) BarisMenu(ikon: Ikon.pilih, judul: t.pilihBeberapa, onTap: () {
      tutup();
      pilih();
    }),
    BarisMenu(
      ikon: Ikon.arsip,
      judul: arsip ? t.keluarArsip : t.arsipkan,
      onTap: kalau(true, () async {
        if (await s.coba('chat.archive', {'chat': chat, 'on': !arsip}) == null) return;
        s.saatKabar?.call(arsip ? s.teks.dariArsip : s.teks.diarsipkan);
        sesudah?.call();
      }),
    ),
    BarisMenu(ikon: Ikon.hapus, warnaIkon: context.w.gagal, judul: t.hapusChat, sub: sebab, onTap: kalau(sebab == null, () => hapusChat(context, s, chat, judul, diDalam: diDalam, sesudah: sesudah))),
  ];
}

Future<void> hapusChat(BuildContext context, Server s, String chat, String judul, {bool diDalam = false, VoidCallback? sesudah}) => bukaPilihan(context, judul: context.t.hapusTanya, isi: (tutup) {
      final t = context.t;
      return [
        Text(t.hapusIsi(judul), style: Huruf.isi.w(context.w.redup)),
        jarakDok,
        TombolBerdua(
          Tombol(t.batal, onTap: tutup),
          Tombol(t.hapus, jenis: JenisTombol.bahaya, onTap: () async {
            final n = Navigator.of(context);
            tutup();
            if (await s.coba('chat.delete', {'chat': chat}) == null) return;
            s.saatKabar?.call(s.teks.chatTerhapus);
            sesudah?.call();
            if (diDalam && n.mounted) n.popUntil((r) => r.isFirst);
          }),
        ),
      ];
    });

Future<void> gantiNama(BuildContext context, Server s, String chat, String judul, {VoidCallback? sesudah}) => bukaPilihan(context, judul: context.t.gantiNama, isi: (tutup) => [
      _KolomNama(judul, batal: tutup, simpan: (x) async {
        tutup();
        if (x != judul && await s.coba('chat.name', {'chat': chat, 'name': x}) != null) sesudah?.call();
      }),
    ]);

/// Chat baru berisi semua sampai [e]. Kalau [e] pesanmu sendiri, isinya sampai sebelum pesan itu dan pesannya kembali ke
/// kolom tulis untuk diubah.
Future<void> forkChat(BuildContext context, Server s, String chat, String e, {required String folder, bool ganti = false}) async {
  final n = Navigator.of(context), a = Lingkup.baca(context);
  final d = await s.coba('chat.fork', {'chat': chat, 'e': e});
  if (d is! Isi || !n.mounted) return;
  final teks = d['text'] as String? ?? '';
  final id = d['chat'] as String?;
  if (id == null) {
    // Pesan pertama: tidak ada isi sebelumnya, jadi cukup mulai chat baru dengan tulisan itu.
    a.titipkan(teks, folder);
    return n.popUntil((r) => r.isFirst);
  }
  final baru = s.buka(id);
  if (teks.isNotEmpty) baru.tulisan.text = teks;
  final rute = ruteKe<void>(LayarChat(ruang: baru));
  unawaited(ganti ? n.pushReplacement(rute) : n.push(rute));
}

class _KolomNama extends StatefulWidget {
  const _KolomNama(this.awal, {required this.batal, required this.simpan});
  final String awal;
  final VoidCallback batal;
  final ValueChanged<String> simpan;
  @override
  State<_KolomNama> createState() => _KolomNamaState();
}

class _KolomNamaState extends State<_KolomNama> {
  late final _isi = TextEditingController(text: widget.awal)..selection = TextSelection(baseOffset: 0, extentOffset: widget.awal.length);
  final _fokus = FocusNode();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _fokus.requestFocus();
    });
  }

  @override
  void dispose() {
    _isi.dispose();
    _fokus.dispose();
    super.dispose();
  }

  void _simpan() {
    final x = _isi.text.trim();
    if (x.isNotEmpty) widget.simpan(x.length > 200 ? x.substring(0, 200) : x);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        KolomSatu(isi: _isi, fokus: _fokus, petunjuk: t.namaChat, onSelesai: (_) => _simpan()),
        jarakDok,
        ValueListenableBuilder(
          valueListenable: _isi,
          builder: (context, v, _) => TombolBerdua(Tombol(t.batal, onTap: widget.batal), Tombol(t.simpan, jenis: JenisTombol.utama, tinggi: 48, onTap: v.text.trim().isEmpty ? null : _simpan)),
        ),
      ],
    );
  }
}
