/// Logika penentuan notifikasi pengingat (Draf 10) di sisi Dart.
/// Pengingat selalu jarang, relevan, tanpa nada menyalahkan, dan menghormati mode rahasia.
library;

class UsulanPengingat {
  const UsulanPengingat({
    required this.jenis,
    required this.saluran,
    required this.judul,
    required this.isi,
    required this.tujuan,
    this.genting = false,
  });

  final String jenis, saluran, judul, isi, tujuan;
  final bool genting;

  Map<String, Object?> kePeta({required bool rahasia}) => {
        'jenis': jenis,
        'saluran': saluran,
        'judul': judul,
        'isi': isi,
        'tujuan': tujuan,
        'genting': genting,
        'rahasia': rahasia,
      };
}

/// Evaluasi pengingat kerja, jeda sehat, keamanan, dan perawatan dari keadaan lokal.
List<UsulanPengingat> evaluasiPengingat({
  required DateTime kini,
  required bool id,
  int? menitSesiAktif,
  int? menitSejakGiliranTerakhir,
  int? hariKosong,
  String? judulTerakhir,
  String? proyekTerakhir,
  int? berkasBelumCommit,
  int? hariSejakBackup,
  bool? adaChatBaruSejakBackup,
  String? jenisKunciBocoran,
  bool? versiBaruAda,
  String? versiBaruLabel,
  double? persenDiskTersedia,
}) {
  final out = <UsulanPengingat>[];
  final wib = kini.toUtc().add(const Duration(hours: 7));

  // Keamanan: rotasi kunci (TIDAK PERNAH menyebut isi kuncinya).
  if (jenisKunciBocoran != null && jenisKunciBocoran.isNotEmpty) {
    out.add(UsulanPengingat(
      jenis: 'rotasi_kunci',
      saluran: 'keamanan_perawatan',
      genting: true,
      judul: id ? 'Perlu rotasi kunci' : 'Key rotation recommended',
      isi: id
          ? 'Terdeteksi kunci jenis $jenisKunciBocoran pernah ditempel di chat. Sebaiknya ganti (rotate) di penyedianya.'
          : 'A $jenisKunciBocoran key was pasted in chat. Consider rotating it at your provider.',
      tujuan: 'buka',
    ));
  }

  // Perawatan: disk server menipis.
  if (persenDiskTersedia != null && persenDiskTersedia < 10) {
    out.add(UsulanPengingat(
      jenis: 'disk_server',
      saluran: 'keamanan_perawatan',
      genting: true,
      judul: id ? 'Ruang server menipis' : 'Server disk running low',
      isi: id ? 'Tersisa kurang dari ${persenDiskTersedia.round()}% ruang disk di server.' : 'Less than ${persenDiskTersedia.round()}% disk space left on server.',
      tujuan: 'buka',
    ));
  }

  // Jeda sehat: hanya bila memang ada giliran dalam 15 menit terakhir.
  final aktifBaru = menitSejakGiliranTerakhir != null && menitSejakGiliranTerakhir <= 15;
  if (aktifBaru && menitSesiAktif != null && menitSesiAktif >= 90) {
    out.add(UsulanPengingat(
      jenis: 'sesi_panjang',
      saluran: 'jeda_sehat',
      judul: id ? 'Sudah 1,5 jam' : '90 minutes in',
      isi: id ? 'Istirahat mata 5 menit dulu?' : 'Take a quick 5-minute eye break?',
      tujuan: 'buka',
    ));
  }
  if (aktifBaru && wib.hour >= 0 && wib.hour < 4) {
    out.add(UsulanPengingat(
      jenis: 'tengah_malam',
      saluran: 'jeda_sehat',
      judul: id ? 'Sudah lewat tengah malam' : 'Past midnight',
      isi: id ? 'Mau jadwalkan sisanya untuk besok pagi?' : 'Schedule the rest for tomorrow morning?',
      tujuan: 'buka',
    ));
  }

  // Perubahan belum di-commit.
  if (berkasBelumCommit != null && berkasBelumCommit > 0) {
    out.add(UsulanPengingat(
      jenis: 'belum_commit',
      saluran: 'pengingat_kerja',
      judul: id ? '$berkasBelumCommit berkas belum di-commit' : '$berkasBelumCommit uncommitted files',
      isi: proyekTerakhir != null ? '$proyekTerakhir · ${id ? 'siap ditinjau' : 'ready to review'}' : (id ? 'Siap ditinjau' : 'Ready to review'),
      tujuan: 'buka',
    ));
  }

  // Backup 30 hari.
  if (hariSejakBackup != null && hariSejakBackup >= 30 && adaChatBaruSejakBackup == true) {
    out.add(UsulanPengingat(
      jenis: 'backup',
      saluran: 'keamanan_perawatan',
      judul: id ? 'Sudah $hariSejakBackup hari tanpa cadangan' : '$hariSejakBackup days since last backup',
      isi: id ? 'Ada chat baru sejak cadangan terakhir.' : 'New chats were added since your last backup.',
      tujuan: 'buka',
    ));
  }

  // Lanjutkan kerjaan terakhir (2-3 hari tanpa giliran, tanpa streak/nada menyalahkan).
  if (hariKosong != null && (hariKosong == 2 || hariKosong == 3) && judulTerakhir != null) {
    out.add(UsulanPengingat(
      jenis: 'lanjutkan',
      saluran: 'pengingat_kerja',
      judul: id ? 'Lanjutkan kerjaan terakhir?' : 'Pick up where you left off?',
      isi: id
          ? 'Terakhir kamu mengerjakan $judulTerakhir${proyekTerakhir != null ? ' di $proyekTerakhir' : ''}. Lanjut?'
          : 'Last time you worked on $judulTerakhir${proyekTerakhir != null ? ' in $proyekTerakhir' : ''}. Continue?',
      tujuan: 'buka',
    ));
  }

  // Versi baru.
  if (versiBaruAda == true && versiBaruLabel != null) {
    out.add(UsulanPengingat(
      jenis: 'versi_baru',
      saluran: 'keamanan_perawatan',
      judul: id ? 'Versi $versiBaruLabel tersedia' : 'Version $versiBaruLabel available',
      isi: id ? 'Ketuk untuk melihat yang baru.' : 'Tap to see what is new.',
      tujuan: 'buka',
    ));
  }

  return out;
}
