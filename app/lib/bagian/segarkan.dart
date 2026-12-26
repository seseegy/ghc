library;

import 'package:material_ui/material_ui.dart';

import '../rupa/rupa.dart';

/// Ditarik dari atas untuk mengambil isinya lagi.
class SegarkanTarik extends StatelessWidget {
  const SegarkanTarik({super.key, required this.onSegarkan, required this.child});
  final Future<void> Function() onSegarkan;
  final Widget child;
  @override
  Widget build(BuildContext context) => RefreshIndicator(onRefresh: onSegarkan, color: context.w.diAksi, backgroundColor: context.w.aksi, strokeWidth: 2.4, child: child);
}
