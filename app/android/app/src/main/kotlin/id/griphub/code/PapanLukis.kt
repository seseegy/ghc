package id.griphub.code

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/** Warna widget: milik GripHub, dan pasangannya saat pengguna memilih ikut warna HP. Yang berarti sesuatu tidak ikut berubah. */
private enum class Nada(val grip: Int, val hp: Int = grip) {
    LATAR(R.color.papan_latar, R.color.papan_hp_latar), KARTU(R.color.papan_kartu, R.color.papan_hp_kartu), TOMBOL(R.color.papan_tombol, R.color.papan_hp_tombol), //
    TEKS(R.color.papan_teks, R.color.papan_hp_teks), REDUP(R.color.papan_redup, R.color.papan_hp_redup), AKSI(R.color.papan_aksi, R.color.papan_hp_aksi), DIAKSI(R.color.papan_diaksi, R.color.papan_hp_diaksi), //
    TANYA(R.color.papan_tanya), DITANYA(R.color.papan_ditanya), TOLAK(R.color.papan_tolak), JALAN(R.color.papan_jalan), BERHASIL(R.color.papan_berhasil), GAGAL(R.color.papan_gagal), KUNCI(R.color.papan_kunci),
}

/**
 * Menggambar satu widget pada ukuran sebenarnya, dalam dp. Yang kurang penting hilang lebih dulu, jadi yang tersisa tidak
 * terpotong. Semua kalimat berasal dari sisi Dart, supaya bahasanya sama dengan di app.
 */
class PapanLukis(private val ctx: Context, private val jenis: String, private val id: Int, private val x: JSONObject?, private val atur: JSONObject?) {
    private val kini = System.currentTimeMillis()
    private val kata = x?.optJSONObject("kata") ?: JSONObject()
    private val hp = Build.VERSION.SDK_INT >= 31 && x?.optBoolean("hp") == true
    private val rahasia = x?.optBoolean("rahasia") == true
    private val pada = x?.optLong("pada") ?: 0
    private val putus = x?.optLong("putus") ?: 0
    private val basi = kini - pada !in -60_000..IsiPapan.BASI
    private val memperbarui = IsiPapan.memperbarui(ctx, kini)

    /** Huruf yang diperbesar di setelan HP butuh baris yang lebih tinggi. */
    private val huruf = ctx.resources.configuration.fontScale.coerceIn(1f, 2f)

    /** Ukuran widget yang sedang digambar, dan ruang di dalam tepinya. */
    private var lw = 0f
    private var lh = 0f
    private var lebarIsi = 0f
    private var tinggiIsi = 0f

    private fun String.isi(n: Any) = replace("{n}", "$n").replace("{x}", "$n")
    private fun k(nama: String) = kata.optString(nama)
    private fun JSONObject.teks(nama: String) = if (isNull(nama)) "" else optString(nama)
    private fun JSONArray?.daftar(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }

    private fun lama(ms: Long): String {
        val s = ms.coerceAtLeast(0) / 1000
        return when {
            s < 60 -> k("dtk").isi(s)
            s < 3600 -> k("mnt").isi(s / 60)
            s < 86_400 -> k("jam").isi(s / 3600)
            else -> k("hari").isi(s / 86_400)
        }
    }

    private fun jam(ms: Long): String {
        val c = Calendar.getInstance().also { it.timeInMillis = ms }
        return "%02d%s%02d".format(c.get(Calendar.HOUR_OF_DAY), k("titik").ifEmpty { ":" }, c.get(Calendar.MINUTE))
    }

    private fun umur() = if (memperbarui) k("memperbarui") else if (kini - pada < 3600_000) k("lalu").isi(lama(kini - pada)) else if (kini - pada < 86_400_000) k("pada").isi(jam(pada)) else k("lalu").isi(lama(kini - pada))

    // --- mengukur tulisan, supaya yang tidak muat mengecil atau hilang, bukan terpotong ---

    private val kuas = TextPaint(Paint.ANTI_ALIAS_FLAG).also { it.density = ctx.resources.displayMetrics.density }
    private fun kuas(sp: Float, tebal: Boolean) = kuas.also {
        it.textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, ctx.resources.displayMetrics)
        it.typeface = if (tebal) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
    }

    private fun panjang(s: String, sp: Float, tebal: Boolean = false) = if (s.isEmpty()) 0f else kuas(sp, tebal).measureText(s) * 1.02f / ctx.resources.displayMetrics.density + 1.5f
    private fun tinggi(sp: Float) = kuas(sp, false).let { it.fontMetrics.descent - it.fontMetrics.ascent } / ctx.resources.displayMetrics.density + .5f
    private fun jumlahBaris(s: String, sp: Float, tebal: Boolean, lebar: Float): Int {
        val w = ((lebar * .98f - 1) * ctx.resources.displayMetrics.density).toInt().coerceAtLeast(1)
        val l = StaticLayout.Builder.obtain(s, 0, s.length, kuas(sp, tebal), w).setIncludePad(false).setBreakStrategy(Layout.BREAK_STRATEGY_HIGH_QUALITY).build()
        // Kata yang lebih panjang dari barisnya dipotong di tengah, jadi dihitung tidak muat.
        return if (s.split(' ').any { panjang(it, sp, tebal) > lebar }) 99 else l.lineCount
    }

    private fun pas(s: String, lebar: Float, sp: Float, tebal: Boolean, terkecil: Float): Float {
        var x = sp
        while (x > terkecil && panjang(s, x, tebal) > lebar) x -= .5f
        return x
    }

    private fun RemoteViews.muat(v: Int, s: String, lebar: Float, sp: Float, tebal: Boolean, terkecil: Float) = pas(s, lebar, sp, tebal, terkecil).also { if (it < sp) setTextViewTextSize(v, TypedValue.COMPLEX_UNIT_SP, it) }

    /** Potongan terakhir dari kalimat berpisah titik tengah dibuang sampai muat. */
    private fun singkat(s: String, lebar: Float, sp: Float): String {
        var x = s
        while (x.contains(" · ") && panjang(x, sp) > lebar) x = x.substringBeforeLast(" · ")
        return x
    }

    /** Umur isinya, atau cukup "Isi lama" kalau tempatnya sempit. */
    private fun umurPas(lebar: Float, sp: Float = 12f) = umur().let { if (panjang(it, sp) > lebar) k("lama") else it }
    private fun duaMuat(a: Float, b: Float, jarak: Float) = tinggi(a) + jarak + tinggi(b) <= tinggiIsi

    // --- alat ---

    private fun blok(layout: Int) = RemoteViews(ctx.packageName, layout)
    private fun res(n: Nada) = if (hp) n.hp else n.grip

    private fun RemoteViews.warna(v: Int, n: Nada) = if (Build.VERSION.SDK_INT >= 31) setColor(v, "setTextColor", res(n)) else setTextColor(v, ctx.getColor(res(n)))
    private fun RemoteViews.tulis(v: Int, isi: String, n: Nada) {
        setViewVisibility(v, if (isi.isEmpty()) View.GONE else View.VISIBLE)
        setTextViewText(v, isi)
        warna(v, n)
    }

    /** Latar dari drawable, yang sudah ikut tema. Hanya warna HP yang perlu diwarnai ulang. */
    private fun RemoteViews.latar(v: Int, gambar: Int, n: Nada) {
        setInt(v, "setBackgroundResource", gambar)
        if (hp && n.hp != n.grip) setColorStateList(v, "setBackgroundTintList", n.hp)
    }

    private fun RemoteViews.ikon(v: Int, gambar: Int, n: Nada? = null) {
        setViewVisibility(v, View.VISIBLE)
        setImageViewResource(v, gambar)
        if (hp && n != null && n.hp != n.grip) setColor(v, "setColorFilter", n.hp)
    }

    /** Tanda keadaan di kiri baris. */
    private fun RemoteViews.tanda(v: Int, keadaan: String) {
        setInt(v, "setBackgroundResource", 0)
        when (keadaan) {
            "tanya" -> {
                latar(v, R.drawable.papan_s_tanya, Nada.TANYA)
                ikon(v, R.drawable.papan_i_tanya)
            }
            "jalan", "antre" -> {
                latar(v, R.drawable.papan_s_aksi, Nada.AKSI)
                ikon(v, R.drawable.papan_i_jalan)
            }
            "gagal" -> ikon(v, R.drawable.papan_i_silang)
            "selesai" -> ikon(v, R.drawable.papan_i_centang)
            "sambung" -> ikon(v, R.drawable.papan_o_berhasil)
            "putus" -> ikon(v, R.drawable.papan_o_gagal)
            "diam" -> ikon(v, R.drawable.papan_o_redup)
            else -> ikon(v, R.drawable.papan_i_lingkar, Nada.REDUP)
        }
    }

    private fun tekan(nilai: String, kunci: String = "pintasan") = ke(ctx, nilai, kunci)
    private fun segarkan() = PendingIntent.getBroadcast(ctx, 0, Intent(ctx, PenerimaPapan::class.java).setAction("segarkan"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun akar(tanya: Boolean = false, kiri: Int = 16, atas: Int = 14, kanan: Int = 16, bawah: Int = 14, ke: PendingIntent = tekan("buka")): RemoteViews {
        val v = blok(R.layout.pp_akar)
        // Layar utama memakai lagi tampilan yang lama, jadi isinya dan warna gantinya dikosongkan dulu.
        v.removeAllViews(AKAR)
        if (Build.VERSION.SDK_INT >= 31) v.setColorStateList(AKAR, "setBackgroundTintList", null as android.content.res.ColorStateList?)
        v.latar(AKAR, if (tanya) R.drawable.papan_b_tanya else R.drawable.papan_b_kartu, if (tanya) Nada.DITANYA else Nada.KARTU)
        val d = ctx.resources.displayMetrics.density
        // Setinggi satu kotak, tombolnya 44 dp dan sisanya untuk tepi.
        val tipis = if (lh < 70) ((lh - 44) / 2).coerceIn(2f, 13f) else 99f
        v.setViewPadding(AKAR, (kiri * d).toInt(), (minOf(atas.toFloat(), tipis) * d).toInt(), (kanan * d).toInt(), (minOf(bawah.toFloat(), tipis) * d).toInt())
        lebarIsi = lw - kiri - kanan
        tinggiIsi = lh - minOf(atas.toFloat(), tipis) - minOf(bawah.toFloat(), tipis)
        v.setOnClickPendingIntent(AKAR, ke)
        return v
    }

    private fun RemoteViews.tambah(anak: RemoteViews, di: Int = AKAR) = also { addView(di, anak) }

    /** [tombol]: lebar tombol di kanannya. [milik]: judul dari pengguna, yang boleh berakhir dengan titik tiga. */
    private fun kepala(judul: String, tebal: String = "", ket: String = "", nadaTebal: Nada = Nada.TANYA, tanda: String? = null, samping: String = "", nadaSamping: Nada = Nada.TANYA, tombol: Float = 0f, milik: Boolean = false, ketMilik: Boolean = false): RemoteViews {
        val v = blok(R.layout.pp_kepala)
        val pakaiTanda = tanda != null && lebarIsi >= 130
        val dasar = lebarIsi - tombol - if (pakaiTanda) 35 else 0
        // Keterangan di kanan mengalah kalau judulnya jadi tidak muat.
        val kanan = if (samping.isNotEmpty() && dasar - panjang(samping, 12f) - 9 >= (if (milik) 70f else panjang(judul, 12f, true))) samping else ""
        val ruang = dasar - if (kanan.isEmpty()) 0f else panjang(kanan, 12f) + 9
        v.tulis(R.id.judul, judul, Nada.TEKS)
        val sp = v.muat(R.id.judul, judul, ruang, 15f, true, if (milik) 13f else 11f)
        val duaBaris = !milik && panjang(judul, sp, true) > ruang
        if (duaBaris) v.setInt(R.id.judul, "setMaxLines", 2)
        val semua = tebal + ket
        val ketSp = if (ketMilik) 12f else pas(semua, ruang, 12f, false, 10.5f)
        val tampil = !duaBaris && semua.isNotEmpty() && (ketMilik || panjang(tebal, ketSp, true) + panjang(ket, ketSp) <= ruang || tebal.isNotEmpty())
        // Kalau keduanya tidak muat, yang tebal lebih penting.
        val sisa = if (tebal.isEmpty() || panjang(tebal, ketSp, true) + panjang(ket, ketSp) <= ruang) ket else ""
        v.setViewVisibility(R.id.baris_ket, if (tampil) View.VISIBLE else View.GONE)
        v.tulis(R.id.ket_tebal, tebal, nadaTebal)
        v.tulis(R.id.ket, sisa, Nada.REDUP)
        if (ketSp < 12f) for (x in listOf(R.id.ket_tebal, R.id.ket)) v.setTextViewTextSize(x, TypedValue.COMPLEX_UNIT_SP, ketSp)
        v.tulis(R.id.samping, kanan, nadaSamping)
        if (pakaiTanda) v.tanda(R.id.tanda, tanda!!)
        return v
    }

    private fun RemoteViews.tombolBulat(gambar: Int, utama: Boolean, nama: String, ke: PendingIntent) = also {
        latar(R.id.tombol_kepala, if (utama) R.drawable.papan_t_aksi else R.drawable.papan_t_biasa, if (utama) Nada.AKSI else Nada.TOMBOL)
        ikon(R.id.tombol_kepala, gambar, if (utama) Nada.DIAKSI else Nada.TEKS)
        setContentDescription(R.id.tombol_kepala, nama)
        setOnClickPendingIntent(R.id.tombol_kepala, ke)
    }

    private fun RemoteViews.tombolBaru() = tombolBulat(R.drawable.papan_i_tambah, true, k("baru"), tekan("baru"))
    private fun RemoteViews.tombolUlang() = tombolBulat(R.drawable.papan_i_ulang, false, k("perbarui"), segarkan())

    private fun tombol(isi: String, gaya: String, ke: PendingIntent, lebar: Boolean = false, ruang: Float = lebarIsi): RemoteViews {
        val v = blok(if (lebar) R.layout.pp_tombol_lebar else R.layout.pp_tombol)
        v.gaya(R.id.tombol, gaya)
        v.setTextViewText(R.id.tombol, isi)
        v.muat(R.id.tombol, isi, ruang - 17, 14f, true, 10f)
        v.setOnClickPendingIntent(R.id.tombol, ke)
        return v
    }

    private fun RemoteViews.gaya(v: Int, gaya: String) {
        val (gambar, dasar, teks) = when (gaya) {
            "tanya" -> Triple(R.drawable.papan_t_tanya, Nada.TANYA, Nada.DITANYA)
            "tolak" -> Triple(R.drawable.papan_t_tolak, Nada.TOLAK, Nada.TEKS)
            "aksi" -> Triple(R.drawable.papan_t_aksi, Nada.AKSI, Nada.DIAKSI)
            else -> Triple(R.drawable.papan_t_biasa, Nada.TOMBOL, Nada.TEKS)
        }
        latar(v, gambar, dasar)
        // Di atas warna tanya, tulisannya selalu milik GripHub supaya tetap terbaca.
        if (gaya != "tolak") {
            warna(v, teks)
        } else if (Build.VERSION.SDK_INT >= 31) {
            setColor(v, "setTextColor", Nada.TEKS.grip)
        } else {
            setTextColor(v, ctx.getColor(Nada.TEKS.grip))
        }
    }

    private fun lajur(vararg anak: RemoteViews): RemoteViews {
        val v = blok(R.layout.pp_lajur)
        anak.forEachIndexed { i, a ->
            if (i > 0) v.addView(R.id.lajur, blok(R.layout.pp_sela))
            v.addView(R.id.lajur, a)
        }
        return v
    }

    /** Gambar, judul, dan keterangan di ruang setinggi [h]. Gambarnya hilang dulu, lalu keterangannya. */
    private fun kabar(judul: String, isi: String, gambar: Int, h: Float): RemoteViews {
        val v = blok(R.layout.pp_kabar)
        val pakaiGambar = h >= 60 && lebarIsi >= 180
        val lebar = lebarIsi - if (pakaiGambar) 71 else 0
        v.setImageViewResource(R.id.gambar, gambar)
        v.setViewVisibility(R.id.gambar, if (pakaiGambar) View.VISIBLE else View.GONE)
        var sp = 15f
        while (judul.isNotEmpty() && sp > 11f && jumlahBaris(judul, sp, true, lebar).let { it > 2 || it * tinggi(sp) > h }) sp -= .5f
        val barisJudul = if (judul.isEmpty()) 0 else jumlahBaris(judul, sp, true, lebar).coerceAtMost(3)
        v.tulis(R.id.judul, judul, Nada.TEKS)
        v.setTextViewTextSize(R.id.judul, TypedValue.COMPLEX_UNIT_SP, sp)
        v.setInt(R.id.judul, "setMaxLines", barisJudul.coerceAtLeast(1))
        val barisIsi = if (isi.isEmpty()) 0 else jumlahBaris(isi, 12f, false, lebar)
        val cukup = barisIsi in 1..5 && barisJudul * tinggi(sp) + 4 + barisIsi * tinggi(12f) <= h
        v.tulis(R.id.ket, if (cukup) isi else "", Nada.REDUP)
        v.setInt(R.id.ket, "setMaxLines", barisIsi.coerceIn(1, 5))
        return v
    }

    private fun baris(keadaan: String, teks: String, kanan: String = "", nadaKanan: Nada = Nada.REDUP, nadaTeks: Nada = Nada.TEKS, sub1: String = "", sub2: String = "", nadaSub2: Nada = Nada.REDUP, atas: Boolean = false, bawah: Boolean = false, ke: PendingIntent? = null, mengecil: Boolean = false): RemoteViews {
        val v = blok(R.layout.pp_baris)
        v.tanda(R.id.tanda, keadaan)
        v.setViewVisibility(R.id.garis_atas, if (atas) View.VISIBLE else View.INVISIBLE)
        v.setViewVisibility(R.id.garis_bawah, if (bawah) View.VISIBLE else View.INVISIBLE)
        v.tulis(R.id.teks, teks, nadaTeks)
        if (mengecil) v.muat(R.id.teks, teks, lebarIsi - 34 - if (kanan.isEmpty()) 0f else panjang(kanan, 12f) + 9, 14f, false, 10f)
        v.tulis(R.id.kanan, kanan, nadaKanan)
        v.setViewVisibility(R.id.sub, if (sub1.isEmpty() && sub2.isEmpty()) View.GONE else View.VISIBLE)
        v.tulis(R.id.sub1, sub1, Nada.REDUP)
        v.tulis(R.id.sub2, sub2, nadaSub2)
        if (ke != null) v.setOnClickPendingIntent(R.id.baris, ke)
        return v
    }

    private fun nadaKeadaan(k: String) = when (k) { "tanya" -> Nada.TANYA; "jalan" -> Nada.JALAN; else -> Nada.REDUP }

    // --- widget ---

    fun lukis(w: Float, h: Float): RemoteViews {
        // Kata-katanya datang bersama isinya, jadi tanpa isi yang dipakai kalimat dari sumber daya app.
        lw = w
        lh = h
        if (x == null) return belum(w, h, ctx.getString(R.string.papan_belum), ctx.getString(R.string.papan_belum_isi))
        if (x.optBoolean("belum")) return belum(w, h, k("belum"), k("belum_isi"))
        return when (jenis) {
            "izin" -> izin(w, h)
            "tulis" -> tulisCepat(w)
            "pantau" -> pantau(w, h)
            "nempel" -> nempel(w, h)
            "aktivitas" -> aktivitas(w, h)
            "kredit" -> kredit(w, h)
            "server" -> server(h)
            "proyek" -> proyek(w, h)
            else -> chat(w, h)
        }
    }

    private fun belum(w: Float, h: Float, judul: String, isi: String): RemoteViews = if (w < 150) gambarSaja(R.drawable.papan_nempel_tidur, judul) else akar(atas = 8, bawah = 8).tambah(kabar(judul, isi, R.drawable.papan_nempel_tidur, h - 16))

    private fun gambarSaja(gambar: Int, nama: String): RemoteViews {
        val v = blok(R.layout.pp_nempel)
        v.setImageViewResource(R.id.gambar, gambar)
        v.setViewVisibility(R.id.judul, View.GONE)
        return akar(kiri = 8, atas = 8, kanan = 8, bawah = 8).tambah(v).also { it.setContentDescription(AKAR, nama) }
    }

    private fun jumlah(): Pair<Int, Int> = (x?.optInt("menunggu") ?: 0) to (x?.optInt("jalan") ?: 0)

    private fun chat(w: Float, h: Float): RemoteViews {
        val (menunggu, jalan) = jumlah()
        val lamaIsinya = basi || putus > 0
        // Setinggi satu kotak: jumlahnya saja.
        if (h < 100 * huruf || w < 200) {
            if (lamaIsinya) {
                // Yang sempit tidak punya tempat untuk tombolnya, jadi seluruh widgetnya yang memperbarui.
                val sempit = w < 160
                val a = akar(kiri = 14, atas = 6, kanan = if (sempit) 14 else 9, bawah = 6, ke = if (sempit) segarkan() else tekan("buka"))
                val v = blok(R.layout.pp_kecil)
                val ruang = lebarIsi - if (sempit) 0 else 50
                val (judul, ket) = (if (putus > 0) k("putus") else k("lama")) to (if (memperbarui) k("memperbarui") else jam(if (putus > 0) putus else pada))
                v.tulis(R.id.judul, judul, if (putus > 0) Nada.GAGAL else Nada.TEKS)
                v.muat(R.id.judul, judul, ruang, 14f, true, 11f)
                v.tulis(R.id.ket, if (duaMuat(14f, 13f, 4f)) ket else "", Nada.REDUP)
                v.muat(R.id.ket, ket, ruang, 13f, false, 10f)
                if (sempit) v.setViewVisibility(R.id.tombol_kepala, View.GONE) else v.tombolUlang()
                return a.tambah(v)
            }
            if (w < 140) {
                val v = blok(R.layout.pp_hitung)
                v.tanda(R.id.tanda, if (menunggu > 0) "tanya" else "diam")
                v.tulis(R.id.judul, "$menunggu", Nada.TEKS)
                v.tanda(R.id.gambar, if (jalan > 0) "jalan" else "diam")
                v.tulis(R.id.ket, "$jalan", Nada.TEKS)
                // Tanda dan jaraknya 64 dp; sisanya dibagi dua angka.
                val tiap = (w - 16 - 64) / 2
                v.muat(R.id.judul, "$menunggu", tiap, 17f, true, 9f)
                v.muat(R.id.ket, "$jalan", tiap, 17f, true, 9f)
                return akar(kiri = 8, atas = 6, kanan = 8, bawah = 6).tambah(v).also { it.setContentDescription(AKAR, "${k("menunggu").isi(menunggu)}, ${k("jalan").isi(jalan)}") }
            }
            val a = akar(kiri = 14, atas = 6, kanan = 9, bawah = 6)
            val v = blok(R.layout.pp_kecil)
            val isi = if (menunggu > 0) k("menunggu").isi(menunggu) else if (jalan > 0) k("jalan").isi(jalan) else k("tenang")
            v.tulis(R.id.judul, isi, if (menunggu > 0) Nada.TANYA else if (jalan > 0) Nada.JALAN else Nada.TEKS)
            v.muat(R.id.judul, isi, lebarIsi - 50, 14f, true, 11f)
            v.tulis(R.id.ket, if (menunggu > 0 && jalan > 0 && duaMuat(14f, 13f, 4f)) k("jalan").isi(jalan) else "", Nada.REDUP)
            v.tombolBaru()
            return a.tambah(v)
        }
        val a = akar(atas = 11, kanan = 11, bawah = 9)
        val judul = x!!.teks("judul")
        val daftar = x.optJSONArray("chat").daftar()
        if (lamaIsinya) {
            a.tambah((if (putus > 0) kepala(judul, k("putus"), " · " + (if (memperbarui) k("memperbarui") else k("terakhir").isi(jam(putus))), Nada.GAGAL, tombol = 53f, milik = true) else kepala(judul, ket = umur(), tombol = 53f, milik = true)).tombolUlang())
        } else if (rahasia && h - 70 >= 52 * huruf) {
            a.tambah(kepala(judul, ket = k("tersembunyi"), tombol = 53f, milik = true).tombolBaru())
        } else {
            a.tambah(kepala(judul, if (menunggu > 0) k("menunggu").isi(menunggu) else "", (if (menunggu > 0 && jalan > 0) " · " else "") + (if (jalan > 0) k("jalan").isi(jalan) else if (menunggu > 0) "" else k("tak_kerja")), tombol = 53f, milik = true).tombolBaru())
        }
        val ruang = h - 20 - 50
        if (rahasia) {
            val tegak = blok(R.layout.pp_tegak)
            val barisan = buildList {
                if (menunggu > 0) add((if (lamaIsinya) "lama" else "tanya") to k("n_menunggu").isi(menunggu))
                if (jalan > 0) add((if (lamaIsinya) "lama" else "jalan") to k("n_jalan").isi(jalan))
                if (isEmpty()) add("diam" to k("tak_kerja"))
                // Hanya muat satu baris: jumlahnya sudah di kepala, jadi yang ditulis di sini sebabnya.
                if (ruang < 52 * huruf && !lamaIsinya) {
                    clear()
                    add("diam" to k("tersembunyi"))
                }
            }.take((ruang / (24 * huruf)).toInt().coerceAtLeast(1))
            barisan.forEachIndexed { i, (t, s) -> tegak.addView(R.id.tegak, baris(t, s, atas = i > 0, bawah = i < barisan.lastIndex, mengecil = true)) }
            return a.tambah(tegak)
        }
        if (daftar.isEmpty()) return a.tambah(kabar(k("belum_chat"), k("belum_chat_isi"), R.drawable.papan_nempel_tidur, ruang))
        // Di dalam daftar bergulir, baris tidak boleh punya tujuan sendiri.
        fun satu(b: JSONObject, i: Int, n: Int, lengkap: Boolean, tujuan: Boolean = true): RemoteViews {
            val keadaan = b.teks("k")
            val berjalan = keadaan == "tanya" || keadaan == "jalan" || keadaan == "antre"
            val kanan = if (!berjalan) b.teks("kanan") else if (lamaIsinya) (if (keadaan == "tanya") k("tadi_menunggu") else k("tadi_jalan")) else if (keadaan == "antre") k("antre") else if (b.optLong("sejak") > 0) lama(kini - b.optLong("sejak")) else ""
            val ket = if (keadaan == "tanya") k("menunggu_izin") else b.teks("ket")
            // Nama proyek yang panjang tidak boleh mendorong keluar bahwa chat ini menunggu.
            var proyek = b.teks("proyek")
            if (lengkap && keadaan == "tanya" && !lamaIsinya) {
                val sisa = (lebarIsi - 36 - panjang(kanan, 12f) - 9 - panjang(ket, 12f) - panjang(" · ", 12f)) * ctx.resources.displayMetrics.density
                proyek = TextUtils.ellipsize(proyek, kuas(12f, false), sisa.coerceAtLeast(0f), TextUtils.TruncateAt.END).toString()
            }
            return baris(
                if (berjalan && lamaIsinya) "lama" else keadaan, b.teks("judul"), kanan, if (lamaIsinya) Nada.REDUP else nadaKeadaan(keadaan), if (lamaIsinya) Nada.REDUP else Nada.TEKS, //
                sub1 = if (lengkap) proyek + (if (proyek.isEmpty() || ket.isEmpty() || lamaIsinya && berjalan) "" else " · ") else "", sub2 = if (lengkap && !(lamaIsinya && berjalan)) ket else "", nadaSub2 = if (keadaan == "tanya") Nada.TANYA else Nada.REDUP,
                atas = i > 0, bawah = i < n - 1, ke = if (tujuan) tekan(b.teks("chat"), "chat") else null,
            )
        }
        val tinggi = 28 * huruf
        if (h >= 230) {
            // Android 12 ke atas bisa menggulir daftarnya. Di bawah itu, yang muat saja.
            if (Build.VERSION.SDK_INT >= 31) {
                val l = blok(R.layout.pp_daftar)
                val c = RemoteViews.RemoteCollectionItems.Builder().setHasStableIds(true).setViewTypeCount(1)
                daftar.forEachIndexed { i, b ->
                    val wadah = blok(R.layout.pp_wadah)
                    wadah.addView(R.id.wadah, satu(b, i, daftar.size, lengkap = true, tujuan = false))
                    wadah.setOnClickFillInIntent(R.id.wadah, Intent().putExtra("chat", b.teks("chat")))
                    c.addItem(b.teks("chat").hashCode().toLong(), wadah)
                }
                l.setRemoteAdapter(R.id.daftar, c.build())
                l.setPendingIntentTemplate(R.id.daftar, PendingIntent.getActivity(ctx, 2, Intent(ctx, MainActivity::class.java).setAction(Intent.ACTION_MAIN).addFlags(BUKA), PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
                return a.tambah(l)
            }
            val muat = (ruang / (52 * huruf)).toInt().coerceIn(1, 8)
            return a.tambah(tegak(daftar.take(muat).mapIndexed { i, b -> satu(b, i, minOf(muat, daftar.size), true) }))
        }
        val muat = (ruang / tinggi).toInt().coerceIn(1, 5)
        return a.tambah(tegak(daftar.take(muat).mapIndexed { i, b -> satu(b, i, minOf(muat, daftar.size), false) }))
    }

    private fun tegak(isi: List<RemoteViews>): RemoteViews {
        val v = blok(R.layout.pp_tegak)
        isi.forEach { v.addView(R.id.tegak, it) }
        return v
    }

    private fun kotak(kode: String, di: String, baris: Int, redup: Boolean, tanya: Boolean): RemoteViews {
        val v = blok(R.layout.pp_kotak)
        v.latar(R.id.kotak, if (tanya) R.drawable.papan_k_kartu else R.drawable.papan_k_latar, if (tanya) Nada.KARTU else Nada.LATAR)
        v.tulis(R.id.kode, kode, if (redup) Nada.REDUP else Nada.TEKS)
        v.setInt(R.id.kode, "setMaxLines", baris)
        v.tulis(R.id.di, di, Nada.REDUP)
        return v
    }

    private fun izin(w: Float, h: Float): RemoteViews {
        val q = x!!.optJSONObject("izin") ?: JSONObject()
        val jumlah = q.optInt("jumlah")
        val chat = q.teks("chat")
        val kecil = w < 200
        // Terlalu pendek untuk kotak perintah: perintahnya sendiri yang ditulis di bawah judul.
        val pendek = h < 128 * huruf
        fun dasar(tanya: Boolean) = akar(tanya, 12, 12, 12, 12, if (chat.isEmpty()) tekan("buka") else tekan(chat, "chat"))
        fun bersih(judul: String, isi: String, gambar: Int, tombol: String?) = if (kecil) {
            akar(kiri = 12, atas = 12, kanan = 12, bawah = 12).tambah(blok(R.layout.pp_nempel).also {
                it.setImageViewResource(R.id.gambar, gambar)
                it.setTextViewText(R.id.judul, judul)
                var sp = 14f
                while (sp > 10f && jumlahBaris(judul, sp, true, lebarIsi) > 2) sp -= .5f
                it.setTextViewTextSize(R.id.judul, TypedValue.COMPLEX_UNIT_SP, sp)
                it.setInt(R.id.judul, "setMaxLines", 2)
                it.warna(R.id.judul, Nada.TEKS)
            })
        } else {
            akar(kiri = 14, atas = 12, kanan = 14, bawah = 12).tambah(kabar(judul, isi, gambar, h - 24 - if (tombol != null && h >= 130 * huruf) 50 else 0)).also { if (tombol != null && h >= 130 * huruf) it.tambah(lajur(tombol(tombol, "biasa", tekan("buka")))) }
        }
        val menolak = IsiPapan.menolak(ctx, kini)
        val ditolak = x.optJSONObject("ditolak")?.takeIf { kini - it.optLong("pada") in 0..IsiPapan.JEDA_TOLAK }
        if (!rahasia && (menolak != null || ditolak != null)) {
            val d = ditolak ?: menolak!!
            val a = dasar(false)
            a.tambah(kepala(if (ditolak != null) k("sudah_ditolak") else k("menolak"), ket = if (kecil || ditolak == null) "" else k("berikutnya"), tanda = if (ditolak != null) "gagal" else "lama"))
            a.tambah(if (pendek) blok(R.layout.pp_pengisi) else kotak(d.teks("kode"), if (kecil || ditolak == null || h < 150 * huruf) "" else k("lanjut_tanpa"), 1, true, false))
            return a.tambah(lajur(tombol(k("buka_chat"), "biasa", tekan(d.teks("chat"), "chat"))))
        }
        if (putus > 0) return bersih(k("server_putus"), k("putus_izin").isi(jam(putus)), R.drawable.papan_nempel_sedih, k("buka_app"))
        if (jumlah == 0 && !basi) return bersih(k("tak_menunggu"), k("tak_menunggu_isi"), R.drawable.papan_nempel_tidur, null)
        if (jumlah == 0) return bersih(k("tak_menunggu"), umur(), R.drawable.papan_nempel_tidur, null)
        if (rahasia) {
            val a = dasar(true)
            a.tambah(kepala(k(if (kecil) "menunggu" else "n_izin").isi(jumlah), ket = if (kecil) "" else k("izin_rahasia"), tanda = "tanya")).tambah(blok(R.layout.pp_pengisi))
            return a.tambah(lajur(tombol(k("buka_kunci"), "tanya", tekan(chat.ifEmpty { "buka" }, if (chat.isEmpty()) "pintasan" else "chat"))))
        }
        val kode = q.teks("kode")
        if (basi) {
            val a = dasar(false)
            a.tambah(kepala(if (kecil) k("lama") else k("mungkin_dijawab"), ket = if (kecil) lama(kini - pada) else umur(), tanda = "lama")).tambah(if (pendek) blok(R.layout.pp_pengisi) else kotak(kode, if (h < 150 * huruf) "" else q.teks("di"), 1, true, false))
            return a.tambah(lajur(tombol(if (kecil) k("lihat") else k("periksa"), "biasa", tekan(chat, "chat"))))
        }
        val sejak = q.optLong("sejak")
        val menunggu = if (sejak > 0) lama(kini - sejak) else ""
        val lagi = if (jumlah > 1) k("lainnya").isi(jumlah - 1) else ""
        val a = dasar(true)
        if (kecil) {
            a.tambah(kepala(k("minta_izin"), ket = if (pendek) kode.substringBefore('\n') else "", ketMilik = true, tanda = "tanya", samping = menunggu, nadaSamping = Nada.REDUP))
            a.tambah(if (pendek) blok(R.layout.pp_pengisi) else kotak(kode, lagi.ifEmpty { q.teks("proyek") }, if (h < 150 * huruf) 1 else 2, false, true))
            return a.tambah(lajur(tombol(k("lihat"), "tanya", tekan(chat, "chat"))))
        }
        val lega = h >= 150 * huruf
        a.tambah(
            kepala(q.teks("judul"), ket = if (lega) listOf(q.teks("proyek"), if (menunggu.isEmpty()) "" else k("menunggu_lama").isi(menunggu)).filter { it.isNotEmpty() }.joinToString(" · ") else if (pendek) kode.substringBefore('\n') else "", ketMilik = true, tanda = "tanya", samping = lagi.ifEmpty { if (lega) "" else menunggu }, nadaSamping = if (lagi.isEmpty()) Nada.REDUP else Nada.TANYA),
        )
        a.tambah(if (pendek) blok(R.layout.pp_pengisi) else kotak(kode, if (lega) q.teks("di") else "", if (h >= 200) 4 else 1, false, true))
        val tolak = q.optJSONObject("tolak")
        val sepertiga = (lebarIsi - 8) / 3
        val lihat = tombol(k("lihat_izinkan"), "tanya", tekan(chat, "chat"), true, if (tolak == null) lebarIsi else sepertiga * 2)
        if (tolak == null) return a.tambah(lajur(lihat))
        val i = Intent(ctx, PenerimaAksi::class.java).setData(Uri.fromParts("papan", "$chat/${tolak.teks("tanya")}", null)).putExtra("chat", chat).putExtra("aksi", tolak.teks("id")).putExtra("tanya", tolak.teks("tanya")).putExtra("sidik", tolak.teks("sidik")).putExtra("aman", true).putExtra("asal", "papan")
        return a.tambah(lajur(tombol(k("tolak"), "tolak", PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT), ruang = sepertiga), lihat))
    }

    private fun tulisCepat(w: Float): RemoteViews {
        val a = atur
        val tujuan = if (a == null) "atur:$id:tulis" else "folder:${a.teks("server")}|${a.teks("folder")}"
        val sempit = w < 220
        val akar = akar(kiri = if (sempit) 14 else 6, atas = 6, kanan = 10, bawah = 6, ke = tekan(tujuan))
        val ruang = lebarIsi - 56 - if (sempit) 0 else 44
        val v = blok(R.layout.pp_tulis)
        v.ikon(R.id.klip, R.drawable.papan_i_klip, Nada.REDUP)
        v.setContentDescription(R.id.klip, k("lampirkan"))
        v.tulis(R.id.judul, k("lanjut"), Nada.TEKS)
        v.muat(R.id.judul, k("lanjut"), ruang, 15f, false, 10f)
        val pilih = if (panjang(k("pilih_proyek"), 12f) <= ruang) k("pilih_proyek") else k("pilih_proyek_pendek")
        v.tulis(R.id.ket, if (a == null) pilih else if (rahasia) "" else listOf(a.teks("nama"), a.teks("tempat")).filter { it.isNotEmpty() }.joinToString(" · "), Nada.REDUP)
        if (a == null) v.muat(R.id.ket, pilih, ruang, 12f, false, 10f)
        if (!duaMuat(15f, 12f, 3f)) v.setViewVisibility(R.id.ket, View.GONE)
        v.latar(R.id.kirim, R.drawable.papan_t_aksi, Nada.AKSI)
        v.ikon(R.id.kirim, R.drawable.papan_i_kirim, Nada.DIAKSI)
        v.setContentDescription(R.id.kirim, k("tulis"))
        v.setOnClickPendingIntent(R.id.kirim, tekan(tujuan))
        if (a != null) v.setOnClickPendingIntent(R.id.klip, tekan("lampir:${a.teks("server")}|${a.teks("folder")}"))
        if (sempit) v.setViewVisibility(R.id.klip, View.GONE)
        return akar.tambah(v)
    }

    private fun pantau(w: Float, h: Float): RemoteViews {
        val chat = atur?.teks("chat") ?: ""
        val c = x!!.optJSONObject("pantau")?.optJSONObject(chat)
        val rendah = h < 110 * huruf
        val pilih = tekan("atur:$id:pantau")
        if (c == null || !c.has("k")) {
            // Belum dipilih, atau app belum sempat mengisinya sejak widgetnya dipasang.
            val hilang = c?.optBoolean("hilang") == true
            val judul = if (chat.isEmpty()) k("pilih_chat") else if (hilang) k("chat_dihapus") else atur!!.teks("judul").ifEmpty { k("belum") }.let { if (rahasia) k("satu_dipantau") else it }
            val a = akar(kiri = 14, atas = 8, kanan = 14, bawah = if (rendah) 8 else 12, ke = if (chat.isEmpty() || hilang) pilih else tekan(chat, "chat"))
            val bertombol = !rendah && (chat.isEmpty() || hilang)
            // Judulnya sama dengan tombolnya, jadi yang tampil keterangannya saja.
            a.tambah(kabar(if (bertombol && chat.isEmpty()) k("pilih_chat_isi") else judul, if (bertombol && chat.isEmpty()) "" else if (chat.isEmpty() || hilang) k("pilih_chat_isi") else k("belum_isi"), R.drawable.papan_nempel_tidur, h - (if (rendah) 16 else 20) - if (bertombol) 42 else 0))
            return if (!bertombol) a else a.tambah(lajur(tombol(k("pilih_chat"), "biasa", pilih)))
        }
        val keadaan = c.teks("k")
        val sibuk = keadaan == "jalan" || keadaan == "antre" || keadaan == "tanya"
        val usang = basi && sibuk || putus > 0
        val sejak = c.optLong("sejak")
        val lamanya = if (sibuk && !usang && sejak > 0) lama(kini - sejak) else ""
        val langkah = c.optJSONArray("langkah").daftar()
        val terakhir = langkah.lastOrNull()?.teks("t") ?: ""
        val judul = if (rahasia) k("satu_dipantau") else c.teks("judul")
        val keChat = tekan(chat, "chat")
        val ringkas = when {
            putus > 0 -> k("putus") + " · " + k("terakhir").isi(jam(putus))
            usang -> umur()
            rahasia -> k(when (keadaan) { "tanya" -> "menunggu_izin"; "jalan" -> "sedang_jalan"; "antre" -> "antre"; "gagal" -> "gagal"; else -> "selesai" }).replaceFirstChar { it.uppercase() }
            keadaan == "tanya" -> k("menunggu_izin")
            sibuk -> terakhir
            else -> c.teks("hasil").ifEmpty { terakhir }
        }
        if (rendah) {
            val a = akar(atas = 6, bawah = 6, ke = keChat)
            val v = blok(R.layout.pp_sebaris)
            v.tanda(R.id.tanda, if (usang) "lama" else keadaan)
            val angka = if (w >= 280 && !rahasia) c.teks("angka") else ""
            val ruang = lebarIsi - 37 - if (angka.isEmpty()) 0f else maxOf(panjang(angka, 14f, true), panjang(k("kredit"), 12f)) + 9
            v.tulis(R.id.judul, judul, Nada.TEKS)
            if (rahasia) v.muat(R.id.judul, judul, ruang, 15f, true, 10f)
            val ket = if (usang && putus == 0L) umurPas(ruang, 11f) else singkat(listOf(ringkas, lamanya).filter { it.isNotEmpty() }.joinToString(" · "), ruang, 11f)
            v.tulis(R.id.ket, if (duaMuat(15f, 12f, 3f)) ket else "", Nada.REDUP)
            v.muat(R.id.ket, ket, ruang, 12f, false, 11f)
            v.setViewVisibility(R.id.biaya, if (angka.isEmpty()) View.GONE else View.VISIBLE)
            v.tulis(R.id.samping, angka, Nada.TEKS)
            v.tulis(R.id.kanan, k("kredit"), Nada.REDUP)
            return a.tambah(v)
        }
        val a = akar(atas = 11, kanan = 14, bawah = 11, ke = keChat)
        if (rahasia) {
            a.tambah(kepala(judul, ket = k("pantau_rahasia")))
            if (h < 128 * huruf) return a.tambah(tegak(listOf(baris(if (usang) "lama" else keadaan, singkat(ringkas, lebarIsi - 36, 12f), lamanya, nadaKeadaan(keadaan), mengecil = true))))
            a.tambah(tegak(listOf(baris(if (usang) "lama" else keadaan, singkat(ringkas, lebarIsi - 36, 12f), lamanya, nadaKeadaan(keadaan), mengecil = true))))
            return a.tambah(lajur(tombol(k("buka_kunci"), "biasa", keChat)))
        }
        val kepala = if (putus > 0) kepala(judul, k("putus"), " · " + (if (memperbarui) k("memperbarui") else k("terakhir").isi(jam(putus))), Nada.GAGAL, tombol = 53f, milik = true).tombolUlang() else if (usang) kepala(judul, ket = umur(), tombol = 53f, milik = true).tombolUlang() else kepala(judul, ket = c.teks("tempat"), milik = true, ketMilik = true)
        val tombol = if (usang) "" else c.teks("tombol")
        if (tombol.isNotEmpty()) {
            kepala.gaya(R.id.aksi_kepala, if (keadaan == "tanya") "tanya" else "aksi")
            kepala.setTextViewText(R.id.aksi_kepala, tombol)
            kepala.setViewVisibility(R.id.aksi_kepala, View.VISIBLE)
            kepala.setOnClickPendingIntent(R.id.aksi_kepala, keChat)
        }
        a.tambah(kepala)
        if (putus > 0 && sibuk) return a.tambah(kabar("", k("tetap_bekerja"), R.drawable.papan_nempel_sedih, h - 70))
        val hasil = if (!sibuk) c.teks("hasil") else ""
        // Hasilnya paling penting, lalu satu langkah, lalu model dan biaya.
        val sisa = h - 22 - (if (tombol.isEmpty() && !usang) 38 * huruf else maxOf(46f, 38 * huruf)) - if (hasil.isEmpty()) 0f else 19 * huruf
        val kaki = if (c.teks("model").isEmpty() && c.teks("biaya").isEmpty() || sisa < 47 * huruf) 0f else 22 * huruf
        val muat = ((sisa - kaki) / (24 * huruf)).toInt().coerceIn(if (hasil.isEmpty()) 1 else 0, 6)
        val tampil = langkah.takeLast(muat)
        a.tambah(if (muat == 0) blok(R.layout.pp_pengisi) else tegak(tampil.mapIndexed { i, l ->
            val kl = l.teks("k")
            val ini = kl == "jalan" || kl == "tanya"
            baris(if (usang && ini) "lama" else kl, if (usang && ini) k("langkah_terakhir").isi(l.teks("t")) else l.teks("t"), if (ini) (if (usang) "" else lamanya) else l.teks("kanan"), nadaKeadaan(kl), if (ini && !usang) Nada.TEKS else Nada.REDUP, atas = i > 0, bawah = i < tampil.lastIndex)
        }))
        if (hasil.isNotEmpty()) a.tambah(blok(R.layout.pp_teks).also {
            val teks = singkat(hasil, lebarIsi, 11f)
            it.setTextViewText(R.id.teks, teks)
            it.muat(R.id.teks, teks, lebarIsi, 12f, false, 11f)
            it.warna(R.id.teks, if (keadaan == "gagal") Nada.GAGAL else Nada.BERHASIL)
            it.setInt(R.id.teks, "setMaxLines", 1)
        })
        if (kaki > 0) a.tambah(blok(R.layout.pp_kaki).also {
            it.tulis(R.id.model, c.teks("model"), Nada.KUNCI)
            it.setViewVisibility(R.id.model, View.VISIBLE)
            it.tulis(R.id.kanan, if (hasil.isEmpty() && !usang) c.teks("biaya") else "", Nada.REDUP)
        })
        return a
    }

    private fun nempel(w: Float, h: Float): RemoteViews {
        val (menunggu, jalan) = jumlah()
        val (gambar, teks, nada) = when {
            putus > 0 -> Triple(R.drawable.papan_nempel_sedih, k("putus"), Nada.GAGAL)
            // Yang tadi bekerja belum tentu masih bekerja.
            basi && menunggu + jalan > 0 -> Triple(R.drawable.papan_nempel_tidur, if (w < 170) k("lama") else umur(), Nada.REDUP)
            menunggu > 0 -> Triple(R.drawable.papan_nempel_lambai, k("menunggu").isi(menunggu), Nada.TANYA)
            jalan > 0 -> Triple(R.drawable.papan_nempel_ketik, k("jalan").isi(jalan), Nada.JALAN)
            else -> Triple(R.drawable.papan_nempel_tidur, k("tenang"), Nada.REDUP)
        }
        if (w < 110 || h < 100 * huruf) return gambarSaja(gambar, "Nempel. $teks")
        val v = blok(R.layout.pp_nempel)
        v.setImageViewResource(R.id.gambar, gambar)
        v.tulis(R.id.judul, teks, nada)
        v.muat(R.id.judul, teks, w - 24, 14f, true, 10f)
        return akar(kiri = 12, atas = 16, kanan = 12, bawah = 14).tambah(v).also { it.setContentDescription(AKAR, "Nempel. $teks") }
    }

    // --- aktivitas ---

    private fun aktivitas(w: Float, h: Float): RemoteViews {
        val g = x!!.optJSONObject("aktivitas")
        val a = akar(atas = 12, bawah = 12, ke = tekan("aktivitas"))
        if (g == null) return a.tambah(kabar(k("aktivitas"), k("aktivitas_belum"), R.drawable.papan_nempel_tidur, h - 24))
        val kosong = g.optBoolean("kosong")
        val lega = w >= 270
        val kepala = kepala(k("aktivitas"), ket = if (basi && h >= 170 * huruf) umur() else "", samping = if (kosong) "" else g.teks(if (lega) "minggu" else "angka"), nadaSamping = Nada.REDUP)
        a.tambah(kepala)
        kepala.tulis(R.id.naik, if (kosong) "" else g.teks("naik"), if (g.optBoolean("turun")) Nada.REDUP else Nada.BERHASIL)
        val ruangTinggi = h - 24 - 20 * huruf - 8 - (if (kosong) 24 * huruf else 0f) - (if (basi && h >= 170 * huruf) 18 * huruf else 0f)
        val v = blok(R.layout.pp_dua_tema)
        for ((di, malam) in listOf(R.id.siang to false, R.id.malam to true)) {
            v.setImageViewBitmap(di, kisi(g, w - 32, ruangTinggi, malam))
            v.setContentDescription(di, g.teks("minggu"))
        }
        a.tambah(v)
        if (kosong && panjang(k("aktivitas_kosong"), 10f) <= lebarIsi) a.tambah(blok(R.layout.pp_teks).also {
            it.setTextViewText(R.id.teks, k("aktivitas_kosong"))
            it.muat(R.id.teks, k("aktivitas_kosong"), lebarIsi, 12f, false, 10f)
            it.warna(R.id.teks, Nada.REDUP)
            it.setInt(R.id.teks, "setMaxLines", 1)
        })
        return a
    }

    /** Kotak per hari, berakhir di minggu ini. Label hari dan bulan hilang dulu kalau tempatnya sempit. */
    private fun kisi(g: JSONObject, w: Float, h: Float, malam: Boolean): Bitmap {
        val tema = ctx.createConfigurationContext(Configuration(ctx.resources.configuration).also { it.uiMode = (it.uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or if (malam) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO })
        val d = ctx.resources.displayMetrics.density
        val label = h >= 100 && w >= 250
        val kiri = if (label) 30f else 0f
        val atas = if (label) 15f else 0f
        val jarak = 2.5f
        val sisi = ((h - atas - 6 * jarak) / 7).coerceIn(5f, 14f)
        val tingkat = g.teks("tingkat")
        val minggu = tingkat.length / 7
        val kolom = ((w - kiri + jarak) / (sisi + jarak)).toInt().coerceIn(1, maxOf(1, minggu))
        // Sisa lebarnya dibagi ke jarak, supaya kolom terakhir tepat di tepi kanan.
        val lebarKolom = if (kolom > 1) ((w - kiri - sisi) / (kolom - 1)).coerceAtMost(sisi + jarak * 2.2f) else sisi
        val b = Bitmap.createBitmap((w * d).toInt().coerceAtLeast(1), ((atas + 7 * sisi + 6 * jarak) * d).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
        b.density = ctx.resources.displayMetrics.densityDpi
        val c = Canvas(b).also { it.scale(d, d) }
        val warna = intArrayOf(R.color.papan_tombol, R.color.papan_aktif1, R.color.papan_aktif2, R.color.papan_aktif3, R.color.papan_berhasil).map { tema.getColor(it) }
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        val tulis = Paint(Paint.ANTI_ALIAS_FLAG).also {
            it.color = tema.getColor(R.color.papan_redup)
            it.textSize = 10.5f
        }
        val awal = minggu - kolom
        for (k in 0 until kolom) for (r in 0 until 7) {
            val t = tingkat.getOrNull((awal + k) * 7 + r) ?: continue
            if (t !in '0'..'4') continue
            val (px, py) = kiri + k * lebarKolom to atas + r * (sisi + jarak)
            val kotak = RectF(px, py, px + sisi, py + sisi)
            p.style = Paint.Style.FILL
            p.color = warna[t - '0']
            c.drawRoundRect(kotak, sisi * .27f, sisi * .27f, p)
            if ((awal + k) * 7 + r == g.optInt("kini", -1)) {
                p.style = Paint.Style.STROKE
                p.strokeWidth = 1.5f
                p.color = tema.getColor(R.color.papan_tautan)
                kotak.inset(.75f, .75f)
                c.drawRoundRect(kotak, sisi * .27f, sisi * .27f, p)
            }
        }
        if (label) {
            val hari = g.optJSONArray("hari")
            for (i in 0 until 3) c.drawText(hari?.optString(i) ?: "", 0f, atas + (i * 2) * (sisi + jarak) + sisi / 2 + 3.8f, tulis)
            val bulan = g.optJSONArray("bulan")
            for (i in 0 until (bulan?.length() ?: 0)) {
                val m = bulan!!.optJSONArray(i) ?: continue
                val kol = m.optInt(0) - awal
                if (kol in 0 until kolom - 1) c.drawText(m.optString(1), kiri + kol * lebarKolom, 9f, tulis)
            }
        }
        return b
    }

    // --- kredit, server, dan proyek ---

    private fun kredit(w: Float, h: Float): RemoteViews {
        val c = x!!.optJSONObject("kredit") ?: JSONObject()
        val ke = tekan("kredit")
        val rendah = h < 110 * huruf
        if (c.teks("sisa").isEmpty()) {
            val (judul, isi) = if (c.optBoolean("khusus")) k("tanpa_kredit") to k("tanpa_kredit_isi") else k("saldo_belum") to k("belum_isi")
            return akar(ke = ke, atas = 8, bawah = 8).tambah(kabar(judul, isi, R.drawable.papan_nempel_tidur, h - 16))
        }
        val nada = when (c.teks("nada")) { "gagal" -> Nada.GAGAL; "tanya" -> Nada.TANYA; else -> Nada.TEKS }
        val angka = blok(R.layout.pp_angka).also {
            it.tulis(R.id.judul, c.teks("sisa"), Nada.TEKS)
            it.tulis(R.id.ket, k("tersisa"), Nada.REDUP)
            // Tepinya 16 dp di yang rendah, 14 dp di yang tinggi.
            if (w < 200) it.muat(R.id.ket, k("tersisa"), w - 32, 12f, false, 9f)
            if (rendah) {
                it.setTextViewTextSize(R.id.judul, TypedValue.COMPLEX_UNIT_SP, 20f)
                // Tepinya paling sedikit 4 dp, dan jarak antarbarisnya 2 dp.
                if (tinggi(20f) + tinggi(12f) + 8 > h) it.setViewVisibility(R.id.ket, View.GONE)
            }
        }
        val ada = c.optInt("bagian", -1)
        val batang = blok(R.layout.pp_batang).also {
            val pakai = when (c.teks("nada")) { "gagal" -> R.id.batang_gagal; "tanya" -> R.id.batang_tanya; else -> R.id.batang_aksi }
            it.setViewVisibility(pakai, View.VISIBLE)
            it.setProgressBar(pakai, 1000, ada.coerceIn(0, 1000), false)
            if (hp && pakai == R.id.batang_aksi) {
                it.setColorStateList(pakai, "setProgressTintList", Nada.AKSI.hp)
                it.setColorStateList(pakai, "setProgressBackgroundTintList", Nada.TOMBOL.hp)
            }
        }
        if (rendah) {
            if (w < 200) return akar(atas = 6, bawah = 6, ke = ke).tambah(angka)
            val kolom = blok(R.layout.pp_kolom)
            kolom.addView(R.id.kolom, blok(R.layout.pp_hari).also {
                val ruang = lebarIsi - 17 - maxOf(panjang(c.teks("sisa"), 20f, true), panjang(k("tersisa"), 12f))
                val kanan = (if (basi) jam(pada) else c.teks("batas")).let { t -> if (panjang(c.teks("hari"), 13f) + 9 + panjang(t, 12f) <= ruang) t else "" }
                it.tulis(R.id.teks, c.teks("hari"), nada)
                it.muat(R.id.teks, c.teks("hari"), ruang, 13f, false, 10f)
                it.tulis(R.id.kanan, kanan, Nada.REDUP)
            })
            if (ada >= 0) kolom.addView(R.id.kolom, batang)
            val l = blok(R.layout.pp_lajur)
            l.addView(R.id.lajur, angka)
            l.addView(R.id.lajur, kolom)
            return akar(atas = 6, bawah = 6, ke = ke).tambah(l)
        }
        val a = akar(kiri = 14, kanan = 14, atas = 12, ke = ke).tambah(angka).tambah(blok(R.layout.pp_pengisi))
        a.tambah(blok(R.layout.pp_hari).also {
            it.tulis(R.id.teks, c.teks("hari"), nada)
            it.tulis(R.id.kanan, "", Nada.REDUP)
            it.muat(R.id.teks, c.teks("hari"), lebarIsi, 13f, false, 10f)
        })
        val ket = if (basi) (if (panjang(umur(), 11f) > lebarIsi) k("lama") else umur()) else c.teks("dari")
        if (ket.isNotEmpty() && h >= 160 * huruf) a.tambah(blok(R.layout.pp_teks).also {
            it.setTextViewText(R.id.teks, ket)
            it.muat(R.id.teks, ket, lebarIsi, 12f, false, 10f)
            it.warna(R.id.teks, Nada.REDUP)
            it.setInt(R.id.teks, "setMaxLines", 1)
        })
        return if (ada >= 0) a.tambah(batang) else a
    }

    private fun server(h: Float): RemoteViews {
        val l = x!!.optJSONArray("server").daftar()
        val lega = h >= 165 * huruf
        val a = akar(atas = 10, bawah = 10)
        if (lega) a.tambah(kepala(k("server"), samping = if (basi) umur() else x.teks("server_ket"), nadaSamping = Nada.REDUP))
        val muat = ((h - 20 - (if (lega) 26 * huruf else 0f)) / (36 * huruf)).toInt().coerceIn(1, 8)
        // Yang putus tidak boleh hilang karena tidak muat.
        val tampil = if (l.size <= muat) l else l.sortedByDescending { it.teks("k") == "putus" }.take(muat)
        return a.tambah(tegak(tampil.map { s ->
            val nada = when (s.teks("nada")) { "jalan" -> Nada.JALAN; "tanya" -> Nada.TANYA; "gagal" -> Nada.GAGAL; else -> Nada.REDUP }
            val tua = basi && s.teks("k") == "sambung"
            baris(if (tua) "lama" else s.teks("k"), s.teks("nama"), if (tua) "" else s.teks("kanan"), nada, sub2 = if (tua && !lega) umurPas(lebarIsi - 36) else s.teks("ket"), ke = tekan("server:${s.teks("id")}"))
        }))
    }

    private fun proyek(w: Float, h: Float): RemoteViews {
        if (rahasia) {
            val a = akar(kiri = 14, atas = 12, kanan = 14, bawah = 12)
            if (w < 200) return a.tambah(kabar(k("proyek_rahasia"), "", R.drawable.papan_i_gembok, h - 24 - 42)).tambah(lajur(tombol(k("buka_kunci"), "biasa", tekan("baru"))))
            return a.tambah(kabar(k("proyek_rahasia"), k("proyek_rahasia_isi"), R.drawable.papan_i_gembok, h - 24 - 42)).tambah(lajur(tombol(k("buka_kunci"), "biasa", tekan("baru"))))
        }
        val pilihan = atur?.optJSONArray("pilih").daftar().ifEmpty { x!!.optJSONArray("proyek").daftar() }
        if (pilihan.isEmpty()) return akar(atas = 10, bawah = 10).let { a -> a.tambah(kabar(k("belum_proyek"), k("belum_proyek_isi"), R.drawable.papan_nempel_tidur, h - 20)) }
        val kolom = (w / 60).toInt().coerceIn(1, 4)
        val barisan = (h / (62 * huruf)).toInt().coerceIn(1, 3)
        val tempat = h / barisan >= 78 * huruf
        val a = akar(kiri = 7, atas = 7, kanan = 7, bawah = 7)
        pilihan.take(kolom * barisan).chunked(kolom).forEach { sebaris ->
            val l = blok(R.layout.pp_lajur_penuh)
            for (i in 0 until kolom) {
                val p = sebaris.getOrNull(i)
                val v = blok(R.layout.pp_petak)
                if (p == null) {
                    v.setViewVisibility(R.id.isi_petak, View.INVISIBLE)
                } else {
                    v.latar(R.id.isi_petak, R.drawable.papan_p_petak, Nada.TOMBOL)
                    v.tulis(R.id.judul, p.teks("nama"), Nada.TEKS)
                    v.tulis(R.id.ket, if (tempat) p.teks("tempat") else "", Nada.REDUP)
                    v.setOnClickPendingIntent(R.id.petak, tekan("folder:${p.teks("server")}|${p.teks("folder")}"))
                }
                l.addView(R.id.lajur, v)
            }
            a.tambah(l)
        }
        return a
    }

    companion object {
        private const val AKAR = android.R.id.background
        const val BUKA = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP

        fun ke(ctx: Context, nilai: String): Intent = Intent(ctx, MainActivity::class.java).setAction(Intent.ACTION_MAIN).setData(Uri.fromParts("pintasan", nilai, null)).putExtra("pintasan", nilai).addFlags(BUKA)

        private fun ke(ctx: Context, nilai: String, kunci: String): PendingIntent {
            // Alamatnya hanya pembeda, supaya dua tujuan tidak berbagi satu intent.
            val i = Intent(ctx, MainActivity::class.java).setAction(Intent.ACTION_MAIN).setData(Uri.fromParts(kunci, nilai, null)).putExtra(kunci, nilai).addFlags(BUKA)
            return PendingIntent.getActivity(ctx, 1, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
    }
}
