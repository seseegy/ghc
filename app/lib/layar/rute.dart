library;

import 'package:flutter/widgets.dart';

import '../rupa/rupa.dart';

/// Pindah layar 220 milidetik. Geser dan pudarnya dikerjakan [Kerangka], supaya dok tampak tetap di tempat.
Future<T?> buka<T>(BuildContext c, Widget layar) => Navigator.of(c).push<T>(ruteKe(layar));

PageRoute<T> ruteKe<T>(Widget layar) => PageRouteBuilder<T>(
      transitionDuration: Gerak.biasa,
      reverseTransitionDuration: Gerak.biasa,
      pageBuilder: (_, _, _) => layar,
      transitionsBuilder: (_, _, _, anak) => anak,
    );
