package id.griphub.code

import android.app.AlarmManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
import android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED
import android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED
import android.content.pm.PackageManager.DONT_KILL_APP
import android.os.Build
import android.os.Handler
import android.os.Looper

/**
 * Ikon app di layar utama HP. Yang mana dan kapan boleh berganti diputuskan sisi Dart (`keadaan/suasana.dart`). Di sini
 * penukarannya: setelah app ditinggalkan, tidak selagi agent bekerja, dan selalu tepat satu ikon yang aktif.
 *
 * Android menutup layar yang dibuka dari ikon lama sekitar sedetik setelah ditukar. Karena itu ditunggu beberapa menit:
 * orang yang hanya berpindah app sebentar tidak kehilangan layarnya.
 */
object Ikon {
    private const val JEDA = 3 * 60_000L

    /** Setelah sakelarnya ditekan: yang menekan sedang menunggu hasilnya. */
    private const val JEDA_SEGERA = 10_000L
    private const val JEDA_SIBUK = 5 * 60_000L

    /** Hanya untuk [JEDA_SEGERA]: pekerjaan sesingkat itu ditunda Android sampai lebih dari semenit. */
    private val jam = Handler(Looper.getMainLooper())

    /** Nama dari sisi Dart, dan nama ikonnya di AndroidManifest.xml. */
    private val semua = linkedMapOf("semangat" to "MainActivity", "lesu" to "IkonLesu", "ngantuk" to "IkonNgantuk", "pingsan" to "IkonPingsan")
    private fun simpan(ctx: Context) = ctx.getSharedPreferences("ikon", Context.MODE_PRIVATE)
    private fun nama(ctx: Context, x: String) = ComponentName(ctx, "id.griphub.code.${semua[x]}")

    private fun aktif(ctx: Context) = semua.keys.filter {
        when (ctx.packageManager.getComponentEnabledSetting(nama(ctx, it))) {
            COMPONENT_ENABLED_STATE_DEFAULT -> it == "semangat"
            COMPONENT_ENABLED_STATE_ENABLED -> true
            else -> false
        }
    }

    private fun kini(ctx: Context) = aktif(ctx).singleOrNull() ?: "semangat"
    private fun mau(ctx: Context) = simpan(ctx).getString("mau", null) ?: kini(ctx)

    /** [turun] dan [naik]: kapan terakhir berganti ke yang lebih lesu, dan ke yang lebih segar. */
    fun keadaan(ctx: Context): Map<String, Any?> = mapOf("kini" to kini(ctx), "turun" to simpan(ctx).getLong("turun", 0), "naik" to simpan(ctx).getLong("naik", 0))

    /** [cek]: kapan suasananya dihitung lagi. Null: fiturnya mati. */
    fun atur(ctx: Context, mau: String, segera: Boolean, cek: Long?) {
        require(mau in semua) { mau }
        simpan(ctx).edit().putString("mau", mau).putBoolean("segera", segera).putLong("cek", cek ?: 0).apply()
        alarm(ctx)
        if (Jembatan.tampak) return
        if (perlu(ctx)) jadwalkan(ctx, tetap = true) else batal(ctx)
    }

    private fun perlu(ctx: Context) = aktif(ctx) != listOf(mau(ctx))

    /** App tidak lagi terlihat, atau agent yang ditunggu sudah selesai. */
    fun ditinggal(ctx: Context) {
        if (perlu(ctx)) jadwalkan(ctx, tetap = false)
    }

    /** HP baru menyala, atau app baru diperbarui: alarm dan pekerjaan yang dipasang sebelumnya sudah hilang. */
    fun pulihkan(ctx: Context) {
        alarm(ctx)
        if (perlu(ctx)) jadwalkan(ctx, tetap = false)
    }

    /** Tidak membangunkan HP, dan boleh telat. */
    private fun alarm(ctx: Context) {
        val a = ctx.getSystemService(AlarmManager::class.java)
        val p = PendingIntent.getBroadcast(ctx, 0, Intent(ctx, PenerimaIngat::class.java).setAction("ikon"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val cek = simpan(ctx).getLong("cek", 0)
        if (cek == 0L) a.cancel(p) else a.set(AlarmManager.RTC, cek, p)
    }

    private fun batal(ctx: Context) = ctx.getSystemService(JobScheduler::class.java).cancel(PenukarIkon.NOMOR)

    /** [tetap]: yang sudah menunggu tidak diundur lagi. */
    private fun jadwalkan(ctx: Context, tetap: Boolean, jeda: Long = if (simpan(ctx).getBoolean("segera", false)) JEDA_SEGERA else JEDA) {
        val j = ctx.getSystemService(JobScheduler::class.java)
        if (jeda == JEDA_SEGERA) {
            jam.removeCallbacksAndMessages(null)
            jam.postDelayed({ waktunya(ctx) }, jeda)
        }
        // Tetap dipasang: prosesnya bisa dihentikan Android sebelum waktunya.
        if (tetap && j.allPendingJobs.any { it.id == PenukarIkon.NOMOR && it.minLatencyMillis <= jeda }) return
        j.schedule(JobInfo.Builder(PenukarIkon.NOMOR, ComponentName(ctx, PenukarIkon::class.java)).setMinimumLatency(jeda).setOverrideDeadline(jeda + 60_000).build())
    }

    /** Waktunya menukar, kecuali app sedang dipakai atau agent sedang bekerja. */
    fun waktunya(ctx: Context) {
        // Saat app ditinggalkan nanti, dijadwalkan lagi.
        if (Jembatan.tampak || !perlu(ctx)) return
        if (PenjagaKerja.jalan || PenjagaPairing.jalan || Jembatan.layar?.menungguHasil == true) return jadwalkan(ctx, tetap = false, jeda = JEDA_SIBUK)
        tukar(ctx, mau(ctx))
    }

    private fun tukar(ctx: Context, ke: String) {
        val dari = kini(ctx)
        val m = ctx.packageManager
        // Yang baru dinyalakan lebih dulu, jadi tidak pernah ada saat tanpa ikon sama sekali.
        val ubah = listOf(ke to COMPONENT_ENABLED_STATE_ENABLED) + (semua.keys - ke).map { it to COMPONENT_ENABLED_STATE_DISABLED }
        if (Build.VERSION.SDK_INT >= 33) {
            m.setComponentEnabledSettings(ubah.map { (x, s) -> PackageManager.ComponentEnabledSetting(nama(ctx, x), s, DONT_KILL_APP) })
        } else {
            for ((x, s) in ubah) m.setComponentEnabledSetting(nama(ctx, x), s, DONT_KILL_APP)
        }
        val e = simpan(ctx).edit().putBoolean("segera", false)
        // Yang diminta lewat sakelar tidak memakai jatah hari ini.
        if (!simpan(ctx).getBoolean("segera", false) && dari != ke) e.putLong(if (semua.keys.indexOf(ke) > semua.keys.indexOf(dari)) "turun" else "naik", System.currentTimeMillis())
        e.apply()
        // Widget yang digambar versi lama masih menunjuk ke ikon yang baru saja dimatikan.
        IsiPapan.gambarSemua(ctx)
        Jembatan.kabariKalauHidup(mapOf("ikon" to ke))
    }
}

class PenukarIkon : JobService() {
    override fun onStartJob(p: JobParameters): Boolean {
        Ikon.waktunya(applicationContext)
        return false
    }

    override fun onStopJob(p: JobParameters) = false

    companion object {
        const val NOMOR = 73
    }
}
