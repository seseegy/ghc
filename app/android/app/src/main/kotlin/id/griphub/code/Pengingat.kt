package id.griphub.code

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import java.util.Calendar
import java.util.TimeZone

/**
 * Pengingat jarang dan relevan (Draf 10):
 * - Satu channel Android per jenis agar bisa dimatikan sendiri-sendiri.
 * - Jam tenang 22.00–07.00 WIB (bawaan).
 * - Batas harian: pengingat lunak maks 1/hari, jeda sehat maks 2/hari.
 * - Aksi "Tunda 1 jam" dan "Jangan ingatkan ini lagi".
 */
object Pengingat {
    private const val PREF = "pengingat"
    private const val KEY_HARI = "hari"
    private const val KEY_LUNAK = "jumlah_lunak"
    private const val KEY_JEDA = "jumlah_jeda"

    const val CH_KERJA = "pengingat_kerja"
    const val CH_JEDA = "jeda_sehat"
    const val CH_KEAMANAN = "keamanan_perawatan"
    const val CH_REKAP = "rekap_mingguan"

    private const val NOMOR_BASE = 200

    private fun m(ctx: Context) = ctx.getSystemService(NotificationManager::class.java)
    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE)

    fun siapkanSaluran(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        m(ctx).createNotificationChannels(
            listOf(
                NotificationChannel(CH_KERJA, "Pengingat kerja", NotificationManager.IMPORTANCE_DEFAULT),
                NotificationChannel(CH_JEDA, "Jeda sehat", NotificationManager.IMPORTANCE_LOW),
                NotificationChannel(CH_KEAMANAN, "Keamanan dan perawatan", NotificationManager.IMPORTANCE_HIGH),
                NotificationChannel(CH_REKAP, "Rekap mingguan", NotificationManager.IMPORTANCE_LOW),
            ),
        )
    }

    fun dalamJamTenang(nowMs: Long = System.currentTimeMillis(), mulai: Int = 22, selesai: Int = 7): Boolean {
        val c = Calendar.getInstance(TimeZone.getTimeZone("Asia/Jakarta")).apply { timeInMillis = nowMs }
        val jam = c.get(Calendar.HOUR_OF_DAY)
        return if (mulai > selesai) jam >= mulai || jam < selesai else jam in mulai until selesai
    }

    private fun hariWib(nowMs: Long): String {
        val c = Calendar.getInstance(TimeZone.getTimeZone("Asia/Jakarta")).apply { timeInMillis = nowMs }
        return "%04d-%02d-%02d".format(c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
    }

    fun dimatikan(ctx: Context, jenis: String): Boolean = prefs(ctx).getBoolean("mati_$jenis", false)

    fun matikan(ctx: Context, jenis: String) = prefs(ctx).edit().putBoolean("mati_$jenis", true).apply()

    fun aturJenis(ctx: Context, jenis: String, nyala: Boolean) = prefs(ctx).edit().putBoolean("mati_$jenis", !nyala).apply()

    fun ditunda(ctx: Context, jenis: String, nowMs: Long = System.currentTimeMillis()): Boolean =
        prefs(ctx).getLong("tunda_$jenis", 0L) > nowMs

    fun tunda(ctx: Context, jenis: String, durasiMs: Long = 3_600_000L, nowMs: Long = System.currentTimeMillis()) =
        prefs(ctx).edit().putLong("tunda_$jenis", nowMs + durasiMs).apply()

    /** Memeriksa jam tenang, sakelar mati, tunda, dan batas harian sebelum menampilkan pengingat. */
    fun bolehKirim(ctx: Context, jenis: String, saluran: String, genting: Boolean, nowMs: Long = System.currentTimeMillis()): Boolean {
        if (!Kabar.boleh(ctx)) return false
        if (dimatikan(ctx, jenis) || ditunda(ctx, jenis, nowMs)) return false
        if (!genting && dalamJamTenang(nowMs)) return false
        val p = prefs(ctx)
        val hari = hariWib(nowMs)
        val sama = p.getString(KEY_HARI, null) == hari
        val lunak = if (sama) p.getInt(KEY_LUNAK, 0) else 0
        val jeda = if (sama) p.getInt(KEY_JEDA, 0) else 0
        if (saluran == CH_JEDA) return jeda < 2
        if (!genting) return lunak < 1
        return true
    }

    private fun catat(ctx: Context, saluran: String, genting: Boolean, nowMs: Long) {
        val p = prefs(ctx)
        val hari = hariWib(nowMs)
        val sama = p.getString(KEY_HARI, null) == hari
        val lunak = if (sama) p.getInt(KEY_LUNAK, 0) else 0
        val jeda = if (sama) p.getInt(KEY_JEDA, 0) else 0
        p.edit()
            .putString(KEY_HARI, hari)
            .putInt(KEY_JEDA, if (saluran == CH_JEDA) jeda + 1 else jeda)
            .putInt(KEY_LUNAK, if (saluran != CH_JEDA && !genting) lunak + 1 else lunak)
            .apply()
    }

    @Suppress("DEPRECATION")
    fun tampil(ctx: Context, x: Map<*, *>, nowMs: Long = System.currentTimeMillis()): Boolean {
        val jenis = x["jenis"] as? String ?: return false
        val saluran = x["saluran"] as? String ?: CH_KERJA
        val genting = x["genting"] == true
        if (!bolehKirim(ctx, jenis, saluran, genting, nowMs)) return false

        siapkanSaluran(ctx)
        val rahasia = Jembatan.rahasia || x["rahasia"] == true
        val judul = if (rahasia) ctx.getString(R.string.app) else (x["judul"] as? String ?: ctx.getString(R.string.app))
        val isi = if (rahasia) "GripHub Code punya pengingat" else (x["isi"] as? String ?: "")
        val tujuan = x["tujuan"] as? String ?: "buka"

        val intent = Intent(ctx, MainActivity::class.java)
            .setAction(Intent.ACTION_MAIN)
            .setData(Uri.fromParts("pintasan", tujuan, null))
            .putExtra("pintasan", tujuan)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val pi = PendingIntent.getActivity(ctx, NOMOR_BASE + jenis.hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        val tundaIntent = Intent(ctx, PenerimaPengingat::class.java)
            .setAction("tunda")
            .putExtra("jenis", jenis)
            .putExtra("nomor", NOMOR_BASE + jenis.hashCode())
        val matiIntent = Intent(ctx, PenerimaPengingat::class.java)
            .setAction("matikan")
            .putExtra("jenis", jenis)
            .putExtra("nomor", NOMOR_BASE + jenis.hashCode())

        val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, saluran) else Notification.Builder(ctx)
        val n = b.setSmallIcon(R.drawable.ic_nempel)
            .setColor(ctx.getColor(R.color.aksi))
            .setContentTitle(judul)
            .setContentText(isi)
            .setStyle(Notification.BigTextStyle().bigText(isi))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .setGroup("griphub_$saluran")
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .addAction(
                Notification.Action.Builder(
                    android.graphics.drawable.Icon.createWithResource(ctx, R.drawable.ic_nempel),
                    "Tunda 1 jam",
                    PendingIntent.getBroadcast(ctx, (jenis + "_t").hashCode(), tundaIntent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
                ).build(),
            )
            .addAction(
                Notification.Action.Builder(
                    android.graphics.drawable.Icon.createWithResource(ctx, R.drawable.ic_nempel),
                    "Jangan ingatkan lagi",
                    PendingIntent.getBroadcast(ctx, (jenis + "_m").hashCode(), matiIntent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
                ).build(),
            )
            .build()

        m(ctx).notify(NOMOR_BASE + jenis.hashCode(), n)
        catat(ctx, saluran, genting, nowMs)
        return true
    }
    /** Menjadwalkan pemeriksaan pengingat harian (inexact, tanpa izin alarm tepat). */
    fun jadwalkanHarian(ctx: Context) {
        val am = ctx.getSystemService(android.app.AlarmManager::class.java) ?: return
        val i = Intent(ctx, AlarmPengingat::class.java).setAction("cek_harian")
        val pi = PendingIntent.getBroadcast(ctx, NOMOR_BASE + 999, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Jakarta")).apply {
            set(Calendar.HOUR_OF_DAY, 8)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_MONTH, 1)
        }
        am.setInexactRepeating(
            android.app.AlarmManager.RTC_WAKEUP,
            cal.timeInMillis,
            android.app.AlarmManager.INTERVAL_DAY,
            pi,
        )
    }
}

class PenerimaPengingat : BroadcastReceiver() {
    override fun onReceive(ctx: Context, i: Intent) {
        val jenis = i.getStringExtra("jenis") ?: return
        val nomor = i.getIntExtra("nomor", -1)
        when (i.action) {
            "tunda" -> Pengingat.tunda(ctx, jenis)
            "matikan" -> Pengingat.matikan(ctx, jenis)
        }
        if (nomor >= 0) ctx.getSystemService(NotificationManager::class.java).cancel(nomor)
    }
}

class AlarmPengingat : BroadcastReceiver() {
    override fun onReceive(ctx: Context, i: Intent) {
        Pengingat.siapkanSaluran(ctx)
        if (i.action == Intent.ACTION_BOOT_COMPLETED) {
            Pengingat.jadwalkanHarian(ctx)
            return
        }
        val cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Jakarta"))
        if (cal.get(Calendar.DAY_OF_WEEK) == Calendar.MONDAY) {
            Pengingat.tampil(
                ctx,
                mapOf(
                    "jenis" to "rekap_mingguan",
                    "saluran" to Pengingat.CH_REKAP,
                    "judul" to "Rekap mingguan",
                    "isi" to "Buka Aktivitas untuk melihat ringkasan minggu lalu.",
                ),
            )
        }
    }
}
