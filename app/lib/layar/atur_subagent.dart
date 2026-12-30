/// Subagent bernama: yang bawaan, buatan sendiri, dan dari folder proyek. Diberi tugas, dibuat, diubah, atau dihapus.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bagian/barang.dart' show AksiChat;
import '../bagian/halaman.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/chat.dart';
import '../keadaan/server.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'dok_sambungan.dart' show bukaPilihan;
import 'info_chat.dart' show KolomTersimpan;
import 'model.dart';
import 'rute.dart';
import 'subagent.dart';

const _panah = Padding(padding: EdgeInsets.only(left: 10), child: GambarIkon(Ikon.kanan, ukuran: 18));

extension type const JenisSubagent(Isi j) implements Object {
  String get id => j['id']! as String;
  String get dari => j['from']! as String;
  String get nama => j['name']! as String;
  String get guna => j['about']! as String;
  bool get ubah => j['profile'] == 'full';
  String get model => j['model']! as String;
  List<String> get perintah => (j['commands']! as List).cast();
  List<String> get berkas => (j['paths']! as List).cast();
  num? get kredit => j['credits'] as num?;
  int? get menit => (j['minutes'] as num?)?.toInt();
  String get arahan => j['text'] as String? ?? '';
  bool get bawaan => dari == 'builtin';
  bool get kalah => j['hidden'] == true;
}

String _batasnya(Teks t, JenisSubagent k) => [
      t.bolehSubagent(k.ubah),
      if (k.perintah.isNotEmpty) t.nPerintahSaja(k.perintah.length),
      if (k.berkas.isNotEmpty) t.hanyaDi(k.berkas.join(', ')),
      t.modelSubagent(k.model).toLowerCase(),
      if (k.kredit case final n?) t.nKredit(n),
      if (k.menit case final n?) '$n ${t.menitSatuan}',
    ].join(' · ');

/// Tugas pertama dari pengguna. Subagent-nya langsung dibuka begitu mulai.
Future<void> beriTugas(BuildContext context, RuangChat r, JenisSubagent k, AksiChat aksi) {
  final t = context.t, periksa = k.bawaan && k.id == 'reviewer';
  return bukaPilihan(context, judul: t.tugasUntuk(k.nama), isi: (tutup) {
    Future<bool> mulai([String? tugas]) async {
      final id = await r.mulaiAgent(k.id, tugas);
      if (id == null || !context.mounted) return false;
      tutup();
      unawaited(buka<void>(context, LayarSubagent(ruang: r, id: id, judul: k.nama, aksi: aksi)));
      return true;
    }

    return [
      Text(periksa ? t.periksaPerubahanKet : t.subagentTidakLihat, style: Huruf.kecil.w(context.w.redup)),
      jarakDok,
      KolomKirim(petunjuk: t.tulisTugas, onKirim: mulai),
      if (periksa) ...[jarakDok, Tombol(t.periksaPerubahan, jenis: JenisTombol.utama, tinggi: 48, onTap: () => unawaited(mulai()))],
    ];
  });
}

/// Semua subagent bernama. Dengan [ruang], termasuk milik foldernya, dan masing-masing bisa diberi tugas.
class LayarAturSubagent extends StatelessWidget {
  const LayarAturSubagent({super.key, required this.server, this.ruang, this.aksi = const AksiChat()});
  final Server server;
  final RuangChat? ruang;
  final AksiChat aksi;

  Future<Object?> _ambil() => server.minta('agent.kinds', {'chat': ?ruang?.chat});

  @override
  Widget build(BuildContext context) => HalamanServer(
        server: server,
        judul: context.t.subagent,
        sub: server.kenal.nama,
        subIsi: (context, d) => switch (d['folder']) { final String f => namaTerakhir(f), _ => null },
        perlu: ('agent.kinds', context.t.subagent),
        ambil: _ambil,
        isi: _isi,
        dok: (context, d, lakukan) => IsiDok('subagent-baru', Tombol(context.t.subagentBaru, ikon: Ikon.tambah, jenis: JenisTombol.utama, tinggi: 48, onTap: () => unawaited(_buka(context, d, lakukan, null)))),
      );

  Future<void> _buka(BuildContext context, Isi d, Pengubah lakukan, JenisSubagent? k) async {
    await buka<void>(context, LayarIsiSubagent(server: server, awal: k, folder: d['folder'] as String?, ruang: ruang, aksi: aksi));
    if (context.mounted) await lakukan(_ambil);
  }

  List<Widget> _isi(BuildContext context, Isi d, Pengubah lakukan) {
    final t = context.t, w = context.w, folder = d['folder'] as String?, r = ruang;
    final semua = [for (final x in d['kinds']! as List) JenisSubagent((x as Map).cast())], rusak = [for (final x in d['bad']! as List) (x as Map).cast<String, Object?>()];
    final keadaan = d['state'];
    return [
      if (keadaan == 'ask' || keadaan == 'declined')
        BarisMenu(
          ikon: Ikon.info,
          warnaIkon: w.tanya,
          judul: keadaan == 'ask' ? t.subagentBelumDisetujui : t.subagentFolderDitolak,
          sub: keadaan == 'ask' ? t.subagentBelumDisetujuiKet : t.subagentFolderDitolakKet,
          onTap: null,
          kanan: const SizedBox.shrink(),
        ),
      for (final (i, dari) in const ['builtin', 'mine', 'folder'].indexed)
        if (semua.any((k) => k.dari == dari) || rusak.any((x) => x['from'] == dari)) ...[
          JudulBagian(t.asalSubagent(dari, folder == null ? '' : namaTerakhir(folder)), awal: i == 0),
          for (final k in semua)
            if (k.dari == dari)
              BarisMenu(
                ikon: switch (k.id) { 'reader' when k.bawaan => Ikon.cari, 'worker' when k.bawaan => Ikon.pensil, 'reviewer' when k.bawaan => Ikon.perisai, _ => k.ubah ? Ikon.pensil : Ikon.berkas },
                warnaIkon: k.kalah ? null : w.tautan,
                judul: k.nama,
                sub: k.kalah ? t.kalahNama : [k.guna, _batasnya(t, k)].join('\n'),
                onTap: k.bawaan ? (r == null ? null : () => unawaited(beriTugas(context, r, k, aksi))) : () => unawaited(_buka(context, d, lakukan, k)),
                kanan: k.bawaan && r == null ? const SizedBox.shrink() : _panah,
              ),
          for (final x in rusak)
            if (x['from'] == dari) BarisMenu(ikon: Ikon.info, warnaIkon: w.tanya, warnaSub: w.tanya, judul: t.berkasTidakDipakai(x['id']! as String), sub: x['why'] as String?, onTap: null, kanan: const SizedBox.shrink()),
        ],
      Padding(padding: const EdgeInsets.fromLTRB(3, 18, 3, 0), child: Text(t.mempersempit, style: Huruf.kecil.w(w.redup))),
    ];
  }
}

/// Membuat atau mengubah satu subagent.
class LayarIsiSubagent extends StatefulWidget {
  const LayarIsiSubagent({super.key, required this.server, this.awal, this.folder, this.ruang, this.aksi = const AksiChat()});
  final Server server;
  final JenisSubagent? awal;

  /// Folder chat asalnya, tempat lain untuk menyimpan.
  final String? folder;
  final RuangChat? ruang;
  final AksiChat aksi;
  @override
  State<LayarIsiSubagent> createState() => _LayarIsiSubagentState();
}

class _LayarIsiSubagentState extends State<LayarIsiSubagent> {
  late JenisSubagent? x = widget.awal;
  Server get s => widget.server;
  late final _nama = TextEditingController(text: x?.nama), _guna = TextEditingController(text: x?.guna), _arahan = TextEditingController(text: x?.arahan);
  late final _kredit = TextEditingController(text: _angka(x?.kredit)), _menit = TextEditingController(text: _angka(x?.menit));
  final _fokus = [for (var i = 0; i < 5; i++) FocusNode()];
  late bool _ubah = x?.ubah ?? false;
  late String _model = x?.model ?? 'hemat';
  late List<String> _perintah = x?.perintah ?? const [], _berkas = x?.berkas ?? const [];
  late bool _difolder = x?.dari == 'folder';
  bool _sibuk = false;

  String _angka(num? n) => n == null ? '' : (n == n.roundToDouble() ? '${n.round()}' : '$n').replaceAll('.', s.teks.id ? ',' : '.');

  @override
  void dispose() {
    for (final c in [_nama, _guna, _arahan, _kredit, _menit]) {
      c.dispose();
    }
    for (final f in _fokus) {
      f.dispose();
    }
    super.dispose();
  }

  /// Null: kosong, jadi ikut setelan. Nol ke bawah atau bukan angka: salah.
  (bool, num?) _baca(TextEditingController c, num paling, {bool utuh = false}) {
    final v = c.text.trim();
    if (v.isEmpty) return (true, null);
    final n = num.tryParse(v.replaceAll(',', '.'));
    return n == null || !n.isFinite || n <= 0 || n > paling || (utuh && n != n.roundToDouble()) ? (false, null) : (true, n);
  }

  (bool, num?) get _nKredit => _baca(_kredit, 1000000);
  (bool, num?) get _nMenit => _baca(_menit, 1440, utuh: true);
  bool get _siap => _nama.text.trim().isNotEmpty && _guna.text.trim().isNotEmpty && _nKredit.$1 && _nMenit.$1;

  Isi get _isi => {
        'name': _nama.text.trim(), 'about': _guna.text.trim(), 'profile': _ubah ? 'full' : 'read', 'model': _model, 'commands': _perintah, 'paths': _ubah ? _berkas : const <String>[], //
        'credits': ?_nKredit.$2, 'minutes': ?_nMenit.$2?.round(), 'text': _arahan.text.trim(),
      };

  Future<JenisSubagent?> _simpan() async {
    setState(() => _sibuk = true);
    final d = await s.coba('agent.save', {if (_difolder) 'folder': widget.folder, 'old': ?x?.id, ..._isi});
    if (!mounted) return null;
    setState(() => _sibuk = false);
    if (d is! Isi) return null;
    final dari = _difolder ? 'folder' : 'mine';
    final k = [for (final y in d['kinds']! as List) JenisSubagent((y as Map).cast())].where((k) => k.id == d['saved'] && k.dari == dari).firstOrNull;
    if (k != null) setState(() => x = k);
    s.saatKabar?.call(s.teks.subagentDisimpan(_nama.text.trim()));
    return k;
  }

  Future<void> _tekanSimpan() async {
    final nav = Navigator.of(context);
    if (await _simpan() != null && nav.mounted) nav.pop();
  }

  /// Disimpan dulu, supaya yang dicoba memang yang tertulis di layar.
  Future<void> _coba() async {
    final k = await _simpan();
    if (k != null && mounted) await beriTugas(context, widget.ruang!, k, widget.aksi);
  }

  void _hapus() => unawaited(bukaPilihan(context, judul: context.t.hapusSubagentTanya(x!.nama), isi: (tutup) => [
        Text(context.t.hapusSubagentIsi, style: Huruf.isi.w(context.w.redup)),
        jarakDok,
        TombolBerdua(Tombol(context.t.batal, onTap: tutup), Tombol(context.t.hapus, jenis: JenisTombol.bahaya, onTap: () {
          final nav = Navigator.of(context);
          tutup();
          unawaited(() async {
            if (await s.coba('agent.erase', {if (_difolder) 'folder': widget.folder, 'kind': x!.id}) == null || !mounted) return;
            s.saatKabar?.call(s.teks.subagentDihapus(x!.nama));
            nav.pop();
          }());
        })),
      ]));

  void _aturDaftar(String judul, String ket, String petunjuk, List<String> kini, ValueChanged<List<String>> jadi) => unawaited(bukaPilihan(context, judul: judul, isi: (tutup) => [
        Text(ket, style: Huruf.kecil.w(context.w.redup)),
        jarakDok,
        KolomTersimpan(awal: kini.join('\n'), petunjuk: petunjuk, bolehKosong: true, batal: tutup, simpan: (v) {
          tutup();
          setState(() => jadi({for (final b in v.split('\n')) if (b.trim().isNotEmpty) b.trim()}.toList()));
        }),
      ]));

  void _satuModel() => unawaited(buka<void>(context, LayarModel(server: s, untuk: context.t.subagent, saran: (kini: const {'chat', 'hemat', 'pintar'}.contains(_model) ? null : _model, onPilih: (m) => setState(() => _model = m)))));

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, folder = widget.folder, r = widget.ruang, satu = !const {'chat', 'hemat', 'pintar'}.contains(_model);
    Widget ket(String x, {bool salah = false}) => Padding(padding: const EdgeInsets.fromLTRB(3, 8, 3, 0), child: Text(x, style: Huruf.kecil.w(salah ? w.tanya : w.redup)));
    KolomSatu kolom(int i, TextEditingController c, String petunjuk, {bool angka = false}) => KolomSatu(isi: c, fokus: _fokus[i], petunjuk: petunjuk, angka: angka, onUbah: (_) => setState(() {}), onSelesai: (_) => _fokus[i].unfocus());
    final salah = !_nKredit.$1 || !_nMenit.$1;
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: x?.nama ?? t.subagentBaru, sub: x == null ? s.kenal.nama : t.asalSubagent(x!.dari, folder == null ? '' : namaTerakhir(folder))),
      isi: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, Kerangka.balik + 24),
        children: [
          JudulBagian(t.namaSubagent, awal: true),
          kolom(0, _nama, t.namaSubagentContoh),
          JudulBagian(t.kapanDipakai),
          KolomCatatan(isi: _guna, fokus: _fokus[1], petunjuk: t.kapanDipakaiContoh, biasa: true),
          JudulBagian(t.arahanSubagent),
          KolomCatatan(isi: _arahan, fokus: _fokus[2], petunjuk: t.arahanSubagentContoh, biasa: true),
          const JudulBagian('Model'),
          DeretCip([
            for (final m in const ['chat', 'hemat', 'pintar']) Cip(t.modelSubagent(m), aktif: _model == m, onTap: () => setState(() => _model = m)),
            Cip(satu ? _model : t.saranDari('other'), aktif: satu, onTap: _satuModel),
          ]),
          ket(t.modelSubagentKet(_model)),
          JudulBagian(t.bolehApa),
          DeretCip([for (final v in const [false, true]) Cip(t.bolehSubagent(v), aktif: _ubah == v, onTap: () => setState(() => _ubah = v))]),
          const SizedBox(height: 8),
          BarisMenu(ikon: Ikon.terminal, judul: t.perintahSubagent, sub: _perintah.isEmpty ? t.perintahKosong(_ubah) : _perintah.join('\n'), kanan: _panah, onTap: () => _aturDaftar(t.perintahSubagent, t.perintahSubagentKet, 'npm test', _perintah, (v) => _perintah = v)),
          if (_ubah) BarisMenu(ikon: Ikon.folder, judul: t.berkasSubagent, sub: _berkas.isEmpty ? t.berkasSubagentKosong : _berkas.join('\n'), kanan: _panah, onTap: () => _aturDaftar(t.berkasSubagent, t.berkasSubagentKet, 'docs', _berkas, (v) => _berkas = v)),
          ket(t.mempersempit),
          JudulBagian(t.batasSubagent),
          Row(children: [Expanded(child: kolom(3, _kredit, t.kreditSatuan, angka: true)), const SizedBox(width: 12), Expanded(child: kolom(4, _menit, t.menitSatuan, angka: true))]),
          ket(salah ? t.jadwalBatasSalah : t.batasSubagentKet, salah: salah),
          if (x == null && folder != null) ...[
            JudulBagian(t.dipakaiDi),
            DeretCip([Cip(t.semuaProyek, aktif: !_difolder, onTap: () => setState(() => _difolder = false)), Cip(t.folderIniSaja, aktif: _difolder, onTap: () => setState(() => _difolder = true))]),
            if (_difolder) ket(t.tersimpanDiRepo),
          ],
          if (x != null) ...[
            const GarisMenu(),
            BarisMenu(ikon: Ikon.hapus, warnaIkon: w.gagal, judul: t.hapusSubagent, onTap: _hapus),
          ],
        ],
      ),
      dok: IsiDok(
        'simpan-subagent',
        ListenableBuilder(
          listenable: Listenable.merge([_guna, _nama, s]),
          builder: (context, _) {
            final bisa = _siap && !_sibuk && s.tersambung, simpan = Tombol(t.simpan, jenis: JenisTombol.utama, tinggi: 48, onTap: bisa ? () => unawaited(_tekanSimpan()) : null);
            return r?.chat == null || (x?.kalah ?? false) ? simpan : TombolBerdua(Tombol(t.beriTugas, tinggi: 48, onTap: bisa ? () => unawaited(_coba()) : null), simpan);
          },
        ),
      ),
    );
  }
}
