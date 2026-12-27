/// Info satu chat: konteks yang terpakai, kredit per model, alasan Router Pintar, dan instruksi khususnya.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/barang.dart' show TeksKaya;
import '../bagian/halaman.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kolom.dart';
import '../bagian/salin.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../keadaan/uraian.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'alat_chat.dart';
import 'dok_sambungan.dart';
import 'jadwal.dart';
import 'kredit.dart';
import 'model.dart';
import 'rute.dart';

class LayarInfo extends StatelessWidget {
  const LayarInfo({super.key, required this.ruang, this.kini});
  final RuangChat ruang;
  final DateTime? kini;

  @override
  Widget build(BuildContext context) {
    final t = context.t, r = ruang, s = r.server;
    return HalamanServer(
      server: s,
      judul: t.infoChat,
      sub: r.judul,
      perlu: ('info', t.infoChat),
      ambil: () => s.minta('chat.info', {'chat': r.chat}),
      isi: (context, d, lakukan) => _isi(context, d, lakukan),
    );
  }

  List<Widget> _isi(BuildContext context, Isi d, Pengubah lakukan) {
    final t = context.t, w = context.w, r = ruang, s = r.server;
    final kini_ = kini ?? DateTime.now();
    final k = d['context'] as Isi?, biaya = d['cost']! as Isi;
    final model = (biaya['rows']! as List).cast<Isi>(), untuk = (biaya['purposes']! as List).cast<Isi>();
    final prompt = d['prompt'] as String? ?? '', batas = d['limit'] as num? ?? 0, mulai = d['started'] as int?;
    final alasan = r.k.hidup.alasan ?? r.k.entri.reversed.expand((e) => e.isi).where((b) => b.k == 'turn').map((b) => Ringkasan(b.j).alasan).firstOrNull;
    const panah = Padding(padding: EdgeInsets.only(left: 10), child: GambarIkon(Ikon.kanan, ukuran: 18));
    void ke(Widget l) => unawaited(buka(context, l));
    return [
      JudulBagian(t.konteksJudul, awal: true),
      if (k == null)
        Text(r.k.terminal ? t.konteksTerminal : t.konteksBelum, style: Huruf.isi.w(w.redup))
      else
        ..._konteks(context, k),
      JudulBagian(t.kreditChat),
      MergeSemantics(child: Wrap(crossAxisAlignment: WrapCrossAlignment.end, spacing: 8, children: [Text(t.biaya(t.angka(biaya['total']! as num), biaya['estimated'] != true), style: Huruf.judul.w(w.teks)), if (batas > 0) Padding(padding: const EdgeInsets.only(bottom: 3), child: Text(t.dariBatas(t.angka(batas)), style: Huruf.kecil.w(w.redup)))])),
      BarisMenu(
        ikon: Ikon.perisai,
        judul: t.batasChatJudul,
        sub: r.k.terminal ? t.tutupTerminal : (batas > 0 ? t.batasChatIsi(t.angka(batas)) : t.batasChatMati),
        kanan: panah,
        onTap: r.k.terminal || !s.tersambung ? null : () => unawaited(aturBatasChat(context, s, r.chat!, batas, () => unawaited(lakukan(() => s.minta('chat.info', {'chat': r.chat}))))),
      ),
      for (final m in model) BarisFakta(m['model']! as String, t.angka(m['credits']! as num), mono: true, sub: [t.permintaan(m['requests']! as int), '${t.token(m['tokens']! as num)} token', if ((m['floored']! as int) > 0) t.kenaMinimum(m['floored']! as int)].join(' · ')),
      if (untuk.length > 1) ...[const SizedBox(height: 6), for (final x in untuk) BarisFakta(x['name']! as String, t.angka(x['credits']! as num))],
      if (alasan != null) ...[
        JudulBagian(t.alasanPintar),
        TeksKaya(uraiBaris(alasan), gaya: Huruf.isi.w(w.teks)),
      ],
      JudulBagian(t.chatIni),
      BarisFakta(t.folder, d['folder']! as String),
      if (mulai != null) BarisFakta(t.mulaiPada, t.kapanLengkap(mulai, kini_)),
      BarisFakta(t.pesanmuJumlah, '${d['messages']}'),
      const SizedBox(height: 10),
      BarisMenu(
        ikon: Ikon.pensil,
        judul: t.instruksiKhusus,
        sub: prompt.isEmpty ? t.instruksiKosong : prompt.replaceAll('\n', ' '),
        kanan: panah,
        onTap: () => unawaited(aturInstruksi(context, r, prompt, sesudah: () => lakukan(() => s.minta('chat.info', {'chat': r.chat})))),
      ),
      BarisMenu(ikon: Ikon.otak, judul: t.ingatan, sub: t.ingatanSub, kanan: panah, onTap: () => ke(LayarIngatan(ruang: r))),
      BarisMenu(ikon: Ikon.bintang, judul: 'Skill', sub: t.skillSub, kanan: panah, onTap: () => ke(LayarSkill(ruang: r))),
      BarisMenu(ikon: Ikon.server, judul: 'MCP', sub: t.mcpSub, kanan: panah, onTap: () => ke(LayarMcp(ruang: r))),
      BarisMenu(ikon: Ikon.jam, judul: t.id ? 'Jadwal' : 'Schedules', sub: t.id ? 'Pesan terjadwal untuk chat ini' : 'Scheduled messages for this chat', kanan: panah, onTap: () => ke(LayarJadwal(server: s, chat: r.chat))),
      BarisMenu(ikon: Ikon.unduh, judul: t.ekspor, sub: t.eksporSub, onTap: !s.tersambung ? null : () => unawaited(eksporChat(context, r))),
    ];
  }

  List<Widget> _konteks(BuildContext context, Isi k) {
    final t = context.t, w = context.w;
    final total = k['total']! as int, luas = k['window']! as int, ringkas = k['compactAt']! as int;
    final bagian = (k['parts']! as List).cast<Isi>(), besar = (k['largest']! as List).cast<Isi>();
    final isi = luas <= 0 ? 0.0 : (total / luas).clamp(0.0, 1.0), penuh = ringkas > 0 && total > ringkas * .85;
    final terbesar = bagian.fold(1, (a, x) => max(a, x['tokens']! as int));
    return [
      Row(
        children: [
          CincinKonteks(isi, ukuran: 56, tebal: 6),
          const SizedBox(width: 16),
          Expanded(
            child: MergeSemantics(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(t.konteksDari(t.token(total), t.token(luas), k['measured'] == true), style: Huruf.subjudul.w(w.teks)),
                Text(t.diringkasDi(t.token(ringkas)), style: Huruf.kecil.w(penuh ? w.tanya : w.redup)),
                Text(k['model'] as String? ?? '', style: Huruf.kecil.w(w.redup)),
              ]),
            ),
          ),
        ],
      ),
      const SizedBox(height: 12),
      for (final x in bagian)
        if ((x['tokens']! as int) > 0)
          MergeSemantics(
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(children: [Expanded(child: Text(x['name']! as String, style: Huruf.kecil.w(w.teks))), Text(t.token(x['tokens']! as int), style: Huruf.monoKecil.w(w.redup))]),
                const SizedBox(height: 4),
                Batang((x['tokens']! as int) / terbesar, warna: w.aksi),
              ]),
            ),
          ),
      if (besar.isNotEmpty) ...[
        JudulBagian(t.palingBesar),
        for (final x in besar.take(5)) BarisFakta(x['what'] as String? ?? '', t.token(x['tokens']! as int)),
      ],
    ];
  }
}

/// Seberapa penuh konteksnya, sebagai cincin.
class CincinKonteks extends StatelessWidget {
  const CincinKonteks(this.isi, {super.key, this.ukuran = 20, this.tebal = 3});
  final double isi, ukuran, tebal;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return CustomPaint(size: Size.square(ukuran), painter: _Cincin(isi.clamp(0, 1), tebal, w.garis, isi >= .8 ? w.tanya : w.tautan));
  }
}

class _Cincin extends CustomPainter {
  const _Cincin(this.isi, this.tebal, this.dasar, this.warna);
  final double isi, tebal;
  final Color dasar, warna;
  @override
  void paint(Canvas c, Size s) {
    final kotak = (Offset.zero & s).deflate(tebal / 2);
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = tebal
      ..strokeCap = StrokeCap.round;
    c.drawArc(kotak, 0, pi * 2, false, p..color = dasar);
    if (isi > 0) c.drawArc(kotak, -pi / 2, pi * 2 * max(isi, .02), false, p..color = warna);
  }

  @override
  bool shouldRepaint(_Cincin l) => l.isi != isi || l.warna != warna || l.dasar != dasar;
}

/// Cincin di kepala chat; membuka info chat.
class TombolKonteks extends StatelessWidget {
  const TombolKonteks(this.isi, {super.key, required this.onTap});
  final double isi;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => Tekan(onTap: onTap, label: '${context.t.infoChat}. ${context.t.konteks((isi * 100).round())}', child: SizedBox.square(dimension: 44, child: Center(child: CincinKonteks(isi, ukuran: 21))));
}

Future<void> aturInstruksi(BuildContext context, RuangChat r, String kini, {VoidCallback? sesudah}) {
  final s = r.server;
  if (!s.bisa.contains('prompt')) {
    s.saatKabar?.call(context.t.perluServer(context.t.instruksiKhusus));
    return Future.value();
  }
  return bukaPilihan(context, judul: context.t.instruksiKhusus, isi: (tutup) => [
        Text(context.t.instruksiIsi, style: Huruf.kecil.w(context.w.redup)),
        jarakDok,
        KolomTersimpan(
          awal: kini,
          petunjuk: context.t.instruksiPetunjuk,
          bolehKosong: true,
          batal: tutup,
          simpan: (x) async {
            tutup();
            if (x == kini.trim() || await s.coba('chat.prompt', {'chat': r.chat, 'text': x}) == null) return;
            s.saatKabar?.call(x.isEmpty ? s.teks.instruksiHapus : s.teks.instruksiSimpan);
            sesudah?.call();
          },
        ),
      ]);
}

/// Kolom beberapa baris dengan tombol batal dan simpan.
class KolomTersimpan extends StatefulWidget {
  const KolomTersimpan({super.key, required this.awal, required this.petunjuk, required this.batal, required this.simpan, this.bolehKosong = false});
  final String awal, petunjuk;
  final VoidCallback batal;
  final ValueChanged<String> simpan;
  final bool bolehKosong;
  @override
  State<KolomTersimpan> createState() => _KolomTersimpanState();
}

class _KolomTersimpanState extends State<KolomTersimpan> {
  late final _isi = TextEditingController(text: widget.awal);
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

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          KolomCatatan(isi: _isi, fokus: _fokus, petunjuk: widget.petunjuk),
          jarakDok,
          ValueListenableBuilder(
            valueListenable: _isi,
            builder: (context, v, _) => TombolBerdua(Tombol(context.t.batal, onTap: widget.batal), Tombol(context.t.simpan, jenis: JenisTombol.utama, tinggi: 48, onTap: v.text.trim().isEmpty && !widget.bolehKosong ? null : () => widget.simpan(v.text.trim()))),
          ),
        ],
      );
}

/// Menulis chat sebagai Markdown, lalu dibagikan, disimpan, atau disalin.
Future<void> eksporChat(BuildContext context, RuangChat r) async {
  final s = r.server, app = Lingkup.baca(context), t = context.t;
  if (!s.bisa.contains('export')) return s.saatKabar?.call(t.perluServer(t.ekspor));
  final d = await s.coba('chat.export', {'chat': r.chat});
  if (d is! Isi || !context.mounted) return;
  final nama = d['name']! as String, teks = d['text']! as String, samar = d['hidden']! as int;
  final isi = Uint8List.fromList(utf8.encode(teks));
  await bukaPilihan(context, judul: t.ekspor, isi: (tutup) => [
        Text([nama, t.ukuran(isi.length)].join(' · '), style: Huruf.kecil.w(context.w.redup)),
        Padding(padding: const EdgeInsets.only(top: 4, bottom: 6), child: Text(samar > 0 ? t.eksporSamar(samar) : t.eksporPeriksa, style: Huruf.kecil.w(samar > 0 ? context.w.tanya : context.w.redup))),
        BarisMenu(ikon: Ikon.bagikan, judul: t.bagikan, onTap: () {
          tutup();
          unawaited(app.hp.bagikanBerkas(nama, 'text/markdown', isi).catchError((Object _) => app.beriTahu(t.gambarGagalSimpan)));
        }),
        BarisMenu(ikon: Ikon.unduh, judul: t.simpanKeHp, onTap: () {
          tutup();
          unawaited(() async {
            try {
              if (await app.hp.simpanBerkas(nama, 'text/markdown', isi)) app.beriTahu(t.tersimpanDi(nama));
            } catch (_) {
              app.beriTahu(t.gambarGagalSimpan);
            }
          }());
        }),
        BarisSalin(t.salin, teks, tutup: tutup),
      ]);
}
