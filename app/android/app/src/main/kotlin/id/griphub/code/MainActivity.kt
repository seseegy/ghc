package id.griphub.code

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterFragmentActivity

/** Satu-satunya layar Android. Mesin Flutter-nya milik proses, jadi layar yang dibuat ulang tidak memulai app dari awal. */
class MainActivity : FlutterFragmentActivity() {
    private var izinKamera: ((Boolean) -> Unit)? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        Jembatan.siapkan(applicationContext)
        super.onCreate(savedInstanceState)
        Jembatan.layar = this
        mintaLayarHalus()
        terimaTautan(intent)
    }

    /** Beberapa HP, Xiaomi di antaranya, menahan app di 60 Hz kecuali diminta. Ukuran layarnya tetap; HP boleh menolak, misalnya saat hemat baterai. */
    private fun mintaLayarHalus() {
        @Suppress("DEPRECATION")
        val layar = (if (Build.VERSION.SDK_INT >= 30) display else windowManager.defaultDisplay) ?: return
        val kini = layar.mode
        val cepat = layar.supportedModes.filter { it.physicalWidth == kini.physicalWidth && it.physicalHeight == kini.physicalHeight }.maxByOrNull { it.refreshRate } ?: return
        window.attributes = window.attributes.also { it.preferredDisplayModeId = cepat.modeId }
    }

    override fun getCachedEngineId() = Jembatan.MESIN

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        terimaTautan(intent)
    }

    private fun terimaTautan(i: Intent) {
        val alamat = i.data ?: return
        // Dibuka dari daftar app terakhir: tautannya sudah pernah diterima.
        if (i.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0 && alamat.scheme == "griphub-code") Jembatan.tautan("$alamat")
        i.data = null
    }

    fun mintaKamera(jawab: (Boolean) -> Unit) {
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) return jawab(true)
        izinKamera?.invoke(false)
        izinKamera = jawab
        requestPermissions(arrayOf(Manifest.permission.CAMERA), IZIN_KAMERA)
    }

    override fun onRequestPermissionsResult(kode: Int, izin: Array<String>, hasil: IntArray) {
        super.onRequestPermissionsResult(kode, izin, hasil)
        if (kode != IZIN_KAMERA) return
        izinKamera?.invoke(hasil.firstOrNull() == PackageManager.PERMISSION_GRANTED)
        izinKamera = null
    }

    override fun onDestroy() {
        izinKamera?.invoke(false)
        izinKamera = null
        if (Jembatan.layar === this) Jembatan.layar = null
        super.onDestroy()
    }

    private companion object {
        const val IZIN_KAMERA = 7
    }
}
