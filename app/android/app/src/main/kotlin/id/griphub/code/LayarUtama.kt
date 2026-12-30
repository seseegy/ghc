package id.griphub.code

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterFragmentActivity

/** Satu-satunya layar Android. Mesin Flutter-nya milik proses, jadi layar yang dibuat ulang tidak memulai app dari awal. */
class LayarUtama : FlutterFragmentActivity() {
    private var izinKamera: ((Boolean) -> Unit)? = null
    private var izinKabar: (() -> Unit)? = null

    /** Kamera, pemilih berkas, atau layar Android lain sedang mengerjakan sesuatu untuk app ini. */
    var menungguHasil = false
        private set

    override fun onCreate(savedInstanceState: Bundle?) {
        Jembatan.siapkan(applicationContext)
        super.onCreate(savedInstanceState)
        Jembatan.layar = this
        tutupiDaftarApp(Jembatan.rahasia)
        mintaLayarHalus()
        terimaTautan(intent)
    }

    override fun onStart() {
        super.onStart()
        Jembatan.tampak = true
    }

    override fun onStop() {
        super.onStop()
        // Layar yang dibuat ulang langsung tampil lagi.
        if (isChangingConfigurations) return
        Jembatan.tampak = false
        Ikon.ditinggal(applicationContext)
    }

    @Deprecated("Lewat sini semua layar yang dimintai hasil dibuka.")
    @Suppress("DEPRECATION")
    override fun startActivityForResult(i: Intent, kode: Int, pilihan: Bundle?) {
        super.startActivityForResult(i, kode, pilihan)
        menungguHasil = kode >= 0
    }

    /** Beberapa HP, Xiaomi di antaranya, menahan app di 60 Hz kecuali diminta. Ukuran layarnya tetap; HP boleh menolak, misalnya saat hemat baterai. */
    private fun mintaLayarHalus() {
        @Suppress("DEPRECATION")
        val layar = (if (Build.VERSION.SDK_INT >= 30) display else windowManager.defaultDisplay) ?: return
        val kini = layar.mode
        val cepat = layar.supportedModes.filter { it.physicalWidth == kini.physicalWidth && it.physicalHeight == kini.physicalHeight }.maxByOrNull { it.refreshRate } ?: return
        window.attributes = window.attributes.also { it.preferredDisplayModeId = cepat.modeId }
    }

    fun tutupiDaftarApp(ya: Boolean) {
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(!ya)
    }

    override fun getCachedEngineId() = Jembatan.MESIN

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        terimaTautan(intent)
    }

    private fun terimaTautan(i: Intent) {
        // Tombol di pengingat tidak menutup notifikasinya sendiri.
        i.getStringExtra("ingat")?.let { Pengingat.tutup(this, it) }
        i.removeExtra("ingat")
        for (kunci in arrayOf("chat", "pintasan")) {
            val nilai = i.getStringExtra(kunci) ?: continue
            // Layar yang dibuat ulang membaca intent yang sama; notifikasi atau pintasannya cukup dibuka sekali.
            i.removeExtra(kunci)
            i.data = null
            if (i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) Jembatan.aksi(mapOf(kunci to nilai))
            return
        }
        if (i.action == Intent.ACTION_SEND || i.action == Intent.ACTION_SEND_MULTIPLE) return terimaBagikan(i)
        val alamat = i.data ?: return
        // Dibuka dari daftar app terakhir: tautannya sudah pernah diterima.
        if (i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0 && alamat.scheme == "griphub-code") Jembatan.tautan("$alamat")
        i.data = null
    }

    private fun terimaBagikan(i: Intent) {
        val lama = i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        @Suppress("DEPRECATION")
        val uri = if (i.action == Intent.ACTION_SEND) listOfNotNull(i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)) else i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
        val teks = i.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
        // Layar yang dibuat ulang membaca intent yang sama, jadi isinya tidak boleh diterima dua kali.
        i.action = null
        i.removeExtra(Intent.EXTRA_STREAM)
        i.removeExtra(Intent.EXTRA_TEXT)
        // Hanya lewat penyedia berkas app lain, bukan alamat berkas yang bisa menunjuk ke simpanan app ini sendiri.
        if (!lama) Jembatan.bagikan(applicationContext, teks, uri.filter { it.scheme == "content" })
    }

    fun mintaKamera(jawab: (Boolean) -> Unit) {
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) return jawab(true)
        izinKamera?.invoke(false)
        izinKamera = jawab
        requestPermissions(arrayOf(Manifest.permission.CAMERA), IZIN_KAMERA)
    }

    /** Hanya Android 13 ke atas yang bertanya; setelah ditolak dua kali Android tidak menampilkan apa pun lagi. */
    fun mintaKabar(jawab: () -> Unit) {
        if (Build.VERSION.SDK_INT < 33 || Kabar.boleh(this)) return jawab()
        izinKabar?.invoke()
        izinKabar = jawab
        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), IZIN_KABAR)
    }

    override fun onRequestPermissionsResult(kode: Int, izin: Array<String>, hasil: IntArray) {
        super.onRequestPermissionsResult(kode, izin, hasil)
        if (kode == IZIN_KABAR) {
            izinKabar?.invoke()
            izinKabar = null
        }
        if (kode != IZIN_KAMERA) return
        izinKamera?.invoke(hasil.firstOrNull() == PackageManager.PERMISSION_GRANTED)
        izinKamera = null
    }

    @Deprecated("Cukup untuk satu pemilih gambar, dan tidak perlu paket tambahan.")
    override fun onActivityResult(kode: Int, hasil: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(kode, hasil, data)
        menungguHasil = false
        val isi = if (hasil == RESULT_OK) data else null
        if (kode == Gambar.PILIH) Gambar.dipilih(isi)
        if (kode == Gambar.POTRET) Gambar.dipotret(this, hasil == RESULT_OK)
        if (kode == Berkas.PILIH || kode == Berkas.SIMPAN) Berkas.hasil(kode, isi)
    }

    override fun onDestroy() {
        izinKamera?.invoke(false)
        izinKamera = null
        izinKabar?.invoke()
        izinKabar = null
        if (Jembatan.layar === this) Jembatan.layar = null
        super.onDestroy()
    }

    private companion object {
        const val IZIN_KAMERA = 7
        const val IZIN_KABAR = 11
    }
}
