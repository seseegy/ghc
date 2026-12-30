/// Otomasi: kirim nanti dari kolom tulis, daftar satu chat atau seluruh server, rincian dan riwayat satu otomasi, dan mengaturnya.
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
import '../bagian/waktu.dart';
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

  /// Server lama hanya mengenal daftar dan pengaturannya.
  bool get _baru => server.bisa.contains('automation');

  @override
  Widget build(BuildContext context) => HalamanServer(
        server: server,
        judul: context.t.jadwalNama,
        sub: chat == null ? server.kenal.nama : server.baris[chat]?.judul,
        perlu: ('schedule', context.t.jadwalNama),
        ambil: _ambil,
        isi: _isi,
        ulangi: _baru ? (d) => DaftarJadwal(d).isi.any((x) => x.terakhir?.hasil == 'running') : null,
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
    if (!_baru) return [const SizedBox(height: 4), for (final x in d.isi) _baris(context, d, x, lakukan, kini_)];
    final perlu = [for (final x in d.isi) if (x.perluKamu) x];
    final jalan = [for (final x in d.isi) if (!x.perluKamu && x.nyala) x], henti = [for (final x in d.isi) if (!x.perluKamu && !x.nyala) x];
    final kredit = d.isi.fold<num>(0, (n, x) => n + x.hariIni.kredit), kali = d.isi.fold(0, (n, x) => n + x.hariIni.kali);
    return [
      if (kali > 0)
        Container(
          margin: const EdgeInsets.only(top: 4),
          padding: const EdgeInsets.fromLTRB(18, 14, 18, 14),
          decoration: BoxDecoration(color: w.kartu, borderRadius: const BorderRadius.all(Sudut.kartu)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(d.khusus ? t.kaliHariIni(kali) : t.kreditHariIni(kredit), style: Huruf.subjudul.w(w.teks)),
            if (!d.khusus) Text(t.kaliBekerja(kali), style: Huruf.kecil.w(w.redup)),
          ]),
        ),
      for (final (judul, isi, warna) in [(t.perluKamu, perlu, w.tanya), (t.otomasiAktif, jalan, null), (t.otomasiHenti, henti, null)])
        if (isi.isNotEmpty) ...[
          JudulBagian(judul, awal: kali == 0 && isi.first == d.isi.first, warna: warna),
          for (final x in isi) _baris(context, d, x, lakukan, kini_),
        ],
    ];
  }

  Widget _baris(BuildContext context, DaftarJadwal d, PesanTerjadwal x, Pengubah lakukan, int kini) {
    final t = context.t, sekali = x.waktu.jenis == 'once', bisa = x.nyala || x.bisaDinyalakan(kini);
    final keadaan = x.tunggu != null ? t.jadwalTunggu(x.tunggu!) : (x.nyala ? (sekali || x.berikut == null ? null : t.jadwalBerikut(t.padaJadwal(x.berikut!, kini))) : t.jadwalDiam(x.sebab ?? (bisa ? 'jeda' : 'done')));
    final akhir = x.jalan, tanya = x.tanya;
    void ganti(bool ya) => unawaited(lakukan(() async {
          await server.minta('schedule.do', {'sched': x.id, 'do': ya ? 'resume' : 'pause'});
          unawaited(server.ambilJadwal());
          return _ambil();
        }));
    return BarisMenu(
      ikon: sekali ? Ikon.jam : Ikon.ulangi,
      warnaIkon: x.perluKamu ? context.w.tanya : (x.nyala ? context.w.tautan : null),
      judul: x.nama,
      sub: tanya != null ? [t.menungguSejak(t.padaJadwal(tanya.sejak, kini)), if (tanya.baris.isNotEmpty) tanya.baris].join('\n') : [
        if (_baru) ...[
          t.waktuJadwal(x.waktu, kini),
          ?keadaan,
          if (x.kreditSehari != null && !d.khusus) t.kreditDari(x.hariIni.kredit, x.kreditSehari!),
        ] else ...[
          [t.waktuJadwal(x.waktu, kini), ?keadaan].join(' · '),
          [if (chat == null) x.chat == null ? t.chatBaruDi(namaTerakhir(x.folder)) : t.keChat(x.judul ?? namaTerakhir(x.folder)), t.batasJadwal(d, x.kredit, x.menit), t.izinJadwal(x.izin)].join(' · '),
        ],
        if (akhir != null) [t.jadwalTerakhir(t.hasilJadwal(akhir.hasil), t.padaJadwal(akhir.waktu, kini)), if (akhir.ditolak.isNotEmpty) t.nDitolak(akhir.ditolak.length)].join(', '),
      ].join('\n'),
      warnaSub: x.sebab != null || x.perluKamu ? context.w.tanya : null,
      onTap: () => unawaited(!_baru
          ? _atur(context, d, lakukan, x)
          : () async {
              await buka<void>(context, LayarOtomasi(server: server, id: x.id, nama: x.nama, kini: this.kini));
              if (context.mounted) await lakukan(_ambil);
            }()),
      kanan: bisa && tanya == null ? Padding(padding: const EdgeInsets.only(left: 12), child: Saklar(nyala: x.nyala, label: t.jadwalSakelar(x.nama), onUbah: server.tersambung ? ganti : null)) : _panah,
    );
  }
}

/// Satu otomasi: syaratnya, dua puluh jalan terakhirnya, dan tombol untuk menjalankannya sekarang.
class LayarOtomasi extends StatelessWidget {
  const LayarOtomasi({super.key, required this.server, required this.id, required this.nama, this.kini});
  final Server server;
  final String id, nama;
  final int? kini;

  Future<Isi> _ambil() async {
    final d = await server.minta('schedules'), r = await server.minta('schedule.history', {'sched': id});
    return {'daftar': d, 'riwayat': (r! as Map)['items']};
  }

  static DaftarJadwal _daftar(Isi d) => DaftarJadwal((d['daftar']! as Map).cast());
  PesanTerjadwal? _satu(Isi d) => _daftar(d).isi.where((x) => x.id == id).firstOrNull;
  static List<Jalan> _riwayat(Isi d) => [for (final x in d['riwayat']! as List) Jalan((x as Map).cast())];

  Future<void> _suruh(Pengubah lakukan, String apa) async {
    final jadi = await lakukan(() async {
      await server.minta('schedule.do', {'sched': id, 'do': apa});
      unawaited(server.ambilJadwal());
      return _ambil();
    });
    if (jadi && apa == 'run') server.saatKabar?.call(server.teks.dijalankanSekarang);
  }

  void _chat(BuildContext context, String chat) => unawaited(buka<void>(context, LayarChat(ruang: server.buka(chat))));

  @override
  Widget build(BuildContext context) => HalamanServer(
        server: server,
        judul: nama,
        sub: server.kenal.nama,
        ambil: _ambil,
        subIsi: (context, d) => switch (_satu(d)) { final x? => _keadaan(context.t, x), _ => null },
        ulangi: (d) => _riwayat(d).any((r) => r.hasil == 'running'),
        kanan: (context, d, lakukan) {
          final x = _satu(d);
          if (x == null || !(x.nyala || x.bisaDinyalakan(kini ?? _kini()))) return null;
          return Padding(padding: const EdgeInsets.only(right: 10), child: Saklar(nyala: x.nyala, label: context.t.jadwalSakelar(x.nama), onUbah: server.tersambung ? (ya) => unawaited(_suruh(lakukan, ya ? 'resume' : 'pause')) : null));
        },
        isi: _isi,
        dok: (context, d, lakukan) {
          final x = _satu(d), t = context.t;
          if (x == null) return IsiDok('hilang', Tombol(t.kembali, onTap: () => Navigator.pop(context)));
          final jalan = _riwayat(d).any((r) => r.hasil == 'running');
          return IsiDok(
            'otomasi',
            TombolBerdua(
              Tombol(t.ubah, tinggi: 48, onTap: () => unawaited(() async {
                    final nav = Navigator.of(context);
                    if (await buka<bool>(context, LayarAturJadwal(server: server, daftar: _daftar(d), awal: x, chat: x.chat, folder: x.folder, kini: kini)) != true) return;
                    // Dihapus dari sana: tidak ada lagi yang bisa ditampilkan di sini.
                    await lakukan(_ambil);
                    if (!server.jadwal.any((y) => y.id == id) && nav.mounted && await _hilang()) nav.pop();
                  }())),
              Tombol(jalan ? t.sedangJalan : t.jalankanSekarang, jenis: JenisTombol.utama, tinggi: 48, onTap: jalan || !server.tersambung ? null : () => unawaited(_suruh(lakukan, 'run'))),
            ),
          );
        },
      );

  Future<bool> _hilang() async {
    final d = await server.coba('schedules', const {});
    return d is Isi && !DaftarJadwal(d).isi.any((x) => x.id == id);
  }

  String _keadaan(Teks t, PesanTerjadwal x) {
    final k = kini ?? _kini();
    if (x.tanya != null) return t.menungguSejak(t.padaJadwal(x.tanya!.sejak, k));
    if (x.tunggu != null) return t.jadwalTunggu(x.tunggu!);
    return x.nyala && x.berikut != null ? t.jadwalBerikut(t.padaJadwal(x.berikut!, k)) : t.jadwalDiam(x.sebab ?? (x.bisaDinyalakan(k) ? 'jeda' : 'done'));
  }

  List<Widget> _isi(BuildContext context, Isi d, Pengubah lakukan) {
    final t = context.t, w = context.w, x = _satu(d), k = kini ?? _kini(), semua = _daftar(d), riwayat = _riwayat(d);
    if (x == null) return [Padding(padding: const EdgeInsets.only(top: 12), child: Text(t.otomasiHilang, style: Huruf.isi.w(w.redup)))];
    final izin = {for (final r in riwayat) for (final y in r.ditolak) if (y.izin != null && !x.izinkan.contains(y.izin)) y.izin!};
    final sehari = x.kreditSehari, tulisan = x.teks.replaceAll(RegExp(r'\s+'), ' ').trim();
    return [
      const SizedBox(height: 4),
      if (x.tanya case final q?) BarisMenu(ikon: Ikon.jam, warnaIkon: w.tanya, warnaSub: w.tanya, judul: q.baris.isEmpty ? t.agentMenunggu : q.baris, sub: t.menungguSejak(t.padaJadwal(q.sejak, k)), kanan: _panah, onTap: () => _chat(context, q.chat)),
      BarisMenu(ikon: x.waktu.jenis == 'once' ? Ikon.jam : Ikon.ulangi, judul: t.waktuJadwal(x.waktu, k), sub: 'WIB', onTap: null, kanan: const SizedBox.shrink()),
      BarisMenu(ikon: Ikon.pensil, judul: tulisan.characters.length > 200 ? '${tulisan.characters.take(200)}...' : tulisan, sub: [x.chat == null ? t.chatBaruDi(namaTerakhir(x.folder)) : t.keChat(x.judul ?? namaTerakhir(x.folder)), if (x.cabang) t.jadwalCabang].join(', '), onTap: null, kanan: const SizedBox.shrink()),
      BarisMenu(
        ikon: Ikon.perisai,
        judul: semua.khusus ? t.menitSekali(x.menit) : (sehari == null ? t.kreditSekali(x.kredit) : t.kreditSekaliSehari(x.kredit, sehari)),
        sub: [
          if (sehari != null && !semua.khusus) t.kreditDari(x.hariIni.kredit, sehari),
          x.izin == 'bypass' ? t.izinJadwal('bypass') : '${t.izinJadwal(x.izin)}. ${t.bilaButuhIzin(x.menunggu)}',
        ].join('\n'),
        onTap: null,
        kanan: const SizedBox.shrink(),
      ),
      JudulBagian(t.riwayat),
      if (riwayat.isEmpty) Padding(padding: const EdgeInsets.only(left: 3, top: 4), child: Text(t.riwayatKosong, style: Huruf.isi.w(w.redup))),
      if (izin.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 6, bottom: 8),
          child: DeretCip([
            for (final y in izin)
              Cip(t.izinkanPerintah(y), ikon: Ikon.perisai, onTap: () => unawaited(() async {
                    if (await lakukan(() async {
                      await server.minta('schedule.allow', {'sched': id, 'rule': y});
                      unawaited(server.ambilJadwal());
                      return _ambil();
                    })) {
                      server.saatKabar?.call(server.teks.izinDitambah(y));
                    }
                  }())),
          ]),
        ),
      for (final r in riwayat) _jalan(context, r, k),
    ];
  }

  Widget _jalan(BuildContext context, Jalan r, int k) {
    final t = context.t, w = context.w, chat = r.chat;
    final (ikon, warna) = switch (r.hasil) {
      'ok' => r.ditolak.isEmpty ? (Ikon.centang, w.berhasil) : (Ikon.info, w.tanya),
      'running' => (Ikon.jam, w.tautan),
      'failed' || 'limit' || 'cut' => (Ikon.silang, w.gagal),
      _ => (Ikon.info, w.redup),
    };
    final hasil = t.hasilJadwal(r.hasil);
    return BarisMenu(
      ikon: ikon,
      warnaIkon: warna,
      judul: '${hasil[0].toUpperCase()}${hasil.substring(1)}',
      sub: [
        [if (r.kredit > 0) t.nKredit(r.kredit), if (r.ms > 0) t.lama(r.ms), if (r.ditolak.isNotEmpty) t.nDitolak(r.ditolak.length), if (r.sendiri) t.dijalankanSendiri].join(' · '),
        if (r.ditolak.isNotEmpty) r.ditolak.map((x) => x.apa).join(', '),
        ?r.teks ?? (r.hasil == 'skipped' ? t.dilewatiMati : null),
      ].where((x) => x.isNotEmpty).join('\n'),
      onTap: chat == null ? null : () => _chat(context, chat),
      kanan: Row(mainAxisSize: MainAxisSize.min, children: [
        const SizedBox(width: 12),
        Text(t.padaRiwayat(r.waktu, k), style: Huruf.monoKecil.w(w.redup)),
        if (chat != null) _panah,
      ]),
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
  late final _batas = TextEditingController(text: _angka(_khusus ? x?.menit ?? widget.daftar.menit : x?.kredit ?? widget.daftar.kredit));
  late final _sehari = TextEditingController(text: x?.kreditSehari == null ? '' : _angka(x!.kreditSehari!));
  final _fokus = [FocusNode(), FocusNode(), FocusNode()];
  late final _pilihWaktu = PilihanWaktu(() => _kini_, Lingkup.baca(context).teks, x?.waktu)..addListener(() => setState(() {}));
  late String _izin = x?.izin ?? 'ask';
  late List<String> _izinkan = x?.izinkan ?? const [];
  late bool _keChat = x == null ? widget.chat != null : x!.chat != null;
  late String? _folder = x?.folder ?? widget.folder;
  late bool _cabang = x?.cabang ?? false;
  late int? _jawab = x?.jawab;

  /// Null: mengikuti jenis waktunya, sekali disusulkan dan rutin dilewati.
  late bool? _susulkan = x?.susulkan;

  /// Null: mengikuti jenis waktunya, rutin dilewati dan sekali ditunggu.
  late bool? _menunggu = x?.menunggu;
  bool get _baru => s.bisa.contains('automation');
  bool get _rutin => _pilihWaktu.jenis != 'once';
  bool get _adaSehari => _baru && _rutin && !_khusus;
  late final _model = ValueNotifier<({String? model, String? berpikir})>(x == null ? _bawaan(Lingkup.baca(context)) : (model: x!.model, berpikir: x!.berpikir));
  bool _sibuk = false;

  int get _kini_ => widget.kini ?? _kini();
  String _angka(num n) => Lingkup.baca(context).teks.id ? '$n'.replaceAll('.', ',') : '$n';

  @override
  void dispose() {
    for (final c in [_teks, _batas, _sehari]) {
      c.dispose();
    }
    for (final f in _fokus) {
      f.dispose();
    }
    _model.dispose();
    _pilihWaktu.dispose();
    super.dispose();
  }

  WaktuJadwal? get _waktu => _pilihWaktu.waktu;

  num? get _nilai {
    final n = num.tryParse(_batas.text.trim().replaceAll(',', '.'));
    return n == null || n <= 0 || !n.isFinite || n > (_khusus ? 1440 : 1000000) || (_khusus && n < 1) ? null : n;
  }

  /// Nol: tanpa batas sehari. Null: tulisannya bukan angka yang masuk akal.
  num? get _nilaiSehari {
    final v = _sehari.text.trim();
    if (v.isEmpty) return 0;
    final n = num.tryParse(v.replaceAll(',', '.'));
    return n == null || n < 0 || !n.isFinite || n > 1000000 ? null : n;
  }

  bool get _baruChat => !_keChat;
  bool get _siap => _teks.text.trim().isNotEmpty && _waktu?.berikut(_kini_) != null && _nilai != null && (!_adaSehari || _nilaiSehari != null) && (_keChat || _folder != null);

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
      if (_adaSehari) 'perDay': _nilaiSehari,
      if (_baru) 'need': _menunggu ?? !_rutin ? 'wait' : 'deny',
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
    final t = context.t, w = context.w, kini = _kini_, akhir = x?.terakhir;
    final susul = _susulkan ?? !_rutin, menunggu = _menunggu ?? !_rutin;
    Widget ket(String x, {bool salah = false}) => Padding(padding: const EdgeInsets.fromLTRB(3, 8, 3, 0), child: Text(x, style: Huruf.kecil.w(salah ? w.tanya : w.redup)));
    return Kerangka(
      nempel: false,
      kepala: Kepala(judul: x == null ? t.jadwalBaru : t.jadwalUbah, sub: s.kenal.nama),
      isi: ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, Kerangka.balik + 24),
        children: [
          if (akhir != null && !_baru)
            BarisMenu(
              ikon: Ikon.ringkas,
              judul: t.bukaHasil,
              sub: [t.jadwalTerakhir(t.hasilJadwal(akhir.hasil), t.padaJadwal(akhir.waktu, kini)), ?akhir.teks].join('\n'),
              kanan: akhir.chat == null ? null : _panah,
              onTap: akhir.chat == null ? null : () => unawaited(buka<void>(context, LayarChat(ruang: s.buka(akhir.chat!)))),
            ),
          JudulBagian(t.jadwalPesan, awal: akhir == null || _baru),
          KolomCatatan(isi: _teks, fokus: _fokus[0], petunjuk: t.jadwalPesanPetunjuk, biasa: true),
          JudulBagian(t.jadwalWaktu),
          BagianWaktu(_pilihWaktu),
          JudulBagian(t.jadwalBatas(_khusus)),
          KolomSatu(isi: _batas, fokus: _fokus[1], petunjuk: _angka(_khusus ? widget.daftar.menit : widget.daftar.kredit), ikon: Ikon.perisai, angka: true, onUbah: (_) => setState(() {}), onSelesai: (_) => _fokus[1].unfocus()),
          ket(_nilai == null ? t.jadwalBatasSalah : t.jadwalBatasIsi, salah: _nilai == null),
          if (_adaSehari) ...[
            JudulBagian(t.batasSehari),
            KolomSatu(isi: _sehari, fokus: _fokus[2], petunjuk: t.tanpaBatasSehari, ikon: Ikon.perisai, angka: true, onUbah: (_) => setState(() {}), onSelesai: (_) => _fokus[2].unfocus()),
            ket(_nilaiSehari == null ? t.jadwalBatasSalah : t.batasSehariIsi, salah: _nilaiSehari == null),
          ],
          JudulBagian(t.jadwalIzin),
          for (final m in const ['ask', 'read', 'bypass'])
            BarisMenu(ikon: Ikon.perisai, warnaIkon: m == 'bypass' ? w.gagal : null, judul: t.izinJadwal(m), sub: m == 'bypass' && !widget.daftar.bypass ? t.bypassMati : t.izinJadwalIsi(m), terpilih: _izin == m, onTap: () => _pilihIzin(m)),
          if (_izin != 'bypass') BarisMenu(ikon: Ikon.terminal, judul: t.jadwalIzinkan, sub: _izinkan.isEmpty ? t.jadwalIzinkanKosong : _izinkan.join(', '), kanan: _panah, onTap: _aturIzinkan),
          if (_baru && _izin != 'bypass') ...[
            JudulBagian(t.bilaButuh),
            for (final m in const [false, true]) BarisMenu(judul: t.butuhIzin(m), sub: t.butuhIzinIsi(m), terpilih: menunggu == m, onTap: () => setState(() => _menunggu = m)),
          ],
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
}
