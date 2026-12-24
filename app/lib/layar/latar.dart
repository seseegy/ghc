library;

import 'package:flutter/widgets.dart';

import '../bagian/barang.dart';
import '../bagian/kerangka.dart';
import '../bagian/rel.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../protokol/pesan.dart';
import '../rupa/nempel.dart';
import '../rupa/rupa.dart';
import 'beranda.dart' show BarisDaftar;

/// Subagent dan kerja latar satu chat. Satu dipilih, lalu dihentikan atau diminta melapor dari dok.
class LayarLatar extends StatefulWidget {
  const LayarLatar({super.key, required this.ruang, this.awal});
  final RuangChat ruang;
  final String? awal;
  @override
  State<LayarLatar> createState() => _LayarLatarState();
}

class _LayarLatarState extends State<LayarLatar> {
  late String? _pilih = widget.awal;
  RuangChat get r => widget.ruang;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: r,
        builder: (context, _) {
          final t = context.t, w = context.w;
          final agents = r.k.subagent.values.toList(), latar = r.k.latar.values.toList().reversed.toList();
          final hidup = [for (final a in agents) if (a.hidup) 'a:${a.id}', for (final j in latar) if (j.hidup) 'j:${j.id}'];
          final pilih = hidup.contains(_pilih) ? _pilih : hidup.firstOrNull;
          Widget tanda(String id, Widget anak) => ColoredBox(color: pilih == id && hidup.length > 1 ? w.kartu : const Color(0x00000000), child: anak);
          Widget judul(String s) => BarisRel(child: Padding(padding: const EdgeInsets.only(top: 16, bottom: 6), child: Text(s, style: Huruf.kecil.w(w.redup))));
          Widget waktu(Widget x) => DefaultTextStyle.merge(style: Huruf.monoKecil.w(w.redup), child: x);
          return Kerangka(
            kepala: Kepala(judul: t.yangJalan, sub: r.judul),
            isi: agents.isEmpty && latar.isEmpty
                ? Center(child: Text(t.tidakAdaJalan, style: Huruf.isi.w(w.redup)))
                : ListView(
                    padding: const EdgeInsets.only(bottom: Kerangka.balik + Kerangka.ruangNempel),
                    children: [
                      if (agents.isNotEmpty) judul(t.subagent),
                      for (final a in agents)
                        tanda(
                          'a:${a.id}',
                          BarisDaftar(
                            butir: a.hidup ? Butir.subagent : (a.keadaan == 'done' ? Butir.selesai : Butir.gagal),
                            judul: a.judul,
                            sub: a.keadaan == 'waiting' ? t.menungguGiliran : (a.hidup && a.terakhir != null ? a.terakhir! : t.subagentIsi(a.profil, a.alat, t.angka(a.kredit))),
                            kanan: a.ms > 0 ? waktu(Text(t.lama(a.ms))) : null,
                            onTap: a.hidup ? () => setState(() => _pilih = 'a:${a.id}') : null,
                          ),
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
                            onTap: j.hidup ? () => setState(() => _pilih = 'j:${j.id}') : null,
                          ),
                        ),
                    ],
                  ),
            dok: pilih == null
                ? null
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
