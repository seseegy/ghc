library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/barang.dart';
import '../bagian/kerangka.dart';
import '../bagian/rel.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/nempel.dart';
import '../rupa/rupa.dart';
import 'atur_subagent.dart';
import 'beranda.dart' show BarisDaftar;
import 'langkah.dart';
import 'rute.dart';
import 'subagent.dart';

/// Subagent dan kerja latar satu chat. Satu dipilih, lalu dihentikan atau diminta melapor dari dok.
class LayarLatar extends StatefulWidget {
  const LayarLatar({super.key, required this.ruang, this.awal, this.aksi = const AksiChat()});
  final AksiChat aksi;
  final RuangChat ruang;
  final String? awal;
  @override
  State<LayarLatar> createState() => _LayarLatarState();
}

class _LayarLatarState extends State<LayarLatar> {
  late String? _pilih = widget.awal;
  RuangChat get r => widget.ruang;

  /// Server baru bisa menampilkan isi subagent dan log utuhnya; yang sudah selesai pun masih terdaftar.
  bool get _bisaBuka => r.server.bisa.contains('agent') && r.server.bisa.contains('log') && r.chat != null;
  List<Isi> _semua = const [];
  String? _tanda;

  @override
  void initState() {
    super.initState();
    r.addListener(_berubah);
    _berubah();
  }

  @override
  void dispose() {
    r.removeListener(_berubah);
    super.dispose();
  }

  /// Daftarnya diambil lagi begitu ada subagent yang mulai atau selesai.
  void _berubah() {
    final n = r.k.subagent.keys.join(' ');
    if (!_bisaBuka || n == _tanda || !r.server.tersambung) return;
    _tanda = n;
    unawaited(r.server.minta('agents', {'chat': r.chat}).then((d) {
      if (mounted) setState(() => _semua = ((d! as Isi)['agents']! as List).cast());
    }, onError: (_) => _tanda = null));
  }

  void _bukaAgent(String id, String judul) => unawaited(buka(context, LayarSubagent(ruang: r, id: id, judul: judul, aksi: widget.aksi)));
  Future<void> _lanjutkan(String id) async {
    if (!await r.kirimAgent(id) || !mounted) return;
    _tanda = null;
    _berubah();
  }

  Future<void> _atur() async {
    await buka<void>(context, LayarAturSubagent(server: r.server, ruang: r, aksi: widget.aksi));
    if (!mounted) return;
    _tanda = null;
    _berubah();
  }

  void _bukaLog(KerjaLatar j) => unawaited(buka(
      context,
      LayarKeluaran(
        judul: j.judul,
        samping: j.hidup ? context.t.kerjaLatar : context.t.berhentiKode(j.kode),
        sumber: SumberKeluaran((dari) async => await r.server.minta('job.log', {'chat': r.chat, 'job': j.id, 'from': ?dari}) as Isi),
        onHenti: () => r.henti('job', '${j.id}'),
      )));

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: r,
        builder: (context, _) {
          final t = context.t, w = context.w;
          final agents = r.k.subagent.values.toList(), bisa = _bisaBuka;
          final nomor = {for (final a in agents) ?a.no};
          final dulu = [for (final a in _semua) if (!r.k.subagent.containsKey(a['id']) && !nomor.contains(a['no'])) a];
          final putus = [for (final a in dulu) if (a['state'] == 'cut') a], usai = [for (final a in dulu) if (a['state'] != 'cut') a];
          final ditunggu = [for (final a in agents) if (!a.diLatar) a], menyusul = [for (final a in agents) if (a.diLatar) a];
          final latar = r.k.latar.values.toList().reversed.toList();
          final hidup = [for (final a in agents) if (a.hidup) 'a:${a.id}', for (final j in latar) if (j.hidup) 'j:${j.id}'];
          final pilih = hidup.contains(_pilih) ? _pilih : hidup.firstOrNull;
          Widget tanda(String id, Widget anak) => ColoredBox(color: !bisa && pilih == id && hidup.length > 1 ? w.kartu : const Color(0x00000000), child: anak);
          Widget judul(String s) => BarisRel(child: Padding(padding: const EdgeInsets.only(top: 16, bottom: 6), child: Text(s, style: Huruf.kecil.w(w.redup))));
          Widget waktu(Widget x) => DefaultTextStyle.merge(style: Huruf.monoKecil.w(w.redup), child: x);
          return Kerangka(
            kepala: Kepala(judul: bisa ? t.subagentLatar : t.yangJalan, sub: r.judul),
            isi: agents.isEmpty && latar.isEmpty && dulu.isEmpty
                ? Center(child: Text(t.tidakAdaJalan, style: Huruf.isi.w(w.redup)))
                : ListView(
                    padding: const EdgeInsets.only(bottom: Kerangka.balik + Kerangka.ruangNempel),
                    children: [
                      for (final (nama, isi) in [(t.ditungguAgent, ditunggu), (t.diLatarMenyusul, menyusul)]) ...[
                        if (isi.isNotEmpty) judul(nama),
                        for (final a in isi)
                          tanda(
                            'a:${a.id}',
                            BarisDaftar(
                              butir: a.hidup ? Butir.subagent : (a.keadaan == 'done' ? Butir.selesai : Butir.gagal),
                              judul: a.judul,
                              sub: [?a.sebagai, a.keadaan == 'waiting' ? t.menungguGiliran : (a.hidup && a.terakhir != null ? a.terakhir! : t.subagentIsi(a.profil, a.alat, t.angka(a.kredit)))].join(' · '),
                              kanan: a.ms > 0 ? waktu(Text(t.lama(a.ms))) : null,
                              onTap: bisa ? () => _bukaAgent(a.id, a.judul) : (a.hidup ? () => setState(() => _pilih = 'a:${a.id}') : null),
                            ),
                          ),
                      ],
                      if (putus.isNotEmpty) judul(t.terputusMati),
                      for (final a in putus)
                        BarisDaftar(
                          butir: Butir.putus,
                          judul: a['title']! as String,
                          sub: [?a['as'], t.terputusDi(a['calls']! as int)].join(' · '),
                          kanan: r.server.bisa.contains('agent.send') ? Cip(t.lanjutkanSubagent, onTap: r.server.tersambung ? () => unawaited(_lanjutkan(a['id']! as String)) : null) : null,
                          onTap: () => _bukaAgent(a['id']! as String, a['title']! as String),
                        ),
                      if (usai.isNotEmpty) judul(t.subagentSelesai),
                      for (final a in usai)
                        BarisDaftar(
                          butir: const {'done', 'partial'}.contains(a['state']) ? Butir.selesai : Butir.gagal,
                          judul: a['title']! as String,
                          sub: [?a['as'], t.keadaanAgent(a['state']! as String), t.pemakaianAlat(a['calls']! as int), if ((a['credits']! as num) > 0) t.biaya(t.angka(a['credits']! as num), true)].join(' · '),
                          kanan: waktu(Text(t.lama(a['ms']! as int))),
                          onTap: () => _bukaAgent(a['id']! as String, a['title']! as String),
                        ),
                      if (latar.isNotEmpty) judul(t.kerjaLatar),
                      for (final j in latar)
                        tanda(
                          'j:${j.id}',
                          BarisDaftar(
                            butir: j.hidup ? Butir.latar : (j.kode == 0 ? Butir.selesai : Butir.gagal),
                            judul: j.judul,
                            sub: j.hidup ? (ekorKeluaran(j.ekor ?? '', 1).firstOrNull?.trim() ?? '') : t.berhentiKode(j.kode),
                            kanan: waktu(j.hidup ? Berjalan(j.mulai, (ms) => Text(t.lama(ms))) : Text(t.lama(j.selesai! - j.mulai))),
                            onTap: bisa ? () => _bukaLog(j) : (j.hidup ? () => setState(() => _pilih = 'j:${j.id}') : null),
                          ),
                        ),
                    ],
                  ),
            dok: pilih == null || bisa
                ? (r.server.bisa.contains('agent.kinds') && r.chat != null ? IsiDok('atur', Tombol(t.aturSubagent, ikon: Ikon.subagent, tinggi: 48, onTap: () => unawaited(_atur()))) : null)
                : IsiDok(
                    'latar',
                    sikap: SikapNempel.bekerja,
                    _tombol(context, pilih),
                  ),
          );
        },
      );

  Widget _tombol(BuildContext context, String pilih) {
    final t = context.t, agent = pilih.startsWith('a:'), id = pilih.substring(2);
    final bisa = r.server.tersambung;
    final henti = Tombol(t.hentikan, onTap: bisa ? () => r.henti(agent ? 'agent' : 'job', id) : null);
    if (!agent || Subagent(r.k.subagent[id]!.j).keadaan != 'running') return henti;
    return TombolBerdua(Tombol(t.mintaLaporan, onTap: bisa ? () => r.henti('wrap', id) : null), henti);
  }
}
