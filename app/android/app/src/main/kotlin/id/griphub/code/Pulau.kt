package id.griphub.code

import android.app.KeyguardManager
import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject

/**
 * Hyper Island di HyperOS: notifikasi yang sama, ditambah kunci `miui.focus.*`. Isinya disusun sisi Dart
 * (`keadaan/pulau.dart`); di sini hanya digambar. HP lain mengabaikan semuanya.
 */
object Pulau {
    private const val GAMBAR = "miui.focus.pic_nempel"
    private const val LANGKAH_REL = 12

    private fun dp(ctx: Context, x: Int) = (x * ctx.resources.displayMetrics.density).toInt()

    /** `tidak`: bukan HP dengan notifikasi fokus. `dilarang`: ada, tetapi sistem belum mengizinkan app ini. */
    fun keadaan(ctx: Context): String {
        if (Build.VERSION.SDK_INT < 26 || listOf("xiaomi", "redmi", "poco").none { Build.MANUFACTURER.equals(it, true) || Build.BRAND.equals(it, true) }) return "tidak"
        val protokol = Settings.System.getInt(ctx.contentResolver, "notification_focus_protocol", 0)
        if (protokol <= 0 && !pulauSistem()) return "tidak"
        // Penyedia ini tidak ada di semua versi; yang tidak bisa ditanya dianggap boleh.
        val boleh = runCatching {
            ctx.contentResolver.call(Uri.parse("content://miui.statusbar.notification.public"), "canShowFocus", null, Bundle().apply { putString("package", ctx.packageName) })?.getBoolean("canShowFocus", true)
        }.getOrNull()
        return if (boleh == false) "dilarang" else "boleh"
    }

    private fun pulauSistem() = runCatching {
        Class.forName("android.os.SystemProperties").getDeclaredMethod("getBoolean", String::class.java, Boolean::class.javaPrimitiveType).invoke(null, "persist.sys.feature.island", false) as Boolean
    }.getOrDefault(false)

    private fun sembunyikan(ctx: Context) = ctx.getSystemService(KeyguardManager::class.java).isDeviceSecure && Settings.Secure.getInt(ctx.contentResolver, "lock_screen_allow_private_notifications", 1) == 0

    /** Yang tampil di island dan layar kunci tidak boleh lebih banyak daripada yang boleh dilihat tanpa membuka HP. */
    private fun tutupi(ctx: Context) = ctx.getSystemService(KeyguardManager::class.java).let { it.isKeyguardLocked && it.isDeviceSecure }

    /**
     * Menempelkan island ke notifikasi yang sudah jadi. [aksi] membuat tujuan satu tombol yang menjawab; tombol tanpa
     * `id` membuka [buka].
     */
    fun tempel(ctx: Context, n: Notification, x: Map<*, *>, buka: PendingIntent, aksi: (Map<*, *>) -> PendingIntent) {
        val umum = mapOf("bentuk" to x["bentuk"], "judul" to ctx.getString(R.string.app), "langkah" to x["publik"], "publik" to x["publik"], "pil" to x["pil"], "warna" to x["warna"], "tetap" to x["tetap"], "mulai" to x["mulai"])
        val isi = if (tutupi(ctx)) umum else x
        // Panel notifikasi juga tampil di layar kunci. Yang menyembunyikan isi di sana mendapat kartu tanpa isi.
        val panel = if (sembunyikan(ctx)) umum else isi
        n.extras.putString("miui.focus.param.custom", param(isi).toString())
        n.extras.putParcelable("miui.focus.rv", kartu(ctx, panel, false, buka, aksi))
        n.extras.putParcelable("miui.focus.rvNight", kartu(ctx, panel, true, buka, aksi))
        // Island selalu hitam, apa pun tema HP.
        n.extras.putParcelable("miui.focus.rv.island.expand", kartu(ctx, isi, true, buka, aksi))
        val gambar = frame(isi).second[0]
        n.extras.putBundle("miui.focus.pics", Bundle().apply { putParcelable(GAMBAR, Icon.createWithResource(ctx, gambar)) })
    }

    private fun frame(x: Map<*, *>) = PulauGambar.nempel[x["bentuk"]] ?: PulauGambar.nempel.getValue("kerja")

    private fun kartu(ctx: Context, x: Map<*, *>, gelap: Boolean, buka: PendingIntent, aksi: (Map<*, *>) -> PendingIntent) = RemoteViews(ctx.packageName, R.layout.pulau_kartu).apply {
        fun warna(siang: Int, malam: Int) = ctx.getColor(if (gelap) malam else siang)
        val teks = warna(R.color.pulau_teks_siang, R.color.pulau_teks_malam)
        val redup = warna(R.color.pulau_redup_siang, R.color.pulau_redup_malam)
        setInt(R.id.pulau_kartu, "setBackgroundResource", if (gelap) R.drawable.pulau_latar_malam else R.drawable.pulau_latar_siang)

        val bentuk = frame(x).let { if (gelap) it.second else it.first }
        // Sama dengan di dalam app: data masuk bergantian gambar, bertanya melompat, selebihnya mengayun setengah piksel.
        val naik = when (x["bentuk"]) { "kerja" -> 0; "tanya" -> 4; else -> 2 }
        removeAllViews(R.id.pulau_nempel)
        fun tambah(gambar: Int, atas: Int, bawah: Int) = addView(R.id.pulau_nempel, RemoteViews(ctx.packageName, R.layout.pulau_nempel).apply {
            setImageViewResource(R.id.pulau_frame, gambar)
            setViewPadding(R.id.pulau_frame, 0, dp(ctx, atas), 0, dp(ctx, bawah))
        })
        if (naik == 0) {
            for (g in bentuk) tambah(g, 0, 0)
        } else {
            tambah(bentuk[0], naik, 0)
            tambah(bentuk[0], 0, naik)
        }
        setInt(R.id.pulau_nempel, "setFlipInterval", when (x["bentuk"]) { "kerja" -> 260; "tanya" -> 420; else -> 520 })

        setTextViewText(R.id.pulau_judul, x["judul"] as? String ?: "")
        setTextColor(R.id.pulau_judul, teks)
        setTextViewText(R.id.pulau_langkah, x["langkah"] as? String ?: "")
        setTextColor(R.id.pulau_langkah, when (x["warna"]) {
            "tanya" -> warna(R.color.pulau_tanya_siang, R.color.pulau_tanya_malam)
            "berhasil" -> warna(R.color.pulau_berhasil_siang, R.color.pulau_berhasil_malam)
            "gagal" -> warna(R.color.pulau_gagal_siang, R.color.pulau_gagal_malam)
            else -> redup
        })

        val mulai = (x["mulai"] as? Number)?.toLong()
        setViewVisibility(R.id.pulau_jam, if (mulai == null) View.GONE else View.VISIBLE)
        if (mulai != null) {
            setTextColor(R.id.pulau_jam, redup)
            setChronometer(R.id.pulau_jam, SystemClock.elapsedRealtime() - (System.currentTimeMillis() - mulai).coerceAtLeast(0), null, true)
        }

        val perintah = x["perintah"] as? String
        setViewVisibility(R.id.pulau_perintah, if (perintah.isNullOrEmpty()) View.GONE else View.VISIBLE)
        if (!perintah.isNullOrEmpty()) {
            setTextViewText(R.id.pulau_perintah, perintah)
            setTextColor(R.id.pulau_perintah, teks)
            setInt(R.id.pulau_perintah, "setBackgroundResource", if (gelap) R.drawable.pulau_kotak_malam else R.drawable.pulau_kotak_siang)
        }

        val jalan = x["rel"] == true
        setViewVisibility(R.id.pulau_rel, if (jalan) View.VISIBLE else View.GONE)
        removeAllViews(R.id.pulau_rel)
        if (jalan) {
            setInt(R.id.pulau_rel, "setBackgroundColor", warna(R.color.pulau_tombol_siang, R.color.pulau_tombol_malam))
            // Komet mengalir dari kiri ke kanan: gambar yang sama, ruang kirinya bertambah tiap langkah.
            val lebar = ctx.resources.configuration.screenWidthDp.coerceAtMost(420) - 72
            for (i in 0 until LANGKAH_REL) addView(R.id.pulau_rel, RemoteViews(ctx.packageName, R.layout.pulau_rel).apply {
                setImageViewResource(R.id.pulau_frame, R.drawable.pulau_komet)
                setInt(R.id.pulau_frame, "setColorFilter", warna(R.color.pulau_aksi_siang, R.color.pulau_aksi_malam))
                setViewPadding(R.id.pulau_frame, dp(ctx, lebar * i / LANGKAH_REL), 0, 0, 0)
            })
        }

        val tombol = (x["tombol"] as? List<*>).orEmpty().filterIsInstance<Map<*, *>>().take(2)
        setViewVisibility(R.id.pulau_bawah, if (tombol.isEmpty()) View.GONE else View.VISIBLE)
        listOf(R.id.pulau_tombol_1, R.id.pulau_tombol_2).forEachIndexed { i, id ->
            val t = tombol.getOrNull(i)
            setViewVisibility(id, if (t == null) View.GONE else View.VISIBLE)
            if (t == null) return@forEachIndexed
            setTextViewText(id, t["label"] as String)
            val (latar, tulisan) = when (t["gaya"]) {
                "tanya" -> (if (gelap) R.drawable.pulau_pil_tanya_malam else R.drawable.pulau_pil_tanya_siang) to warna(R.color.pulau_ditanya_siang, R.color.pulau_ditanya_malam)
                "aksi" -> (if (gelap) R.drawable.pulau_pil_aksi_malam else R.drawable.pulau_pil_aksi_siang) to warna(R.color.pulau_diaksi_siang, R.color.pulau_diaksi_malam)
                else -> (if (gelap) R.drawable.pulau_pil_malam else R.drawable.pulau_pil_siang) to teks
            }
            setInt(id, "setBackgroundResource", latar)
            setTextColor(id, tulisan)
            setOnClickPendingIntent(id, if (t["id"] == null) buka else aksi(t))
        }
    }

    private fun param(x: Map<*, *>): JSONObject {
        val tetap = x["tetap"] == true
        val tanya = x["warna"] == "tanya"
        val publik = x["publik"] as? String ?: ""
        val pil = x["pil"] as? String
        val mulai = (x["mulai"] as? Number)?.toLong()
        val gambar = JSONObject().put("type", 1).put("pic", GAMBAR)
        val besar = JSONObject().put("imageTextInfoLeft", JSONObject().put("type", 1).put("picInfo", gambar))
        if (pil == null && mulai != null) {
            val kini = System.currentTimeMillis()
            // timerType 1 = menghitung maju sejak timerWhen.
            besar.put("sameWidthDigitInfo", JSONObject().put("timerInfo", JSONObject().put("timerType", 1).put("timerWhen", mulai.coerceAtMost(kini)).put("timerSystemCurrent", kini).put("timerTotal", 0)))
        } else {
            besar.put("imageTextInfoRight", JSONObject().put("type", 2).put("textInfo", JSONObject().put("title", (pil ?: "").take(12))))
        }
        return JSONObject()
            .put("protocol", 1)
            .put("ticker", publik)
            .put("aodTitle", publik)
            .put("aodPic", GAMBAR)
            .put("business", if (tetap) "countdown" else "progress")
            .put("updatable", true)
            .put("enableFloat", !tetap)
            .put("islandFirstFloat", !tetap)
            .put("param_island", JSONObject()
                .put("islandProperty", 1)
                .put("islandOrder", true)
                .put("expandedTime", if (tanya) 30 else 6)
                .put("islandTimeout", if (tetap) 43_200 else if (tanya) 600 else 60)
                .put("highlightColor", when (x["warna"]) { "tanya" -> "#FFB14A"; "berhasil" -> "#4ADE9C"; "gagal" -> "#FF7A85"; else -> "#5F5CF5" })
                .put("bigIslandArea", besar)
                .put("smallIslandArea", JSONObject().put("picInfo", gambar)))
    }

    // --- coba dari pengaturan ---

    private const val COBA = "pulau-coba"
    private val utama = Handler(Looper.getMainLooper())

    /** Memutar contoh setiap keadaan, supaya pengguna bisa melihat island di HP-nya tanpa menjalankan agent. */
    fun coba(ctx: Context, langkah: List<*>) {
        val app = ctx.applicationContext
        utama.removeCallbacksAndMessages(COBA)
        langkah.filterIsInstance<Map<*, *>>().forEachIndexed { i, x ->
            utama.postAtTime({ Kabar.contoh(app, x) }, COBA, SystemClock.uptimeMillis() + i * 4_500L)
        }
        utama.postAtTime({ Kabar.tutupContoh(app) }, COBA, SystemClock.uptimeMillis() + langkah.size * 4_500L + 4_000)
    }
}
