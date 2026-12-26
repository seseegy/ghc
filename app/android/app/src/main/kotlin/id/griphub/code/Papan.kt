package id.griphub.code

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject

/** Widget di layar utama HP. Isinya ditulis sisi Dart (`keadaan/papan.dart`) dan disimpan, jadi tetap ada setelah app ditutup. */
class Papan : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, m: AppWidgetManager, id: IntArray) = m.updateAppWidget(id, tampilan(ctx))

    companion object {
        private fun simpanan(ctx: Context) = ctx.getSharedPreferences("papan", Context.MODE_PRIVATE)

        fun isi(ctx: Context, x: Map<*, *>) {
            simpanan(ctx).edit().putString("isi", JSONObject(x).toString()).apply()
            val m = AppWidgetManager.getInstance(ctx) ?: return
            val id = m.getAppWidgetIds(ComponentName(ctx, Papan::class.java))
            if (id.isNotEmpty()) m.updateAppWidget(id, tampilan(ctx, JSONObject(x)))
        }

        /** Android menampilkan pertanyaannya sendiri. False kalau layar utamanya tidak mendukung. */
        fun pasang(ctx: Context): Boolean {
            if (Build.VERSION.SDK_INT < 26) return false
            val m = AppWidgetManager.getInstance(ctx) ?: return false
            return m.isRequestPinAppWidgetSupported && m.requestPinAppWidget(ComponentName(ctx, Papan::class.java), null, null)
        }

        private fun ke(ctx: Context, kunci: String, nilai: String): PendingIntent {
            val i = Intent(ctx, MainActivity::class.java).setAction(Intent.ACTION_MAIN).setData(Uri.fromParts(kunci, nilai, null)).putExtra(kunci, nilai).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            return PendingIntent.getActivity(ctx, 1, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }

        private fun tampilan(ctx: Context, baru: JSONObject? = null): RemoteViews {
            val x = baru ?: runCatching { JSONObject(simpanan(ctx).getString("isi", "{}")!!) }.getOrDefault(JSONObject())
            val v = RemoteViews(ctx.packageName, R.layout.papan)
            v.setTextViewText(R.id.judul, x.optString("judul").ifEmpty { ctx.getString(R.string.app) })
            v.setTextViewText(R.id.keterangan, x.optString("ket").ifEmpty { ctx.getString(R.string.papan_isi) })
            v.setOnClickPendingIntent(R.id.papan, ke(ctx, "pintasan", "buka"))
            v.setOnClickPendingIntent(R.id.tambah, ke(ctx, "pintasan", "baru"))
            val baris = x.optJSONArray("baris") ?: JSONArray()
            for ((i, id) in listOf(R.id.baris1, R.id.baris2, R.id.baris3).withIndex()) {
                val b = baris.optJSONObject(i)
                v.setViewVisibility(id, if (b == null) View.GONE else View.VISIBLE)
                if (b == null) continue
                v.setTextViewText(id, b.getString("teks"))
                v.setOnClickPendingIntent(id, ke(ctx, "chat", b.getString("chat")))
            }
            return v
        }
    }
}
