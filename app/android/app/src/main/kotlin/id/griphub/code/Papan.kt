package id.griphub.code

import android.app.Activity
import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.SizeF
import android.widget.RemoteViews
import org.json.JSONObject

/*
 * Widget di layar utama HP. Satu kelas per widget, karena Android mengenalnya dari nama kelasnya. Isinya ditulis sisi
 * Dart (`keadaan/papan.dart`) dan disimpan, jadi tetap ada setelah app ditutup; yang menggambar `PapanLukis.kt`.
 */
abstract class SatuPapan : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, m: AppWidgetManager, id: IntArray) {
        id.forEach { IsiPapan.gambar(ctx, it) }
        IsiPapan.jadwalkan(ctx)
        IsiPapan.kabari()
    }

    override fun onAppWidgetOptionsChanged(ctx: Context, m: AppWidgetManager, id: Int, o: Bundle) = IsiPapan.gambar(ctx, id)

    override fun onDeleted(ctx: Context, id: IntArray) {
        IsiPapan.lupakan(ctx, id)
        IsiPapan.kabari()
    }
}

/** Chat aktif. Nama kelasnya tidak boleh berubah: widget yang sudah terpasang sejak versi lama memakainya. */
class Papan : SatuPapan()
class PapanIzin : SatuPapan()
class PapanTulis : SatuPapan()
class PapanPantau : SatuPapan()
class PapanNempel : SatuPapan()
class PapanAktivitas : SatuPapan()
class PapanKredit : SatuPapan()
class PapanServer : SatuPapan()
class PapanProyek : SatuPapan()

object IsiPapan {
    private val kelas = linkedMapOf(
        "chat" to Papan::class.java, "izin" to PapanIzin::class.java, "tulis" to PapanTulis::class.java, "pantau" to PapanPantau::class.java, "nempel" to PapanNempel::class.java, //
        "aktivitas" to PapanAktivitas::class.java, "kredit" to PapanKredit::class.java, "server" to PapanServer::class.java, "proyek" to PapanProyek::class.java,
    )

    /** Isi yang lebih tua dari ini tidak lagi ditampilkan seolah masih berlaku. */
    const val BASI = 5 * 60_000L

    /** Setelah ditolak, tombolnya hilang selama ini, supaya tekanan kedua tidak menolak izin berikutnya. */
    const val JEDA_TOLAK = 6_000L

    /** Penolakan atau pembaruan yang tidak kunjung dijawab sisi Dart dianggap tidak terjadi. */
    const val TUNGGU = 45_000L

    private fun simpanan(ctx: Context) = ctx.getSharedPreferences("papan", Context.MODE_PRIVATE)
    private fun json(s: String?) = runCatching { JSONObject(s ?: "") }.getOrNull()

    /** Null kalau app belum pernah menulisnya sejak dipasang atau diperbarui. */
    fun baca(ctx: Context) = json(simpanan(ctx).getString("isi2", null))
    fun aturan(ctx: Context, id: Int) = json(simpanan(ctx).getString("atur:$id", null))
    fun jenis(ctx: Context, id: Int): String? {
        val nama = AppWidgetManager.getInstance(ctx)?.getAppWidgetInfo(id)?.provider?.className ?: return null
        return kelas.entries.firstOrNull { it.value.name == nama }?.key
    }

    private fun semua(ctx: Context): Map<Int, String> {
        val m = AppWidgetManager.getInstance(ctx) ?: return emptyMap()
        return kelas.flatMap { (j, k) -> m.getAppWidgetIds(ComponentName(ctx, k)).map { it to j } }.toMap()
    }

    // --- dari sisi Dart ---

    fun isi(ctx: Context, x: Map<*, *>) {
        val j = JSONObject(x)
        val s = simpanan(ctx).edit().remove("isi").putString("isi2", j.toString()).remove("memperbarui")
        // Yang ditolak sudah diurus: diterima server, gagal terkirim, atau pertanyaannya sudah tidak ada.
        val tolak = json(simpanan(ctx).getString("tolak", null))
        if (tolak != null && (j.optString("usai") == tolak.optString("q") || j.optJSONObject("ditolak")?.optString("q") == tolak.optString("q") || j.optJSONObject("izin")?.optString("q") != tolak.optString("q"))) s.remove("tolak")
        s.apply()
        gambarSemua(ctx)
    }

    fun gambarSemua(ctx: Context) {
        semua(ctx).keys.forEach { gambar(ctx, it) }
        jadwalkan(ctx)
    }

    /** Yang terpasang: nomor, jenis, dan pilihan setiap widget. */
    fun terpasang(ctx: Context): List<Map<String, Any?>> = semua(ctx).map { (id, j) -> mapOf("id" to id, "jenis" to j, "atur" to simpanan(ctx).getString("atur:$id", null)) }

    fun atur(ctx: Context, id: Int, atur: String) {
        simpanan(ctx).edit().putString("atur:$id", atur).apply()
        gambar(ctx, id)
        kabari()
    }

    fun lupakan(ctx: Context, id: IntArray) = simpanan(ctx).edit().also { s -> id.forEach { s.remove("atur:$it") } }.apply()

    fun bisa(ctx: Context) = Build.VERSION.SDK_INT >= 26 && AppWidgetManager.getInstance(ctx)?.isRequestPinAppWidgetSupported == true

    /** Android menampilkan pertanyaannya sendiri. False kalau layar utamanya tidak mendukung. */
    fun pasang(ctx: Context, jenis: String, atur: String?): Boolean {
        if (!bisa(ctx)) return false
        // Beberapa layar utama tetap membuka layar pilihan setelah ini; isinya sudah dipilih, jadi diingat sebentar.
        simpanan(ctx).edit().putString("dipasang", JSONObject().put("jenis", jenis).put("atur", atur).put("pada", System.currentTimeMillis()).toString()).apply()
        val i = Intent(ctx, PenerimaPapan::class.java).setAction("terpasang").setData(Uri.fromParts("papan", "$jenis/${System.nanoTime()}", null)).putExtra("atur", atur)
        // Android menambahkan nomor widgetnya ke dalam intent ini, jadi harus bisa diubah.
        val p = PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
        return AppWidgetManager.getInstance(ctx).requestPinAppWidget(ComponentName(ctx, kelas.getValue(jenis)), null, p)
    }

    /** Pilihan yang baru saja dibuat di app untuk widget jenis ini, sekali pakai. */
    fun baruDipasang(ctx: Context, jenis: String?): String? {
        val x = json(simpanan(ctx).getString("dipasang", null)) ?: return null
        if (x.optString("jenis") != jenis || System.currentTimeMillis() - x.optLong("pada") > 120_000) return null
        simpanan(ctx).edit().remove("dipasang").apply()
        return x.optString("atur").ifEmpty { null }
    }

    /** Layar pilihan yang dibuka layar utama tepat setelah app mengisi widget ini tidak perlu bertanya lagi. */
    fun ingatBaru(ctx: Context, id: Int) = simpanan(ctx).edit().putString("baru", JSONObject().put("id", id).put("pada", System.currentTimeMillis()).toString()).apply()
    fun baruDiisi(ctx: Context, id: Int) = json(simpanan(ctx).getString("baru", null))?.let { it.optInt("id") == id && System.currentTimeMillis() - it.optLong("pada") in 0..15_000 } == true

    /** Sisi Dart mengumpulkan hanya yang dipakai widget yang terpasang. Kalau app tidak berjalan, ia menanyakannya sendiri nanti. */
    fun kabari() = Jembatan.kabariKalauHidup(mapOf("papan" to "berubah"))

    // --- ditekan ---

    fun ditolak(ctx: Context, chat: String, q: String) {
        val kode = baca(ctx)?.optJSONObject("izin")?.optString("kode") ?: ""
        simpanan(ctx).edit().putString("tolak", JSONObject().put("q", q).put("chat", chat).put("kode", kode).put("pada", System.currentTimeMillis()).toString()).apply()
        gambarSemua(ctx)
    }

    fun menolak(ctx: Context, kini: Long) = json(simpanan(ctx).getString("tolak", null))?.takeIf { kini - it.optLong("pada") in 0 until TUNGGU }

    fun segarkan(ctx: Context) {
        simpanan(ctx).edit().putLong("memperbarui", System.currentTimeMillis()).apply()
        gambarSemua(ctx)
    }

    fun memperbarui(ctx: Context, kini: Long) = kini - simpanan(ctx).getLong("memperbarui", 0) in 0 until TUNGGU

    // --- menggambar ---

    fun gambar(ctx: Context, id: Int) {
        val m = AppWidgetManager.getInstance(ctx) ?: return
        val jenis = jenis(ctx, id) ?: return
        val o = m.getAppWidgetOptions(id)
        val lukis = PapanLukis(ctx, jenis, id, baca(ctx), aturan(ctx, id))
        fun ukur(k: String, bawaan: Int) = o.getInt(k).takeIf { it > 0 } ?: bawaan
        val info = m.getAppWidgetInfo(id)
        val rapat = ctx.resources.displayMetrics.density
        val (w, h) = (info.minWidth / rapat).toInt() to (info.minHeight / rapat).toInt()
        @Suppress("DEPRECATION")
        val ukuran = if (Build.VERSION.SDK_INT >= 31) o.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES).orEmpty() else emptyList()
        val v = if (Build.VERSION.SDK_INT >= 31 && ukuran.isNotEmpty()) {
            RemoteViews(ukuran.distinct().take(4).associateWith { lukis.lukis(it.width, it.height) })
        } else {
            // Tegak: selebar yang tersempit dan setinggi yang tertinggi. Mendatar sebaliknya.
            val tegak = lukis.lukis(ukur(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, w).toFloat(), ukur(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, h).toFloat())
            val datar = lukis.lukis(ukur(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, w).toFloat(), ukur(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, h).toFloat())
            RemoteViews(datar, tegak)
        }
        m.updateAppWidget(id, v)
    }

    /**
     * Waktu tetap berjalan setelah app ditutup: isinya menjadi basi, lalu umurnya bertambah. Jamnya tidak membangunkan HP,
     * dan jaraknya memanjang, jadi hampir tidak memakai baterai.
     */
    fun jadwalkan(ctx: Context) {
        val a = ctx.getSystemService(AlarmManager::class.java)
        val p = PendingIntent.getBroadcast(ctx, 0, Intent(ctx, PenerimaPapan::class.java).setAction("waktu"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val x = baca(ctx)
        if (x == null || semua(ctx).isEmpty()) return a.cancel(p)
        val kini = System.currentTimeMillis()
        val umur = (kini - x.optLong("pada")).coerceAtLeast(0)
        val lagi = when {
            umur < BASI -> BASI - umur + 1_000
            umur < 15 * 60_000 -> 2 * 60_000L
            umur < 60 * 60_000 -> 5 * 60_000L
            else -> 6 * 3600_000L
        }
        a.set(AlarmManager.RTC, kini + lagi, p)
        // Kartu "Sudah ditolak" dan "Memperbarui" berganti sendiri selama prosesnya masih hidup.
        val tolak = x.optJSONObject("ditolak")?.optLong("pada") ?: 0
        utama.removeCallbacksAndMessages(null)
        val sebentar = listOf(tolak + JEDA_TOLAK, simpanan(ctx).getLong("memperbarui", 0) + TUNGGU, (json(simpanan(ctx).getString("tolak", null))?.optLong("pada") ?: 0) + TUNGGU).filter { it > kini }.minOrNull()
        if (sebentar != null) utama.postDelayed({ gambarSemua(ctx.applicationContext) }, sebentar - kini + 200)
    }

    private val utama = Handler(Looper.getMainLooper())
}

/** Jam, tombol perbarui, dan kabar bahwa widget dari app sudah terpasang. */
class PenerimaPapan : BroadcastReceiver() {
    override fun onReceive(ctx: Context, i: Intent) {
        when (i.action) {
            "waktu" -> IsiPapan.gambarSemua(ctx)
            "terpasang" -> {
                val id = i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0)
                IsiPapan.baruDipasang(ctx, IsiPapan.jenis(ctx, id))
                val atur = i.getStringExtra("atur")
                if (id != 0 && atur != null) {
                    IsiPapan.ingatBaru(ctx, id)
                    IsiPapan.atur(ctx, id, atur)
                } else {
                    IsiPapan.kabari()
                }
            }
            "segarkan" -> {
                IsiPapan.segarkan(ctx)
                // Prosesnya dijaga selama menyambung; sisi Dart yang menghentikannya.
                PenjagaKerja.atur(ctx, true, ctx.getString(R.string.app), ctx.getString(R.string.papan_memperbarui))
                Jembatan.siapkan(ctx.applicationContext)
                Jembatan.aksi(mapOf("papan" to "segarkan"))
            }
        }
    }
}

/**
 * Dibuka layar utama HP saat widget dipasang dari daftar widget, atau diatur ulang. Pilihannya di app, yang layarnya hanya
 * satu, jadi widgetnya langsung diterima dan layar pilihannya dibuka di sana.
 */
class AturWidget : Activity() {
    override fun onCreate(simpan: Bundle?) {
        super.onCreate(simpan)
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0)
        val jenis = if (id == 0) null else IsiPapan.jenis(this, id)
        if (jenis == null) {
            setResult(RESULT_CANCELED)
            return finish()
        }
        setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
        val sudah = IsiPapan.baruDipasang(this, jenis)
        if (sudah != null) IsiPapan.atur(this, id, sudah) else if (!IsiPapan.baruDiisi(this, id)) startActivity(PapanLukis.ke(this, "atur:$id:$jenis"))
        finish()
    }
}
