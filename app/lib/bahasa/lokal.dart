/// Kata pada menu Salin dan Tempel milik kolom tulis. Pustaka lengkapnya membawa puluhan bahasa, jadi hanya ini yang diisi.
library;

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

class _Indonesia extends DefaultMaterialLocalizations {
  const _Indonesia();
  @override
  String get copyButtonLabel => 'Salin';
  @override
  String get cutButtonLabel => 'Potong';
  @override
  String get pasteButtonLabel => 'Tempel';
  @override
  String get selectAllButtonLabel => 'Pilih semua';
  @override
  String get lookUpButtonLabel => 'Cari arti';
  @override
  String get searchWebButtonLabel => 'Cari di web';
  @override
  String get shareButtonLabel => 'Bagikan';
}

class LokalMaterial extends LocalizationsDelegate<MaterialLocalizations> {
  const LokalMaterial();
  @override
  bool isSupported(Locale l) => true;
  @override
  Future<MaterialLocalizations> load(Locale l) => SynchronousFuture(l.languageCode == 'id' ? const _Indonesia() : const DefaultMaterialLocalizations());
  @override
  bool shouldReload(LokalMaterial old) => false;
}

class LokalWidget extends LocalizationsDelegate<WidgetsLocalizations> {
  const LokalWidget();
  @override
  bool isSupported(Locale l) => true;
  @override
  Future<WidgetsLocalizations> load(Locale l) => SynchronousFuture(const DefaultWidgetsLocalizations());
  @override
  bool shouldReload(LokalWidget old) => false;
}
