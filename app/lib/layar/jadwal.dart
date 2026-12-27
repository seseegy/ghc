/// Layar daftar pesan terjadwal dan lembar cepat "Kirim nanti…" (WIB).
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/server.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'dok_sambungan.dart' show bukaPilihan;

/// Menampilkan pilihan cepat untuk menjadwalkan pesan sekali jalan (kirim nanti).
Future<void> bukaKirimNanti(
  BuildContext context, {
  required Server server,
  required String? chat,
  required String? folder,
  required String pesan,
  VoidCallback? setelah,
}) async {
  final teks = pesan.trim();
  if (teks.isEmpty) return;
  final t = context.t, w = context.w;
  final sekarangWib = DateTime.now().toUtc().add(const Duration(hours: 7));
  DateTime malam22 = DateTime.utc(sekarangWib.year, sekarangWib.month, sekarangWib.day, 22, 0).subtract(const Duration(hours: 7));
  if (malam22.isBefore(DateTime.now())) malam22 = malam22.add(const Duration(days: 1));
  DateTime besok7 = DateTime.utc(sekarangWib.year, sekarangWib.month, sekarangWib.day + 1, 7, 0).subtract(const Duration(hours: 7));

  final opsi = <(String, String, int)>[
    (t.id ? '1 jam lagi' : 'In 1 hour', t.id ? 'Sekali jalan' : 'One-time', DateTime.now().add(const Duration(hours: 1)).millisecondsSinceEpoch),
    (t.id ? 'Nanti malam 22.00 WIB' : 'Tonight 22:00 WIB', t.id ? 'Sekali jalan' : 'One-time', malam22.millisecondsSinceEpoch),
    (t.id ? 'Besok pagi 07.00 WIB' : 'Tomorrow 07:00 WIB', t.id ? 'Sekali jalan' : 'One-time', besok7.millisecondsSinceEpoch),
  ];

  await bukaPilihan(context, judul: t.id ? 'Kirim nanti…' : 'Send later…', isi: (tutup) => [
        Text(t.id ? 'Dijadwalkan di server dengan batas 5 kredit.' : 'Scheduled on server with a 5-credit limit.', style: Huruf.kecil.w(w.redup)),
        jarakDok,
        for (final (judul, sub, ms) in opsi)
          BarisMenu(
            ikon: Ikon.jam,
            judul: judul,
            sub: sub,
            onTap: () async {
              tutup();
              try {
                await server.minta('schedule.add', {
                  'message': teks,
                  'chat': ?chat,
                  if (chat == null && folder != null) 'folder': folder,
                  'kind': 'once',
                  'runAt': ms,
                  'maxCredits': 5,
                  'mode': 'ask_risky',
                });
                server.saatKabar?.call(t.id ? 'Dijadwalkan: $judul' : 'Scheduled: $judul');
                setelah?.call();
              } catch (e) {
                server.saatKabar?.call(e.toString());
              }
            },
          ),
      ]);
}

class LayarJadwal extends StatefulWidget {
  const LayarJadwal({super.key, required this.server, this.chat});
  final Server server;
  final String? chat;

  @override
  State<LayarJadwal> createState() => _LayarJadwalState();
}

class _LayarJadwalState extends State<LayarJadwal> {
  List<Isi>? _daftar;
  bool _memuat = true;
  String? _galat;

  Server get s => widget.server;

  @override
  void initState() {
    super.initState();
    unawaited(_muat());
  }

  Future<void> _muat() async {
    setState(() {
      _memuat = true;
      _galat = null;
    });
    try {
      final d = await s.minta('schedule.list', {if (widget.chat != null) 'chat': widget.chat}) as Isi;
      if (!mounted) return;
      setState(() {
        _daftar = (d['items'] as List? ?? const []).cast<Isi>();
        _memuat = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _galat = e.toString();
        _memuat = false;
      });
    }
  }

  Future<void> _aksi(String jenis, String id) async {
    try {
      await s.minta(jenis, {'schedule': id});
      await _muat();
    } catch (e) {
      s.saatKabar?.call(e.toString());
    }
  }

  String _formatWaktu(int? ms) {
    if (ms == null) return '-';
    final wib = DateTime.fromMillisecondsSinceEpoch(ms, isUtc: true).add(const Duration(hours: 7));
    final hh = wib.hour.toString().padLeft(2, '0');
    final mm = wib.minute.toString().padLeft(2, '0');
    return '${wib.day}/${wib.month} $hh:$mm WIB';
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    final items = _daftar ?? const <Isi>[];
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.id ? 'Jadwal' : 'Schedules', sub: widget.chat == null ? s.kenal.nama : (t.id ? 'Chat ini' : 'This chat')),
      dok: null,
      isi: ListView(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, Kerangka.balik + 24),
        children: [
          if (_memuat)
            Padding(padding: const EdgeInsets.all(24), child: Text(t.id ? 'Memuat jadwal…' : 'Loading schedules…', style: Huruf.isi.w(w.redup)))
          else if (_galat != null)
            Padding(padding: const EdgeInsets.all(24), child: Text(_galat!, style: Huruf.isi.w(w.gagal)))
          else if (items.isEmpty)
            Padding(
              padding: const EdgeInsets.all(24),
              child: Text(
                t.id ? 'Belum ada pesan terjadwal. Tahan tombol kirim di chat untuk memilih "Kirim nanti…".' : 'No scheduled messages yet. Hold the send button in a chat to pick "Send later…".',
                style: Huruf.isi.w(w.redup),
              ),
            )
          else
            for (final j in items)
              Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(16), border: Border.all(color: w.garis)),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        const GambarIkon(Ikon.jam, ukuran: 16),
                        const SizedBox(width: 8),
                        Expanded(child: Text(j['name'] as String? ?? (j['message'] as String? ?? ''), maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.isi.copyWith(color: w.teks, fontWeight: FontWeight.w600))),
                        ExcludeSemantics(
                          child: j['done'] == true
                              ? Text(t.id ? 'Selesai' : 'Done', style: Huruf.kecil.w(w.berhasil))
                              : Saklar(
                                  nyala: j['paused'] != true,
                                  onUbah: (nyala) => unawaited(_aksi(nyala ? 'schedule.resume' : 'schedule.pause', j['id']! as String)),
                                ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      [
                        j['kind'] as String? ?? 'once',
                        if (j['done'] == true)
                          (t.id ? 'selesai' : 'done')
                        else if (j['paused'] == true)
                          (j['pausedReason'] == 'failures' ? (t.id ? 'jeda (gagal 3×)' : 'paused (3 fails)') : (t.id ? 'jeda' : 'paused'))
                        else
                          _formatWaktu(j['nextRunAt'] as int?),
                        '${j['maxCredits'] ?? 0} ${t.id ? 'kr' : 'cr'}',
                        j['mode'] as String? ?? 'ask_risky',
                      ].join(' · '),
                      style: Huruf.kecil.w(w.redup),
                    ),
                    const SizedBox(height: 8),
                    Align(
                      alignment: Alignment.centerRight,
                      child: Tekan(
                        onTap: () => unawaited(_aksi('schedule.remove', j['id']! as String)),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                          child: Text(t.hapus, style: Huruf.kecil.w(w.gagal)),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
        ],
      ),
    );
  }
}
