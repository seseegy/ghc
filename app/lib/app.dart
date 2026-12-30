/// Akar app: tema, bahasa, dan layar pertama.
library;

import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'aplikasi.dart';
import 'bahasa/lokal.dart';
import 'bahasa/teks.dart';
import 'layar/aktivitas.dart';
import 'layar/beranda.dart';
import 'layar/cari.dart';
import 'layar/chat.dart';
import 'layar/ingat.dart';
import 'layar/kredit.dart';
import 'layar/kunci.dart';
import 'layar/mulai.dart';
import 'layar/rute.dart';
import 'layar/servers.dart';
import 'layar/widget.dart';
import 'protokol/tautan.dart';
import 'rupa/rupa.dart';

class AppGriphub extends StatefulWidget {
  const AppGriphub(this.app, {super.key});
  final Aplikasi app;
  @override
  State<AppGriphub> createState() => _AppGriphubState();
}

class _AppGriphubState extends State<AppGriphub> {
  final _nav = GlobalKey<NavigatorState>();
  final _isi = GlobalKey();
  StreamSubscription<String>? _tautan;
  StreamSubscription<void>? _bagikan;
  Object? _dulu;

  @override
  void initState() {
    super.initState();
    _bagikan = widget.app.hp.bagikan.listen((x) {
      if (widget.app.server != null) _nav.currentState?.popUntil((r) => r.isFirst);
      widget.app.terimaBagikan(x.teks, x.foto);
    });
    widget.app.bukaChat.addListener(_kabarDitekan);
    widget.app.pintasan.addListener(_pintasan);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _kabarDitekan();
      _pintasan();
    });
    _tautan = widget.app.hp.tautan.listen((s) {
      final t = Tautan.baca(s);
      final n = _nav.currentState;
      if (t == null || n == null) return t == null ? widget.app.beriTahu(widget.app.teks.pindaiBukan) : null;
      n.popUntil((r) => r.isFirst);
      // Tautannya bisa datang dari app lain, jadi server tambahan ditanyakan sebelum HP ini menghubunginya.
      if (widget.app.server != null) return unawaited(tanyaServerBaru(_isi.currentContext!, t));
      unawaited(n.push(ruteKe<void>(LayarPairing(t))));
    });
  }

  /// Layar chatnya dibuka di atas beranda, supaya tombol kembali tidak keluar dari app.
  void _kabarDitekan() {
    final a = widget.app, chat = a.bukaChat.value, s = chat == null ? null : a.serverUntuk(chat), terbuka = _nav.currentState;
    if (chat == null || s == null || !mounted || terbuka == null) return;
    a.bukaChat.value = null;
    if (a.dicabut?.nama != null) a.tutupDicabut();
    a.pindah(s);
    // Layar di atas beranda sudah dibereskan di sini, jadi yang dibuka di bawah tidak ikut ditutup saat servernya berganti.
    _dulu = s;
    terbuka
      ..popUntil((r) => r.isFirst)
      ..push(ruteKe<void>(LayarChat(ruang: s.buka(chat))));
  }

  /// `baru` diteruskan ke beranda, yang menaruh kursor di kolom tulisnya.
  void _pintasan() {
    final p = widget.app.pintasan.value, s = widget.app.server, terbuka = _nav.currentState;
    if (p == null || !mounted || terbuka == null) return;
    if (p == 'buka' || s == null) return widget.app.pintasan.value = null;
    if (p.startsWith('ingat:')) {
      widget.app.pintasan.value = null;
      final n = p.indexOf('|');
      if (n < 0 || !_ke(p.substring(6, n))) return;
      terbuka.popUntil((r) => r.isFirst);
      return unawaited(bukaIngat(terbuka, widget.app.server!, p.substring(n + 1)));
    }
    terbuka.popUntil((r) => r.isFirst);
    if (p == 'baru' || p == 'lampir') return;
    widget.app.pintasan.value = null;
    final a = widget.app;
    final [tujuan, ...sisa] = p.split(':');
    final isi = sisa.join(':');
    switch (tujuan) {
      case 'cari':
        terbuka.push(ruteKe<void>(LayarCari(server: s)));
      case 'aktivitas' when s.bisa.contains('activity') || s.aktivitas != null:
        terbuka.push(ruteKe<void>(LayarAktivitas(server: s)));
      case 'kredit':
        terbuka.push(ruteKe<void>(LayarKredit(server: s)));
      case 'atur':
        final [id, jenis] = isi.split(':');
        terbuka.push(ruteKe<void>(LayarAturWidget(jenis: jenis, id: int.parse(id))));
      case 'server':
        _ke(isi);
      // Kolom tulis beranda, di server dan folder yang dipilih di widgetnya.
      case 'folder' || 'lampir':
        final n = isi.indexOf('|');
        if (!_ke(isi.substring(0, n))) return;
        a.tulis('baru:folder', isi.substring(n + 1));
        a.pintasan.value = tujuan == 'folder' ? 'baru' : 'lampir';
    }
  }

  /// False kalau servernya sudah tidak dikenal HP ini.
  bool _ke(String id) {
    final a = widget.app, s = a.servers.where((s) => s.id == id).firstOrNull;
    if (s == null) return false;
    a.pindah(s);
    _dulu = s;
    return true;
  }

  @override
  void dispose() {
    widget.app.bukaChat.removeListener(_kabarDitekan);
    widget.app.pintasan.removeListener(_pintasan);
    unawaited(_tautan?.cancel());
    unawaited(_bagikan?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Lingkup(app: widget.app, child: Builder(builder: (context) => _bangun(context, Lingkup.of(context))));

  Widget _bangun(BuildContext context, Aplikasi app) {
    // Server berganti atau dicabut: semua layar di atas beranda sudah tidak berlaku.
    final kini = app.dicabut ?? app.server;
    if (!identical(kini, _dulu)) {
      final perlu = _dulu != null;
      _dulu = kini;
      if (perlu) WidgetsBinding.instance.addPostFrameCallback((_) => _nav.currentState?.popUntil((r) => r.isFirst));
    }
    return Pembungkus(
      app: app,
      child: (context) => WidgetsApp(
        title: 'GripHub Code',
        navigatorKey: _nav,
        color: context.w.aksi,
        debugShowCheckedModeBanner: false,
        localizationsDelegates: const [LokalMaterial(), LokalWidget()],
        supportedLocales: const [Locale('id'), Locale('en')],
        locale: Locale(app.teks.kode),
        pageRouteBuilder: <T>(s, b) => RuteLayar<T>(b, settings: s),
        builder: (context, anak) => Dasar(app: app, child: anak!),
        home: _Pertama(key: _isi),
      ),
    );
  }
}

class _Pertama extends StatelessWidget {
  const _Pertama({super.key});
  @override
  Widget build(BuildContext context) {
    final a = Lingkup.of(context);
    if (a.dicabut case final d?) return LayarDicabut(d);
    if (a.server case final s?) return LayarBeranda(key: ObjectKey(s), server: s);
    return const LayarHai();
  }
}

/// Tema, bahasa, dan kurangi gerak untuk semua di bawahnya.
class Pembungkus extends StatelessWidget {
  const Pembungkus({super.key, required this.app, required this.child, this.gelap});
  final Aplikasi app;
  final bool? gelap;
  final WidgetBuilder child;
  @override
  Widget build(BuildContext context) => Rupa(
        warna: gelap ?? app.gelap(MediaQuery.platformBrightnessOf(context)) ? Warna.malam : Warna.siang,
        diam: app.kurangiGerak || MediaQuery.disableAnimationsOf(context),
        child: Bahasa(teks: app.teks, child: Builder(builder: child)),
      );
}

/// Latar, tema untuk kolom tulis, dan kabar singkat.
class Dasar extends StatelessWidget {
  const Dasar({super.key, required this.app, required this.child});
  final Aplikasi app;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return Theme(
      data: ThemeData(
        brightness: w.gelap ? Brightness.dark : Brightness.light,
        colorScheme: ColorScheme.fromSeed(seedColor: w.aksi, brightness: w.gelap ? Brightness.dark : Brightness.light, primary: w.aksi, surface: w.tombol, onSurface: w.teks),
        fontFamily: 'Jakarta',
        splashFactory: NoSplash.splashFactory,
        textSelectionTheme: TextSelectionThemeData(cursorColor: w.tautan, selectionColor: w.aksi.withValues(alpha: .4), selectionHandleColor: w.aksi),
      ),
      child: AnnotatedRegion(
        value: SystemUiOverlayStyle(
          statusBarColor: const Color(0x00000000), systemNavigationBarColor: const Color(0x00000000), systemNavigationBarContrastEnforced: false, //
          statusBarIconBrightness: w.gelap ? Brightness.light : Brightness.dark, systemNavigationBarIconBrightness: w.gelap ? Brightness.light : Brightness.dark,
        ),
        child: Material(
        color: w.latar,
        child: DefaultTextStyle(
          style: Huruf.isi.w(w.teks),
          child: Stack(
            children: [
              Positioned.fill(
                child: Offstage(offstage: app.terkunci, child: TickerMode(enabled: !app.terkunci, child: ExcludeFocus(excluding: app.terkunci, child: child))),
              ),
              if (app.terkunci) Positioned.fill(child: LayarKunci(app: app)),
              if (!app.terkunci) Positioned(left: 12, right: 12, top: MediaQuery.viewPaddingOf(context).top + 8, child: KartuJeda(app: app)),
              Positioned(
                left: 24,
                right: 24,
                top: MediaQuery.viewPaddingOf(context).top + 8,
                child: IgnorePointer(
                  child: ValueListenableBuilder(
                    valueListenable: app.kabar,
                    builder: (context, s, _) => AnimatedSwitcher(
                      duration: Gerak.cepat,
                      child: s == null
                          ? const SizedBox()
                          : Center(
                              key: ValueKey(s),
                              child: Semantics(
                                liveRegion: true,
                                child: Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 11),
                                  decoration: BoxDecoration(color: w.tombol, borderRadius: BorderRadius.circular(18), border: Border.all(color: w.garis)),
                                  child: Text(s, textAlign: TextAlign.center, style: Huruf.kecil.copyWith(color: w.teks, fontWeight: FontWeight.w600)),
                                ),
                              ),
                            ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
      ),
    );
  }
}
