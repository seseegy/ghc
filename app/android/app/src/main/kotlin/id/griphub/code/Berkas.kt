package id.griphub.code

import android.content.ActivityNotFoundException
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException
import java.security.MessageDigest

/** Berkas selain gambar: dipilih untuk dikirim ke agent, atau dikeluarkan dari app lewat menu bagikan dan simpan. */
object Berkas {
    const val PILIH = 9
    const val SIMPAN = 10
    private var dipilih: ((List<Uri>) -> Unit)? = null
    private var disimpan: ((Uri?) -> Unit)? = null

    fun pilih(l: LayarUtama, paling: Int, lalu: (List<Uri>) -> Unit) {
        dipilih?.invoke(emptyList())
        dipilih = lalu
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, paling > 1)
        try {
            @Suppress("DEPRECATION")
            l.startActivityForResult(i, PILIH)
        } catch (_: ActivityNotFoundException) {
            hasil(PILIH, null)
        }
    }

    /** Tempatnya dipilih pengguna, jadi app tidak perlu izin menulis ke penyimpanan. */
    fun simpan(l: LayarUtama, nama: String, mime: String, lalu: (Uri?) -> Unit) {
        disimpan?.invoke(null)
        disimpan = lalu
        val i = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, nama)
        try {
            @Suppress("DEPRECATION")
            l.startActivityForResult(i, SIMPAN)
        } catch (_: ActivityNotFoundException) {
            hasil(SIMPAN, null)
        }
    }

    fun hasil(kode: Int, data: Intent?) {
        if (kode == SIMPAN) {
            disimpan?.invoke(data?.data)
            disimpan = null
            return
        }
        val banyak = data?.clipData
        val semua = if (banyak != null) List(banyak.itemCount) { banyak.getItemAt(it).uri } else listOfNotNull(data?.data)
        dipilih?.invoke(semua.filterNotNull())
        dipilih = null
    }

    /** Disalin apa adanya, berapa pun besarnya. Null kalau tidak bisa dibaca, kosong, atau penyimpanannya tidak cukup. */
    fun salin(ctx: Context, uri: Uri): Map<String, Any>? = runCatching {
        val r = ctx.contentResolver
        val nama = r.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: uri.lastPathSegment ?: "berkas"
        val folder = File(ctx.noBackupFilesDir, "gambar").also { it.mkdirs() }
        // Di folder yang sama, supaya berkas besar cukup diganti namanya dan tidak ditulis dua kali.
        val sementara = File.createTempFile("kirim", ".tmp", folder)
        try {
            val sidik = MessageDigest.getInstance("SHA-256")
            var ukuran = 0L
            r.openInputStream(uri)!!.use { dari ->
                sementara.outputStream().use { ke ->
                    val b = ByteArray(256 * 1024)
                    while (true) {
                        val n = dari.read(b)
                        if (n < 0) break
                        ukuran += n
                        sidik.update(b, 0, n)
                        ke.write(b, 0, n)
                    }
                }
            }
            if (ukuran == 0L) return null
            val sha = sidik.digest().joinToString("") { "%02x".format(it) }
            val berkas = File(folder, sha)
            if (!berkas.exists()) check(sementara.renameTo(berkas)) { "berkas tidak bisa disimpan" }
            berkas.setLastModified(System.currentTimeMillis())
            mapOf("sha" to sha, "mime" to (r.getType(uri) ?: "application/octet-stream"), "size" to ukuran, "path" to berkas.path, "name" to nama.takeLast(200))
        } finally {
            sementara.delete()
        }
    }.getOrNull()

    fun bagikanTeks(teks: String): Intent = Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, teks), null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    private fun folder(ctx: Context) = File(ctx.cacheDir, "bagikan").also { it.mkdirs() }

    fun bagikan(ctx: Context, nama: String, mime: String, isi: ByteArray): Intent {
        // Yang dibagikan sebelumnya tidak diperlukan lagi setelah sejam.
        folder(ctx).listFiles()?.filter { it.lastModified() < System.currentTimeMillis() - 3_600_000 }?.forEach { it.delete() }
        val aman = nama.replace(Regex("[^\\p{L}\\p{N}._ -]"), "_").trimStart('.').ifEmpty { "berkas" }
        File(folder(ctx), aman).writeBytes(isi)
        val uri = Uri.Builder().scheme("content").authority("${ctx.packageName}.berkas").appendPath(aman).build()
        val kirim = Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        kirim.clipData = android.content.ClipData.newRawUri(null, uri)
        return Intent.createChooser(kirim, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
}

/**
 * Membukakan berkas di folder `bagikan`, hanya untuk dibaca, dan hanya untuk app yang diberi izin lewat menu bagikan.
 * Satu-satunya yang boleh ditulis dari luar adalah foto yang sedang diminta dari app kamera.
 */
class PenyediaBerkas : ContentProvider() {
    private fun berkas(uri: Uri): File {
        if (uri.pathSegments == listOf("potret", "foto.jpg")) return potret(context!!)
        val folder = File(context!!.cacheDir, "bagikan").canonicalFile
        val f = File(folder, uri.lastPathSegment ?: "").canonicalFile
        if (uri.pathSegments.size != 1 || f.parentFile != folder || !f.isFile) throw FileNotFoundException("$uri")
        return f
    }

    override fun onCreate() = true

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor = berkas(uri).let { ParcelFileDescriptor.open(it, if (mode != "r" && it == potret(context!!)) ParcelFileDescriptor.parseMode(mode) else ParcelFileDescriptor.MODE_READ_ONLY) }

    override fun query(uri: Uri, kolom: Array<String>?, a: String?, b: Array<String>?, c: String?): Cursor {
        val f = berkas(uri)
        val semua = (kolom ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)).filter { it == OpenableColumns.DISPLAY_NAME || it == OpenableColumns.SIZE }
        return MatrixCursor(semua.toTypedArray()).apply { addRow(semua.map { if (it == OpenableColumns.SIZE) f.length() else f.name }) }
    }

    override fun getType(uri: Uri): String = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(uri.lastPathSegment?.substringAfterLast('.', "")?.lowercase()) ?: "application/octet-stream"

    override fun insert(uri: Uri, v: ContentValues?): Uri? = null
    override fun delete(uri: Uri, a: String?, b: Array<String>?) = 0
    override fun update(uri: Uri, v: ContentValues?, a: String?, b: Array<String>?) = 0

    companion object {
        fun potret(ctx: Context) = File(File(ctx.cacheDir, "potret").also { it.mkdirs() }, "foto.jpg")
        fun alamatPotret(ctx: Context): Uri = Uri.Builder().scheme("content").authority("${ctx.packageName}.berkas").appendPath("potret").appendPath("foto.jpg").build()
    }
}
