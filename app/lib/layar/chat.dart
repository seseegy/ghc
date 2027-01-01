library;

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/barang.dart';
import '../bagian/daftar.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kartu_agent.dart';
import '../bagian/kerangka.dart';
import '../bagian/kode.dart';
import '../bagian/kolom.dart';
import '../bagian/perintah.dart';
import '../bagian/pratinjau.dart';
import '../bagian/rel.dart';
import '../bagian/salin.dart';
import '../bagian/saran_berkas.dart';
import '../bagian/saran_lanjutan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../keadaan/server.dart';
import '../keadaan/sikap.dart';
import '../keadaan/susunan.dart';
import '../keadaan/uraian.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/nempel.dart';
import '../rupa/rupa.dart';
import 'bantuan.dart';
import 'aktivitas.dart';
import 'alat_chat.dart';
import 'berkas.dart';
import 'cari.dart';
import 'dok_sambungan.dart';
import 'gambar.dart';
import 'info_chat.dart';
import 'langkah.dart';
import 'latar.dart';
import 'subagent.dart';
import 'jadwal.dart';
import 'kredit.dart';
import 'mode.dart';
import 'media.dart';
import 'model.dart';
import 'pengaturan.dart';
import 'pilih_teks.dart';
import 'rute.dart';
import 'simpan_git.dart';
import 'tinjau.dart';
import 'urungkan.dart';
import 'urus_chat.dart';

class LayarChat extends StatefulWidget {
  const LayarChat({super.key, required this.ruang, this.uji});
  final RuangChat ruang;

  /// Hanya untuk gambar acuan.
  final UjiDok? uji;
  @override
  State<LayarChat> createState() => _LayarChatState();
}

class UjiDok {
  const UjiDok({this.catatan, this.tahan = 0});
  final String? catatan;
  final double tahan;
}

class _LayarChatState extends State<LayarChat> {
  final _daftar = GlobalKey<DaftarChatState>();
  final _samping = <String, Samping>{};
  RuangChat get r => widget.ruang;
  Server get s => r.server;

  @override
  void initState() {
    super.initState();
    r.lihat();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && r.chat != null) Lingkup.baca(context).pengabar.lihat(r.chat!);
    });
    _tanyaLama = r.k.tanya?.q;
    _kerjaLama = r.k.bekerja;
    r.addListener(_getar);
  }

  String? _tanyaLama;
  bool _kerjaLama = false;

  /// Kerjaannya berhenti selagi layar ini terbuka.
  bool _baruBerhenti = false;

  /// Berhenti karena selesai, bukan gagal atau dihentikan: Nempel memberi centang sebentar.
  bool get _selesaiBaik {
    if (!_baruBerhenti || r.k.hidup.fase != 'idle') return false;
    for (final e in r.k.entri.reversed.take(3)) {
      for (final b in e.isi) {
        if (b.k == 'turn') return Ringkasan(b.j).galat == null && !Ringkasan(b.j).dihentikan;
      }
    }
    return false;
  }

  /// Hanya dua kabar yang terasa di tangan: ada pertanyaan, dan kerjaannya selesai.
  void _getar() {
    final q = r.k.tanya?.q, kerja = r.k.bekerja;
    final layarIni = ModalRoute.of(context)?.isCurrent ?? true;
    if (layarIni && q != null && q != _tanyaLama) {
      unawaited(HapticFeedback.mediumImpact());
    } else if (layarIni && _kerjaLama && !kerja && q == null) {
      unawaited(HapticFeedback.lightImpact());
    }
    if (kerja || _kerjaLama) _baruBerhenti = !kerja;
    _tanyaLama = q;
    _kerjaLama = kerja;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    r.halus = !context.diam;
    r.aturRincian(Lingkup.of(context).baca('rincian') ?? 'sedang');
  }

  @override
  void dispose() {
    r.removeListener(_getar);
    r.tinggalkan();
    for (final x in _samping.values) {
      x.dispose();
    }
    super.dispose();
  }

  Samping _geser(String kunci) => _samping[kunci] ??= Samping();

  late final AksiChat _aksi = AksiChat(
    bukaLangkah: (b) => unawaited(buka(context, LayarLangkah(ruang: r, langkah: b))),
    tukar: (k) {
      _daftar.currentState?.tahanDi(k);
      r.tukar(k);
    },
    tinjau: (p) => unawaited(buka(context, LayarTinjau(ruang: r, awal: p))),
    perbaiki: () => unawaited(r.kirim(context.t.perbaikiPesan)),
    pesan: _pesan,
    tautan: _tautan,
    pilihan: _pilihan,
    pratinjau: !s.tautan.bisa ? null : AksiTautan(pemuat: s.tautan, chat: () => r.chat ?? '', buka: _tautan, pilihan: _pilihanTautan),
    bungkus: (k) {
      _daftar.currentState?.tahanDi('$k#0');
      r.tukar('bungkus:$k');
    },
    subagent: _latar,
    bukaAgent: !s.bisa.contains('agent') ? null : (id, judul) => unawaited(buka(context, LayarSubagent(ruang: r, id: id, judul: judul, aksi: _aksi))),
    pemuat: s.gambar,
    chat: () => r.chat ?? '',
    rincian: () => r.susunan.rincian,
    izinkan: !s.bisa.contains('automation') ? null : (id, izin) => unawaited(_izinkan(id, izin)),
    sudahDiizinkan: (id, izin) => s.jadwal.any((x) => x.id == id && x.izinkan.contains(izin)),
    berkas: (x) => unawaited(bukaBerkas(context, r, x)),
    gambar: (l, i, judul) => unawaited(buka(context, LayarGambar(pemuat: s.gambar, chat: r.chat ?? '', asal: l, awal: i, judul: judul))),
    saatGagal: (x) => unawaited(switch (x) {
      'ulang' => r.kirim(context.t.cobaLagiPesan),
      'ringkas' => r.ringkas(),
      'redo' => buka<void>(context, LayarUrungkan(ruang: r)),
      'kredit' => buka<void>(context, LayarKredit(server: s)),
      _ => buka<void>(context, LayarModel(server: s, ruang: r)),
    }),
  );

  Future<void> _izinkan(String id, String izin) async {
    if (await s.coba('schedule.allow', {'sched': id, 'rule': izin}) == null || !mounted) return;
    unawaited(s.ambilJadwal());
    s.saatKabar?.call(s.teks.izinDitambah(izin));
  }

  void _latar() => unawaited(buka(context, LayarLatar(ruang: r, aksi: _aksi)));

  /// Kartu yang dilipat supaya chat di belakangnya bisa dibaca. Kartu berikutnya selalu terbuka.
  String? _dilipat;

  /// Kartu yang sedang ditulisi catatan. Selama itu kartunya tidak bisa digeser, supaya tulisannya tidak hilang.
  String? _dicatat;

  /// Ditekan lama, atau lewat titik tiga di bawah jawaban.
  void _pilihan(Barang b) {
    final t = context.t;
    unawaited(HapticFeedback.selectionClick());
    if (b case BarangKabar(tugas: (:final e, judul: final tugas))) {
      unawaited(bukaPilihan(context, judul: tugas, isi: (tutup) => [
            BarisMenu(ikon: Ikon.urungkan, judul: t.urungkanTugas, sub: t.urungkanTugasIsi, onTap: !s.tersambung || r.k.bekerja || r.k.terminal ? null : () {
              tutup();
              unawaited(buka(context, LayarUrungkan(ruang: r, e: e, pesan: tugas)));
            }),
          ]));
      return;
    }
    final (judul, satu, isi, semua, e) = switch (b) {
      BarangPesan() => (t.aPesanmu, t.salinPesanIni, b.teks, null, b.e),
      BarangKode() => (t.kodeSaja, t.salinKode, b.blok.teks, b.md, null),
      BarangBlok() => (t.jawaban, t.salinBagian, b.blok.polos, b.md, null),
      BarangPikiran() => (t.berpikir, t.salin, b.teks, null, null),
      BarangHasil() => (t.jawaban, t.salinJawaban, b.jawaban, null, b.e),
      _ => (null, '', '', null, null),
    };
    if (judul == null || isi.isEmpty) return;
    final waktu = switch (b) { BarangPesan(:final waktu) || BarangHasil(:final waktu) => waktu, _ => null };
    final bisaFork = e != null && s.tersambung && !r.k.bekerja;
    unawaited(bukaPilihan(context, judul: waktu == null ? judul : '$judul · ${t.kapanLengkap(waktu, Berjalan.kiniServer)}', isi: (tutup) => [
          BarisSalin(satu, isi, tutup: tutup),
          if (semua != null && semua.trim() != isi.trim()) BarisSalin(t.salinJawaban, semua.trim(), tutup: tutup),
          BarisMenu(ikon: Ikon.papanKlip, judul: t.pilihTeks, onTap: () {
            tutup();
            unawaited(buka(context, LayarPilihTeks(b is BarangBlok ? [for (final x in uraikan(b.md)) x.polos].join('\n\n') : isi, mono: b is BarangKode, onKutip: _kutip)));
          }),
          if (e != null) BarisMenu(ikon: Ikon.cabang, judul: t.forkSini, sub: b is BarangPesan ? t.forkPesanIsi : t.forkSiniIsi, onTap: !bisaFork ? null : () {
            tutup();
            unawaited(forkChat(context, s, r.chat!, e, folder: r.folder, ganti: true));
          }),
          if (e != null && b is BarangPesan) BarisMenu(ikon: Ikon.urungkan, judul: t.urungkanSini, sub: t.urungkanIsi, onTap: !bisaFork || r.k.terminal ? null : () {
            tutup();
            unawaited(buka(context, LayarUrungkan(ruang: r, e: e, pesan: b.teks)));
          }),
        ]));
  }

  void _kutip(String x) {
    final lama = r.tulisan.text.trimRight(), teks = '${lama.isEmpty ? '' : '$lama\n\n'}${kutipan(x)}';
    r.tulisan.value = TextEditingValue(text: teks, selection: TextSelection.collapsed(offset: teks.length));
    r.fokus.requestFocus();
  }

  /// Alamatnya ditampilkan utuh dulu: tulisannya dari agent dan bisa berbeda dengan tujuannya.
  void _tautan(String url) => unawaited(bukaPilihan(context, judul: context.t.bukaTautan, isi: (tutup) => [
        KotakPerintah(url),
        jarakDok,
        TombolBerdua(
          Tombol(context.t.batal, onTap: tutup),
          Tombol(context.t.buka, jenis: JenisTombol.utama, tinggi: 48, ikon: Ikon.keluar, onTap: () {
            tutup();
            unawaited(Lingkup.baca(context).hp.bukaAlamat(url));
          }),
        ),
      ]));

  void _pilihanTautan(String url, String judul) {
    final t = context.t, hp = Lingkup.baca(context).hp;
    unawaited(HapticFeedback.selectionClick());
    unawaited(bukaPilihan(context, judul: judul, isi: (tutup) => [
          KotakPerintah(url),
          const SizedBox(height: 6),
          BarisMenu(ikon: Ikon.keluar, judul: t.bukaBrowser, onTap: () {
            tutup();
            unawaited(hp.bukaAlamat(url));
          }),
          BarisSalin(t.salinAlamat, url, tutup: tutup),
          BarisMenu(ikon: Ikon.bagikan, judul: t.bagikan, onTap: () {
            tutup();
            unawaited(hp.bagikanTeks(url));
          }),
        ]));
  }

  void _pesan(BarangPesan b) {
    final t = context.t;
    unawaited(bukaPilihan(context, judul: t.pesanAntreJudul, isi: (tutup) => [
          if (b.keadaan == KeadaanPesan.antre || b.keadaan == KeadaanPesan.menyusul)
            BarisMenu(ikon: Ikon.panahAtas, judul: t.bacaSekarang, onTap: () async {
              tutup();
              if (!await r.ubahAntrean(b.ref!, 'now')) s.saatKabar?.call(t.sudahDibaca);
            }),
          BarisMenu(ikon: Ikon.pensil, judul: t.ubah, onTap: () {
            tutup();
            unawaited(r.tarik(b, ubah: true));
          }),
          BarisMenu(ikon: Ikon.hapus, judul: t.hapus, warnaIkon: context.w.gagal, onTap: () {
            tutup();
            unawaited(r.tarik(b, ubah: false));
          }),
        ]));
  }

  Future<void> _media() async {
    final x = await buka<TitikChat>(context, LayarMedia(ruang: r, onTautan: _tautan));
    if (x == null || !mounted) return;
    if (r.kunciDi(x) case final kunci?) _daftar.currentState?.keBarang(kunci);
  }

  void _menu() {
    final t = context.t;
    final set = r.k.setelan;
    final hidup = r.k.subagent.values.where((a) => a.hidup).length + r.k.latar.values.where((j) => j.hidup).length;
    unawaited(bukaPilihan(context, judul: r.judul, isi: (tutup) {
      VoidCallback ke(Widget l) => () {
            tutup();
            unawaited(buka(context, l));
          };
      return [
        BarisMenu(ikon: Ikon.centang, judul: t.tinjauPerubahan, onTap: r.chat == null ? null : ke(LayarTinjau(ruang: r))),
        if (r.baris?.cabang != null) BarisMenu(ikon: Ikon.cabang, judul: t.simpanGit, sub: t.keCabang(r.baris!.cabang!), onTap: r.chat == null || r.k.terminal ? null : ke(LayarSimpanGit(ruang: r))),
        if (r.chat != null && s.bisa.contains('media'))
          BarisMenu(ikon: Ikon.gambar, judul: t.media, sub: t.mediaIsi, onTap: () {
            tutup();
            unawaited(_media());
          }),
        BarisMenu(ikon: Ikon.subagent, judul: t.subagentLatar, sub: hidup > 0 ? t.jalan(hidup) : null, onTap: r.chat == null ? null : ke(LayarLatar(ruang: r, aksi: _aksi))),
        if (r.chat != null) BarisMenu(ikon: Ikon.info, judul: t.infoChat, sub: set?.konteks == null ? null : t.konteks((set!.konteks! * 100).round()), onTap: ke(LayarInfo(ruang: r))),
        BarisMenu(ikon: Ikon.bintang, judul: t.modelBerpikir, sub: set == null ? null : namaModel(set.model, t), onTap: ke(LayarModel(server: s, ruang: r))),
        BarisMenu(
            ikon: Ikon.perisai,
            judul: t.modeIzin,
            sub: set == null ? null : t.mode(set.mode),
            onTap: () {
              tutup();
              _mode();
            }),
        if (r.chat case final chat?) ...[
          BarisMenu(ikon: Ikon.ringkas, judul: t.ringkasChat, sub: set?.konteks == null ? null : t.konteks((set!.konteks! * 100).round()), onTap: !s.tersambung || r.k.bekerja || r.k.terminal ? null : () {
            tutup();
            unawaited(r.ringkas());
          }),
          BarisMenu(ikon: Ikon.ulangi, judul: t.muatUlang, sub: t.muatUlangIsi, onTap: !s.tersambung ? null : () {
            tutup();
            unawaited(r.muatUlang().then((ya) {
              if (ya) s.saatKabar?.call(s.teks.dimuatUlang);
            }));
          }),
          const GarisMenu(),
          ...menuChat(context, s, tutup, chat: chat, judul: r.judul, folder: r.folder, ujung: r.k.ujung, arsip: r.baris?.arsip ?? false, keadaan: r.k.terminal ? 'terminal' : (r.k.bekerja || r.k.tanya != null ? 'running' : 'done'), diDalam: true, tanda: r.baris),
        ],
      ];
    }));
  }

  List<Perintah> _perintah() {
    final t = context.t, k = r.k, chat = r.chat;
    final putus = s.tersambung ? null : t.putusJudul;
    final kerja = putus ?? (k.bekerja ? t.hentikanDulu : (chat == null ? t.belumAdaJawaban : null));
    /// Yang dikerjakan server baru: perlu chat, sambungan, dan kemampuan itu.
    String? isi(String kuasa, String apa) => putus ?? (chat == null ? t.belumAdaJawaban : (s.bisa.contains(kuasa) ? (k.terminal && !const {'info', 'mark', 'export'}.contains(kuasa) ? t.tutupTerminal : null) : t.perluServer(apa)));
    void ke(Widget l) => unawaited(buka(context, l));
    void minta(String isi) {
      r.tulisan.text = isi;
      unawaited(r.kirim());
    }

    return [
      Perintah('model', (_) => ke(LayarModel(server: s, ruang: r))),
      Perintah('thinking', alias: const ['berpikir'], (_) => ke(LayarModel(server: s, ruang: r))),
      Perintah('mode', sebab: kerja, (_) => _mode()),
      Perintah('plan', alias: const ['rencana'], isian: true, sebab: kerja, (x) async {
        await r.atur(mode: 'plan');
        if (x.isNotEmpty) minta(x);
      }),
      Perintah('undo', alias: const ['urungkan'], sebab: kerja, (_) {
        // Yang terakhir bisa berupa tugas yang diberikan langsung ke subagent.
        final b = [for (final b in r.tetap) ?switch (b) { BarangPesan(:final e?, :final teks) => (e, teks), BarangKabar(tugas: (:final e, :final judul)) => (e, judul), _ => null }].lastOrNull;
        b == null ? s.saatKabar?.call(t.belumAdaPesan) : ke(LayarUrungkan(ruang: r, e: b.$1, pesan: b.$2));
      }),
      Perintah('redo', sebab: kerja, (_) => ke(LayarUrungkan(ruang: r))),
      Perintah('diff', alias: const ['perubahan'], sebab: chat == null ? kerja : putus, (_) => ke(LayarTinjau(ruang: r))),
      Perintah('commit', sebab: kerja, (_) => ke(LayarSimpanGit(ruang: r))),
      Perintah('review', alias: const ['tinjau'], isian: true, (x) => minta(t.mintaTinjau(x))),
      Perintah('explain', alias: const ['jelaskan'], isian: true, (x) => x.isEmpty ? s.saatKabar?.call(t.sebutkanJelaskan) : minta(t.mintaJelaskan(x))),
      Perintah('fix', alias: const ['perbaiki'], isian: true, (x) => minta(t.mintaFix(x))),
      Perintah('init', alias: const ['mulai'], isian: true, (x) => minta(t.mintaInit(x))),
      Perintah('copy', alias: const ['salin'], (x) {
        final jawaban = r.tetap.whereType<BarangHasil>().where((b) => b.jawaban.isNotEmpty).lastOrNull?.jawaban;
        final isi = jawaban != null && const {'code', 'kode'}.contains(x.toLowerCase()) ? uraikan(jawaban).whereType<BlokKode>().lastOrNull?.teks : jawaban;
        if (isi == null) return s.saatKabar?.call(t.belumAdaJawaban);
        unawaited(salinTeks(isi));
        s.saatKabar?.call(t.tersalin);
      }),
      Perintah('compact', alias: const ['ringkas'], sebab: kerja, (_) => unawaited(r.ringkas())),
      Perintah('agents', alias: const ['agen'], (_) => _latar()),
      Perintah('fork', alias: const ['cabang'], sebab: kerja, (_) {
        if (k.ujung case final e?) unawaited(forkChat(context, s, chat!, e, folder: r.folder, ganti: true));
      }),
      Perintah('rename', alias: const ['namai'], isian: true, sebab: chat == null ? kerja : putus, (x) => unawaited(x.isEmpty ? gantiNama(context, s, chat!, r.judul) : s.coba('chat.name', {'chat': chat, 'name': x.length > 200 ? x.substring(0, 200) : x}))),
      Perintah('delete', alias: const ['hapus'], sebab: kerja, (_) => unawaited(hapusChat(context, s, chat!, r.judul, diDalam: true))),
      Perintah('new', alias: const ['baru', 'clear'], (_) => Navigator.of(context).popUntil((x) => x.isFirst)),
      Perintah('resume', alias: const ['lanjut'], (_) => ke(LayarCari(server: s))),
      Perintah('balance', alias: const ['saldo'], (_) => ke(LayarKredit(server: s))),
      Perintah('limit', alias: const ['batas'], (_) => ke(LayarKredit(server: s))),
      if (s.bisa.contains('activity')) Perintah('stats', alias: const ['aktivitas'], (_) => ke(LayarAktivitas(server: s))),
      Perintah('reload', alias: const ['muatulang'], sebab: chat == null ? kerja : putus, (_) => unawaited(r.muatUlang().then((ya) {
            if (ya) s.saatKabar?.call(s.teks.dimuatUlang);
          }))),
      Perintah('context', alias: const ['konteks'], sebab: isi('info', t.infoChat), (_) => ke(LayarInfo(ruang: r))),
      Perintah('cost', alias: const ['biaya'], sebab: isi('info', t.infoChat), (_) => ke(LayarInfo(ruang: r))),
      Perintah('memory', alias: const ['ingatan'], isian: true, sebab: isi('memory', t.ingatan), (x) async {
        if (x.isEmpty) return ke(LayarIngatan(ruang: r));
        if (await s.coba('memory', {'chat': chat, 'do': 'add', 'scope': 'project', 'text': x}) != null) s.saatKabar?.call(s.teks.ingatanTersimpan);
      }),
      Perintah('prompt', alias: const ['instruksi'], isian: true, sebab: isi('prompt', t.instruksiKhusus) ?? (k.bekerja ? t.hentikanDulu : null), (x) async {
        if (x.isNotEmpty) {
          if (await s.coba('chat.prompt', {'chat': chat, 'text': x}) != null) s.saatKabar?.call(s.teks.instruksiSimpan);
          return;
        }
        final d = await s.coba('chat.info', {'chat': chat});
        if (d is Isi && mounted) await aturInstruksi(context, r, d['prompt'] as String? ?? '');
      }),
      Perintah('skills', alias: const ['skill'], sebab: isi('skills', 'Skill'), (_) => ke(LayarSkill(ruang: r))),
      Perintah('mcp', sebab: isi('mcp', 'MCP'), (_) => ke(LayarMcp(ruang: r))),
      Perintah('test', alias: const ['tes'], sebab: isi('test', '/test') ?? (k.bekerja ? t.hentikanDulu : null), (_) => unawaited(_tes())),
      Perintah('automation', alias: const ['otomasi', 'schedule', 'jadwal'], isian: true, sebab: isi('schedule', t.jadwalNama), (x) => x.isEmpty ? ke(LayarJadwal(server: s, chat: chat)) : unawaited(kirimNanti(context, s, chat: chat, folder: r.folder, teks: x, lampiran: false, jadi: () {}))),
      Perintah('pin', alias: const ['sematkan'], sebab: isi('mark', t.menandaiChat), (_) async {
        final ya = !(r.baris?.disematkan ?? false);
        if (await s.coba('chat.mark', {'chat': chat, 'pin': ya}) != null) s.saatKabar?.call(ya ? s.teks.disematkan : s.teks.lepasSemat);
      }),
      Perintah('export', alias: const ['ekspor'], sebab: isi('export', t.ekspor), (_) => unawaited(eksporChat(context, r))),
      Perintah('settings', alias: const ['setelan'], (_) => ke(LayarPengaturan(server: s))),
      Perintah('help', alias: const ['bantuan'], (_) => ke(const LayarBantuan())),
    ];
  }

  /// Tesnya tampil sebagai langkah di chat; hasil singkatnya dikabarkan setelah selesai.
  Future<void> _tes({bool izinkan = false}) async {
    final d = await s.coba('test', {'chat': r.chat, if (izinkan) 'again': true});
    if (d is! Isi || !mounted) return;
    final t = context.t;
    switch (d['status']) {
      case 'none':
        s.saatKabar?.call(t.tesKosong);
      case 'declined':
        await bukaPilihan(context, judul: t.tesDitolak, isi: (tutup) => [
              TombolBerdua(Tombol(t.batal, onTap: tutup), Tombol(t.tesIzinkan, jenis: JenisTombol.utama, tinggi: 48, onTap: () {
                tutup();
                unawaited(_tes(izinkan: true));
              })),
            ]);
      default:
        s.saatKabar?.call(d['line'] as String? ?? '');
    }
  }

  void _mode() => unawaited(pilihMode(context, s, kini: r.k.setelan?.mode ?? 'ask_risky', pilih: (m) => unawaited(r.atur(mode: m))));

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: r,
        builder: (context, _) {
          final t = context.t;
          final set = r.k.setelan;
          final ket = const {'plan', 'bypass'}.contains(set?.mode) ? t.modeKepala(set!.mode) : (r.k.terminal ? t.dibukaTerminal : r.baris?.cabang);
          return Kerangka(
            kepala: Kepala(judul: r.judul, sub: [namaTerakhir(r.folder), ?ket].join(' · '), kanan: r.chat == null || set?.konteks == null || !s.bisa.contains('info') ? null : TombolKonteks(set!.konteks!.toDouble(), onTap: () => unawaited(buka(context, LayarInfo(ruang: r)))), onMenu: _menu),
            isi: ListenableBuilder(listenable: r.alir, builder: (context, _) => _isi(context)),
            dok: _dok(context),
          );
        },
      );

  Widget _isi(BuildContext context) {
    final putus = s.putusTampak;
    if (r.hilang) return Center(child: Text(context.t.chatHilang, style: Huruf.isi.w(context.w.redup)));
    final tetap = r.tetap, hidup = r.hidup;
    if (tetap.isEmpty && hidup.isEmpty) return Center(child: Text(r.k.siap ? '' : context.t.bukaChat, style: Huruf.kecil.w(context.w.redup)));
    return DaftarChat(
      key: _daftar,
      tetap: tetap,
      hidup: hidup,
      garisBawah: r.k.bekerja && !putus && r.k.tanya == null ? Garis.jalan : (putus ? Garis.putus : Garis.biasa),
      saatAtas: () => unawaited(r.muatLama()),
      gambar: _gambar,
      kepala: r.k.adaLama
          ? SizedBox(height: 48, child: Center(child: Text(r.memuatLama ? context.t.memuat : '', style: Huruf.kecil.w(context.w.redup))))
          : const SizedBox(height: 16),
    );
  }

  Widget _gambar(Barang b, Barang? a, Barang? z, bool baru) => GambarBarang(b, sebelum: a, sesudah: z, aksi: _aksi, samping: _geser, baru: baru, buka: r.susunan.terbuka);

  // --- dok. Urutannya tetap: sambungan berhenti, pertanyaan, sebab berhenti, lalu menulis. ---

  IsiDok? _dok(BuildContext context) {
    final t = context.t, k = r.k;
    if (r.hilang) return IsiDok('hilang', Tombol(t.kembali, onTap: () => Navigator.pop(context)));
    final henti = dokSambungan(context, s);
    if (henti != null) return henti;
    if (k.tanya case final q?) return _tanya(context, q);
    if (r.galat case final e?) return _galat(context, e);
    if (k.terminal) {
      return IsiDok(
        'terminal',
        Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          KepalaDok(judul: t.terminalJudul, sub: Text(t.terminalIsi), ikon: Ikon.terminal),
          jarakDok,
          Tombol(t.salinChat, ikon: Ikon.cabang, onTap: k.ujung == null || !s.tersambung ? null : () => unawaited(forkChat(context, s, r.chat!, k.ujung!, folder: r.folder, ganti: true))),
        ]),
      );
    }
    if (k.hidup.fase == 'cut' && !s.putusTampak) return _terputus(context);
    return _menulis(context);
  }

  IsiDok _tanya(BuildContext context, Tanya q) {
    final app = Lingkup.baca(context);
    final putus = !s.tersambung;
    if (_dilipat == q.q && s.tersambung) {
      return IsiDok(
        'lipat:${q.q}',
        tepi: q.jenis == 'empty' ? TepiDok.biasa : TepiDok.tanya,
        sikap: SikapNempel.bertanya,
        KepalaDok(judul: q.kartu.soal.firstOrNull?.tanya ?? q.kartu.judul, sub: Text([q.jenis == 'ask' ? context.t.agentBertanya : context.t.agentMenunggu, if (q.sampai case final x?) context.t.tungguSampai(x)].join(' · ')), kanan: Tombol(context.t.jawabKartu, jenis: JenisTombol.tanya, onTap: () => setState(() => _dilipat = null))),
      );
    }
    return IsiDok(
      'tanya:${q.q}',
      tepi: q.jenis == 'empty' ? TepiDok.biasa : TepiDok.tanya,
      sikap: s.putusTampak ? SikapNempel.putus : SikapNempel.bertanya,
      redup: true,
      // Hanya melipat, sama dengan tanda panah di kartunya. Pertanyaannya tetap menunggu.
      onTurun: _dicatat == q.q || widget.uji?.catatan != null
          ? null
          : () {
              setState(() => _dilipat = q.q);
              return false;
            },
      q.jenis == 'ask' && q.kartu.soal.isNotEmpty
          ? KartuAgent(
              key: ValueKey(q.q),
              tanya: q,
              draf: r.drafJawab(q),
              mati: putus,
              menjawab: r.menjawab?.pilihan,
              galat: s.putusTampak ? context.t.putusJudul : r.galatJawab,
              siapSejakAwal: widget.uji != null,
              onLipat: () => setState(() => _dilipat = q.q),
              onCatat: (ya) => setState(() => _dicatat = ya ? q.q : null),
              onJawab: (p, {catatan, jawaban}) => unawaited(r.jawab(q, p, catatan: catatan, jawaban: jawaban)),
            )
          : KartuTanya(
        key: ValueKey(q.q),
        tanya: q,
        mati: putus,
        menjawab: r.menjawab?.pilihan,
        galat: s.putusTampak ? context.t.putusJudul : r.galatJawab,
        siapSejakAwal: widget.uji != null,
        awalCatatan: widget.uji?.catatan,
        isiTahan: widget.uji?.tahan ?? 0,
        onLipat: () => setState(() => _dilipat = q.q),
        onCatat: (ya) => setState(() => _dicatat = ya ? q.q : null),
        kunciLayar: () async {
          final ya = await app.periksaKunci(context.t.sidikAlasan);
          if (ya == null) app.beriTahu(app.teks.sidikTakAda);
          return ya ?? false;
        },
        onJawab: (p, catatan) => unawaited(r.jawab(q, p, catatan: catatan)),
      ),
    );
  }

  IsiDok _galat(BuildContext context, GalatServer e) {
    final t = context.t;
    if (e.kode == Kode.folderDipakai && r.ditolak != null) {
      final lain = e.data?['chat'] as String?;
      return IsiDok(
        'folder',
        tepi: TepiDok.tanya,
        sikap: SikapNempel.bertanya,
        redup: true,
        DokBerhenti(
          judul: t.folderDipakai,
          isi: t.folderDipakaiIsi(e.data?['title'] as String? ?? '', namaTerakhir(r.folder)),
          tombol: [
            TombolBerdua(
              Tombol(t.tetapMulai, onTap: () => unawaited(r.tetapKirim())),
              Tombol(t.bukaItu, onTap: lain == null
                  ? null
                  : () {
                      final n = Navigator.of(context);
                      r.tutupGalat();
                      n.pushReplacement(ruteKe<void>(LayarChat(ruang: s.buka(lain))));
                    }),
            ),
          ],
        ),
      );
    }
    final masuk = e.kode == Kode.masuk;
    return IsiDok(
      'galat:${e.kode.nama}',
      tepi: masuk ? TepiDok.tanya : TepiDok.biasa,
      sikap: SikapNempel.bertanya,
      DokBerhenti(
        judul: masuk ? t.akunJudul : t.belumTerkirim,
        isi: masuk ? t.akunIsi : e.teks,
        perintah: masuk ? 'griphub login' : null,
        tombol: [Tombol(t.aTutup, onTap: r.tutupGalat)],
      ),
    );
  }

  IsiDok _terputus(BuildContext context) {
    final t = context.t;
    final p = r.k.hidup.putus;
    return IsiDok(
      'terputus',
      tepi: TepiDok.tanya,
      sikap: SikapNempel.bertanya,
      DokBerhenti(
        judul: t.terputusJudul,
        isi: p == null ? null : t.terputusIsi(t.jam(DateTime.fromMillisecondsSinceEpoch(p.waktu)), p.sebab == 'restart'),
        tombol: [
          Tombol(t.tinjauPerubahan, onTap: () => _aksi.tinjau!(null)),
          Tombol(t.lanjutkan, jenis: JenisTombol.utama, menunggu: r.milikku.any((p) => p.lanjut), onTap: () => unawaited(r.lanjutkan())),
        ],
      ),
    );
  }

  IsiDok _menulis(BuildContext context) {
    final t = context.t, k = r.k;
    final putus = s.putusTampak, jalan = k.bekerja || r.milikku.any((p) => !p.diterima && s.tersambung);
    final set = k.setelan;
    final Widget? kepala;
    if (r.ditutup case final d? when !putus) {
      kepala = KepalaDok(judul: d.label == null || d.nama == null ? t.izinTutup : t.izinLain(d.label!, d.nama!), ikon: Ikon.laptop);
    } else if (putus) {
      kepala = KepalaPutus(s: s, isi: k.bekerja ? t.putusIsi : t.putusDiam);
    } else if (jalan) {
      kepala = _KepalaKerja(r: r);
    } else {
      kepala = null;
    }
    return IsiDok(
      'tulis',
      sikap: putus ? SikapNempel.putus : (jalan ? sikapKerja(k) : (_selesaiBaik ? SikapNempel.selesai : SikapNempel.tenang)),
      redup: putus,
      Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (kepala != null) ...[kepala, jarakDok],
          if (set?.mode == 'bypass') KalauMuat(Padding(padding: const EdgeInsets.only(bottom: 12), child: KepalaBypass(onTanya: s.tersambung && !k.terminal ? () => unawaited(r.atur(mode: 'ask_risky')) : null))),
          if (r.chat case final c?) SaranBerkas(key: ValueKey(c), tulis: r.tulisan, server: s, chat: c),
          SaranPerintah(tulis: r.tulisan, semua: _perintah, fokus: r.fokus, kabar: (x) => s.saatKabar?.call(x), shell: r.chat == null ? null : s.bisa.contains('shell')),
          SaranLanjutan(r),
          KolomTulis(
            isi: r.tulisan,
            fokus: r.fokus,
            petunjuk: putus ? t.dokNanti : (k.hidup.fase == 'queued' ? t.dokTambah : (jalan ? t.dokArahkan : t.dokLanjut)),
            onKirim: () {
              if (r.tulisan.text.trimLeft().startsWith('!') && r.chat != null) return unawaited(r.shell(r.tulisan.text.trim()));
              if (!jalankanPerintah(r.tulisan, _perintah(), t, (x) => s.saatKabar?.call(x))) {
                unawaited(r.kirim());
                unawaited(Lingkup.baca(context).pengabar.tawarkan());
              }
            },
            onNanti: !s.bisa.contains('schedule') || r.chat == null ? null : () => unawaited(kirimNanti(context, s, chat: r.chat, folder: r.folder, teks: gabungTempelan(r.tulisan.text, r.tempelan), lampiran: r.foto.isNotEmpty, jadi: r.kosongkanTulisan)),
            berkas: s.bisa.contains('file'),
            tempelan: r.tempelan,
            onTempelan: r.aturTempelan,
            foto: r.foto,
            onFoto: (x) {
              final lama = r.foto;
              r
                ..foto = x
                ..beri();
              s.buangFoto([for (final f in lama) if (!x.any((y) => y.sha == f.sha)) f]);
            },
          ),
          // Di HP pendek, deret cip memberi tempatnya kepada isi chat selama papan ketik terbuka.
          KalauMuat(sisa: _sisaLega, Padding(
            padding: const EdgeInsets.only(top: 8),
            child: DeretCip([
              if (k.bekerja) Cip(r.cara == 'steer' ? t.cipArahkan : t.cipAntre, ikon: r.cara == 'steer' ? Ikon.bawah : Ikon.jam, onTap: () {
                r.cara = r.cara == 'steer' ? 'queue' : 'steer';
                r.beri();
              }),
              Cip('/', label: t.perintah, onTap: () {
                r.tulisan.value = const TextEditingValue(text: '/', selection: TextSelection.collapsed(offset: 1));
                r.fokus.requestFocus();
              }),
              if (set != null) CipModel(set.model, onTap: () => unawaited(buka(context, LayarModel(server: s, ruang: r)))),
              if (set != null && set.mode != 'bypass' && !k.bekerja) Cip(t.mode(set.mode), ikon: Ikon.perisai, onTap: _mode),
              if (k.latar.values.where((j) => j.hidup).length + k.subagent.values.where((a) => a.hidup && a.diLatar).length case final n when n > 0) Cip(t.cipLatar(n), ikon: Ikon.jam, onTap: _latar),
            ]),
          )),
        ],
      ),
    );
  }
}

/// Tinggi di atas papan ketik yang di bawahnya isi chat hampir tidak kebagian tempat.
const _sisaLega = 450.0;

/// Papan ketik terbuka dan yang tersisa di atasnya kurang dari [sisa].
bool _sempit(BuildContext context, double sisa) {
  final papan = MediaQuery.viewInsetsOf(context).bottom;
  return papan > 0 && MediaQuery.sizeOf(context).height - papan < sisa;
}

/// Hilang kalau papan ketik hanya menyisakan sedikit tempat. Terpisah, supaya papan ketik yang naik tidak membangun ulang seluruh layar.
class KalauMuat extends StatelessWidget {
  const KalauMuat(this.child, {super.key, this.sisa = 300});
  final Widget child;
  final double sisa;
  @override
  Widget build(BuildContext context) => _sempit(context, sisa) ? const SizedBox.shrink() : child;
}

/// Apa yang sedang dikerjakan, sudah berapa lama, dan tombol berhenti.
class _KepalaKerja extends StatelessWidget {
  const _KepalaKerja({required this.r});
  final RuangChat r;
  @override
  Widget build(BuildContext context) {
    final t = context.t, k = r.k, h = k.hidup;
    final bisa = r.server.tersambung && r.chat != null && k.bekerja;
    if (h.fase == 'queued') {
      return KepalaDok(judul: t.fase('queued'), sub: Text(t.antreIsi(h.tempat ?? 1)), kanan: Tombol(t.batalkan, onTap: bisa ? r.henti : null));
    }
    final aktif = h.langkahLangkah.where((x) => x.keadaan == 'active').firstOrNull?.teks;
    final judul = switch (h.fase) {
      'tools' => aktif ?? k.buka.values.lastOrNull?.judul ?? t.fase('tools'),
      'thinking' || 'writing' || 'waiting' || 'starting' => aktif ?? t.fase(h.fase),
      'idle' => t.pesanKirim,
      _ => t.fase(h.fase),
    };
    final Widget sub;
    if (h.coba case final c?) {
      sub = Berjalan(c.sampai, (_) => Text(t.cobaRouter(((c.sampai - Berjalan.jam() - Berjalan.selisih) / 1000).ceil().clamp(0, 999), c.ke, c.dari)));
    } else {
      final awal = switch (h.langkah) { (final a, final b) => t.langkahKe(a, b), _ => h.fase == 'compacting' ? t.ringkasIsi : null };
      final biaya = h.kredit > 0 ? t.perkiraan(t.angka(h.kredit)) : null;
      sub = h.sejak == null ? Text([?awal, ?biaya].join(' · ')) : Berjalan(h.sejak!, (ms) => Text([?awal, t.hitungan(ms), ?biaya].join(' · ')));
    }
    // Di tempat yang sempit cukup judulnya. Hitungan mundur mencoba lagi tetap tampil.
    return KepalaDok(judul: judul, sub: h.coba == null && _sempit(context, _sisaLega) ? null : sub, kanan: TombolHenti(label: h.fase == 'tests' ? t.hentikanTes : null, onTap: bisa ? r.henti : null));
  }
}
