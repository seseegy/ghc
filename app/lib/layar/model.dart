library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/memuat.dart';
import '../bagian/salin.dart';
import '../bagian/tekan.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/bantuan.dart' show Topik;
import '../keadaan/chat.dart';
import '../keadaan/server.dart';
import '../protokol/kode.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'bantuan.dart';
import 'dok_sambungan.dart';
import 'kredit.dart';
import 'rute.dart';

const modelPintar = 'auto';

/// Nama yang ditampilkan. Model selain Pintar memakai id-nya sendiri, tanpa nama pembuatnya.
String namaModel(String? id, Teks t) => id == null || id == modelPintar ? t.pintar : namaTerakhir(id);

class CipModel extends StatelessWidget {
  const CipModel(this.model, {super.key, required this.onTap});
  final String? model;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => Cip(namaModel(model, context.t), ikon: Ikon.bintang, warnaIkon: context.w.kunci, onTap: onTap);
}

/// Panjang konteks dari tulisan server (`400k`, `1,05jt`), untuk mengurutkan. Yang tidak diketahui paling kecil.
double panjangKonteks(Isi m) {
  final x = RegExp(r'^([\d.,]+)(k|jt|M)?$').firstMatch('${(m['facts'] as Map?)?['context'] ?? ''}');
  if (x == null) return 0;
  final angka = x[2] == null ? x[1]!.replaceAll(RegExp('[.,]'), '') : x[1]!.replaceAll(',', '.');
  return (double.tryParse(angka) ?? 0) * switch (x[2]) { 'k' => 1e3, null => 1, _ => 1e6 };
}

/// Biaya paling sedikit per permintaan, dari kalimat tarif server (`0,03/1jt · min 0,01`).
String? biayaMinimum(Isi m) => RegExp(r'min ([\d.,]+)$').firstMatch(m['price'] as String? ?? '')?[1];

/// Pilihan model dan seberapa dalam berpikir. Untuk satu chat, atau untuk chat baru kalau [ruang] kosong.
class LayarModel extends StatefulWidget {
  const LayarModel({super.key, required this.server, this.ruang, this.awal, this.jadwal, this.saran, this.untuk});

  /// Untuk apa satu model dipilih; bawaannya saran lanjutan.
  final String? untuk;
  final Server server;
  final RuangChat? ruang;

  /// Untuk chat baru yang dibuat satu jadwal: pilihannya tidak mengubah bawaan chat baru.
  final ValueNotifier<({String? model, String? berpikir})>? jadwal;

  /// Memilih satu model untuk menulis saran: tanpa Router Pintar dan tanpa tingkat berpikir.
  final ({String? kini, ValueChanged<String> onPilih})? saran;

  /// Isi yang sudah ada, untuk gambar acuan.
  final Isi? awal;
  @override
  State<LayarModel> createState() => _LayarModelState();
}

class _LayarModelState extends State<LayarModel> {
  /// Daftar terakhir, supaya layar ini tidak kosong setiap kali dibuka.
  static Isi? _terakhir;
  late Isi? _isi = widget.awal ?? _terakhir;
  String? _galat;
  final _cari = TextEditingController();
  /// `murah`, `cepat`, `populer`, atau `konteks`.
  String _urut = 'murah';
  bool _gambar = false;

  @override
  void initState() {
    super.initState();
    if (widget.awal == null) unawaited(_ambil());
  }

  @override
  void dispose() {
    _cari.dispose();
    super.dispose();
  }

  Future<void> _ambil() async {
    try {
      final d = await widget.server.minta('models') as Isi;
      _terakhir = d;
      if (!mounted) return;
      setState(() {
          _isi = d;
          _galat = null;
        });
      widget.server.minta('account').ignore();
    } on GalatServer catch (e) {
      if (mounted) setState(() => _galat = e.teks);
    } on Terputus {
      if (mounted) setState(() => _galat = context.t.putusJudul);
    }
  }

  static List<String> _daftar(Aplikasi a, String k) => (a.baca(k) ?? '').split('\n').where((x) => x.isNotEmpty).toList();

  void _ganti(String id, {bool mati = false}) {
    final a = Lingkup.baca(context), r = widget.ruang, t = context.t;
    void jadi() {
      if (id != modelPintar) a.tulis('model:terakhir', {id, ..._daftar(a, 'model:terakhir')}.take(3).join('\n'));
      if (widget.saran case final x?) {
        x.onPilih(id);
        Navigator.of(context).pop();
      } else if (widget.jadwal case final j?) {
        j.value = (model: id, berpikir: j.value.berpikir);
      } else if (r == null) {
        a.tulis('baru:model', id);
      } else {
        unawaited(r.atur(model: id));
      }
    }

    if (!mati) return jadi();
    unawaited(bukaPilihan(context, judul: t.modelMatiTanya(namaTerakhir(id)), isi: (tutup) => [
          Text(t.modelMatiIsi, style: Huruf.isi.w(context.w.redup)),
          jarakDok,
          TombolBerdua(Tombol(t.batal, onTap: tutup), Tombol(t.tetapPakai, jenis: JenisTombol.tanya, onTap: () {
            tutup();
            jadi();
          })),
        ]));
  }

  void _suka(String id) {
    final a = Lingkup.baca(context), x = _daftar(a, 'model:favorit');
    x.remove(id) ? null : x.add(id);
    a.tulis('model:favorit', x.isEmpty ? null : x.join('\n'));
  }

  /// Semua yang diketahui server tentang satu model.
  void _rinci(Isi m) {
    final t = context.t, w = context.w, a = Lingkup.baca(context), id = m['id']! as String;
    final f = (m['facts'] as Map?)?.cast<String, Object?>() ?? const <String, Object?>{};
    final harga = m['credits'] as num?, paling = biayaMinimum(m), suka = _daftar(a, 'model:favorit').contains(id), mati = m['down'] == true;
    final sehat = m['health'] as String? ?? '';
    final ukur = (f['measured'] as List?)?.cast<String>() ?? const <String>[];
    unawaited(bukaPilihan(context, judul: namaTerakhir(id), isi: (tutup) => [
          if (namaTerakhir(id) != id) Text(id, style: Huruf.monoKecil.w(w.redup)),
          jarakDok,
          DaftarFakta(lebar: 104, [
            (t.tarif, harga == null ? t.belumTahu : t.tarifIsi(t.angka(harga)), null),
            if (paling != null) (t.palingSedikit, t.palingSedikitIsi(paling), null),
            for (final (k, nama) in [('context', t.konteksModel), ('output', t.jawabanModel), ('vision', t.bacaGambar), ('thinking', t.berpikir), ('tools', t.alatModel), ('pdf', 'PDF'), ('search', t.cariWeb)])
              if (f[k] case final String x) (nama, x, null),
            if (sehat.isNotEmpty) (t.keadaanModel, [sehat, ...ukur].join(' · '), mati ? w.tanya : null),
          ]),
          if (id.toLowerCase().contains('claude')) Padding(padding: const EdgeInsets.only(top: 12, left: 3), child: Text(t.claudeMahal, style: Huruf.kecil.w(w.tanya))),
          jarakDok,
          TombolBerdua(
            Tombol(suka ? t.lepasFavorit : t.jadikanFavorit, onTap: () {
              tutup();
              _suka(id);
            }),
            Tombol(t.pakaiModel, jenis: JenisTombol.utama, tinggi: 48, onTap: () {
              tutup();
              _ganti(id, mati: mati);
            }),
          ),
        ]));
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: Listenable.merge([widget.server, widget.ruang, widget.jadwal]), builder: (context, _) => _bangun(context));

  Widget _bangun(BuildContext context) {
    final t = context.t, w = context.w, d = _isi, a = Lingkup.of(context), r = widget.ruang;
    final set = r?.k.setelan, j = widget.jadwal?.value;
    final pilih = widget.saran != null ? widget.saran!.kini : r == null ? (j?.model ?? a.baca('baru:model') ?? d?['chosen'] as String? ?? modelPintar) : (set?.model ?? modelPintar);
    final dalam = r == null ? (j?.berpikir ?? a.baca('baru:berpikir') ?? d?['thinking'] as String? ?? 'medium') : (set?.berpikir ?? 'medium');
    final semua = (d?['models'] as List? ?? const []).cast<Isi>().toList();
    final kini = semua.where((m) => m['id'] == pilih).firstOrNull;
    final tingkat = (kini?['thinking'] as List?)?.cast<String>().toList() ?? tingkatBerpikir;
    final auto = widget.saran != null ? null : d?['auto'] as Isi?;

    final kata = _cari.text.trim().toLowerCase().split(RegExp(r'\s+')).where((x) => x.isNotEmpty).toList();
    final cocok = [
      for (final m in semua)
        if ((!_gambar || m['vision'] == true) && kata.every((k) => (m['id']! as String).toLowerCase().contains(k))) m,
    ];
    // Server mengirimnya dari yang termurah.
    if (_urut != 'murah') {
      final urut = {for (final (i, m) in cocok.indexed) m: i};
      num nilai(Isi m) => switch (_urut) { 'cepat' => m['wait'] as num? ?? double.infinity, 'populer' => -(m['used'] as num? ?? 0), _ => -panjangKonteks(m) };
      cocok.sort((x, y) {
        final b = nilai(x).compareTo(nilai(y));
        return b != 0 ? b : urut[x]! - urut[y]!;
      });
    }
    final suka = _daftar(a, 'model:favorit'), terakhir = {if (kini != null) pilih!, ..._daftar(a, 'model:terakhir')};
    // Setiap model muncul sekali. Yang mati selalu paling bawah, juga kalau favorit.
    final bagian = <(String, List<Isi>)>[('', []), (t.favorit, []), (t.modelTerakhir, []), (t.semuaModel, []), (t.sedangMati, [])];
    for (final m in cocok) {
      final id = m['id']! as String;
      bagian[m['down'] == true ? 4 : (kata.isNotEmpty ? 0 : (suka.contains(id) ? 1 : (terakhir.contains(id) ? 2 : 3)))].$2.add(m);
    }
    final isi = <Object>[
      for (final (judul, x) in bagian)
        if (x.isNotEmpty) ...[if (judul.isNotEmpty) judul, ...x],
    ];
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: widget.saran != null ? t.saranDari('other') : t.modelBerpikir, sub: widget.saran != null ? widget.untuk ?? t.saranNama : widget.jadwal != null ? t.jadwalNama : r == null ? t.untukBaru : t.untukChat, kanan: Row(mainAxisSize: MainAxisSize.min, children: [_Sisa(widget.server), const TombolBantuan(Topik.model)])),
      isi: ListView.builder(
        padding: const EdgeInsets.only(bottom: Kerangka.balik + 16),
        itemCount: isi.length + 1,
        itemBuilder: (context, i) {
          if (i > 0) {
            return switch (isi[i - 1]) {
              final String judul => Padding(padding: const EdgeInsets.fromLTRB(20, 16, 20, 2), child: Semantics(header: true, child: Text(judul, style: Huruf.kecil.w(w.redup)))),
              final m => _Model(m as Isi, dipilih: m['id'] == pilih, onTap: () => _ganti(m['id']! as String, mati: m['down'] == true && m['id'] != pilih), onRinci: () => _rinci(m)),
            };
          }
          return Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (auto != null)
                  Tekan(
                    onTap: () => _ganti(modelPintar),
                    terpilih: pilih == modelPintar,
                    skala: .985,
                    child: Container(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      decoration: BoxDecoration(color: w.kartu, borderRadius: BorderRadius.circular(20), border: Border.all(color: pilih == modelPintar ? w.aksi : w.kartu, width: 1.5)),
                      child: Row(
                        children: [
                          GambarIkon(Ikon.bintang, ukuran: 18, warna: w.kunci),
                          const SizedBox(width: 14),
                          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(auto['name']! as String, style: Huruf.subjudul.w(w.teks)), Text(auto['about']! as String, style: Huruf.kecil.w(w.redup))])),
                          if (pilih == modelPintar) GambarIkon(Ikon.centang, ukuran: 20, warna: w.tautan),
                        ],
                      ),
                    ),
                  ),
                if (d == null) Padding(padding: const EdgeInsets.symmetric(vertical: 24), child: _galat == null ? const Memuat() : Text(_galat!, textAlign: TextAlign.center, style: Huruf.isi.w(w.redup))),
                if (semua.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  KolomSatu(isi: _cari, petunjuk: t.cariModel, ikon: Ikon.cari, onUbah: (_) => setState(() {})),
                  const SizedBox(height: 6),
                  DeretCip([
                    Cip(t.termurah, aktif: _urut == 'murah', onTap: () => setState(() => _urut = 'murah')),
                    if (semua.any((m) => m['wait'] is num)) Cip(t.tercepat, aktif: _urut == 'cepat', onTap: () => setState(() => _urut = 'cepat')),
                    if (semua.any((m) => m['used'] is num)) Cip(t.terpopuler, aktif: _urut == 'populer', onTap: () => setState(() => _urut = 'populer')),
                    if (semua.any((m) => panjangKonteks(m) > 0)) Cip(t.konteksTerbesar, aktif: _urut == 'konteks', onTap: () => setState(() => _urut = 'konteks')),
                    Cip(t.bacaGambar, ikon: Ikon.gambar, aktif: _gambar, onTap: () => setState(() => _gambar = !_gambar)),
                  ]),
                  Padding(padding: const EdgeInsets.only(top: 6), child: Text(t.angkaTarif, style: Huruf.kecil.w(w.redup))),
                  if (cocok.isEmpty) Padding(padding: const EdgeInsets.only(top: 18), child: Text(t.modelTakKetemu, style: Huruf.isi.w(w.redup))),
                ],
              ],
            ),
          );
        },
      ),
      dok: widget.saran != null ? null : IsiDok(
        'berpikir',
        Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(padding: const EdgeInsets.symmetric(horizontal: 3), child: Row(children: [Expanded(child: Text(t.seberapaDalam, style: Huruf.kecil.w(w.redup))), if (r?.k.bekerja ?? false) Flexible(child: Text(t.modelBerlaku, textAlign: TextAlign.right, style: Huruf.kecil.w(w.redup)))])),
            const SizedBox(height: 10),
            Segmen(
              pilihan: [for (final x in tingkatBerpikir) (x, t.tingkat(x), tingkat.contains(x))],
              kini: dalam,
              onPilih: r != null && !widget.server.tersambung ? null : (x) {
                if (widget.jadwal case final j?) {
                  j.value = (model: j.value.model, berpikir: x);
                } else if (r == null) {
                  a.tulis('baru:berpikir', x);
                } else {
                  unawaited(r.atur(berpikir: x));
                }
              },
            ),
          ],
        ),
      ),
    );
  }
}

/// Saldo di pojok; ditekan untuk membuka rinciannya.
class _Sisa extends StatelessWidget {
  const _Sisa(this.server);
  final Server server;
  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, saldo = server.akun?.saldo;
    if (saldo == null) return const SizedBox();
    return Tekan(
      onTap: () => unawaited(buka(context, LayarKredit(server: server))),
      label: '${t.kreditJudul}. ${t.angka(saldo, 1)} ${t.kreditTersisa}',
      sentuh: const Size(44, 44),
      child: Padding(padding: const EdgeInsets.symmetric(horizontal: 8), child: Text('${t.angka(saldo, 1)} ${t.kredit}', style: Huruf.kecil.copyWith(color: w.tautan, fontWeight: FontWeight.w600))),
    );
  }
}

class Batang extends StatelessWidget {
  const Batang(this.isi, {super.key, this.tinggi = 5, required this.warna});
  final double isi, tinggi;
  final Color warna;
  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(tinggi / 2),
        child: SizedBox(
          height: tinggi,
          child: ColoredBox(color: context.w.tombol, child: FractionallySizedBox(alignment: Alignment.centerLeft, widthFactor: isi, child: DecoratedBox(decoration: BoxDecoration(color: warna, borderRadius: BorderRadius.circular(tinggi / 2))))),
        ),
      );
}

class _Model extends StatelessWidget {
  const _Model(this.m, {required this.dipilih, required this.onTap, required this.onRinci});
  final Isi m;
  final bool dipilih;
  final VoidCallback onTap, onRinci;
  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, id = m['id']! as String;
    final harga = m['credits'] as num?, sehat = m['health'] as String? ?? '', mati = m['down'] == true;
    final lambat = const {'lambat', 'slow'}.contains(sehat);
    final bisa = [
      if ((mati || lambat) && sehat.isNotEmpty) sehat,
      if (panjangKonteks(m) > 0) t.konteksSingkat((m['facts']! as Map)['context'] as String),
      if (m['vision'] == true) t.bisaGambar,
      if ((m['thinking'] as List?)?.any((x) => x != 'off') ?? false) t.bisaBerpikir,
    ].join(' · ');
    return Row(
      children: [
        Expanded(
          child: Tekan(
            onTap: onTap,
            onLongPress: onRinci,
            terpilih: dipilih,
            skala: .985,
            child: Padding(
              padding: const EdgeInsets.only(left: 20),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 60),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [Text(id, style: Huruf.mono.copyWith(color: mati ? w.redup : w.teks, fontSize: 13)), if (bisa.isNotEmpty) Text(bisa, style: Huruf.kecil.w(mati || lambat ? w.tanya : w.redup))],
                      ),
                    ),
                    if (dipilih) Padding(padding: const EdgeInsets.only(left: 8), child: GambarIkon(Ikon.centang, ukuran: 18, warna: w.tautan)),
                    ConstrainedBox(constraints: const BoxConstraints(minWidth: 48), child: Text(harga == null ? '–' : t.angka(harga), textAlign: TextAlign.right, style: Huruf.monoKecil.w(w.teks))),
                  ],
                ),
              ),
            ),
          ),
        ),
        TombolIkon(Ikon.titikTiga, label: t.rincian(id), onTap: onRinci),
        const SizedBox(width: 8),
      ],
    );
  }
}

/// Beberapa pilihan berjajar; satu yang aktif.
class Segmen extends StatelessWidget {
  const Segmen({super.key, required this.pilihan, required this.kini, required this.onPilih});

  /// Nilai, tulisan, dan apakah bisa dipilih.
  final List<(String, String, bool)> pilihan;
  final String kini;
  final ValueChanged<String>? onPilih;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: w.latar, borderRadius: BorderRadius.circular(18)),
      child: Row(
        children: [
          for (final (id, nama, bisa) in pilihan)
            Expanded(
              child: Tekan(
                onTap: onPilih == null || !bisa ? null : () => onPilih!(id),
                label: nama,
                terpilih: id == kini,
                child: AnimatedContainer(
                  duration: Gerak.cepat,
                  constraints: const BoxConstraints(minHeight: 44),
                  alignment: Alignment.center,
                  padding: const EdgeInsets.symmetric(horizontal: 2),
                  decoration: BoxDecoration(color: id == kini ? w.aksi : w.aksi.withValues(alpha: 0), borderRadius: BorderRadius.circular(14)),
                  child: FittedBox(fit: BoxFit.scaleDown, child: Text(nama, style: Huruf.kecil.copyWith(color: id == kini ? w.diAksi : w.redup.withValues(alpha: bisa ? 1 : .4), fontWeight: FontWeight.w600))),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
