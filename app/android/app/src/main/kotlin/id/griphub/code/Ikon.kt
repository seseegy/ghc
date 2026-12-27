package id.griphub.code

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import java.util.Calendar
import java.util.TimeZone

/**
 * Pengelola ikon app yang ikut suasana (Draf 7).
 *
 * - Mati secara bawaan; pengguna menyalakannya sendiri di Pengaturan.
 * - Pergantian alias dilakukan paling banyak sekali sehari, hanya saat app masuk latar belakang (`onStop`).
 * - Mematikan fitur ini segera mengembalikan alias default (`semangat`).
 */
object IkonSuasana {
    private const val PREF = "ikon_suasana"
    private const val KEY_AKTIF = "aktif"
    private const val KEY_HARI = "hari_tukar"
    private const val KEY_MOOD = "mood"

    val MOODS = listOf("semangat", "lesu", "ngantuk", "pingsan")

    fun moodDariHariKosong(hariKosong: Int): String = when {
        hariKosong <= 0 -> "semangat"
        hariKosong == 1 -> "lesu"
        hariKosong <= 3 -> "ngantuk"
        hariKosong >= 7 -> "pingsan"
        else -> "ngantuk"
    }

    private fun hariWib(nowMs: Long = System.currentTimeMillis()): String {
        val c = Calendar.getInstance(TimeZone.getTimeZone("Asia/Jakarta")).apply { timeInMillis = nowMs }
        return "%04d-%02d-%02d".format(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
    }

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE)

    fun aktif(ctx: Context): Boolean = prefs(ctx).getBoolean(KEY_AKTIF, false)

    fun moodSekarang(ctx: Context): String = prefs(ctx).getString(KEY_MOOD, "semangat") ?: "semangat"

    fun aturAktif(ctx: Context, nyala: Boolean) {
        prefs(ctx).edit().putBoolean(KEY_AKTIF, nyala).apply()
        if (!nyala) {
            prefs(ctx).edit().putString(KEY_MOOD, "semangat").apply()
            terapkanAlias(ctx, "semangat")
        }
    }

    /** Dipanggil dari `onStop`: paling banyak sekali sehari, dan hanya jika alias benar-benar berubah. */
    fun periksaSaatLatar(ctx: Context, hariKosong: Int, nowMs: Long = System.currentTimeMillis()): Boolean {
        if (!aktif(ctx)) return false
        val hari = hariWib(nowMs)
        val p = prefs(ctx)
        if (p.getString(KEY_HARI, null) == hari) return false
        val target = moodDariHariKosong(hariKosong)
        val lama = p.getString(KEY_MOOD, "semangat")
        if (target == lama) {
            p.edit().putString(KEY_HARI, hari).apply()
            return false
        }
        p.edit().putString(KEY_MOOD, target).putString(KEY_HARI, hari).apply()
        terapkanAlias(ctx, target)
        return true
    }

    private fun terapkanAlias(ctx: Context, targetMood: String) {
        val pm = ctx.packageManager
        val pkg = ctx.packageName
        // Hanya aktifkan alias jika dideklarasikan di manifest; tidak pernah melempar error di peluncur lama.
        for (mood in MOODS) {
            val comp = ComponentName(pkg, "$pkg.Ikon_${mood}")
            runCatching {
                pm.getActivityInfo(comp, PackageManager.MATCH_DISABLED_COMPONENTS)
                val state = if (mood == targetMood) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
                pm.setComponentEnabledSetting(comp, state, PackageManager.DONT_KILL_APP)
            }
        }
    }
}
