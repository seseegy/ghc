library;

import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/foundation.dart' show LicenseRegistry;
import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/memuat.dart';
import '../bagian/salin.dart';
import '../bagian/tombol.dart';
import '../bagian/tekan.dart';
import '../bahasa/teks.dart';
import '../keadaan/pengabar.dart';
import '../keadaan/pulau.dart';
import '../keadaan/server.dart';
import '../laporan.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../protokol/tautan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'dok_sambungan.dart';
import 'qr.dart';
import 'rute.dart';
import 'servers.dart';
import 'aktivitas.dart';
import 'bantuan.dart';
import 'jadwal.dart';
import 'mulai.dart';
import 'versi.dart';

class LayarPengaturan extends StatefulWidget {
  const LayarPengaturan({super.key, required this.server, this.awal, this.kini});
  final Server server;

  /// Daftar perangkat yang sudah ada, untuk gambar acuan.
  final List<Isi>? awal;
  final DateTime? kini;
  @override
  State<LayarPengaturan> createState() => _LayarPengaturanState();
}

class _LayarPengaturanState extends State<LayarPengaturan> {
  late List<Isi>? _perangkat = widget.awal;
  StreamSubscription<Object?>? _kabar;
  Server get s => widget.server;

  @override
  void initState() {
    super.initState();
    if (widget.awal == null) unawaited(_ambil());
    unawaited(_ukur());
    unawaited(_cekPulau());
    unawaited(_cekIkonSuasana());
    _kabar = s.kabarPairing.stream.listen((x) => unawaited(_ambil()));
  }

  @override
  void dispose() {
    unawaited(_kabar?.cancel());
    super.dispose();
  }

  Future<void> _cekPulau() async {
    final a = Lingkup.baca(context), x = await a.hp.pulau().catchError((Object _) => 'tidak');
    if (!mounted || x == a.pengabar.pulauHp) return;
    setState(() => a.pengabar.pulauHp = x);
  }

  Future<void> _ambil() async {
    try {
      final d = await s.minta('devices') as Isi;
      if (mounted) setState(() => _perangkat = (d['devices']! as List).cast<Isi>().toList());
    } catch (_) {
      // Tanpa sambungan, bagian ini cukup menampilkan HP ini.
    }
  }

  void _cabut(Isi d) {
    final t = context.t, ini = d['here'] == true;
    unawaited(bukaPilihan(context, judul: t.cabutTanya(ini ? t.hpIni : d['name']! as String), isi: (tutup) => [
          Text(ini ? t.cabutIniIsi : t.cabutTanyaIsi, style: Huruf.isi.w(context.w.redup)),
          jarakDok,
          TombolBerdua(
            Tombol(t.batal, onTap: tutup),
            Tombol(t.cabut, jenis: JenisTombol.bahaya, onTap: () async {
              tutup();
              if (ini) return Lingkup.baca(context).putuskan();
              try {
                await s.minta('device.remove', {'device': d['id']});
              } on GalatServer catch (e) {
                s.saatKabar?.call(e.teks);
              } on Terputus {
                s.saatKabar?.call(s.teks.putusJudul);
              }
              await _ambil();
            }),
          ),
        ]));
  }

  int? _besar;
  Future<void> _ukur() async {
    final n = await s.simpanan?.ukuran(), g = await s.gambar.ukuran();
    if (mounted) setState(() => _besar = n == null ? null : n + g);
  }

  void _kosongkan() {
    final t = context.t;
    unawaited(bukaPilihan(context, judul: t.kosongkanTanya, isi: (tutup) => [
          Text(t.kosongkanIsi, style: Huruf.isi.w(context.w.redup)),
          jarakDok,
          TombolBerdua(
            Tombol(t.batal, onTap: tutup),
            Tombol(t.kosongkan, jenis: JenisTombol.utama, onTap: () async {
              tutup();
              await s.kosongkanSalinan();
              s.saatKabar?.call(s.teks.dikosongkan);
              await _ukur();
            }),
          ),
        ]));
  }

  void _aturPulau() {
    final t = context.t, a = Lingkup.baca(context), p = a.pengabar;
    unawaited(bukaPilihan(context, judul: t.pulauNama, isi: (tutup) => [
          Text(t.pulauIsi, style: Huruf.kecil.w(context.w.redup)),
          if (p.pulauHp == 'dilarang') ...[jarakDok, Text(t.pulauDilarang, style: Huruf.kecil.w(context.w.tanya))],
          jarakDok,
          BarisMenu(ikon: Ikon.hp, judul: t.pulauNyala, onTap: () => _gantiPulau(tutup, !p.pulauNyala), kanan: ExcludeSemantics(child: Saklar(nyala: p.pulauNyala, onUbah: (x) => _gantiPulau(tutup, x)))),
          BarisMenu(ikon: Ikon.bintang, judul: t.pulauCoba, sub: t.pulauCobaIsi, onTap: () async {
            tutup();
            // Tanpa izin notifikasi, tidak ada yang bisa tampil.
            p.boleh = await a.hp.kabarMinta().catchError((Object _) => false);
            if (!p.boleh) return unawaited(a.hp.kabarSetelan().catchError((Object _) {}));
            await a.hp.cobaPulau(pulauContoh(t, DateTime.now().millisecondsSinceEpoch)).catchError((Object _) {});
          }),
          if (p.pulauHp == 'dilarang') BarisMenu(ikon: Ikon.lonceng, judul: t.notifikasi, onTap: () => unawaited(a.hp.kabarSetelan().catchError((Object _) {}))),
        ]));
  }

  void _gantiPulau(VoidCallback tutup, bool nyala) {
    tutup();
    Lingkup.baca(context).tulis('pulau', nyala ? null : 'mati');
    setState(() {});
  }

  void _aturKabar() {
    final t = context.t, a = Lingkup.baca(context), p = a.pengabar;
    unawaited(bukaPilihan(context, judul: t.notifikasi, isi: (tutup) => [
          Text(t.kabarIsi, style: Huruf.kecil.w(context.w.redup)),
          jarakDok,
          for (final x in tingkatKabar)
            BarisMenu(ikon: x == 'mati' ? Ikon.loncengMati : Ikon.lonceng, judul: t.kabarNama(x), sub: t.kabarNamaIsi(x), terpilih: p.tingkat == x, onTap: () async {
              tutup();
              a.tulis('kabar', x == 'semua' ? null : x);
              if (x == 'mati') return;
              a.tulis('kabar:tanya', 'ya');
              p.boleh = await a.hp.kabarMinta().catchError((Object _) => false);
              // Android hanya bertanya dua kali; sesudahnya hanya bisa lewat setelannya.
              if (!p.boleh) unawaited(a.hp.kabarSetelan().catchError((Object _) {}));
              if (mounted) setState(() {});
            }),
        ]));
  }

  void _sambungan(DateTime kini) {
    final jawab = s.tersambung ? s.ukurJawab() : Future<int?>.value();
    unawaited(bukaPilihan(context, judul: s.kenal.nama, isi: (_) => [FaktaSambungan(server: s, jawab: jawab, kini: kini)]));
  }

  bool _ikonSuasana = false;

  Future<void> _cekIkonSuasana() async {
    final a = Lingkup.baca(context);
    final aktif = await a.hp.ikonSuasanaAktif().catchError((Object _) => false);
    if (mounted && aktif != _ikonSuasana) setState(() => _ikonSuasana = aktif);
  }

  Future<void> _simpanCadangan() async {
    final a = Lingkup.baca(context), t = context.t;
    final payload = <String, Object?>{
      'formatVersion': 1,
      'appVersion': versiApp,
      'exportedAt': DateTime.now().toUtc().toIso8601String(),
      'note': 'Safe metadata backup only; SSH keys, pairing tokens, and API keys are never exported.',
      'settings': {
        'tema': a.baca('tema'),
        'bahasa': a.baca('bahasa'),
        'rincian': a.baca('rincian'),
        'gerak': a.baca('gerak'),
        'kabar': a.baca('kabar'),
        'pulau': a.baca('pulau'),
        'pengingat': {
          for (final k in const ['pengingat_kerja', 'jeda_sehat', 'keamanan_perawatan', 'rekap_mingguan'])
            k: a.baca('pengingat:$k') != 'mati',
        },
      },
      'servers': [
        for (final srv in a.servers) {'nama': srv.kenal.nama, 'versi': srv.versi},
      ],
    };
    final bytes = Uint8List.fromList(utf8.encode('${const JsonEncoder.withIndent('  ').convert(payload)}\n'));
    final tanggal = DateTime.now().toUtc().toIso8601String().substring(0, 10);
    final ok = await a.hp.simpanBerkas('griphub-app-backup-$tanggal.json', 'application/json', bytes).catchError((Object _) => false);
    if (!mounted) return;
    if (ok) a.beriTahu(t.id ? 'Cadangan setelan disimpan (tanpa kunci).' : 'Settings backup saved (no keys).');
  }

  void _aturIkonSuasana() {
    final a = Lingkup.baca(context), t = context.t, w = context.w;
    final suasana = <(String, String, String)>[
      ('semangat', t.id ? 'Semangat' : 'Energetic', t.id ? 'Hari ini sudah ngoding' : 'Active today'),
      ('lesu', t.id ? 'Lesu' : 'Tired', t.id ? 'Kemarin masih aktif' : 'Active yesterday'),
      ('ngantuk', t.id ? 'Ngantuk' : 'Sleepy', t.id ? '2–6 hari tanpa giliran' : '2–6 days idle'),
      ('pingsan', t.id ? 'Pingsan' : 'Fainted', t.id ? '7+ hari tanpa giliran' : '7+ days idle'),
    ];
    unawaited(bukaPilihan(context, judul: t.id ? 'Ikon ikut suasana' : 'Mood-based app icon', isi: (tutup) => [
          Text(t.id ? 'Mati secara bawaan. Ikon berubah paling banyak 1×/hari saat app masuk latar belakang. Uji dulu di peluncur HP (terutama HyperOS).' : 'Off by default. Changes at most once per day in the background. Test on your launcher first (especially HyperOS).', style: Huruf.kecil.w(w.redup)),
          jarakDok,
          BarisMenu(
            ikon: Ikon.bintang,
            judul: t.id ? 'Aktifkan ikon ikut suasana' : 'Enable mood-based icon',
            onTap: () async {
              tutup();
              final baru = !_ikonSuasana;
              await a.hp.ikonSuasanaAtur(baru).catchError((Object _) {});
              if (mounted) setState(() => _ikonSuasana = baru);
            },
            kanan: ExcludeSemantics(
              child: Saklar(
                nyala: _ikonSuasana,
                onUbah: (x) async {
                  tutup();
                  await a.hp.ikonSuasanaAtur(x).catchError((Object _) {});
                  if (mounted) setState(() => _ikonSuasana = x);
                },
              ),
            ),
          ),
          const SizedBox(height: 8),
          for (final (_, label, desc) in suasana)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  Container(width: 10, height: 10, decoration: BoxDecoration(color: w.tautan, shape: BoxShape.circle)),
                  const SizedBox(width: 10),
                  Expanded(child: Text('$label — $desc', style: Huruf.kecil.w(w.teks))),
                ],
              ),
            ),
        ]));
  }

  void _aturPengingat() {
    final a = Lingkup.baca(context), t = context.t, w = context.w;
    final kategori = <(String, String, String)>[
      ('pengingat_kerja', t.id ? 'Pengingat kerja' : 'Work reminders', t.id ? 'Perubahan belum ditinjau, izin lama menunggu, kuota pulih' : 'Unreviewed edits, pending permissions, quota reset'),
      ('jeda_sehat', t.id ? 'Jeda sehat' : 'Healthy breaks', t.id ? 'Maksimal 2×/hari saat sesi panjang' : 'Up to 2×/day during long sessions'),
      ('keamanan_perawatan', t.id ? 'Keamanan & perawatan' : 'Security & maintenance', t.id ? 'Kabar penting versi atau perangkat' : 'Important version or device alerts'),
      ('rekap_mingguan', t.id ? 'Rekap mingguan' : 'Weekly recap', t.id ? 'Setiap Senin 08.00 WIB' : 'Mondays at 08:00 WIB'),
    ];
    unawaited(bukaPilihan(context, judul: t.id ? 'Notifikasi pengingat' : 'Reminder notifications', isi: (tutup) => [
          Text(t.id ? 'Tenang di jam 22.00–07.00 WIB dan dibatasi supaya tidak mengganggu.' : 'Quiet hours 22:00–07:00 WIB with daily caps.', style: Huruf.kecil.w(w.redup)),
          jarakDok,
          for (final (id, judul, sub) in kategori) ...[
            Builder(builder: (context) {
              final nyala = a.baca('pengingat:$id') != 'mati';
              Future<void> ganti(bool v) async {
                a.tulis('pengingat:$id', v ? null : 'mati');
                await a.hp.pengingatAtur(id, v).catchError((Object _) {});
                if (mounted) setState(() {});
                tutup();
              }
              return BarisMenu(
                ikon: nyala ? Ikon.lonceng : Ikon.loncengMati,
                judul: judul,
                sub: sub,
                onTap: () => unawaited(ganti(!nyala)),
                kanan: ExcludeSemantics(child: Saklar(nyala: nyala, onUbah: (v) => unawaited(ganti(v)))),
              );
            }),
          ],
        ]));
  }

  void _pilihSetelan(String judul, String kunci, List<(String?, String)> pilihan, String? kini, [Ikon Function(String?)? ikon]) {
    final a = Lingkup.baca(context);
    unawaited(bukaPilihan(context, judul: judul, isi: (tutup) => [
          for (final (v, nama) in pilihan)
            BarisMenu(ikon: ikon?.call(v), judul: nama, terpilih: v == kini, onTap: () {
              tutup();
              a.tulis(kunci, v);
            }),
        ]));
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, a = Lingkup.of(context);
    final kini = widget.kini ?? DateTime.now();
    Widget judul(String x) => Padding(padding: const EdgeInsets.fromLTRB(40, 16, 0, 4), child: Semantics(header: true, child: Text(x, style: Huruf.kecil.w(w.redup))));
    const panah = Padding(padding: EdgeInsets.only(left: 10), child: GambarIkon(Ikon.kanan, ukuran: 18));
    return ListenableBuilder(
      listenable: s,
      builder: (context, _) => Kerangka(
        nempel: false,
        kepala: Kepala(judul: t.pengaturan, sub: s.kenal.nama, kanan: TombolBantuan(jangkar: 'pengaturan', server: s)),
        isi: ListView(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, Kerangka.balik + 24),
          children: [
            judul(t.server),
            DaftarServer(onPilih: (x) {
              if (identical(x, s)) return _sambungan(kini);
              Navigator.of(context).popUntil((r) => r.isFirst);
              a.pindah(x);
            }),
            BarisMenu(ikon: Ikon.tambah, judul: t.tambahServer, sub: t.tambahServerSub, kanan: panah, onTap: () => unawaited(buka(context, const LayarPindai()))),
            judul(t.perangkat),
            if (_perangkat == null) BarisMenu(ikon: Ikon.hp, judul: t.hpIni, sub: s.kenal.namaHp, onTap: () => _cabut({'here': true, 'name': s.kenal.namaHp})),
            for (final d in _perangkat ?? const <Isi>[])
              BarisMenu(
                ikon: Ikon.hp,
                judul: d['here'] == true ? t.hpIni : d['name']! as String,
                sub: d['online'] == true ? t.tersambungSekarang : (d['last'] == null ? t.belumPernah : t.terakhir(t.kapanLengkap(d['last']! as int, kini))),
                warnaSub: d['online'] == true ? w.berhasil : null,
                onTap: d['here'] == true ? () => _cabut(d) : null,
                kanan: d['here'] == true ? panah : Tekan(onTap: () => _cabut(d), label: t.cabutTanya(d['name']! as String), sentuh: const Size(48, 44), child: Text(t.cabut, style: Huruf.monoKecil.w(w.gagal))),
              ),
            judul(t.app),
            BarisMenu(ikon: Ikon.tema, judul: t.tema, sub: t.temaNama(a.tema), kanan: panah, onTap: () => _pilihSetelan(t.tema, 'tema', [for (final x in [null, 'gelap', 'terang']) (x, t.temaNama(x ?? 'ikut'))], a.baca('tema'), (v) => switch (v) { 'gelap' => Ikon.bulan, 'terang' => Ikon.matahari, _ => Ikon.hp })),
            BarisMenu(ikon: Ikon.bahasa, judul: t.bahasa, sub: switch (a.baca('bahasa')) { 'id' => 'Indonesia', 'en' => 'English', _ => t.bahasaIkut }, kanan: panah, onTap: () => _pilihSetelan(t.bahasa, 'bahasa', [(null, t.bahasaIkut), ('id', 'Indonesia'), ('en', 'English')], a.baca('bahasa'))),
            BarisMenu(ikon: Ikon.bintang, judul: t.kurangiGerak, sub: t.kurangiGerakIsi, onTap: () => a.tulis('gerak', a.kurangiGerak ? null : 'kurang'), kanan: ExcludeSemantics(child: Saklar(nyala: a.kurangiGerak, onUbah: (x) => a.tulis('gerak', x ? 'kurang' : null)))),
            BarisMenu(ikon: Ikon.ringkas, judul: t.detailLangkah, sub: t.rincianNama(a.baca('rincian')), kanan: panah, onTap: () => unawaited(bukaPilihan(context, judul: t.detailLangkah, isi: (tutup) => [
                  for (final x in const ['ringkas', null, 'lengkap'])
                    BarisMenu(judul: t.rincianNama(x), sub: t.rincianIsi(x), terpilih: a.baca('rincian') == x, onTap: () {
                      tutup();
                      a.tulis('rincian', x);
                    }),
                ]))),
            BarisMenu(
              ikon: a.pengabar.tingkat == 'mati' ? Ikon.loncengMati : Ikon.lonceng,
              judul: t.notifikasi,
              sub: a.pengabar.tingkat != 'mati' && !a.pengabar.boleh ? t.kabarDilarang : t.kabarNama(a.pengabar.tingkat),
              warnaSub: a.pengabar.tingkat != 'mati' && !a.pengabar.boleh ? w.tanya : null,
              kanan: panah,
              onTap: _aturKabar,
            ),
            BarisMenu(ikon: Ikon.lonceng, judul: t.id ? 'Notifikasi pengingat' : 'Reminder notifications', sub: t.id ? 'Kerja, jeda sehat, keamanan, rekap mingguan' : 'Work, breaks, security, weekly recap', kanan: panah, onTap: _aturPengingat),
            if (a.pengabar.pulauHp != 'tidak')
              BarisMenu(ikon: Ikon.hp, judul: t.pulauNama, sub: a.pengabar.pulauHp == 'dilarang' ? t.kabarDilarang : (a.pengabar.pulauNyala ? t.pulauNyala : t.kabarNama('mati')), warnaSub: a.pengabar.pulauHp == 'dilarang' ? w.tanya : null, kanan: panah, onTap: _aturPulau),
            BarisMenu(ikon: Ikon.bintang, judul: t.id ? 'Ikon ikut suasana' : 'Mood-based app icon', sub: _ikonSuasana ? (t.id ? 'Aktif' : 'Enabled') : (t.id ? 'Mati (bawaan)' : 'Off (default)'), kanan: panah, onTap: _aturIkonSuasana),
            BarisMenu(ikon: Ikon.hp, judul: t.pasangWidget, sub: t.pasangWidgetIsi, kanan: panah, onTap: () async {
              final ya = await a.hp.pasangPapan().catchError((Object _) => false);
              if (!ya) a.beriTahu(a.teks.widgetTakBisa);
            }),
            BarisMenu(ikon: Ikon.gembok, judul: t.kunciApp, sub: t.kunciAppIsi, onTap: () => unawaited(a.aturKunci(!a.kunciApp)), kanan: ExcludeSemantics(child: Saklar(nyala: a.kunciApp, onUbah: (x) => unawaited(a.aturKunci(x))))),
            if (_besar != null) BarisMenu(ikon: Ikon.arsip, judul: t.ruangSimpan, sub: t.ruangSimpanSub(t.ukuran(_besar!)), kanan: panah, onTap: _kosongkan),
            BarisMenu(ikon: Ikon.unduh, judul: t.id ? 'Simpan cadangan' : 'Save backup', sub: t.id ? 'Setelan & metadata tanpa kunci (Auto Backup mati)' : 'Settings & metadata without keys (Auto Backup off)', kanan: panah, onTap: () => unawaited(_simpanCadangan())),
            if (a.laporan.isNotEmpty) BarisMenu(ikon: Ikon.ringkas, judul: t.catatanGalat, sub: t.catatanGalatSub(a.laporan.length), kanan: panah, onTap: () => unawaited(buka(context, const LayarLaporan()))),
            BarisMenu(ikon: Ikon.bintang, judul: t.yangBaru, sub: a.rilis.tersedia == null ? t.versiApp(versiApp) : t.versiTersedia(a.rilis.tersedia!.versi), warnaSub: a.rilis.tersedia == null ? null : w.tautan, kanan: panah, onTap: () => unawaited(buka(context, const LayarVersi()))),
            BarisMenu(ikon: Ikon.jam, judul: t.id ? 'Jadwal' : 'Schedules', sub: t.id ? 'Semua pesan terjadwal di server ini' : 'All scheduled messages on this server', kanan: panah, onTap: () => unawaited(buka(context, LayarJadwal(server: s)))),
            BarisMenu(ikon: Ikon.jam, judul: t.id ? 'Aktivitas' : 'Activity', sub: t.id ? 'Grafik harian setahun terakhir' : 'Past year daily activity graph', kanan: panah, onTap: () => unawaited(buka(context, LayarAktivitas(server: s)))),
            BarisMenu(ikon: Ikon.info, judul: t.id ? 'Bantuan' : 'Help', sub: t.id ? 'Panduan app tanpa internet' : 'Offline app guide', kanan: panah, onTap: () => unawaited(buka(context, LayarBantuan(server: s)))),
            BarisMenu(ikon: Ikon.papanKlip, judul: t.lisensi, kanan: panah, onTap: () => unawaited(buka(context, const LayarLisensi()))),
          ],
        ),
        dok: s.bisa.contains('pair') || s.versi.isEmpty
            ? IsiDok('pengaturan', Tombol(t.tambahPerangkat, ikon: Ikon.tambah, onTap: s.tersambung ? () => unawaited(buka(context, LayarTambah(server: s))) : null))
            : null,
      ),
    );
  }
}

/// Alamat, versi, dan seberapa cepat server menjawab. Kecepatannya diukur saat lembar ini dibuka.
class FaktaSambungan extends StatelessWidget {
  const FaktaSambungan({super.key, required this.server, required this.jawab, required this.kini});
  final Server server;
  final Future<int?> jawab;
  final DateTime kini;
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: server,
        builder: (context, _) => FutureBuilder(
          future: jawab,
          builder: (context, x) {
            final t = context.t, w = context.w, s = server, j = s.kenal.tujuan;
            return DaftarFakta(lebar: 96, [
              (t.fSambungan, s.tersambung ? t.fSejak(t.kapanLengkap(s.sejak ?? kini.millisecondsSinceEpoch, kini)) : t.fTerakhir(s.terakhir == null ? null : t.kapanLengkap(s.terakhir!, kini)), s.tersambung ? w.berhasil : w.tanya),
              (t.fJawab, x.connectionState == ConnectionState.done ? t.fJawabIsi(x.data) : '…', null),
              (t.fAlamat, j.alamatPort, null),
              (t.fAkun, j.akun, null),
              if (s.versi.isNotEmpty) (t.fVersi, t.serverIsi(s.versi, s.yangJalan), null),
              (t.fSidik, j.host.split(' ').last, null),
            ]);
          },
        ),
      );
}

/// Kode QR untuk HP lain. Setelah dipindai, empat kata muncul di sini untuk disetujui.
class LayarTambah extends StatefulWidget {
  const LayarTambah({super.key, required this.server});
  final Server server;
  @override
  State<LayarTambah> createState() => _LayarTambahState();
}

class _LayarTambahState extends State<LayarTambah> {
  String? _tautan, _galat;
  StreamSubscription<Object?>? _usai;
  Server get s => widget.server;

  @override
  void initState() {
    super.initState();
    unawaited(_mulai());
    _usai = s.kabarPairing.stream.listen((x) {
      if (mounted) Navigator.pop(context);
    });
  }

  @override
  void dispose() {
    unawaited(_usai?.cancel());
    super.dispose();
  }

  Future<void> _mulai() async {
    try {
      final j = s.kenal.tujuan;
      final d = await s.minta('pair.start', {'host': j.host}) as Isi;
      final [jenis, sidik] = j.host.split(' ');
      final x = Tautan.susun(alamat: j.alamat, port: j.port, akun: j.akun, jenisHost: jenis, sidikHost: sidik, nama: d['nama'] as String? ?? s.kenal.nama, sampai: (d['until']! as int) ~/ 1000, benih: d['seed']! as String);
      if (mounted) setState(() => _tautan = x);
    } on GalatServer catch (e) {
      if (mounted) setState(() => _galat = e.teks);
    } on Terputus {
      if (mounted) setState(() => _galat = context.t.putusJudul);
    }
  }

  void _salin(BuildContext context) {
    unawaited(salinTeks(_tautan!));
    Lingkup.baca(context).beriTahu(context.t.tersalin);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: s,
        builder: (context, _) {
          final t = context.t, w = context.w, p = s.pairing;
          return Kerangka(
            nempel: false,
            kepala: Kepala(judul: t.tambahPerangkat, sub: s.kenal.nama),
            isi: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, Kerangka.balik + 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(p == null ? t.tambahIsi : t.mauMasukIsi, style: Huruf.isi.w(w.redup)),
                  const SizedBox(height: 20),
                  if (p != null)
                    EmpatKata(p.kata)
                  else if (_tautan != null)
                    Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 300), child: GambarQr(_tautan!)))
                  else
                    Center(child: Padding(padding: const EdgeInsets.all(40), child: _galat == null ? const Memuat() : Text(_galat!, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup)))),
                ],
              ),
            ),
            dok: p != null
                ? IsiDok('setuju', tepi: TepiDok.tanya, Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [Text(t.mauMasuk(p.nama), style: Huruf.judul.w(w.teks)), jarakDok, TombolBerdua(Tombol(t.kataBeda, onTap: () => s.jawabPairing(p, false)), Tombol(t.setujui, jenis: JenisTombol.tanya, onTap: () => s.jawabPairing(p, true)))]))
                : (_tautan == null ? null : IsiDok('salin', Tombol(t.salinTautan, ikon: Ikon.salin, onTap: () => _salin(context)))),
          );
        },
      );
}

/// Lisensi semua pustaka dan huruf, dari daftar yang disusun Flutter saat app dibangun.
class LayarLisensi extends StatefulWidget {
  const LayarLisensi({super.key});
  @override
  State<LayarLisensi> createState() => _LayarLisensiState();
}

class _LayarLisensiState extends State<LayarLisensi> {
  late final _isi = _kumpul();
  String? _buka;

  static Future<List<(String, String)>> _kumpul() async {
    final semua = <String, StringBuffer>{};
    await for (final l in LicenseRegistry.licenses) {
      final teks = l.paragraphs.map((p) => p.text).join('\n\n');
      for (final n in l.packages) {
        (semua[n] ??= StringBuffer()).writeln('$teks\n');
      }
    }
    return [for (final n in semua.keys.toList()..sort()) (n, '${semua[n]}')];
  }

  @override
  Widget build(BuildContext context) => Kerangka(
        nempel: false,
        kepala: Kepala(judul: context.t.lisensi),
        isi: FutureBuilder(
          future: _isi,
          builder: (context, x) => ListView.builder(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
            itemCount: x.data?.length ?? 0,
            itemBuilder: (context, i) {
              final (nama, isi) = x.data![i];
              return Tekan(
                skala: 1,
                onTap: () => setState(() => _buka = _buka == nama ? null : nama),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Text(nama, style: Huruf.subjudul.w(context.w.teks)), if (_buka == nama) Padding(padding: const EdgeInsets.only(top: 8), child: Text(isi, style: Huruf.monoKecil.w(context.w.redup)))]),
                ),
              );
            },
          ),
        ),
        dok: null,
      );
}
