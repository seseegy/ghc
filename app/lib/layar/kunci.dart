/// Menutup seluruh app sampai kunci layar HP dibuka. Digambar di atas semua layar dan lembar.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../aplikasi.dart';
import '../bagian/tombol.dart';
import '../bahasa/teks.dart';
import '../rupa/ikon.dart';
import '../rupa/nempel.dart';
import '../rupa/rupa.dart';

class LayarKunci extends StatefulWidget {
  const LayarKunci({super.key, required this.app});
  final Aplikasi app;
  @override
  State<LayarKunci> createState() => _LayarKunciState();
}

class _LayarKunciState extends State<LayarKunci> with WidgetsBindingObserver {
  bool _ditawarkan = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _tawarkan(WidgetsBinding.instance.lifecycleState));
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) => _tawarkan(s);

  /// Sekali saja dengan sendirinya. Yang dibatalkan pengguna tidak langsung ditanyakan lagi.
  void _tawarkan(AppLifecycleState? s) {
    if (_ditawarkan || !mounted || s != AppLifecycleState.resumed) return;
    _ditawarkan = true;
    unawaited(widget.app.bukaKunci());
  }

  @override
  Widget build(BuildContext context) {
    final t = context.t, w = context.w;
    return ColoredBox(
      color: w.latar,
      child: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(28),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Nempel(sikap: SikapNempel.tenang, besar: true),
                const SizedBox(height: 20),
                Semantics(header: true, child: Text(t.appTerkunci, textAlign: TextAlign.center, style: Huruf.judul.w(w.teks))),
                const SizedBox(height: 24),
                ConstrainedBox(constraints: const BoxConstraints(maxWidth: 320), child: Tombol(t.bukaKunci, ikon: Ikon.sidikJari, jenis: JenisTombol.utama, onTap: () => unawaited(widget.app.bukaKunci()))),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
