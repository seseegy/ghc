library;

import 'package:flutter/widgets.dart';

import '../rupa/rupa.dart';

/// Pindah layar 220 milidetik. Geser dan pudarnya dikerjakan [Kerangka], supaya dok tampak tetap di tempat.
Future<T?> buka<T>(BuildContext c, Widget layar) => Navigator.of(c).push<T>(ruteKe(layar));

PageRoute<T> ruteKe<T>(Widget layar) => RuteLayar<T>((_) => layar);

/// Bergeser hanya untuk layar lain. Lembar yang naik di atasnya membiarkan layar ini di tempatnya.
class RuteLayar<T> extends PageRouteBuilder<T> {
  RuteLayar(WidgetBuilder isi, {super.settings})
      : super(transitionDuration: Gerak.biasa, reverseTransitionDuration: Gerak.biasa, pageBuilder: (c, _, _) => isi(c), transitionsBuilder: (_, _, _, anak) => anak);

  @override
  bool canTransitionTo(TransitionRoute<dynamic> nextRoute) => nextRoute is RuteLayar;
}
