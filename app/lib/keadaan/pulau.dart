/// Isi Hyper Island: apa yang tampil di pil dan kartunya untuk setiap keadaan. Di Android hanya digambar (`Pulau.kt`).
///
/// Bentuk Nempel dan warnanya sama dengan di dalam app, jadi sekilas pandang sudah cukup untuk tahu yang terjadi.
library;

import '../bahasa/teks.dart';
import '../protokol/pesan.dart';

/// Huruf per baris kotak perintah, dan jumlah baris paling banyak. Lihat `layout/pulau_kartu.xml`.
const _lebar = 36, _baris = 3, _judul = 40;

/// Baris kegiatan datang dari server sebagai kalimat (`Membaca x`, `Run y`), dalam bahasa app. Awalannya sama dengan
/// `tool` di `packages/cli/src/text.ts`; yang tidak dikenali digambar sebagai data yang masuk.
String bentukBaris(String baris) {
  bool awal(List<String> x) => x.any(baris.startsWith);
  if (awal(const ['Membaca ', 'Read ', 'Membuka ', 'Open '])) return 'kertas';
  if (awal(const ['Mengubah ', 'Menulis ', 'Edit ', 'Write '])) return 'pensil';
  if (awal(const ['Mencari', 'Search', 'Find files ', 'Melihat isi ', 'List '])) return 'pembesar';
  if (awal(const ['Menjalankan ', 'Run ', 'Memulai ', 'Start '])) return 'gir';
  return 'kerja';
}

/// Selama agent bekerja. Satu chat: nama, langkahnya, dan lamanya. Lebih: jumlahnya.
Map<String, Object?> pulauKerja(Teks t, List<BarisChat> kerja, {required bool tutupi, required int kini}) {
  final satu = kerja.length == 1 ? kerja.single : null;
  final antre = kerja.every((b) => b.keadaan == 'queued');
  final publik = antre ? t.chatAntre(kerja.length) : t.chatBekerja(kerja.length);
  final sejak = [for (final b in kerja) ?b.sejak];
  // Jam server bisa sedikit berbeda dari jam HP; yang di depan dianggap baru mulai.
  final mulai = sejak.isEmpty ? null : sejak.reduce((a, b) => a < b ? a : b).clamp(0, kini);
  final terang = !tutupi && satu != null;
  return {
    if (terang) 'chat': satu.chat,
    'bentuk': antre ? 'jam' : (satu == null ? 'kerja' : bentukBaris(satu.baris)),
    'judul': tutupi ? 'GripHub Code' : (satu?.judul ?? publik),
    'langkah': tutupi ? publik : (satu == null ? kerja.map((b) => b.judul).join(', ') : (satu.baris.isNotEmpty ? satu.baris : (antre ? t.pulauAntre : t.pulauBerpikir))),
    'publik': publik,
    'pil': satu == null ? t.pulauChat(kerja.length) : (antre ? t.antre : null),
    'mulai': mulai,
    'rel': true,
    'tetap': true,
  };
}

/// Perintah yang akan disetujui harus terlihat utuh di kartu. Null berarti tidak bisa, jadi menyetujuinya hanya di app.
String? perintahUtuh(Kartu k) {
  const dikenal = {'code', 'path', 'text', 'md', 'dim'};
  final bagian = <String>[];
  for (final x in k.isi) {
    // Isi jenis lain, misalnya perbedaan berkas, tidak bisa digambar di sini.
    if (x.keys.any((n) => !dikenal.contains(n) && n != 'tone')) return null;
    for (final n in dikenal) {
      if (x[n] case final String s when s.isNotEmpty) bagian.add(s);
    }
  }
  if (bagian.isEmpty || k.judul.length > _judul) return null;
  final teks = bagian.join('\n');
  // Huruf pengendali dan pembalik arah bisa membuat yang tampil berbeda dari yang dijalankan.
  if (RegExp('[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]').hasMatch(teks)) return null;
  final baris = teks.split('\n').fold(0, (n, x) => n + (x.isEmpty ? 1 : (x.length / _lebar).ceil()));
  return baris <= _baris ? teks : null;
}

/// Menunggu jawaban. [aksi] sama dengan tombol notifikasinya, jadi aturan apa yang boleh dijawab tanpa membuka app satu.
Map<String, Object?> pulauTanya(Teks t, BarisChat b, {Tanya? q, List<Map<String, Object?>> aksi = const [], required bool tutupi}) {
  final izin = q != null && q.kartu.pilihan.any((p) => p.id == 'deny');
  final soal = q?.kartu.soal.firstOrNull;
  final perintah = q == null || tutupi || soal != null ? null : perintahUtuh(q.kartu);
  // Tanpa tombol berisi tulisan; "arahkan" hanya ada di notifikasi biasa. Dengan kunci app, tidak ada yang dijawab di sini.
  final boleh = [for (final a in aksi) if (!tutupi && a['petunjuk'] == null) a];
  final tolak = boleh.where((a) => a['aman'] == true).firstOrNull, ya = perintah == null || !izin ? null : boleh.where((a) => a['aman'] != true).firstOrNull;
  return {
    if (!tutupi) 'chat': b.chat,
    'bentuk': 'tanya',
    'warna': 'tanya',
    'judul': tutupi ? 'GripHub Code' : b.judul,
    'langkah': tutupi ? (soal == null ? t.agentMenunggu : t.agentBertanya) : soal != null ? '${t.agentBertanya}: ${soal.tanya}' : (q?.kartu.judul ?? (b.baris.isEmpty ? t.agentMenunggu : b.baris)),
    'publik': soal == null ? t.agentMenunggu : t.agentBertanya,
    'pil': izin ? t.pulauIzin : t.pulauJawab,
    'perintah': perintah,
    'tombol': [
      if (tolak != null) {...tolak},
      if (ya != null) {...ya, 'gaya': 'tanya'} else {'label': t.pulauBuka, 'gaya': 'tanya'},
    ],
  };
}

Map<String, Object?> pulauSelesai(Teks t, BarisChat b, {required bool gagal, required bool tutupi}) {
  final hasil = b.baris.trim(), umum = gagal ? t.kerjaanGagal : t.kerjaanSelesai;
  return {
    if (!tutupi) 'chat': b.chat,
    'bentuk': gagal ? 'colokan' : 'centang',
    'warna': gagal ? 'gagal' : 'berhasil',
    'judul': tutupi ? 'GripHub Code' : b.judul,
    'langkah': tutupi || hasil.isEmpty ? umum : (gagal ? '$umum: $hasil' : hasil),
    // Tampil di layar kunci dan layar yang selalu menyala, jadi harus menyebut hal yang sama dengan gambarnya.
    'publik': umum,
    'pil': gagal ? t.pulauGagal : t.kerjaanSelesai,
    'tombol': [
      {'label': gagal ? t.pulauBuka : t.pulauLihat, 'gaya': gagal ? null : 'aksi'},
    ],
  };
}

/// Contoh setiap keadaan untuk tombol "Coba" di pengaturan. Tombolnya hanya membuka app.
List<Map<String, Object?>> pulauContoh(Teks t, int kini) {
  Map<String, Object?> satu(String bentuk, String langkah, {String? publik, String? pil, String? warna, String? perintah, List<Map<String, Object?>> tombol = const []}) => {
        'bentuk': bentuk,
        'judul': t.pulauContohJudul,
        'langkah': langkah,
        'publik': publik ?? t.chatBekerja(1),
        'pil': pil,
        'warna': warna,
        'perintah': perintah,
        'tombol': tombol,
        'mulai': pil == null ? kini : null,
        'rel': pil == null,
      };
  return [
    satu('kerja', t.pulauBerpikir),
    satu('kertas', t.pulauContohBaca),
    satu('pensil', t.pulauContohUbah),
    satu('gir', t.pulauContohJalan),
    satu('tanya', t.pulauContohTanya, publik: t.agentMenunggu, pil: t.pulauIzin, warna: 'tanya', perintah: 'npm test', tombol: [
      {'label': t.pulauBuka, 'gaya': 'tanya'},
    ]),
    satu('centang', t.pulauContohHasil, publik: t.kerjaanSelesai, pil: t.kerjaanSelesai, warna: 'berhasil', tombol: [
      {'label': t.pulauLihat, 'gaya': 'aksi'},
    ]),
    satu('colokan', t.kerjaanGagal, publik: t.kerjaanGagal, pil: t.pulauGagal, warna: 'gagal', tombol: [
      {'label': t.pulauBuka},
    ]),
  ];
}
