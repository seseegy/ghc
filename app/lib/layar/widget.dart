/// Widget layar utama HP: memasangnya dari dalam app, memilih isinya, dan tawaran pertama setelah chat pertama selesai.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/papan.dart';
import '../keadaan/server.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'dok_sambungan.dart';
import 'folder.dart';
import 'rute.dart';

/// Memasang [jenis]. Yang isinya perlu dipilih membuka layarnya dulu.
Future<void> pasangWidget(BuildContext context, String jenis) async {
  if (papanDiatur.contains(jenis)) return buka<void>(context, LayarAturWidget(jenis: jenis));
  await _minta(context, jenis);
}

Future<bool> _minta(BuildContext context, String jenis, [Map<String, Object?>? atur]) async {
  final a = Lingkup.baca(context);
  final ya = await a.hp.pasangPapan(jenis, atur).catchError((Object _) => false);
  if (ya || !context.mounted) return ya;
  final t = context.t;
  await bukaPilihan(context, judul: t.pasangNama(t.papanNama(jenis)), isi: (tutup) => [Text(t.widgetDariHp, style: Huruf.isi.w(context.w.redup)), const SizedBox(height: 14), Tombol(t.aTutup, onTap: tutup)]);
  return false;
}

class LayarWidget extends StatefulWidget {
  const LayarWidget({super.key});
  @override
  State<LayarWidget> createState() => _LayarWidgetState();
}

class _LayarWidgetState extends State<LayarWidget> with WidgetsBindingObserver {
  Map<String, int> _ada = const {};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(_hitung()));
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Pertanyaan Android menutupi app sebentar, dan widgetnya baru ada setelah itu.
  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    if (s == AppLifecycleState.resumed) unawaited(_hitung());
  }

  Future<void> _hitung() async {
    final p = Lingkup.baca(context).papan;
    await p.segarkanTerpasang();
    if (!mounted) return;
    final n = <String, int>{};
    for (final x in p.terpasang) {
      n[x.jenis] = (n[x.jenis] ?? 0) + 1;
    }
    setState(() => _ada = n);
  }

  @override
  Widget build(BuildContext context) {
    final a = Lingkup.of(context), t = context.t, w = context.w, s = a.server;
    final hp = a.baca(kunciWarnaPapan) == 'hp';
    void warna(String? x) {
      a.tulis(kunciWarnaPapan, x);
      a.papan.tulis(paksa: true);
    }

    // Kreditnya baru diketahui setelah server menjawab.
    return ListenableBuilder(listenable: Listenable.merge([s]), builder: (context, _) => Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.widget, sub: t.widgetIsi),
      isi: ListView(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 32),
        children: [
          Semantics(header: true, child: Text(t.warnaWidget, style: Huruf.kecil.w(w.redup))),
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(18)),
            child: Row(
              children: [
                for (final (nama, ini, nilai) in [('GripHub', !hp, null), (t.warnaHp, hp, 'hp')])
                  Expanded(
                    child: Tekan(
                      onTap: () => warna(nilai),
                      terpilih: ini,
                      label: nama,
                      child: Container(
                        alignment: Alignment.center,
                        constraints: const BoxConstraints(minHeight: 44),
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
                        decoration: BoxDecoration(color: ini ? w.aksi : null, borderRadius: BorderRadius.circular(14)),
                        child: Text(nama, textAlign: TextAlign.center, style: Huruf.kecil.copyWith(color: ini ? w.diAksi : w.redup, fontWeight: FontWeight.w600)),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          if (hp) Padding(padding: const EdgeInsets.only(top: 8), child: Text(t.warnaHpIsi, style: Huruf.kecil.w(w.redup))),
          const SizedBox(height: 14),
          for (final x in jenisPapan)
            if (x != 'kredit' || s == null || !tanpaKredit(s))
              BarisMenu(
                judul: t.papanNama(x),
                sub: [t.papanIsi(x), if (_ada[x] case final n?) t.terpasangN(n)].join(' · '),
                onTap: () => unawaited(pasangWidget(context, x)),
                kanan: Padding(padding: const EdgeInsets.only(left: 10), child: Cip(t.pasang, label: t.pasangNama(t.papanNama(x)), onTap: () => unawaited(pasangWidget(context, x)))),
              ),
        ],
      ),
      dok: null,
    ));
  }
}

/// Memilih isi Tulis cepat, Pantau satu chat, atau Pintasan proyek. Dengan [id], widgetnya sudah ada di layar utama.
class LayarAturWidget extends StatefulWidget {
  const LayarAturWidget({super.key, required this.jenis, this.id, this.kini});
  final String jenis;
  final DateTime? kini;
  final int? id;
  @override
  State<LayarAturWidget> createState() => _LayarAturWidgetState();
}

class _LayarAturWidgetState extends State<LayarAturWidget> {
  late Server _server = Lingkup.baca(context).server!;
  String? _folder, _chat;

  /// Folder yang dipilih sendiri untuk Pintasan proyek, menurut urutan ditekan. Kosong: yang paling sering dipakai.
  final _pilih = <(Server, String)>[];
  final _tambahan = <(Server, String)>[];
  bool _mulai = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_mulai) return;
    _mulai = true;
    final a = Lingkup.baca(context);
    _folder = proyekSering([_server]).firstOrNull?.folder;
    final lama = a.papan.terpasang.where((p) => p.id == widget.id).firstOrNull?.atur;
    Server? cari(Object? id) => a.servers.where((s) => s.id == id).firstOrNull;
    if (lama == null) return;
    if (cari(lama['server']) case final s? when lama['folder'] is String) {
      _server = s;
      _folder = lama['folder']! as String;
      _tambahan.add((s, _folder!));
    }
    _chat = lama['chat'] as String?;
    for (final x in (lama['pilih'] as List? ?? const []).cast<Map<Object?, Object?>>()) {
      if (cari(x['server']) case final s?) _pilih.add((s, x['folder']! as String));
    }
    _tambahan.addAll(_pilih);
  }

  Map<String, Object?>? get _atur => switch (widget.jenis) {
        'tulis' => _folder == null ? null : {'server': _server.id, 'folder': _folder, 'nama': namaTerakhir(_folder!), 'tempat': _server.kenal.nama},
        'pantau' => _chat == null ? null : {'chat': _chat, 'judul': Lingkup.baca(context).serverUntuk(_chat!)?.baris[_chat]?.judul ?? ''},
        _ => {'pilih': [for (final (s, f) in _pilih) {'server': s.id, 'folder': f, 'nama': namaTerakhir(f), 'tempat': s.kenal.nama}]},
      };

  Future<void> _simpan() async {
    final a = Lingkup.baca(context), atur = _atur!, nav = Navigator.of(context);
    if (widget.id case final id?) {
      await a.hp.aturPapan(id, atur).catchError((Object _) {});
      nav.pop();
      // Datangnya dari layar utama, jadi kembali ke sana supaya hasilnya terlihat.
      await a.hp.keLayarUtama().catchError((Object _) {});
    } else if (await _minta(context, widget.jenis, atur)) {
      nav.pop();
    }
  }

  Future<void> _folderLain() async {
    final f = await buka<String>(context, LayarFolder(server: _server, awal: _folder));
    if (f == null || !mounted) return;
    setState(() {
      if (!_tambahan.contains((_server, f))) _tambahan.add((_server, f));
      if (widget.jenis == 'tulis') _folder = f;
      if (widget.jenis == 'proyek' && !_pilih.contains((_server, f)) && _pilih.length < 8) _pilih.add((_server, f));
    });
  }

  @override
  Widget build(BuildContext context) {
    final a = Lingkup.of(context), t = context.t, w = context.w;
    return ListenableBuilder(
      listenable: Listenable.merge(a.servers),
      builder: (context, _) {
        final kini = widget.kini ?? DateTime.now(), jenis = widget.jenis, nama = t.papanNama(jenis);
        String dipakai(int ms) => ms == 0 ? '' : (t.kapan(ms, kini) == t.jam(DateTime.fromMillisecondsSinceEpoch(ms)) ? t.dipakaiHariIni : t.dipakaiTerakhir(t.kapan(ms, kini)));
        Widget judul(String x) => Padding(padding: const EdgeInsets.only(top: 18, bottom: 6), child: Semantics(header: true, child: Text(x, style: Huruf.kecil.w(w.redup))));
        final proyek = proyekSering(jenis == 'tulis' ? [_server] : a.servers);
        final semuaProyek = [
          for (final (s, f) in _tambahan) if ((jenis != 'tulis' || identical(s, _server)) && !proyek.any((p) => identical(p.server, s) && p.folder == f)) (s, f, 0),
          for (final p in proyek.take(20)) (p.server, p.folder, p.waktu),
        ];
        final banyak = a.servers.length > 1;
        return Kerangka(
          nempel: false,
          kepala: Kepala(judul: widget.id == null ? t.pasangNama(nama) : t.aturNama(nama), sub: ''),
          isi: ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
            children: [
              if (jenis == 'tulis') PratinjauTulis(proyek: _folder == null ? '' : namaTerakhir(_folder!), server: _server.kenal.nama),
              if (jenis == 'tulis' && banyak) ...[
                judul(t.papanNama('server')),
                for (final s in a.servers)
                  BarisPilih(ikon: Ikon.server, judul: s.kenal.nama, sub: s.tersambung ? t.tersambung : t.papanPutus, terpilih: identical(s, _server), onTap: () => setState(() {
                        _server = s;
                        _folder = proyekSering([s]).firstOrNull?.folder;
                      })),
              ],
              if (jenis == 'pantau') ...[
                judul(t.papanPilihChatIsi),
                for (final (s, b) in _chatSemua(a))
                  BarisPilih(ikon: switch (b.keadaan) { 'waiting' => Ikon.bantuan, 'running' || 'queued' => Ikon.jam, _ => Ikon.centang }, judul: b.judul, sub: [b.namaFolder, if (banyak) s.kenal.nama, t.kapan(b.waktu, kini)].join(' · '), terpilih: _chat == b.chat, onTap: () => setState(() => _chat = b.chat)),
                if (_chatSemua(a).isEmpty) Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(t.belumAdaChat, style: Huruf.isi.w(w.redup))),
              ] else ...[
                judul(t.proyek),
                if (jenis == 'proyek') BarisPilih(ikon: Ikon.bintang, judul: t.pilihProyekSering, sub: t.pilihProyekSeringIsi, terpilih: _pilih.isEmpty, onTap: () => setState(_pilih.clear)),
                for (final (s, f, waktu) in semuaProyek)
                  BarisPilih(
                    ikon: Ikon.folder,
                    judul: namaTerakhir(f),
                    sub: [if (jenis == 'proyek' && banyak) s.kenal.nama, if (waktu > 0) dipakai(waktu) else folderPendek(f)].join(' · '),
                    terpilih: jenis == 'proyek' ? _pilih.contains((s, f)) : _folder == f,
                    onTap: () => setState(() {
                      if (jenis == 'tulis') {
                        _folder = f;
                      } else if (!_pilih.remove((s, f)) && _pilih.length < 8) {
                        _pilih.add((s, f));
                      }
                    }),
                  ),
                if (_server.tersambung) BarisPilih(ikon: Ikon.tambah, judul: t.folderLain, sub: '', terpilih: false, onTap: () => unawaited(_folderLain())),
              ],
            ],
          ),
          dok: IsiDok('atur-widget', Tombol(widget.id == null ? t.pasang : t.simpan, jenis: JenisTombol.utama, tinggi: 48, onTap: _atur == null ? null : () => unawaited(_simpan()))),
        );
      },
    );
  }

  List<(Server, BarisChat)> _chatSemua(Aplikasi a) => [for (final s in a.servers) for (final k in const [{'waiting'}, {'running'}, {'queued'}, {'done', 'cut'}]) for (final b in s.kelompok(k)) (s, b)].take(40).toList();
}

/// Satu pilihan, dengan bingkai kalau terpilih.
class BarisPilih extends StatelessWidget {
  const BarisPilih({super.key, required this.ikon, required this.judul, required this.sub, required this.terpilih, required this.onTap});
  final Ikon ikon;
  final String judul, sub;
  final bool terpilih;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
        decoration: BoxDecoration(color: terpilih ? w.kartu : null, borderRadius: BorderRadius.circular(18), border: Border.all(color: terpilih ? w.aksi : const Color(0x00000000), width: 1.5)),
        child: BarisMenu(ikon: ikon, warnaIkon: terpilih ? w.tautan : null, judul: judul, sub: sub, terpilih: terpilih, onTap: onTap),
      ),
    );
  }
}

/// Tulis cepat seperti yang akan tampil di layar utama.
class PratinjauTulis extends StatelessWidget {
  const PratinjauTulis({super.key, required this.proyek, required this.server});
  final String proyek, server;
  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    return ExcludeSemantics(
      child: Container(
        margin: const EdgeInsets.only(top: 4),
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(20),
          gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: w.gelap ? const [Color(0xFF0C232B), Color(0xFF1C4A4A)] : const [Color(0xFFABD5E0), Color(0xFFE3E6D8)]),
        ),
        child: Container(
          padding: const EdgeInsets.fromLTRB(14, 10, 10, 10),
          decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(24)),
          child: Row(
            children: [
              GambarIkon(Ikon.klip, ukuran: 20, warna: w.redup),
              const SizedBox(width: 14),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(t.dokLanjut, maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.isi.w(w.teks)), Text(proyek.isEmpty ? t.papanPilihProyek : '$proyek · $server', maxLines: 1, overflow: TextOverflow.ellipsis, style: Huruf.kecil.w(w.redup))])),
              const SizedBox(width: 8),
              Container(width: 44, height: 44, decoration: BoxDecoration(color: w.aksi, borderRadius: BorderRadius.circular(14)), child: Center(child: GambarIkon(Ikon.panahAtas, ukuran: 20, warna: w.diAksi))),
            ],
          ),
        ),
      ),
    );
  }
}

/// Sekali saja, setelah chat pertama selesai: saat itu gunanya sudah terasa. Tidak muncul kalau widgetnya sudah ada, atau
/// layar utamanya tidak menerima widget dari app.
Future<void> tawarkanWidget(BuildContext context) async {
  final a = Lingkup.baca(context);
  if (a.baca('papan:tawar') != null || a.server == null || !a.server!.baris.values.any((b) => b.keadaan == 'done')) return;
  final bisa = await a.hp.papanBisa().catchError((Object _) => false);
  if (!bisa || !context.mounted || a.baca('papan:tawar') != null || !(ModalRoute.of(context)?.isCurrent ?? false)) return;
  await a.papan.segarkanTerpasang();
  if (!context.mounted) return;
  a.tulis('papan:tawar', 'ya');
  if (a.papan.ada('chat')) return;
  final t = context.t, w = context.w;
  await bukaPilihan(context, judul: t.tawarWidget, isi: (tutup) => [
        Text(t.tawarWidgetIsi, style: Huruf.isi.w(w.redup)),
        const SizedBox(height: 14),
        ExcludeSemantics(child: Image.asset('gambar/papan-${w.gelap ? 'malam' : 'siang'}.webp', fit: BoxFit.contain)),
        const SizedBox(height: 14),
        TombolBerdua(
          Tombol(t.nanti, onTap: tutup),
          Tombol(t.pasang, jenis: JenisTombol.utama, tinggi: 48, onTap: () {
            tutup();
            unawaited(_minta(context, 'chat'));
          }),
        ),
      ]);
}
