package id.griphub.code

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject

/**
 * Widget tambahan (Draf 6, Widget 2–9).
 * Semuanya memakai token warna `res/values/warna.xml` dan `res/values-night/warna.xml` (+ Material You `values-v31`),
 * menghormati mode rahasia (`Jembatan.rahasia`), dan menampilkan kesegaran bila basi > 5 menit.
 */
object WidgetUmum {
    private const val STALE_MS = 5 * 60_000L

    fun prefs(ctx: Context) = ctx.getSharedPreferences("widgets", Context.MODE_PRIVATE)

    fun simpan(ctx: Context, kunci: String, isi: JSONObject) {
        if (!isi.has("at")) isi.put("at", System.currentTimeMillis())
        prefs(ctx).edit().putString(kunci, isi.toString()).apply()
    }

    fun baca(ctx: Context, kunci: String): JSONObject =
        runCatching { JSONObject(prefs(ctx).getString(kunci, "{}")!!) }.getOrDefault(JSONObject())

    fun buka(ctx: Context, kunci: String, nilai: String): PendingIntent {
        val i = Intent(ctx, MainActivity::class.java)
            .setAction(Intent.ACTION_MAIN)
            .setData(Uri.fromParts(kunci, nilai, null))
            .putExtra(kunci, nilai)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(ctx, ("w_" + kunci + nilai).hashCode(), i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    fun ringkas(ctx: Context, judul: String, isi: String, at: Long, tujuan: String = "buka"): RemoteViews {
        val v = RemoteViews(ctx.packageName, R.layout.widget_ringkas)
        v.setTextViewText(R.id.judul, judul)
        v.setTextViewText(R.id.isi, isi)
        v.setOnClickPendingIntent(R.id.akar, buka(ctx, "pintasan", tujuan))
        val age = if (at > 0L) System.currentTimeMillis() - at else 0L
        if (age > STALE_MS) {
            v.setViewVisibility(R.id.segar, View.VISIBLE)
            v.setTextViewText(R.id.segar, "diperbarui ${maxOf(5L, age / 60_000L)} mnt lalu")
        } else {
            v.setViewVisibility(R.id.segar, View.GONE)
        }
        return v
    }

    /** Menggambar grafik aktivitas 20 minggu × 7 hari sebagai Bitmap ringan. */
    fun gambarAktivitas(ctx: Context, levels: IntArray): Bitmap {
        val cols = 20
        val rows = 7
        val cell = 14
        val gap = 4
        val w = cols * (cell + gap) + gap
        val h = rows * (cell + gap) + gap
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        val kosong = ctx.getColor(R.color.tombol)
        val penuh = ctx.getColor(R.color.berhasil)
        fun campur(t: Float): Int {
            val a = 255
            val r = (((kosong shr 16) and 0xFF) * (1 - t) + ((penuh shr 16) and 0xFF) * t).toInt()
            val g = (((kosong shr 8) and 0xFF) * (1 - t) + ((penuh shr 8) and 0xFF) * t).toInt()
            val b = ((kosong and 0xFF) * (1 - t) + (penuh and 0xFF) * t).toInt()
            return (a shl 24) or (r shl 16) or (g shl 8) or b
        }
        for (col in 0 until cols) {
            for (row in 0 until rows) {
                val idx = col * rows + row
                val lvl = if (idx < levels.size) levels[idx] else 0
                p.color = when (lvl) {
                    1 -> campur(0.30f)
                    2 -> campur(0.55f)
                    3 -> campur(0.80f)
                    4 -> penuh
                    else -> kosong
                }
                val x = (gap + col * (cell + gap)).toFloat()
                val y = (gap + row * (cell + gap)).toFloat()
                c.drawRoundRect(RectF(x, y, x + cell, y + cell), 3f, 3f, p)
            }
        }
        return bmp
    }

    /** Menyimpan data widget aktivitas 20 minggu lalu menyegarkan widgetnya. */
    fun simpanAktivitas(ctx: Context, x: Map<*, *>) {
        val raw = x["levels"] as? List<*>
        val arr = JSONArray()
        if (raw != null) {
            for (v in raw) arr.put((v as? Number)?.toInt() ?: 0)
        }
        simpan(ctx, "aktivitas", JSONObject().apply {
            put("levels", arr)
            put("thisWeek", (x["thisWeek"] as? Number)?.toInt() ?: 0)
        })
        segarkanKelas(ctx, WidgetAktivitas::class.java)
    }

    /** Menyimpan ringkasan kredit untuk widget (kosongkan saldo saat kunci app menyala atau saldo tidak diketahui). */
    fun simpanKredit(ctx: Context, x: Map<*, *>) {
        val isi = JSONObject()
        val rahasia = Jembatan.rahasia || x["rahasia"] == true
        val saldo = x["saldo"]
        if (!rahasia && saldo != null) {
            isi.put("saldo", "$saldo")
            isi.put("hariIni", "${x["hariIni"] ?: "0"}")
            val batas = x["batas"]
            if (batas != null) isi.put("batas", "$batas")
        }
        simpan(ctx, "kredit", isi)
        segarkanKelas(ctx, WidgetKredit::class.java)
    }

    private fun segarkanKelas(ctx: Context, cls: Class<*>) {
        val m = AppWidgetManager.getInstance(ctx) ?: return
        val ids = m.getAppWidgetIds(ComponentName(ctx, cls))
        if (ids.isEmpty()) return
        val intent = Intent(ctx, cls).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE).putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
        ctx.sendBroadcast(intent)
    }

    /** Memperbarui semua widget tambahan setelah data papan berubah. */
    fun segarkanSemua(ctx: Context, x: Map<*, *>) {
        val data = JSONObject(x)
        val papan = data.optJSONArray("baris") ?: JSONArray()
        var hitungMenunggu = 0
        var hitungJalan = 0
        for (i in 0 until papan.length()) {
            when (papan.optJSONObject(i)?.optString("state")) {
                "waiting" -> hitungMenunggu++
                "running", "queued" -> hitungJalan++
            }
        }
        val menunggu = if (data.has("menunggu")) data.optInt("menunggu", 0) else hitungMenunggu
        val jalan = if (data.has("jalan")) data.optInt("jalan", 0) else hitungJalan
        simpan(ctx, "ringkas", JSONObject().apply {
            put("menunggu", menunggu)
            put("jalan", jalan)
            put("judul", data.optString("judul"))
            put("ket", data.optString("ket"))
        })
        for (cls in listOf(
            WidgetIzin::class.java,
            WidgetTulis::class.java,
            WidgetPantau::class.java,
            WidgetNempel::class.java,
            WidgetAktivitas::class.java,
            WidgetKredit::class.java,
            WidgetServer::class.java,
            WidgetProyek::class.java,
        )) {
            segarkanKelas(ctx, cls)
        }
    }
}

class WidgetIzin : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, m: AppWidgetManager, ids: IntArray) {
        val d = WidgetUmum.baca(ctx, "ringkas")
        val n = d.optInt("menunggu", 0)
        val isi = if (n > 0) "$n izin/pertanyaan menunggu" else "Tidak ada yang menunggu"
        m.updateAppWidget(ids, WidgetUmum.ringkas(ctx, "Izin menunggu", isi, d.optLong("at", 0L)))
    }
}

class WidgetTulis : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, m: AppWidgetManager, ids: IntArray) {
        val d = WidgetUmum.baca(ctx, "ringkas")
        m.updateAppWidget(ids, WidgetUmum.ringkas(ctx, "Tulis cepat", "Lanjut apa lagi?", d.optLong("at", 0L), "baru"))
    }
}

class WidgetPantau : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, m: AppWidgetManager, ids: IntArray) {
        val d = WidgetUmum.baca(ctx, "ringkas")
        val rahasia = Jembatan.rahasia
        val judul = if (rahasia) ctx.getString(R.string.app) else d.optString("judul").ifEmpty { "Pantau chat" }
        val isi = if (rahasia) "${d.optInt("jalan", 0)} jalan" else d.optString("ket").ifEmpty { "Tenang" }
        m.updateAppWidget(ids, WidgetUmum.ringkas(ctx, judul, isi, d.optLong("at", 0L)))
    }
}

class WidgetNempel : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, m: AppWidgetManager, ids: IntArray) {
        val d = WidgetUmum.baca(ctx, "ringkas")
        val menunggu = d.optInt("menunggu", 0)
        val jalan = d.optInt("jalan", 0)
        val (res, label) = when {
            menunggu > 0 -> R.drawable.ic_depan to "$menunggu menunggu"
            jalan > 0 -> R.drawable.ic_depan to "$jalan jalan"
            else -> R.drawable.ikon_ngantuk to "Tenang"
        }
        val v = RemoteViews(ctx.packageName, R.layout.widget_bitmap)
        v.setImageViewResource(R.id.gambar, res)
        v.setTextViewText(R.id.isi, label)
        v.setOnClickPendingIntent(R.id.akar, WidgetUmum.buka(ctx, "pintasan", "buka"))
        m.updateAppWidget(ids, v)
    }
}

class WidgetAktivitas : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, m: AppWidgetManager, ids: IntArray) {
        val d = WidgetUmum.baca(ctx, "aktivitas")
        val arr = d.optJSONArray("levels")
        val levels = IntArray(arr?.length() ?: 0) { arr?.optInt(it, 0) ?: 0 }
        val v = RemoteViews(ctx.packageName, R.layout.widget_bitmap)
        v.setImageViewBitmap(R.id.gambar, WidgetUmum.gambarAktivitas(ctx, levels))
        v.setTextViewText(R.id.isi, if (arr == null) "Aktivitas 20 minggu" else "Minggu ini: ${d.optInt("thisWeek", 0)}")
        v.setOnClickPendingIntent(R.id.akar, WidgetUmum.buka(ctx, "pintasan", "buka"))
        m.updateAppWidget(ids, v)
    }
}

class WidgetKredit : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, m: AppWidgetManager, ids: IntArray) {
        val d = WidgetUmum.baca(ctx, "kredit")
        val isi = when {
            Jembatan.rahasia -> "Buka app untuk melihat saldo"
            d.has("saldo") -> "Saldo ${d.optString("saldo")} · Hari ini ${d.optString("hariIni", "0")}"
            else -> "Buka app untuk memuat saldo"
        }
        m.updateAppWidget(ids, WidgetUmum.ringkas(ctx, "Kredit & batas", isi, d.optLong("at", 0L)))
    }
}

class WidgetServer : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, m: AppWidgetManager, ids: IntArray) {
        val d = WidgetUmum.baca(ctx, "ringkas")
        val isi = "${d.optString("ket").ifEmpty { "Status server" }}"
        m.updateAppWidget(ids, WidgetUmum.ringkas(ctx, "Server", isi, d.optLong("at", 0L)))
    }
}

class WidgetProyek : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, m: AppWidgetManager, ids: IntArray) {
        val d = WidgetUmum.baca(ctx, "ringkas")
        m.updateAppWidget(ids, WidgetUmum.ringkas(ctx, "Pintasan proyek", "Ketuk untuk mulai chat baru", d.optLong("at", 0L), "baru"))
    }
}
