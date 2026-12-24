/// Satu sambungan ke layanan: baris masuk, baris keluar. Tidak tahu apa pun tentang SSH, jadi pustakanya bisa diganti.
library;

import 'dart:async';
import 'dart:typed_data';

abstract class Jalur {
  /// Byte dari layanan. Selesai saat sambungannya berakhir.
  Stream<Uint8List> get masuk;
  void kirim(List<int> data);

  /// Memastikan sisi sana masih ada tanpa lewat layanan. Selesai begitu dijawab.
  Future<void> ketuk();
  void tutup();

  /// Lama bolak-balik yang wajar di jaringan ini, dalam milidetik.
  int get lamaBolakBalik;
}

/// Alamat tidak menjawab atau jaringannya tidak ada; boleh dicoba lagi.
class TidakSampai implements Exception {
  const TidakSampai([this.ditolak = false]);

  /// Alamatnya menjawab, tetapi tidak ada yang menerima di port itu.
  final bool ditolak;
}

/// Kunci server bukan yang dikenal. Tidak pernah dicoba lagi sendiri.
class IdentitasBeda implements Exception {
  const IdentitasBeda();
}

/// Server dikenal, tetapi kunci HP ini tidak diterima.
class KunciDitolak implements Exception {
  const KunciDitolak();
}

/// Membuka jalur baru. [batal] menghentikannya; hasilnya lalu [TidakSampai].
abstract class Pembuka {
  Future<Jalur> buka();

  /// Android baru menyatakan internetnya bisa dipakai: coba lagi sekarang, jangan menunggu giliran.
  void siap();
  void batal();
}
