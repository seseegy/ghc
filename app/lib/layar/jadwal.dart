/// Pesan terjadwal: kirim nanti dari kolom tulis, daftar jadwal satu chat atau seluruh server, dan mengaturnya.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/barang.dart' show Berjalan;
import '../bagian/halaman.dart';
import '../bagian/isi_dok.dart';
import '../bagian/kerangka.dart';
import '../bagian/kolom.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../keadaan/jadwal.dart';
import '../keadaan/server.dart';
import '../protokol/pesan.dart';
import '../rupa/ikon.dart';
import '../rupa/rupa.dart';
import 'chat.dart';
import 'dok_sambungan.dart';
import 'folder.dart';
import 'info_chat.dart' show KolomTersimpan;
import 'mode.dart';
import 'model.dart';
import 'rute.dart';

int _kini() => Berjalan.kiniServer.millisecondsSinceEpoch;
const _panah = Padding(padding: EdgeInsets.only(left: 10), child: GambarIkon(Ikon.kanan, ukuran: 18));

/// Bawaan chat baru di app ini, supaya chat yang dibuat jadwal sama dengan yang dibuat sendiri.
({String? model, String? berpikir}) _bawaan(Aplikasi a) => (model: a.baca('baru:model'), berpikir: a.baca('baru:berpikir'));

String _tersimpan(Teks t, PesanTerjadwal x, int kini) => x.waktu.jenis == 'once' ? t.jadwalTersimpan(t.padaJadwal(x.waktu.at!, kini)) : t.jadwalTersimpanRutin(t.waktuJadwal(x.waktu, kini));

/// Tombol kirim yang ditahan. Untuk satu [chat], atau chat baru di [folder]. [jadi] dipanggil setelah server menyimpannya.
Future<void> kirimNanti(BuildContext context, Server s, {String? chat, String? folder, required String teks, required bool lampiran, required VoidCallback jadi}) async {
  final t = context.t, a = Lingkup.baca(context);
  if (lampiran) return s.saatKabar?.call(t.jadwalTanpaGambar);
  final isi = await s.coba('schedules', {'chat': ?chat});
  if (isi is! Isi || !context.mounted) return;
  final d = DaftarJadwal(isi), kini = _kini(), punya = chat == null ? 0 : d.isi.where((x) => x.nyala).length;
  final Isi tujuan = chat != null ? {'chat': chat} : {'folder': folder, 'model': ?_bawaan(a).model, 'thinking': ?_bawaan(a).berpikir};
  await bukaPilihan(context, judul: t.kirimNanti, isi: (tutup) => [
        Text(t.kirimNantiIsi(t.batasJadwal(d, d.kredit, d.menit)), style: Huruf.kecil.w(context.w.redup)),
        const SizedBox(height: 6),
        for (final (apa, at) in waktuCepat(kini, batasHarian: !d.khusus && (s.akun?.batas ?? 0) > 0))
          BarisMenu(ikon: Ikon.jam, judul: t.cepatJadwal(apa), sub: t.padaJadwal(at, kini), onTap: () {
            tutup();
            unawaited(() async {
              final r = await s.coba('schedule.save', {'text': teks, ...tujuan, 'when': WaktuJadwal.sekali(at).isi, 'credits': d.kredit, 'minutes': d.menit, 'perm': 'ask'});
              if (r is! Isi) return;
              jadi();
              unawaited(s.ambilJadwal());
              s.saatKabar?.call(_tersimpan(t, PesanTerjadwal((r['item']! as Map).cast()), kini));
            }());
          }),
        const GarisMenu(),
        BarisMenu(ikon: Ikon.kotak, judul: t.waktuLain, sub: t.waktuLainSub, kanan: _panah, onTap: () {
          tutup();
          unawaited(() async {
            if (await buka<bool>(context, LayarAturJadwal(server: s, daftar: d, chat: chat, folder: folder, teks: teks)) == true) jadi();
          }());
        }),
        if (punya > 0)
          BarisMenu(ikon: Ikon.ringkas, judul: t.lihatJadwal(punya), kanan: _panah, onTap: () {
            tutup();
            unawaited(buka<void>(context, LayarJadwal(server: s, chat: chat)));
          }),
      ]);
}

/// Jadwal satu [chat], atau semua yang ada di server.
class LayarJadwal extends StatelessWidget {
  const LayarJadwal({super.key, required this.server, this.chat, this.folder, this.kini});
  final Server server;
  final String? chat;

  /// Untuk jadwal baru yang dibuat dari sini.
  final String? folder;
  final int? kini;

  Future<Object?> _ambil() => server.minta('schedules', {'chat': ?chat});

  @override
  Widget build(BuildContext context) => HalamanServer(
        server: server,
        judul: context.t.jadwalTerjadwal,
        sub: chat == null ? server.kenal.nama : server.baris[chat]?.judul,
        perlu: ('schedule', context.t.jadwalTerjadwal),
        ambil: _ambil,
        isi: _isi,
        dok: (context, d, lakukan) => IsiDok(
          'jadwal',
          Tombol(context.t.jadwalBaru, ikon: Ikon.tambah, jenis: JenisTombol.utama, tinggi: 48, onTap: () => unawaited(_atur(context, DaftarJadwal(d), lakukan))),
        ),
      );

  Future<void> _atur(BuildContext context, DaftarJadwal d, Pengubah lakukan, [PesanTerjadwal? x]) async {
    if (await buka<bool>(context, LayarAturJadwal(server: server, daftar: d, awal: x, chat: x == null ? chat : x.chat, folder: x == null ? folder ?? (chat == null ? null : server.baris[chat]?.folder) : x.folder)) == true) await lakukan(_ambil);
  }

  List<Widget> _isi(BuildContext context, Isi isi, Pengubah lakukan) {
    final t = context.t, w = context.w, d = DaftarJadwal(isi), kini_ = kini ?? _kini();
    if (d.isi.isEmpty) return [Padding(padding: const EdgeInsets.only(top: 12), child: Text(chat == null ? t.jadwalKosong : t.jadwalKosongChat, style: Huruf.isi.w(w.redup)))];
    return [
      const SizedBox(height: 4),
      for (final x in d.isi) _baris(context, d, x, lakukan, kini_),
    ];
  }

  Widget _baris(BuildContext context, DaftarJadwal d, PesanTerjadwal x, Pengubah lakukan, int kini) {
    final t = context.t, sekali = x.waktu.jenis == 'once', bisa = x.nyala || x.bisaDinyalakan(kini);
    final keadaan = x.tunggu != null ? t.jadwalTunggu(x.tunggu!) : (x.nyala ? (sekali || x.berikut == null ? null : t.jadwalBerikut(t.padaJadwal(x.berikut!, kini))) : t.jadwalDiam(x.sebab ?? (bisa ? 'jeda' : 'done')));
    final akhir = x.terakhir;
    void ganti(bool ya) => unawaited(lakukan(() async {
          await server.minta('schedule.do', {'sched': x.id, 'do': ya ? 'resume' : 'pause'});
          unawaited(server.ambilJadwal());
          return _ambil();
        }));
    return BarisMenu(
      ikon: Ikon.jam,
      warnaIkon: x.nyala ? context.w.tautan : null,
      judul: x.nama,
      sub: [
        [t.waktuJadwal(x.waktu, kini), ?keadaan].join(' · '),
        [if (chat == null) x.chat == null ? t.chatBaruDi(namaTerakhir(x.folder)) : t.keChat(x.judul ?? namaTerakhir(x.folder)), t.batasJadwal(d, x.kredit, x.menit), t.izinJadwal(x.izin)].join(' · '),
        if (akhir != null) t.jadwalTerakhir(t.hasilJadwal(akhir.hasil), t.padaJadwal(akhir.waktu, kini)),
      ].join('\n'),
      warnaSub: x.sebab != null ? context.w.tanya : null,
      onTap: () => unawaited(_atur(context, d, lakukan, x)),
      kanan: bisa ? Padding(padding: const EdgeInsets.only(left: 12), child: Saklar(nyala: x.nyala, label: t.jadwalSakelar(x.nama), onUbah: server.tersambung ? ganti : null)) : _panah,
    );
  }
}

/// Membuat atau mengubah satu jadwal. Menutup diri dengan `true` kalau ada yang berubah di server.
class LayarAturJadwal extends StatefulWidget {
  const LayarAturJadwal({super.key, required this.server, required this.daftar, this.awal, this.chat, this.folder, this.teks = '', this.kini});
  final Server server;
  final DaftarJadwal daftar;
  final PesanTerjadwal? awal;

  /// Chat yang bisa dituju, selain chat baru.
  final String? chat, folder;
  final String teks;
  final int? kini;
  @override
  State<LayarAturJadwal> createState() => _LayarAturJadwalState();
}

class _LayarAturJadwalState extends State<LayarAturJadwal> {
  PesanTerjadwal? get x => widget.awal;
  Server get s => widget.server;
  bool get _khusus => widget.daftar.khusus;

  late final _teks = TextEditingController(text: x?.teks ?? widget.teks);
  late final _jam = TextEditingController(text: _jamAwal());
  late final _batas = TextEditingController(text: _angka(_khusus ? x?.menit ?? widget.daftar.menit : x?.kredit ?? widget.daftar.kredit));
  final _fokus = [FocusNode(), FocusNode(), FocusNode()];
  late String _jenis = x?.waktu.jenis ?? 'once';

  /// Untuk yang sekali: harinya. Untuk yang mingguan: 0 = Minggu.
  late int _tanggal = _hariAwal();
  late int _hari = x?.waktu.hari ?? wib(_kini_).weekday % 7;
  late String _izin = x?.izin ?? 'ask';
  late List<String> _izinkan = x?.izinkan ?? const [];
  late bool _keChat = x == null ? widget.chat != null : x!.chat != null;
  late String? _folder = x?.folder ?? widget.folder;
  late bool _cabang = x?.cabang ?? false;
  late int? _jawab = x?.jawab;

  /// Null: mengikuti jenis waktunya, sekali disusulkan dan rutin dilewati.
  late bool? _susulkan = x?.susulkan;
  late final _model = ValueNotifier<({String? model, String? berpikir})>(x == null ? _bawaan(Lingkup.baca(context)) : (model: x!.model, berpikir: x!.berpikir));
  bool _sibuk = false;

  int get _kini_ => widget.kini ?? _kini();
  static const _sehari = 24 * 3600000;

  int _hariAwal() => switch (x?.waktu.at) { final at? when at > _kini_ => at, _ => _kini_ + _sehari };
  String _jamAwal() {
    final w = x?.waktu, t = Lingkup.baca(context).teks;
    if (w?.jam case final j?) return t.jamTulis(j);
    return w?.at == null ? t.jamTulis('07:00') : t.jamWib(w!.at!);
  }

  String _angka(num n) => Lingkup.baca(context).teks.id ? '$n'.replaceAll('.', ',') : '$n';

  @override
  void dispose() {
    for (final c in [_teks, _jam, _batas]) {
      c.dispose();
    }
    for (final f in _fokus) {
      f.dispose();
    }
    _model.dispose();
    super.dispose();
  }

  WaktuJadwal? get _waktu {
    final j = bacaJam(_jam.text);
    if (j == null) return null;
    return _jenis == 'once' ? WaktuJadwal.sekali(saatWib(wib(_tanggal), j)) : WaktuJadwal.rutin(_jenis, j, _jenis == 'weekly' ? _hari : null);
  }

  num? get _nilai {
    final n = num.tryParse(_batas.text.trim().replaceAll(',', '.'));
    return n == null || n <= 0 || !n.isFinite || n > (_khusus ? 1440 : 1000000) || (_khusus && n < 1) ? null : n;
  }

  bool get _baruChat => !_keChat;
  bool get _siap => _teks.text.trim().isNotEmpty && _waktu?.berikut(_kini_) != null && _nilai != null && (_keChat || _folder != null);

  Future<void> _simpan() async {
    final w = _waktu!, n = _nilai!, t = context.t, nav = Navigator.of(context);
    setState(() => _sibuk = true);
    final r = await s.coba('schedule.save', {
      'sched': ?x?.id,
      if (x?.namaSendiri ?? false) 'name': x!.nama,
      'text': _teks.text.trim(),
      if (_keChat) 'chat': x?.chat ?? widget.chat else 'folder': _folder,
      'when': w.isi,
      'credits': _khusus ? x?.kredit ?? widget.daftar.kredit : n,
      'minutes': _khusus ? n.round() : x?.menit ?? widget.daftar.menit,
      'perm': _izin,
      'allow': _izinkan,
      'answer': ?_jawab,
      if (_susulkan case final y?) 'late': y ? 'run' : 'skip',
      'branch': _cabang,
      if (_baruChat) ...{'model': ?_model.value.model, 'thinking': ?_model.value.berpikir},
    });
    if (!mounted) return;
    setState(() => _sibuk = false);
    if (r is! Isi) return;
    unawaited(s.ambilJadwal());
    s.saatKabar?.call(_tersimpan(t, PesanTerjadwal((r['item']! as Map).cast()), _kini_));
    nav.pop(true);
  }

  void _hapus() => unawaited(bukaPilihan(context, judul: context.t.jadwalHapusTanya, isi: (tutup) => [
        Text(context.t.jadwalHapusIsi, style: Huruf.isi.w(context.w.redup)),
        jarakDok,
        TombolBerdua(Tombol(context.t.batal, onTap: tutup), Tombol(context.t.hapus, jenis: JenisTombol.bahaya, onTap: () {
          final nav = Navigator.of(context);
          tutup();
          unawaited(() async {
            if (await s.coba('schedule.do', {'sched': x!.id, 'do': 'remove'}) == null || !mounted) return;
            unawaited(s.ambilJadwal());
            s.saatKabar?.call(s.teks.jadwalDihapus);
            nav.pop(true);
          }());
        })),
      ]));

  void _pilihIzin(String m) {
    if (m == _izin) return;
    if (m != 'bypass') return setState(() => _izin = m);
    unawaited(widget.daftar.bypass
        ? yakinBypass(context, context.t.bypassJadwal, () {
            if (mounted) setState(() => _izin = 'bypass');
          })
        : caraBypass(context));
  }

  void _aturIzinkan() => unawaited(bukaPilihan(context, judul: context.t.jadwalIzinkan, isi: (tutup) => [
        Text(context.t.jadwalIzinkanIsi, style: Huruf.kecil.w(context.w.redup)),
        jarakDok,
        KolomTersimpan(awal: _izinkan.join('\n'), petunjuk: 'npm test', bolehKosong: true, batal: tutup, simpan: (v) {
          tutup();
          setState(() => _izinkan = {for (final b in v.split('\n')) if (b.trim().isNotEmpty) b.trim()}.toList());
        }),
      ]));

  void _pilihSatu<T>(String judul, List<(T, String)> isi, T kini, ValueChanged<T> pilih) => unawaited(bukaPilihan(context, judul: judul, isi: (tutup) => [
        for (final (v, nama) in isi)
          BarisMenu(judul: nama, terpilih: v == kini, onTap: () {
            tutup();
            setState(() => pilih(v));
          }),
      ]));

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w, kini = _kini_, waktu = _waktu, akhir = x?.terakhir;
    final susul = _susulkan ?? _jenis == 'once', berikut = waktu?.berikut(kini);
    final ketWaktu = waktu == null ? t.jadwalJamSalah : (berikut == null ? t.jadwalLewat : t.jadwalBerikut(t.padaJadwal(berikut, kini)));
    Widget ket(String x, {bool salah = false}) => Padding(padding: const EdgeInsets.fromLTRB(3, 8, 3, 0), child: Text(x, style: Huruf.kecil.w(salah ? w.tanya : w.redup)));
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: x == null ? t.jadwalBaru : t.jadwalUbah, sub: s.kenal.nama),
      isi: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, Kerangka.balik + 24),
        children: [
          if (akhir != null)
            BarisMenu(
              ikon: Ikon.ringkas,
              judul: t.bukaHasil,
              sub: [t.jadwalTerakhir(t.hasilJadwal(akhir.hasil), t.padaJadwal(akhir.waktu, kini)), ?akhir.teks].join('\n'),
              kanan: akhir.chat == null ? null : _panah,
              onTap: akhir.chat == null ? null : () => unawaited(buka<void>(context, LayarChat(ruang: s.buka(akhir.chat!)))),
            ),
          JudulBagian(t.jadwalPesan, awal: akhir == null),
          KolomCatatan(isi: _teks, fokus: _fokus[0], petunjuk: t.jadwalPesanPetunjuk, biasa: true),
          JudulBagian(t.jadwalWaktu),
          DeretCip([for (final j in const ['once', 'daily', 'workdays', 'weekly']) Cip(t.ulangJadwal(j), aktif: _jenis == j, onTap: () => setState(() => _jenis = j))]),
          if (_jenis == 'once') ...[
            const SizedBox(height: 8),
            DeretCip([
              // Yang lebih jauh dari dua bulan hanya bisa dibuat dari terminal.
              for (var i = 0; i < 60; i++)
                if (kini + i * _sehari case final h) Cip(t.hariJadwal(h, kini), aktif: _samaHari(h, _tanggal), onTap: () => setState(() => _tanggal = h)),
            ]),
          ],
          if (_jenis == 'weekly') ...[
            const SizedBox(height: 8),
            DeretCip([for (final h in const [1, 2, 3, 4, 5, 6, 0]) Cip(t.namaHari(h), aktif: _hari == h, onTap: () => setState(() => _hari = h))]),
          ],
          const SizedBox(height: 10),
          KolomSatu(isi: _jam, fokus: _fokus[1], petunjuk: t.jadwalJam, ikon: Ikon.jam, angka: true, onUbah: (_) => setState(() {}), onSelesai: (_) => _fokus[1].unfocus()),
          ket(ketWaktu, salah: berikut == null),
          JudulBagian(t.jadwalBatas(_khusus)),
          KolomSatu(isi: _batas, fokus: _fokus[2], petunjuk: _angka(_khusus ? widget.daftar.menit : widget.daftar.kredit), ikon: Ikon.perisai, angka: true, onUbah: (_) => setState(() {}), onSelesai: (_) => _fokus[2].unfocus()),
          ket(_nilai == null ? t.jadwalBatasSalah : t.jadwalBatasIsi, salah: _nilai == null),
          JudulBagian(t.jadwalIzin),
          for (final m in const ['ask', 'read', 'bypass'])
            BarisMenu(ikon: Ikon.perisai, warnaIkon: m == 'bypass' ? w.gagal : null, judul: t.izinJadwal(m), sub: m == 'bypass' && !widget.daftar.bypass ? t.bypassMati : t.izinJadwalIsi(m), terpilih: _izin == m, onTap: () => _pilihIzin(m)),
          if (_izin != 'bypass') BarisMenu(ikon: Ikon.terminal, judul: t.jadwalIzinkan, sub: _izinkan.isEmpty ? t.jadwalIzinkanKosong : _izinkan.join(', '), kanan: _panah, onTap: _aturIzinkan),
          JudulBagian(t.jadwalTujuan),
          if ((x?.chat ?? widget.chat) case final c?) ...[
            DeretCip([Cip(t.chatIni, aktif: _keChat, onTap: () => setState(() => _keChat = true)), Cip(t.chatBaruSetiap, aktif: !_keChat, onTap: () => setState(() => _keChat = false))]),
            if (_keChat) ket(s.baris[c]?.judul ?? x?.judul ?? c),
          ],
          if (_baruChat) ...[
            BarisMenu(ikon: Ikon.folder, judul: _folder == null ? t.pilihFolder : t.chatBaruDi(namaTerakhir(_folder!)), sub: _folder, kanan: _panah, onTap: () async {
              final f = await buka<String>(context, LayarFolder(server: s, awal: _folder));
              if (f != null && mounted) setState(() => _folder = f);
            }),
            ValueListenableBuilder(
              valueListenable: _model,
              builder: (context, m, _) => BarisMenu(ikon: Ikon.bintang, warnaIkon: w.kunci, judul: namaModel(m.model, t), sub: m.berpikir == null ? null : '${t.seberapaDalam}: ${t.tingkat(m.berpikir!)}', kanan: _panah, onTap: () => unawaited(buka<void>(context, LayarModel(server: s, jadwal: _model)))),
            ),
          ],
          JudulBagian(t.jadwalLain),
          BarisMenu(ikon: Ikon.cabang, judul: t.jadwalCabang, sub: t.jadwalCabangIsi, onTap: () => setState(() => _cabang = !_cabang), kanan: Padding(padding: const EdgeInsets.only(left: 12), child: ExcludeSemantics(child: Saklar(nyala: _cabang, onUbah: (v) => setState(() => _cabang = v))))),
          BarisMenu(ikon: Ikon.bantuan, judul: t.jadwalJawab, sub: t.jadwalJawabIsi(_jawab), kanan: _panah, onTap: () => _pilihSatu<int?>(t.jadwalJawab, [for (final m in {null, 5, 15, 30, 60, _jawab}) (m, t.jadwalJawabIsi(m))], _jawab, (v) => _jawab = v)),
          BarisMenu(ikon: Ikon.server, judul: t.jadwalTelat, sub: t.jadwalTelatIsi(susul), kanan: _panah, onTap: () => _pilihSatu<bool>(t.jadwalTelat, [for (final v in const [true, false]) (v, t.jadwalTelatIsi(v))], susul, (v) => _susulkan = v)),
          if (x != null) ...[
            const GarisMenu(),
            BarisMenu(ikon: Ikon.hapus, warnaIkon: w.gagal, judul: t.jadwalHapus, onTap: _hapus),
          ],
        ],
      ),
      dok: IsiDok(
        'simpan-jadwal',
        ListenableBuilder(
          listenable: Listenable.merge([_teks, s]),
          builder: (context, _) => Tombol(x == null ? t.jadwalkan : t.simpan, jenis: JenisTombol.utama, tinggi: 48, onTap: !_siap || _sibuk || !s.tersambung ? null : () => unawaited(_simpan())),
        ),
      ),
    );
  }

  static bool _samaHari(int a, int b) {
    final x = wib(a), y = wib(b);
    return x.year == y.year && x.month == y.month && x.day == y.day;
  }
}
