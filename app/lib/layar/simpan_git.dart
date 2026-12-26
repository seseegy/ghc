/// Menyimpan perubahan ke git di server: memilih berkas, menulis judul, lalu commit. Tidak pernah mengirimnya ke luar.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/memuat.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';

class LayarSimpanGit extends StatefulWidget {
  const LayarSimpanGit({super.key, required this.ruang});
  final RuangChat ruang;
  @override
  State<LayarSimpanGit> createState() => _LayarSimpanGitState();
}

class _LayarSimpanGitState extends State<LayarSimpanGit> {
  final _judul = TextEditingController(), _fokus = FocusNode();
  List<Isi>? _berkas;
  Set<String> _pilih = {};
  String? _cabang, _galat, _jalan;

  /// Berkas yang isinya mirip rahasia, dan jenisnya. Hanya diketahui setelah server memeriksanya.
  Map<String, String> _rahasia = const {};
  RuangChat get r => widget.ruang;

  @override
  void initState() {
    super.initState();
    unawaited(_ambil());
  }

  @override
  void dispose() {
    _judul.dispose();
    _fokus.dispose();
    super.dispose();
  }

  Future<void> _ambil() async {
    try {
      final d = await r.server.minta('commit.plan', {'chat': r.chat}) as Isi;
      if (!mounted) return;
      setState(() {
        final pertama = _berkas == null;
        _berkas = (d['files']! as List).cast<Isi>();
        _cabang = d['branch'] as String?;
        final ada = {for (final f in _berkas!) f['path']! as String};
        _pilih = pertama ? {for (final f in _berkas!) if (f['chosen'] == true) f['path']! as String} : _pilih.intersection(ada);
        _galat = null;
      });
    } on GalatServer catch (e) {
      if (mounted) setState(() => _galat = e.teks);
    } on Terputus {
      if (mounted) setState(() => _galat = context.t.putusJudul);
    }
  }

  List<String> get _jalur => [for (final f in _berkas!) if (_pilih.contains(f['path'])) f['path']! as String];

  Future<void> _kerjakan(String apa, Future<void> Function() f) async {
    setState(() => _jalan = apa);
    try {
      await f();
    } on GalatServer catch (e) {
      r.server.saatKabar?.call(e.teks);
      if (e.kode == Kode.rencanaLama) await _ambil();
    } on Terputus {
      r.server.saatKabar?.call(r.server.teks.putusJudul);
    }
    if (mounted) setState(() => _jalan = null);
  }

  Future<void> _tulis() => _kerjakan('judul', () async {
        final d = await r.server.minta('commit.title', {'chat': r.chat, 'paths': _jalur}) as Isi;
        if (!mounted) return;
        final pesan = d['message'] as String? ?? '';
        if (pesan.isNotEmpty) _judul.text = pesan;
        setState(() => _rahasia = {for (final x in (d['risky'] as List? ?? const []).cast<Isi>()) x['path']! as String: (x['kinds']! as List).join(', ')});
        if (d['problem'] case final String x) r.server.saatKabar?.call(x);
      });

  Future<void> _simpan() => _kerjakan('simpan', () async {
        final n = Navigator.of(context), t = context.t;
        final d = await r.server.minta('commit', {'chat': r.chat, 'paths': _jalur, 'message': _judul.text.trim()}) as Isi;
        r.server.saatKabar?.call(t.tersimpanGit(d['id'] as String? ?? ''));
        if (n.mounted) n.pop();
      });

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: Listenable.merge([r, r.server, _judul]), builder: (context, _) => _bangun(context));

  Widget _bangun(BuildContext context) {
    final t = context.t, w = context.w, semua = _berkas;
    if (semua == null || semua.isEmpty) {
      return Kerangka(nempel: false, kepala: Kepala(judul: t.simpanGit, sub: r.judul), isi: Center(child: Padding(padding: const EdgeInsets.all(24), child: semua == null && _galat == null ? const Memuat() : Text(_galat ?? t.gitBersih, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup)))), dok: null);
    }
    final bekerja = r.k.bekerja, bisa = _jalan == null && _pilih.isNotEmpty && r.server.tersambung && !bekerja;
    final siap = bisa && _judul.text.trim().isNotEmpty;
    final awas = semua.any((f) => _pilih.contains(f['path']) && (f['secret'] == true || _rahasia.containsKey(f['path'])));
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: t.simpanGit, sub: _cabang == null ? r.judul : t.keCabang(_cabang!)),
      isi: ListView.builder(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, Kerangka.balik + 16),
        itemCount: semua.length + 1,
        itemBuilder: (context, i) {
          if (i == 0) {
            final penuh = _pilih.length == semua.length;
            return BarisMenu(judul: t.berkasDipilih(_pilih.length, semua.length), onTap: _jalan != null ? null : () => setState(() => _pilih = penuh ? {} : {for (final f in semua) f['path']! as String}), kanan: Text(penuh ? t.kosongkan : t.pilihSemua, style: Huruf.kecil.copyWith(color: w.tautan, fontWeight: FontWeight.w600)));
          }
          final f = semua[i - 1], path = f['path']! as String, ya = _pilih.contains(path);
          final rahasia = _rahasia[path] ?? (f['secret'] == true ? t.mungkinRahasia : null);
          return BarisMenu(
            ikon: switch (f['kind']) { 'new' => Ikon.tambah, 'deleted' => Ikon.hapus, _ => Ikon.pensil },
            warnaIkon: switch (f['kind']) { 'new' => w.berhasil, 'deleted' => w.gagal, _ => null },
            judul: path,
            sub: [t.jenisUbah(f['kind']! as String), ?rahasia].join(' · '),
            warnaSub: rahasia == null ? null : w.tanya,
            terpilih: ya,
            kanan: const SizedBox(),
            onTap: _jalan != null ? null : () => setState(() => ya ? _pilih.remove(path) : _pilih.add(path)),
          );
        },
      ),
      dok: IsiDok(
        'simpan-git',
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (bekerja) Padding(padding: const EdgeInsets.fromLTRB(3, 0, 3, 10), child: Text(t.tungguAgent, style: Huruf.kecil.w(w.redup))) else if (awas) Padding(padding: const EdgeInsets.fromLTRB(3, 0, 3, 10), child: Text(t.rahasiaDipilih, style: Huruf.kecil.w(w.tanya))),
            KolomCatatan(isi: _judul, fokus: _fokus, petunjuk: t.judulCommit),
            jarakDok,
            if (awas && siap) ...[
              Tombol(t.tulisJudul, ikon: Ikon.bintang, onTap: () => unawaited(_tulis())),
              jarakDok,
              TombolTahan(t.tahanSimpan, onTahan: () => unawaited(_simpan())),
            ] else
              TombolBerdua(
                Tombol(t.tulisJudul, ikon: Ikon.bintang, menunggu: _jalan == 'judul', onTap: bisa ? () => unawaited(_tulis()) : null),
                Tombol(t.simpan, jenis: JenisTombol.utama, tinggi: 48, menunggu: _jalan == 'simpan', onTap: siap ? () => unawaited(_simpan()) : null),
              ),
          ],
        ),
      ),
    );
  }
}
