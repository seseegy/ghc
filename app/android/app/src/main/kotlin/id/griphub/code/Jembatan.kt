package id.griphub.code

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import com.google.zxing.qrcode.encoder.Encoder
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.embedding.engine.FlutterEngineCache
import io.flutter.embedding.engine.dart.DartExecutor
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.Executors
import org.json.JSONObject

/** Yang diminta sisi Dart dari Android; pasangannya `lib/hp.dart`. Satu untuk seluruh proses. */
object Jembatan {
    const val MESIN = "utama"
    var layar: LayarUtama? = null

    /** App sedang terlihat di layar HP. */
    var tampak = false

    /** Kunci app menyala: isinya tidak tampil di daftar app terakhir. */
    var rahasia = false
        private set
    private val utama = Handler(Looper.getMainLooper())
    private val kerja = Executors.newSingleThreadExecutor()

    /** Menyalin lampiran bisa lama, dan tanda tangan untuk menyambung ke server tidak boleh ikut menunggu. */
    private val salinan = Executors.newSingleThreadExecutor()
    private val tautan = Saluran()
    private val pindaian = Saluran()
    private val bagikan = Saluran()
    private val aksi = Saluran()
    private var kamera: Kamera? = null

    /** Notifikasi ditekan, atau tombolnya. */
    fun aksi(x: Map<String, String?>) = aksi.kirim(x)

    /** Kabar yang tidak berarti apa-apa kalau app sedang tidak berjalan. */
    fun kabariKalauHidup(x: Map<String, String?>) {
        if (FlutterEngineCache.getInstance().contains(MESIN)) utama.post { aksi.kirimKiniSaja(x) }
    }

    fun siapkan(ctx: Context) {
        if (FlutterEngineCache.getInstance().contains(MESIN)) return
        val mesin = FlutterEngine(ctx)
        pasang(ctx, mesin)
        mesin.dartExecutor.executeDartEntrypoint(DartExecutor.DartEntrypoint.createDefault())
        FlutterEngineCache.getInstance().put(MESIN, mesin)
    }

    fun tautan(alamat: String) = tautan.kirim(alamat)

    fun bagikan(ctx: Context, teks: String?, uri: List<Uri>) = salinan.execute {
        // Yang mengaku gambar tetapi tidak terbaca tetap bisa ikut sebagai berkas biasa.
        val gambar = uri.map { u -> (if (ctx.contentResolver.getType(u)?.startsWith("image/") == true) Gambar.simpan(ctx, u) else null) ?: Berkas.salin(ctx, u) }
        utama.post { bagikan.kirim(mapOf("teks" to teks, "gambar" to gambar)) }
    }

    private fun pasang(ctx: Context, mesin: FlutterEngine) {
        val pos = mesin.dartExecutor.binaryMessenger
        EventChannel(pos, "griphub/tautan").setStreamHandler(tautan)
        EventChannel(pos, "griphub/pindaian").setStreamHandler(pindaian)
        EventChannel(pos, "griphub/bagikan").setStreamHandler(bagikan)
        EventChannel(pos, "griphub/aksi").setStreamHandler(aksi)
        EventChannel(pos, "griphub/jaringan").setStreamHandler(Jaringan(ctx))
        MethodChannel(pos, "griphub/hp").setMethodCallHandler { m, jawab ->
            /** Keystore bisa puluhan milidetik, jadi tidak di jalur layar. */
            fun latar(di: java.util.concurrent.Executor = kerja, isi: () -> Any?) = di.execute {
                val r = runCatching(isi)
                utama.post { r.fold({ jawab.success(it) }, { jawab.error("gagal", "${it.javaClass.simpleName}: ${it.message}", null) }) }
            }
            fun langsung(isi: () -> Any?) = runCatching(isi).fold({ jawab.success(it) }, { jawab.error("gagal", "${it.javaClass.simpleName}: ${it.message}", null) })
            when (m.method) {
                "kunci" -> latar { KunciChip.publik() }
                "tanda" -> latar { KunciChip.tanda(m.arguments as ByteArray) }
                "hapusKunci" -> latar { KunciChip.hapus(); null }
                "nama" -> langsung { nama(ctx) }
                // Tidak ikut cadangan Google, dan tidak ikut pindah ke HP lain.
                "folder" -> langsung { ctx.noBackupFilesDir.path }
                "jaga" -> langsung { PenjagaPairing.atur(ctx, m.arguments == true); null }
                "buka" -> langsung {
                    val alamat = Uri.parse(m.arguments as String)
                    require(alamat.scheme == "https") { "hanya https" }
                    ctx.startActivity(Intent(Intent.ACTION_VIEW, alamat).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    null
                }
                "qr" -> latar { qr(m.arguments as String) }
                "kamera" -> {
                    val l = layar ?: return@setMethodCallHandler jawab.success(null)
                    l.mintaKamera { boleh ->
                        if (!boleh) return@mintaKamera jawab.success(null)
                        kamera?.tutup()
                        kamera = Kamera(ctx, mesin.renderer.createSurfaceProducer(), { utama.post { pindaian.kirimKiniSaja(it) } }).also { k ->
                            k.buka { info -> utama.post { jawab.success(info) } }
                        }
                    }
                }
                "tutupKamera" -> {
                    kamera?.tutup()
                    kamera = null
                    jawab.success(null)
                }
                "rahasia" -> langsung { rahasia = m.arguments == true; layar?.tutupiDaftarApp(rahasia); null }
                "gambar" -> {
                    val l = layar ?: return@setMethodCallHandler jawab.success(emptyList<Any>())
                    Gambar.pilih(l, m.arguments as Int) { uri -> latar(salinan) { uri.map { Gambar.simpan(ctx, it) } } }
                }
                // App ini punya izin kamera di daftarnya, jadi Android mensyaratkannya juga untuk app kamera milik HP.
                "potret" -> {
                    val l = layar ?: return@setMethodCallHandler jawab.success(emptyList<Any>())
                    l.mintaKamera { boleh ->
                        if (!boleh) return@mintaKamera jawab.success(null)
                        Gambar.potret(l) { uri -> latar(salinan) { uri.map { Gambar.simpan(ctx, it) }.also { PenyediaBerkas.potret(ctx).delete() } } }
                    }
                }
                "adaTempelan" -> langsung { Gambar.adaTempelan(ctx) }
                "tempelan" -> latar(salinan) { Gambar.tempelan(ctx).take(m.arguments as Int).map { Gambar.simpan(ctx, it) } }
                "gambarUri" -> latar { Gambar.dariUri(ctx, m.arguments as String) }
                "gambarIsi" -> latar { Gambar.dariIsi(ctx, m.arguments as ByteArray) }
                "berkas" -> {
                    val l = layar ?: return@setMethodCallHandler jawab.success(emptyList<Any>())
                    Berkas.pilih(l, m.arguments as Int) { uri -> latar(salinan) { uri.map { Berkas.salin(ctx, it) } } }
                }
                "bagikanBerkas" -> latar { ctx.startActivity(Berkas.bagikan(ctx, m.argument<String>("nama")!!, m.argument<String>("mime")!!, m.argument<ByteArray>("isi")!!)); null }
                "bagikanTeks" -> latar { ctx.startActivity(Berkas.bagikanTeks(m.arguments as String)); null }
                "simpanBerkas" -> {
                    val l = layar ?: return@setMethodCallHandler jawab.success(false)
                    Berkas.simpan(l, m.argument<String>("nama")!!, m.argument<String>("mime")!!) { uri ->
                        latar {
                            if (uri == null) return@latar false
                            ctx.contentResolver.openOutputStream(uri, "wt")!!.use { it.write(m.argument<ByteArray>("isi")!!) }
                            true
                        }
                    }
                }
                "keadaanHp" -> langsung { mapOf("android" to Build.VERSION.RELEASE, "baterai" to baterai(ctx)) }
                "setelanApp" -> langsung {
                    ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    null
                }
                "kabarBoleh" -> langsung { Kabar.boleh(ctx) }
                "kabarMinta" -> layar?.mintaKabar { jawab.success(Kabar.boleh(ctx)) } ?: jawab.success(Kabar.boleh(ctx))
                "kabarSetelan" -> langsung { Kabar.bukaSetelan(ctx); null }
                "kabar" -> langsung { Kabar.tampil(ctx, m.arguments as Map<*, *>); null }
                "tutupKabar" -> langsung { Kabar.tutup(ctx, m.arguments as String); null }
                "papanBisa" -> langsung { IsiPapan.bisa(ctx) }
                "pasangPapan" -> langsung { IsiPapan.pasang(ctx, m.argument<String>("jenis")!!, m.argument<String>("atur")) }
                "papanTerpasang" -> langsung { IsiPapan.terpasang(ctx) }
                "aturPapan" -> langsung { IsiPapan.atur(ctx, m.argument<Int>("id")!!, m.argument<String>("atur")!!); null }
                "papan" -> langsung { IsiPapan.isi(ctx, m.arguments as Map<*, *>); null }
                "keLayarUtama" -> langsung { layar?.moveTaskToBack(true); null }
                "kabarAktif" -> langsung { Kabar.aktif(ctx) }
                "jagaKerja" -> langsung { PenjagaKerja.atur(ctx, m.argument<Boolean>("nyala") == true, m.argument<String>("judul") ?: "", m.argument<String>("isi") ?: "", m.argument<Boolean>("bangun") != false, m.argument<Map<String, Any?>>("pulau")); null }
                "periksaJadwal" -> langsung { PemeriksaJadwal.atur(ctx, (m.arguments as Number?)?.toLong()); null }
                "periksaUsai" -> langsung { PemeriksaJadwal.usai(); null }
                "ingat" -> langsung { Pengingat.tampil(ctx, JSONObject(m.arguments as String)); null }
                "aturIngat" -> langsung { Pengingat.atur(ctx, m.argument<Number>("cek")?.toLong(), m.argument<String>("siap")!!); null }
                "aksiIngat" -> langsung { Pengingat.ambilAksi(ctx) }
                "tutupIngat" -> langsung { Pengingat.tutup(ctx, m.arguments as String); null }
                "ingatUsai" -> langsung { HitungIngat.usai(); null }
                "ikon" -> langsung { Ikon.keadaan(ctx) }
                "aturIkon" -> langsung { Ikon.atur(ctx, m.argument<String>("mau")!!, m.argument<Boolean>("segera") == true, m.argument<Number>("cek")?.toLong()); null }
                "pulau" -> langsung { Pulau.keadaan(ctx) }
                "pulauCoba" -> langsung { Pulau.coba(ctx, m.arguments as List<*>); null }
                "bersihkanGambar" -> latar { Gambar.bersihkan(ctx, (m.arguments as List<*>).map { "$it" }.toSet()); null }
                else -> jawab.notImplemented()
            }
        }
    }

    /** Yang dibatasi pengguna atau Android tidak boleh menjaga sambungan di belakang. */
    private fun baterai(ctx: Context): String = when {
        Build.VERSION.SDK_INT >= 28 && ctx.getSystemService(ActivityManager::class.java).isBackgroundRestricted -> "dibatasi"
        ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName) -> "bebas"
        else -> "biasa"
    }

    private fun nama(ctx: Context): String {
        val diberi = if (Build.VERSION.SDK_INT >= 25) Settings.Global.getString(ctx.contentResolver, Settings.Global.DEVICE_NAME) else null
        return diberi?.takeIf { it.isNotBlank() } ?: if (Build.MODEL.startsWith(Build.MANUFACTURER, true)) Build.MODEL else "${Build.MANUFACTURER} ${Build.MODEL}"
    }

    /** Satu byte ukuran, lalu satu byte per modul. */
    private fun qr(teks: String): ByteArray {
        val q = Encoder.encode(teks, ErrorCorrectionLevel.L).matrix
        return ByteArray(1 + q.width * q.height).also {
            it[0] = q.width.toByte()
            for (y in 0 until q.height) for (x in 0 until q.width) it[1 + y * q.width + x] = q.get(x, y)
        }
    }

    /** Kabar yang datang sebelum Dart mendengarkan disimpan dulu. */
    private class Saluran : EventChannel.StreamHandler {
        private var sink: EventChannel.EventSink? = null
        private val antre = ArrayDeque<Any>()

        fun kirim(x: Any) {
            sink?.success(x) ?: antre.add(x)
        }

        fun kirimKiniSaja(x: Any) {
            sink?.success(x)
        }

        override fun onListen(arg: Any?, s: EventChannel.EventSink) {
            sink = s
            while (antre.isNotEmpty()) s.success(antre.removeFirst())
        }

        override fun onCancel(arg: Any?) {
            sink = null
        }
    }

    private class Jaringan(ctx: Context) : EventChannel.StreamHandler {
        private val cm = ctx.getSystemService(ConnectivityManager::class.java)
        private var pantau: ConnectivityManager.NetworkCallback? = null

        override fun onListen(arg: Any?, sink: EventChannel.EventSink) {
            // Tanpa jaringan sama sekali, Android tidak mengabarkan apa pun saat didaftarkan.
            if (cm.activeNetwork == null) sink.success(mapOf("id" to null))
            pantau = object : ConnectivityManager.NetworkCallback() {
                private var terakhir: String? = null

                override fun onCapabilitiesChanged(n: Network, c: NetworkCapabilities) {
                    // Android menandai jaringan ini setelah pemeriksaannya sendiri ke internet berhasil.
                    val siap = c.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                    if ("$n $siap" == terakhir) return
                    terakhir = "$n $siap"
                    utama.post { sink.success(mapOf("id" to "$n", "siap" to siap)) }
                }

                override fun onLost(n: Network) {
                    terakhir = null
                    utama.post { sink.success(mapOf("id" to null)) }
                }
            }.also { cm.registerDefaultNetworkCallback(it) }
        }

        override fun onCancel(arg: Any?) {
            pantau?.let { cm.unregisterNetworkCallback(it) }
            pantau = null
        }
    }
}
