package id.griphub.code

import android.content.ActivityNotFoundException
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest

/**
 * Gambar yang dipilih pengguna untuk dikirim ke agent. Pemilihnya milik Android, jadi app tidak perlu izin membaca galeri.
 * Gambarnya selalu dibuat ulang: ukurannya mengecil, dan lokasi serta data kamera di dalamnya tidak ikut terkirim.
 */
object Gambar {
    const val PILIH = 8
    const val POTRET = 11
    const val PALING = 8
    private const val SISI = 2048
    private val lahir = System.currentTimeMillis()
    private var jawab: ((List<Uri>) -> Unit)? = null

    /** Pemilih gambar bisa membuat layar app dibuat ulang, jadi yang menunggu disimpan di sini, bukan di layarnya. */
    fun pilih(l: MainActivity, paling: Int, lalu: (List<Uri>) -> Unit) {
        jawab?.invoke(emptyList())
        jawab = lalu
        val baru = if (Build.VERSION.SDK_INT >= 33) {
            Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*").also { if (paling > 1) it.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, minOf(paling, MediaStore.getPickImagesMaxLimit())) }
        } else {
            null
        }
        val lama = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, paling > 1)
        for (i in listOfNotNull(baru, lama)) {
            try {
                @Suppress("DEPRECATION")
                return l.startActivityForResult(i, PILIH)
            } catch (_: ActivityNotFoundException) {
                // Tidak semua HP punya pemilih yang baru.
            }
        }
        dipilih(null)
    }

    /** Foto baru lewat app kamera milik HP. Hasilnya ditulis ke satu berkas sementara, yang dihapus begitu selesai dibaca. */
    fun potret(l: MainActivity, lalu: (List<Uri>) -> Unit) {
        jawab?.invoke(emptyList())
        jawab = lalu
        PenyediaBerkas.potret(l).delete()
        val uri = PenyediaBerkas.alamatPotret(l)
        val i = Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        i.clipData = android.content.ClipData.newRawUri(null, uri)
        try {
            @Suppress("DEPRECATION")
            l.startActivityForResult(i, POTRET)
        } catch (_: ActivityNotFoundException) {
            dipilih(null)
        }
    }

    fun dipotret(l: MainActivity, jadi: Boolean) {
        val ada = jadi && PenyediaBerkas.potret(l).length() > 0
        jawab?.invoke(if (ada) listOf(PenyediaBerkas.alamatPotret(l)) else emptyList())
        jawab = null
    }

    /** Gambar yang baru disalin di app lain. Memeriksa jenisnya saja tidak membaca isinya, jadi Android tidak memberi peringatan. */
    fun adaTempelan(ctx: Context) = ctx.getSystemService(ClipboardManager::class.java).primaryClipDescription?.hasMimeType("image/*") == true

    fun tempelan(ctx: Context): List<Uri> {
        val c = ctx.getSystemService(ClipboardManager::class.java).primaryClip ?: return emptyList()
        return List(c.itemCount) { c.getItemAt(it).uri }.filterNotNull().filter { it.scheme == "content" }
    }

    /** Gambar yang disisipkan keyboard. Selain `content://` tidak dibuka, supaya berkas app ini sendiri tidak bisa ditunjuk. */
    fun dariUri(ctx: Context, alamat: String) = Uri.parse(alamat).takeIf { it.scheme == "content" }?.let { simpan(ctx, it) }

    /** Isinya lewat berkas sementara, supaya jalurnya sama dengan gambar lain. */
    fun dariIsi(ctx: Context, isi: ByteArray): Map<String, Any>? {
        val f = File.createTempFile("papan", null, ctx.cacheDir)
        try {
            f.writeBytes(isi)
            return simpan(ctx, Uri.fromFile(f))
        } finally {
            f.delete()
        }
    }

    fun dipilih(data: Intent?) {
        val banyak = data?.clipData
        val semua = if (banyak != null) List(banyak.itemCount) { banyak.getItemAt(it).uri } else listOfNotNull(data?.data)
        jawab?.invoke(semua.filterNotNull())
        jawab = null
    }

    private fun folder(ctx: Context) = File(ctx.noBackupFilesDir, "gambar").also { it.mkdirs() }

    /** Null kalau berkasnya bukan gambar yang bisa dibaca. */
    fun simpan(ctx: Context, uri: Uri): Map<String, Any>? {
        val g = runCatching { if (Build.VERSION.SDK_INT >= 28) baca(ctx, uri) else bacaLama(ctx, uri) }.getOrNull() ?: return null
        val rata = if (!g.hasAlpha()) g else Bitmap.createBitmap(g.width, g.height, Bitmap.Config.ARGB_8888).also {
            Canvas(it).apply { drawColor(Color.WHITE); drawBitmap(g, 0f, 0f, null) }
        }
        val isi = ByteArrayOutputStream().also { rata.compress(Bitmap.CompressFormat.JPEG, 88, it) }.toByteArray()
        val sha = MessageDigest.getInstance("SHA-256").digest(isi).joinToString("") { "%02x".format(it) }
        val berkas = File(folder(ctx), sha)
        if (berkas.exists()) {
            berkas.setLastModified(System.currentTimeMillis())
        } else {
            val sementara = File(berkas.path + ".tmp")
            sementara.writeBytes(isi)
            check(sementara.renameTo(berkas)) { "gambar tidak bisa disimpan" }
        }
        return mapOf("sha" to sha, "mime" to "image/jpeg", "size" to isi.size, "path" to berkas.path)
    }

    /** Menghapus gambar sisa pemakaian sebelumnya yang tidak ditunggu pesan mana pun. Yang baru dibagikan ke app ini tidak ikut. */
    fun bersihkan(ctx: Context, dipakai: Set<String>) {
        folder(ctx).listFiles()?.filter { it.name !in dipakai && it.lastModified() < lahir - 1000 }?.forEach { it.delete() }
    }

    private fun kecil(lebar: Int, tinggi: Int) = maxOf(1f, maxOf(lebar, tinggi) / SISI.toFloat())

    @androidx.annotation.RequiresApi(28)
    private fun baca(ctx: Context, uri: Uri): Bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(ctx.contentResolver, uri)) { d, info, _ ->
        d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        val k = kecil(info.size.width, info.size.height)
        if (k > 1f) d.setTargetSize(maxOf(1, (info.size.width / k).toInt()), maxOf(1, (info.size.height / k).toInt()))
    }

    private fun bacaLama(ctx: Context, uri: Uri): Bitmap? {
        val r = ctx.contentResolver
        val ukur = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        r.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, ukur) }
        if (ukur.outWidth <= 0) return null
        val kasar = Integer.highestOneBit(kecil(ukur.outWidth, ukur.outHeight).toInt())
        val g = r.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = kasar }) } ?: return null
        val putar = r.openInputStream(uri)?.use {
            when (ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
        } ?: 0f
        val k = 1 / kecil(g.width, g.height)
        if (k == 1f && putar == 0f) return g
        return Bitmap.createBitmap(g, 0, 0, g.width, g.height, Matrix().apply { postScale(k, k); postRotate(putar) }, true)
    }
}
