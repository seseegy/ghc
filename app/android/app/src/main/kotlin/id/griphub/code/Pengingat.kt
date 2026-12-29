package id.griphub.code

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationChannelGroup
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

/**
 * Pengingat. Kapan dan apa isinya diputuskan sisi Dart (`keadaan/pengingat.dart`). Di sini pengingat yang isinya sudah
 * pasti dititipkan supaya muncul tepat waktu walau app mati, dan tombolnya dicatat sampai sisi Dart mengambilnya.
 */
object Pengingat {
    private const val NOMOR = 5
    private const val RANGKUM = 6
    private const val SEJAM = 60 * 60_000L

    /** Yang pernah tampil dari titipan, supaya titipan yang sama tidak muncul dua kali. */
    private const val INGAT = 60
    private fun m(ctx: Context) = ctx.getSystemService(NotificationManager::class.java)
    private fun simpan(ctx: Context) = ctx.getSharedPreferences("pengingat", Context.MODE_PRIVATE)
    private fun daftar(ctx: Context, k: String) = runCatching { JSONArray(simpan(ctx).getString(k, "[]")) }.getOrElse { JSONArray() }
    private fun JSONArray.semua() = (0 until length()).map { get(it) }

    /** Satu saluran per kelompok, jadi masing-masing bisa dimatikan dari setelan HP. */
    private fun saluran(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        m(ctx).createNotificationChannelGroup(NotificationChannelGroup("pengingat", ctx.getString(R.string.ingat_semua)))
        m(ctx).createNotificationChannels(
            listOf("kerja" to R.string.ingat_kerja, "jeda" to R.string.ingat_jeda, "aman" to R.string.ingat_aman, "rekap" to R.string.ingat_rekap).map { (k, nama) ->
                NotificationChannel("ingat_$k", ctx.getString(nama), if (k == "jeda" || k == "rekap") NotificationManager.IMPORTANCE_LOW else NotificationManager.IMPORTANCE_DEFAULT).also { it.group = "pengingat" }
            },
        )
    }

    @Suppress("DEPRECATION")
    private fun bangun(ctx: Context, kelompok: String): Notification.Builder {
        saluran(ctx)
        val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, "ingat_$kelompok") else Notification.Builder(ctx)
        return b.setSmallIcon(R.drawable.ic_nempel).setColor(0xFF5F5CF5.toInt())
    }

    private fun buka(ctx: Context, x: JSONObject): PendingIntent {
        val i = Intent(ctx, LayarUtama::class.java).setAction(Intent.ACTION_MAIN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .setData(Uri.fromParts("ingat", x.getString("kunci"), null)).putExtra("pintasan", x.getString("tujuan")).putExtra("ingat", x.getString("kunci"))
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun tekan(ctx: Context, apa: String, x: JSONObject): PendingIntent {
        val i = Intent(ctx, PenerimaIngat::class.java).setAction(apa).setData(Uri.fromParts("ingat", x.getString("kunci"), null)).putExtra("kunci", x.getString("kunci")).putExtra("jenis", x.getString("jenis"))
        return PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun aksi(ctx: Context, label: String, ke: PendingIntent) = Notification.Action.Builder(Icon.createWithResource(ctx, R.drawable.ic_nempel), label, ke).build()

    fun tampil(ctx: Context, x: JSONObject) {
        val kelompok = x.getString("kelompok")
        val b = bangun(ctx, kelompok)
            .setContentTitle(x.getString("judul"))
            .setContentText(x.getString("isi"))
            .setStyle(Notification.BigTextStyle().bigText(x.getString("isi")))
            .setContentIntent(buka(ctx, x))
            .setAutoCancel(true)
            .setWhen(x.getLong("waktu"))
            .setShowWhen(true)
            .setGroup("ingat_$kelompok")
            .setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(bangun(ctx, kelompok).setContentTitle(ctx.getString(R.string.app)).setContentText(x.getString("publik")).build())
        if (kelompok == "jeda") b.setLargeIcon(Icon.createWithResource(ctx, if (x.getString("jenis") == "malam") R.drawable.ic_depan_ngantuk else R.drawable.ic_depan_lesu))
        // Android menampilkan tiga tombol. Menolak menggantikan tombol utamanya, karena menekan notifikasinya sudah membuka chat.
        val tolak = x.optJSONObject("tolak")
        if (tolak != null) {
            b.addAction(aksi(ctx, tolak.getString("label"), Kabar.tolak(ctx, tolak, x.getString("kunci"))))
        } else if (!x.isNull("aksi")) {
            b.addAction(aksi(ctx, x.getString("aksi"), buka(ctx, x)))
        }
        b.addAction(aksi(ctx, x.getString("tunda"), tekan(ctx, "tunda", x)))
        b.addAction(aksi(ctx, x.getString("mati"), tekan(ctx, "mati", x)))
        m(ctx).notify(x.getString("kunci"), NOMOR, b.build())
        rangkum(ctx, kelompok, x.getString("kunci"))
    }

    /** Beberapa pengingat sekelompok tampil sebagai satu tumpukan. [baru] mungkin belum terdaftar di Android. */
    private fun rangkum(ctx: Context, kelompok: String, baru: String? = null) {
        val ada = m(ctx).activeNotifications.filter { it.id == NOMOR && it.notification.group == "ingat_$kelompok" }.mapNotNull { it.tag }.toSet() + setOfNotNull(baru)
        if (ada.size < 2) return m(ctx).cancel(kelompok, RANGKUM)
        m(ctx).notify(kelompok, RANGKUM, bangun(ctx, kelompok).setContentTitle(ctx.getString(R.string.ingat_semua)).setGroup("ingat_$kelompok").setGroupSummary(true).setAutoCancel(true).setGroupAlertBehavior().build())
    }

    /** Yang berbunyi pengingatnya sendiri, bukan rangkumannya. */
    private fun Notification.Builder.setGroupAlertBehavior() = also { if (Build.VERSION.SDK_INT >= 26) it.setGroupAlertBehavior(Notification.GROUP_ALERT_CHILDREN) }

    fun tutup(ctx: Context, kunci: String) {
        val k = m(ctx).activeNotifications.firstOrNull { it.id == NOMOR && it.tag == kunci }?.notification?.group?.removePrefix("ingat_")
        m(ctx).cancel(kunci, NOMOR)
        if (k != null) sisakan(ctx, k, kunci)
    }

    private fun sisakan(ctx: Context, kelompok: String, hilang: String) {
        if (m(ctx).activeNotifications.none { it.id == NOMOR && it.tag != hilang && it.notification.group == "ingat_$kelompok" }) m(ctx).cancel(kelompok, RANGKUM)
    }

    // --- titipan dan alarm ---

    /** [cek]: kapan sisi Dart menghitung lagi. [siap]: titipan yang menggantikan sebelumnya. */
    fun atur(ctx: Context, cek: Long?, siap: String) {
        simpan(ctx).edit().putString("siap", siap).putLong("cek", cek ?: 0).apply()
        tampilkanSiap(ctx)
        pasang(ctx)
    }

    /** Titipan yang waktunya sudah tiba. Yang sudah pernah tampil tidak diulang. */
    fun tampilkanSiap(ctx: Context): Boolean {
        val kini = System.currentTimeMillis()
        val pernah = daftar(ctx, "pernah").semua().map { "$it" }.toMutableList()
        val sisa = JSONArray()
        val catatan = mutableListOf<String>()
        for (x in daftar(ctx, "siap").semua().map { it as JSONObject }) {
            if (x.getLong("pada") > kini) {
                sisa.put(x)
                continue
            }
            if (x.getString("nomor") in pernah) continue
            pernah.add(x.getString("nomor"))
            if (Kabar.boleh(ctx)) tampil(ctx, x)
            catatan.add("tampil|${x.getString("kunci")}|$kini")
        }
        if (catatan.isEmpty()) return false
        simpan(ctx).edit().putString("siap", "$sisa").putString("pernah", "${JSONArray(pernah.takeLast(INGAT))}").apply()
        catatan.forEach { catat(ctx, it) }
        return true
    }

    private fun alarm(ctx: Context, apa: String) = PendingIntent.getBroadcast(ctx, 0, Intent(ctx, PenerimaIngat::class.java).setAction(apa), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** Untuk waktu yang dipilih pengguna. Alarm biasa boleh ditunda Android sampai tiga perempat jarak waktunya, paling lama satu jam. */
    private fun tepat(a: AlarmManager, pada: Long, p: PendingIntent) {
        if (Build.VERSION.SDK_INT < 31 || a.canScheduleExactAlarms()) a.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, pada, p) else a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, pada, p)
    }

    /**
     * Titipan adalah waktu yang dipilih pengguna sendiri, jadi boleh membangunkan HP. Hitungan lainnya menunggu sampai HP
     * bangun dengan sendirinya.
     */
    fun pasang(ctx: Context) {
        val a = ctx.getSystemService(AlarmManager::class.java)
        val siap = daftar(ctx, "siap").semua().minOfOrNull { (it as JSONObject).getLong("pada") }
        if (siap == null) a.cancel(alarm(ctx, "siap")) else tepat(a, siap, alarm(ctx, "siap"))
        val cek = simpan(ctx).getLong("cek", 0)
        val tunda = simpan(ctx).getLong("tunda", 0)
        when {
            cek == 0L && tunda == 0L -> a.cancel(alarm(ctx, "cek"))
            // Yang ditunda satu jam diminta pengguna juga.
            tunda != 0L && (cek == 0L || tunda <= cek) -> tepat(a, tunda, alarm(ctx, "cek"))
            else -> a.set(AlarmManager.RTC, cek, alarm(ctx, "cek"))
        }
    }

    // --- tombolnya ---

    private fun catat(ctx: Context, x: String) = simpan(ctx).edit().putString("aksi", "${daftar(ctx, "aksi").put(x)}").apply()

    /** Diambil sisi Dart, sekali. */
    fun ambilAksi(ctx: Context): List<String> = daftar(ctx, "aksi").semua().map { "$it" }.also { simpan(ctx).edit().remove("aksi").apply() }

    fun tunda(ctx: Context, kunci: String) {
        val sampai = System.currentTimeMillis() + SEJAM
        catat(ctx, "tunda|$kunci|$sampai")
        val lama = simpan(ctx).getLong("tunda", 0)
        if (lama < System.currentTimeMillis() || sampai < lama) simpan(ctx).edit().putLong("tunda", sampai).apply()
        tutup(ctx, kunci)
        pasang(ctx)
    }

    /** Berlaku saat itu juga, tanpa menunggu app hidup: titipan jenis ini dibuang dan yang masih tampil ditutup. */
    fun mati(ctx: Context, jenis: String) {
        catat(ctx, "mati|$jenis")
        val sisa = JSONArray()
        daftar(ctx, "siap").semua().map { it as JSONObject }.filter { it.getString("jenis") != jenis }.forEach { sisa.put(it) }
        simpan(ctx).edit().putString("siap", "$sisa").apply()
        for (n in m(ctx).activeNotifications) if (n.id == NOMOR && n.tag?.startsWith("$jenis:") == true) tutup(ctx, n.tag)
        pasang(ctx)
    }

    /** Alarm tunda yang sudah berbunyi. */
    fun tundaLewat(ctx: Context) {
        if (simpan(ctx).getLong("tunda", 0) <= System.currentTimeMillis()) simpan(ctx).edit().remove("tunda").apply()
    }
}

/** Alarm, tombol di pengingat, dan HP yang baru menyala: alarm hilang saat HP dimatikan. */
class PenerimaIngat : BroadcastReceiver() {
    override fun onReceive(ctx: Context, i: Intent) {
        when (i.action) {
            "siap" -> {
                Pengingat.tampilkanSiap(ctx)
                Pengingat.pasang(ctx)
                // Yang berulang perlu dipasang lagi, dan yang bisa menghitungnya sisi Dart.
                HitungIngat.mulai(ctx)
            }
            "cek" -> {
                Pengingat.tundaLewat(ctx)
                HitungIngat.mulai(ctx)
            }
            "tunda" -> Pengingat.tunda(ctx, i.getStringExtra("kunci") ?: return)
            "mati" -> Pengingat.mati(ctx, i.getStringExtra("jenis") ?: return)
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
                Pengingat.tampilkanSiap(ctx)
                Pengingat.pasang(ctx)
                Ikon.pulihkan(ctx)
                return
            }
            // Hari sudah berganti: suasananya dihitung lagi sisi Dart bersama pengingat.
            "ikon" -> HitungIngat.mulai(ctx)
        }
        Jembatan.kabariKalauHidup(mapOf("ingat" to "aksi"))
    }
}

/** Memberi sisi Dart waktu untuk menghitung, dan kalau perlu bertanya sebentar ke server. */
class HitungIngat : JobService() {
    override fun onStartJob(p: JobParameters): Boolean {
        kini = this to p
        Jembatan.siapkan(applicationContext)
        Jembatan.aksi(mapOf("ingat" to "periksa"))
        return true
    }

    override fun onStopJob(p: JobParameters): Boolean {
        kini = null
        return false
    }

    companion object {
        private const val NOMOR = 72
        private var kini: Pair<HitungIngat, JobParameters>? = null

        fun mulai(ctx: Context) {
            if (kini != null) return
            ctx.getSystemService(JobScheduler::class.java).schedule(JobInfo.Builder(NOMOR, ComponentName(ctx, HitungIngat::class.java)).setMinimumLatency(0).setOverrideDeadline(5 * 60_000L).build())
        }

        fun usai() {
            kini?.let { (s, p) -> s.jobFinished(p, false) }
            kini = null
        }
    }
}
