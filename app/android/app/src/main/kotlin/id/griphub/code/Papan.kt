package id.griphub.code

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.text.SpannableString
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject

/**
 * Widget di layar utama HP (Draf 6).
 * - Warna mengikuti token app (terang/gelap) dari `res/values/warna.xml` dan `res/values-night/warna.xml`.
 * - Status berupa titik berwarna (`tanya`, `tautan`, `berhasil`, `gagal`), bukan karakter teks polos.
 * - Mode rahasia (kunci app menyala) menghilangkan judul chat dan proyek.
 * - Bila data lebih tua dari 5 menit, tampil keterangan "diperbarui X mnt lalu".
 */
class Papan : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, m: AppWidgetManager, id: IntArray) = m.updateAppWidget(id, tampilan(ctx))

    companion object {
        private const val STALE_MS = 5 * 60_000L
        private fun simpanan(ctx: Context) = ctx.getSharedPreferences("papan", Context.MODE_PRIVATE)

        fun isi(ctx: Context, x: Map<*, *>) {
            val data = JSONObject(x).apply {
                if (!has("at")) put("at", System.currentTimeMillis())
            }
            simpanan(ctx).edit().putString("isi", data.toString()).apply()
            val m = AppWidgetManager.getInstance(ctx) ?: return
            val id = m.getAppWidgetIds(ComponentName(ctx, Papan::class.java))
            if (id.isNotEmpty()) m.updateAppWidget(id, tampilan(ctx, data))
            WidgetUmum.segarkanSemua(ctx, x)
        }

        /** Android menampilkan pertanyaannya sendiri. False kalau layar utamanya tidak mendukung. */
        fun pasang(ctx: Context): Boolean {
            if (Build.VERSION.SDK_INT < 26) return false
            val m = AppWidgetManager.getInstance(ctx) ?: return false
            return m.isRequestPinAppWidgetSupported && m.requestPinAppWidget(ComponentName(ctx, Papan::class.java), null, null)
        }

        private fun ke(ctx: Context, kunci: String, nilai: String): PendingIntent {
            val i = Intent(ctx, MainActivity::class.java)
                .setAction(Intent.ACTION_MAIN)
                .setData(Uri.fromParts(kunci, nilai, null))
                .putExtra(kunci, nilai)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            return PendingIntent.getActivity(ctx, (kunci + nilai).hashCode(), i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }

        private fun barisBerwarna(ctx: Context, teks: String, state: String): CharSequence {
            val colorRes = when (state) {
                "waiting" -> R.color.tanya
                "running", "queued" -> R.color.tautan
                "cut", "failed" -> R.color.gagal
                else -> R.color.berhasil
            }
            val cleaned = teks.replace(Regex("^[?…×✓]\\s+"), "")
            val label = "●  $cleaned"
            return SpannableString(label).apply {
                setSpan(ForegroundColorSpan(ctx.getColor(colorRes)), 0, 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
        }

        private fun tampilan(ctx: Context, baru: JSONObject? = null): RemoteViews {
            val x = baru ?: runCatching { JSONObject(simpanan(ctx).getString("isi", "{}")!!) }.getOrDefault(JSONObject())
            val rahasia = Jembatan.rahasia || x.optBoolean("rahasia", false)
            val v = RemoteViews(ctx.packageName, R.layout.papan)
            v.setTextViewText(R.id.judul, if (rahasia) ctx.getString(R.string.app) else x.optString("judul").ifEmpty { ctx.getString(R.string.app) })
            v.setTextViewText(R.id.keterangan, x.optString("ket").ifEmpty { ctx.getString(R.string.papan_isi) })
            v.setOnClickPendingIntent(R.id.papan, ke(ctx, "pintasan", "buka"))
            v.setOnClickPendingIntent(R.id.tambah, ke(ctx, "pintasan", "baru"))

            val baris = if (rahasia) JSONArray() else (x.optJSONArray("baris") ?: JSONArray())
            for ((i, id) in listOf(R.id.baris1, R.id.baris2, R.id.baris3).withIndex()) {
                val b = baris.optJSONObject(i)
                v.setViewVisibility(id, if (b == null) View.GONE else View.VISIBLE)
                if (b == null) continue
                v.setTextViewText(id, barisBerwarna(ctx, b.optString("teks"), b.optString("state", "done")))
                v.setOnClickPendingIntent(id, ke(ctx, "chat", b.getString("chat")))
            }

            val at = x.optLong("at", 0L)
            val age = if (at > 0L) System.currentTimeMillis() - at else 0L
            if (age > STALE_MS) {
                val mnt = maxOf(5L, age / 60_000L)
                v.setViewVisibility(R.id.segar, View.VISIBLE)
                v.setTextViewText(R.id.segar, "diperbarui $mnt mnt lalu")
            } else {
                v.setViewVisibility(R.id.segar, View.GONE)
            }
            return v
        }
    }
}
