/// Kartu dan layar grafik aktivitas harian (WIB), memakai data dari server (`activity`).
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/kerangka.dart';
import '../bagian/tekan.dart';
import '../bahasa/teks.dart';
import '../protokol/pesan.dart';
import '../rupa/rupa.dart';
import '../keadaan/server.dart';
import 'rute.dart';

Color warnaTingkat(Warna w, int tingkat) => switch (tingkat) {
      1 => Color.lerp(w.tombol, w.berhasil, .30)!,
      2 => Color.lerp(w.tombol, w.berhasil, .55)!,
      3 => Color.lerp(w.tombol, w.berhasil, .80)!,
      4 => w.berhasil,
      _ => w.tombol,
    };

class HariAktivitas {
  const HariAktivitas({
    required this.tanggal,
    required this.giliran,
    required this.chat,
    required this.berkas,
    required this.commit,
    required this.kredit,
    required this.ms,
    required this.tingkat,
    this.model,
  });

  final String tanggal;
  final int giliran, chat, berkas, commit, ms, tingkat;
  final num kredit;
  final String? model;

  factory HariAktivitas.dari(Isi j) => HariAktivitas(
        tanggal: j['date']! as String,
        giliran: (j['turns'] as num?)?.round() ?? 0,
        chat: (j['chats'] as num?)?.round() ?? 0,
        berkas: (j['filesChanged'] as num?)?.round() ?? 0,
        commit: (j['commits'] as num?)?.round() ?? 0,
        kredit: (j['credits'] as num?) ?? 0,
        ms: (j['ms'] as num?)?.round() ?? 0,
        tingkat: (j['level'] as num?)?.round() ?? 0,
        model: j['topModel'] as String?,
      );
}

class LaporanAktivitas {
  const LaporanAktivitas({
    required this.by,
    required this.today,
    required this.total,
    required this.thisWeek,
    required this.weekDelta,
    required this.custom,
    required this.days,
    this.busiestDate,
    this.busiestValue,
  });

  final String by, today;
  final num total, thisWeek, weekDelta;
  final bool custom;
  final String? busiestDate;
  final num? busiestValue;
  final List<HariAktivitas> days;

  factory LaporanAktivitas.dari(Isi j) {
    final busy = j['busiestDay'] as Isi?;
    return LaporanAktivitas(
      by: j['by'] as String? ?? 'turns',
      today: j['today'] as String? ?? '',
      total: (j['total'] as num?) ?? 0,
      thisWeek: (j['thisWeek'] as num?) ?? 0,
      weekDelta: (j['weekDelta'] as num?) ?? 0,
      custom: j['custom'] == true,
      busiestDate: busy?['date'] as String?,
      busiestValue: busy?['value'] as num?,
      days: [for (final d in (j['days'] as List? ?? const [])) HariAktivitas.dari((d as Map).cast())],
    );
  }
}

/// Kartu ringkas di beranda (~20 minggu terakhir, berakhir di minggu ini).
class KartuAktivitas extends StatelessWidget {
  const KartuAktivitas({super.key, required this.laporan, required this.server});
  final LaporanAktivitas laporan;
  final Server server;

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    final minggu = (laporan.days.length / 7).ceil().clamp(1, 20);
    final delta = laporan.weekDelta;
    final deltaStr = delta > 0 ? ' ↑${t.angka(delta, 0)}' : (delta < 0 ? ' ↓${t.angka(-delta, 0)}' : '');
    return Tekan(
      onTap: () => unawaited(buka(context, LayarAktivitas(server: server, awal: laporan))),
      skala: .985,
      child: Container(
        margin: const EdgeInsets.fromLTRB(16, 6, 16, 8),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(20)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(children: [
              Text(t.id ? 'Aktivitas' : 'Activity', style: Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w600)),
              const Spacer(),
              Text('${t.id ? 'minggu ini' : 'this week'} ${t.angka(laporan.thisWeek, 0)}', style: Huruf.kecil.w(w.redup)),
              if (deltaStr.isNotEmpty) Text(deltaStr, style: Huruf.kecil.w(delta > 0 ? w.berhasil : w.redup)),
            ]),
            const SizedBox(height: 10),
            _KisiAktivitas(days: laporan.days, today: laporan.today, maksMinggu: minggu),
          ],
        ),
      ),
    );
  }
}

class _KisiAktivitas extends StatelessWidget {
  const _KisiAktivitas({required this.days, required this.today, this.maksMinggu = 53, this.pilih, this.onPilih});
  final List<HariAktivitas> days;
  final String today;
  final int maksMinggu;
  final String? pilih;
  final ValueChanged<HariAktivitas>? onPilih;

  @override
  Widget build(BuildContext context) {
    final w = context.w, t = context.t;
    if (days.isEmpty) return const SizedBox.shrink();
    final map = {for (final d in days) d.tanggal: d};
    final akhir = DateTime.tryParse('${today}T00:00:00Z') ?? DateTime.now().toUtc();
    final seninIni = akhir.subtract(Duration(days: akhir.weekday - 1));
    final awal = seninIni.subtract(Duration(days: (maksMinggu - 1) * 7));
    final labelHari = t.id ? ['Sen', '', 'Rab', '', 'Jum', '', ''] : ['Mon', '', 'Wed', '', 'Fri', '', ''];

    Widget kotak(DateTime dt) {
      final key = '${dt.year}-${'${dt.month}'.padLeft(2, '0')}-${'${dt.day}'.padLeft(2, '0')}';
      if (key.compareTo(today) > 0) return const SizedBox(width: 11, height: 11);
      final d = map[key];
      final lvl = d?.tingkat ?? 0;
      final isToday = key == today;
      final isSel = key == pilih;
      final box = Container(
        width: 11,
        height: 11,
        decoration: BoxDecoration(
          color: warnaTingkat(w, lvl),
          borderRadius: BorderRadius.circular(3),
          border: isSel ? Border.all(color: w.teks, width: 1.5) : (isToday ? Border.all(color: w.tautan, width: 1.5) : null),
        ),
      );
      if (onPilih == null || d == null) return box;
      return Semantics(
        label: '$key, ${d.giliran} ${t.id ? 'giliran' : 'turns'}',
        button: true,
        child: GestureDetector(onTap: () => onPilih!(d), child: box),
      );
    }

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      reverse: true,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              for (final l in labelHari)
                SizedBox(height: 14, child: Padding(padding: const EdgeInsets.only(right: 6), child: Text(l, style: Huruf.kecil.copyWith(fontSize: 9, color: w.redup)))),
            ],
          ),
          for (var mg = 0; mg < maksMinggu; mg++)
            Padding(
              padding: const EdgeInsets.only(right: 3),
              child: Column(
                children: [
                  for (var h = 0; h < 7; h++) Padding(padding: const EdgeInsets.only(bottom: 3), child: kotak(awal.add(Duration(days: mg * 7 + h)))),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class LayarAktivitas extends StatefulWidget {
  const LayarAktivitas({super.key, required this.server, this.awal});
  final Server server;
  final LaporanAktivitas? awal;

  @override
  State<LayarAktivitas> createState() => _LayarAktivitasState();
}

class _LayarAktivitasState extends State<LayarAktivitas> {
  LaporanAktivitas? _laporan;
  String _by = 'turns';
  HariAktivitas? _pilih;
  bool _memuat = false;

  @override
  void initState() {
    super.initState();
    _laporan = widget.awal;
    if (_laporan == null) unawaited(_muat('turns'));
  }

  Future<void> _muat(String by) async {
    setState(() {
      _by = by;
      _memuat = true;
    });
    try {
      final raw = await widget.server.minta('activity', {'by': by}) as Isi;
      if (!mounted) return;
      final laporan = LaporanAktivitas.dari(raw);
      setState(() {
        _laporan = laporan;
        _pilih = null;
        _memuat = false;
      });
      if (by == 'turns') Lingkup.baca(context).kirimWidgetAktivitas(laporan);
    } catch (_) {
      if (!mounted) return;
      setState(() => _memuat = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, lap = _laporan;
    final pilihan = <(String, String)>[
      ('turns', t.id ? 'Giliran' : 'Turns'),
      ('results', t.id ? 'Hasil' : 'Results'),
      if (lap == null || !lap.custom) ('credits', t.id ? 'Kredit' : 'Credits'),
    ];
    return Kerangka(
      nempel: false,
      dok: null,
      kepala: Kepala(judul: t.id ? 'Aktivitas' : 'Activity', sub: t.id ? '1 tahun terakhir (WIB)' : 'Past year (WIB)'),
      isi: ListView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, Kerangka.balik + 24),
        children: [
          Wrap(
            spacing: 8,
            children: [
              for (final (k, label) in pilihan)
                Tekan(
                  onTap: () => unawaited(_muat(k)),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                    decoration: BoxDecoration(color: _by == k ? w.aksi : w.tombol, borderRadius: BorderRadius.circular(18)),
                    child: Text(label, style: Huruf.kecil.copyWith(color: _by == k ? w.diAksi : w.teks, fontWeight: FontWeight.w600)),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 16),
          if (_memuat && lap == null)
            Text(t.id ? 'Memuat…' : 'Loading…', style: Huruf.isi.w(w.redup))
          else if (lap != null) ...[
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(20)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _KisiAktivitas(days: lap.days, today: lap.today, pilih: _pilih?.tanggal, onPilih: (d) => setState(() => _pilih = d)),
                  const SizedBox(height: 10),
                  Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                    Text(t.id ? 'Sedikit ' : 'Less ', style: Huruf.kecil.w(w.redup)),
                    for (var i = 0; i < 5; i++)
                      Container(width: 10, height: 10, margin: const EdgeInsets.only(right: 3), decoration: BoxDecoration(color: warnaTingkat(w, i), borderRadius: BorderRadius.circular(2))),
                    Text(t.id ? ' Banyak' : ' More', style: Huruf.kecil.w(w.redup)),
                  ]),
                ],
              ),
            ),
            if (lap.total == 0)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(t.id ? 'Kotak terisi setiap hari kamu bekerja dengan agent.' : 'Squares fill in every day you work with the agent.', style: Huruf.kecil.w(w.redup)),
              ),
            if (_pilih != null)
              Container(
                margin: const EdgeInsets.only(top: 14),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(18)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(_pilih!.tanggal, style: Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 4),
                    Text('${_pilih!.giliran} ${t.id ? 'giliran' : 'turns'} · ${_pilih!.chat} chat · ${_pilih!.berkas} ${t.id ? 'berkas diubah' : 'files changed'} · ${_pilih!.commit} commit', style: Huruf.kecil.w(w.teks)),
                    if (!lap.custom)
                      Text('${t.angka(_pilih!.kredit)} ${t.id ? 'kredit' : 'credits'} · ${t.lama(_pilih!.ms)}', style: Huruf.kecil.w(w.tautan)),
                    if (_pilih!.model != null)
                      Text('${t.id ? 'Paling sering' : 'Most used'}: ${_pilih!.model}', style: Huruf.kecil.w(w.kunci)),
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }
}
