/// Isi layar yang sedang diambil dari server: cincin Nempel dan tulisannya.
library;

import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bahasa/teks.dart';
import '../rupa/nempel.dart';
import '../rupa/rupa.dart';

class Memuat extends StatefulWidget {
  const Memuat({super.key});

  /// Yang selesai lebih cepat dari ini tidak menampilkan apa pun, supaya layarnya tidak berkedip.
  static const jeda = Duration(milliseconds: 200);

  @override
  State<Memuat> createState() => _MemuatState();
}

class _MemuatState extends State<Memuat> {
  bool _tampil = false;
  late final Timer _jam = Timer(Memuat.jeda, () => setState(() => _tampil = true));

  @override
  void initState() {
    super.initState();
    _jam.isActive;
  }

  @override
  void dispose() {
    _jam.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Visibility.maintain(
        visible: _tampil,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Baru dibuat saat tampil, jadi yang cepat selesai tidak menjalankan gerak apa pun.
            if (_tampil) const Nempel(sikap: SikapNempel.berputar, ketuk: false) else const SizedBox(width: 56, height: 48),
            const SizedBox(height: 12),
            Text(context.t.memuat, textAlign: TextAlign.center, style: Huruf.isi.w(context.w.redup)),
          ],
        ),
      );
}
