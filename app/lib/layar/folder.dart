library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/memuat.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'dok_sambungan.dart';

/// Memilih folder kerja di server. Menutup diri dengan alamat folder yang dipilih.
class LayarFolder extends StatefulWidget {
  const LayarFolder({super.key, required this.server, this.awal});
  final Server server;
  final String? awal;
  @override
  State<LayarFolder> createState() => _LayarFolderState();
}

class _LayarFolderState extends State<LayarFolder> {
  final _cari = TextEditingController();
  final _gulir = ScrollController();
  Isi? _isi;
  String? _galat;
  int _minta = 0;
  Timer? _tunda;

  @override
  void initState() {
    super.initState();
    unawaited(_buka(null));
  }

  @override
  void dispose() {
    _tunda?.cancel();
    _cari.dispose();
    _gulir.dispose();
    super.dispose();
  }

  Future<void> _buka(String? path, {String q = ''}) async {
    final n = ++_minta;
    try {
      final d = await widget.server.minta('folders', {'path': ?path, if (q.isNotEmpty) 'q': q}) as Isi;
      if (!mounted || n != _minta) return;
      setState(() {
          _isi = d;
          _galat = null;
        });
      if (_gulir.hasClients) _gulir.jumpTo(0);
    } on GalatServer catch (e) {
      if (mounted) setState(() => _galat = e.teks);
    } on Terputus {
      if (mounted) setState(() => _galat = context.t.putusJudul);
    }
  }

  void _masuk(String path) {
    _cari.clear();
    unawaited(_buka(path));
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, d = _isi;
    final rumah = d?['home'] as String? ?? '', path = d?['path'] as String?;
    final baru = (d?['recent'] as List? ?? const []).cast<Isi>().toList(), dirs = (d?['dirs'] as List? ?? const []).cast<Isi>().toList();
    Widget judul(String s) => Padding(padding: const EdgeInsets.fromLTRB(60, 12, 20, 4), child: Text(s, style: Huruf.kecil.w(w.redup)));
    Widget baris(Isi f, {required bool pilih}) {
      final git = f['git'];
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: BarisMenu(
          ikon: Ikon.folder,
          warnaIkon: git == null ? w.redup : w.tautan,
          judul: f['name']! as String,
          sub: [if (pilih) pendekkan(f['path']! as String, rumah), if (git is String) t.gitCabang(git) else if (git == true) t.git else if (!pilih) t.tanpaGit].join(' · '),
          terpilih: pilih && f['path'] == widget.awal,
          onTap: () => pilih ? Navigator.pop(context, f['path']! as String) : _masuk(f['path']! as String),
        ),
      );
    }

    final isi = <Widget Function()>[
      if (baru.isNotEmpty) ...[() => judul(t.terakhirDipakai), for (final f in baru) () => baris(f, pilih: true), () => judul(t.folder)],
      if (d?['parent'] case final String p when _cari.text.isEmpty) () => Padding(padding: const EdgeInsets.symmetric(horizontal: 20), child: BarisMenu(ikon: Ikon.urungkan, judul: '..', sub: t.naikFolder, onTap: () => _masuk(p))),
      for (final f in dirs) () => baris(f, pilih: false),
      if (d != null && dirs.isEmpty) () => Padding(padding: const EdgeInsets.fromLTRB(60, 12, 20, 12), child: Text(t.folderKosong, style: Huruf.isi.w(w.redup))),
      if (d?['more'] == true) () => Padding(padding: const EdgeInsets.fromLTRB(60, 12, 20, 12), child: Text(t.folderBanyak, style: Huruf.kecil.w(w.redup))),
    ];
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.pilihFolder, sub: path == null ? '' : pendekkan(path, rumah), onKembali: () => Navigator.pop(context)),
      isi: d == null
          ? Center(child: _galat == null ? const Memuat() : Text(_galat!, style: Huruf.isi.w(w.redup)))
          : ListView.builder(controller: _gulir, padding: const EdgeInsets.only(top: 4, bottom: Kerangka.balik + 16), itemCount: isi.length, itemBuilder: (_, i) => isi[i]()),
      dok: IsiDok(
        'folder',
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_galat != null && d != null) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(_galat!, style: Huruf.kecil.w(w.gagal))),
            KolomSatu(
              isi: _cari,
              petunjuk: t.cariFolder,
              ikon: Ikon.cari,
              onUbah: (q) {
                _tunda?.cancel();
                _tunda = Timer(const Duration(milliseconds: 250), () => unawaited(_buka(_isi?['recent'] == null ? path : null, q: q.trim())));
              },
            ),
            jarakDok,
            Tombol(path == null ? t.pakaiFolder : '${t.pakaiFolder} · ${namaTerakhir(path)}', onTap: path == null ? null : () => Navigator.pop(context, path)),
          ],
        ),
      ),
    );
  }
}
