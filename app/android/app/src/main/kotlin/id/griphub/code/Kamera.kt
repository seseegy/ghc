package id.griphub.code

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.ImageFormat
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.util.Size
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.NotFoundException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import io.flutter.view.TextureRegistry

/** Kamera belakang untuk membaca satu kode QR. Gambarnya tampil sebagai tekstur Flutter dan tidak pernah disimpan. */
class Kamera(private val ctx: Context, private val tekstur: TextureRegistry.SurfaceProducer, private val terbaca: (String) -> Unit) {
    private val jalur = HandlerThread("kamera").apply { start() }
    private val tangan = Handler(jalur.looper)
    private var alat: CameraDevice? = null
    private var pembaca: ImageReader? = null
    private var ditutup = false
    private val pengurai = MultiFormatReader().apply {
        // Terminal gelap menampilkan kodenya terbalik: terang di atas gelap.
        setHints(mapOf(DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE), DecodeHintType.TRY_HARDER to true, DecodeHintType.ALSO_INVERTED to true))
    }

    /** [siap] dipanggil sekali: ukuran dan putaran gambarnya, atau null kalau kameranya tidak bisa dipakai. */
    @SuppressLint("MissingPermission")
    fun buka(siap: (Map<String, Any>?) -> Unit) {
        var sudah = false
        fun jawab(x: Map<String, Any>?) {
            if (sudah) return
            sudah = true
            siap(x)
        }
        tangan.post {
            try {
                val m = ctx.getSystemService(CameraManager::class.java)
                val sifat = m.cameraIdList.associateWith { m.getCameraCharacteristics(it) }
                val id = sifat.entries.firstOrNull { it.value[CameraCharacteristics.LENS_FACING] == CameraCharacteristics.LENS_FACING_BACK }?.key ?: sifat.keys.firstOrNull() ?: return@post jawab(null)
                val peta = sifat.getValue(id)[CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP]!!
                val ukuran = pilih(peta.getOutputSizes(SurfaceTexture::class.java).toList(), peta.getOutputSizes(ImageFormat.YUV_420_888).toList())
                val putar = sifat.getValue(id)[CameraCharacteristics.SENSOR_ORIENTATION] ?: 90
                tekstur.setSize(ukuran.width, ukuran.height)
                val baca = ImageReader.newInstance(ukuran.width, ukuran.height, ImageFormat.YUV_420_888, 2).also { pembaca = it }
                baca.setOnImageAvailableListener({ urai(it) }, tangan)
                m.openCamera(id, object : CameraDevice.StateCallback() {
                    override fun onOpened(c: CameraDevice) {
                        if (ditutup) return c.close()
                        alat = c
                        try {
                            mulai(c, baca) { berhasil ->
                                // Tekstur yang sudah tegak sendiri hanya bertukar lebar dan tinggi; yang lain diputar di Dart.
                                val tegak = tekstur.handlesCropAndRotation()
                                val tukar = tegak && putar % 180 != 0
                                jawab(if (!berhasil) null else mapOf(
                                    "tekstur" to tekstur.id(),
                                    "lebar" to if (tukar) ukuran.height else ukuran.width,
                                    "tinggi" to if (tukar) ukuran.width else ukuran.height,
                                    "putar" to if (tegak) 0 else putar / 90,
                                ))
                            }
                        } catch (_: Exception) {
                            jawab(null)
                        }
                    }

                    override fun onDisconnected(c: CameraDevice) {
                        c.close()
                        jawab(null)
                    }

                    override fun onError(c: CameraDevice, galat: Int) {
                        c.close()
                        jawab(null)
                    }
                }, tangan)
            } catch (_: Exception) {
                jawab(null)
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun mulai(c: CameraDevice, baca: ImageReader, siap: (Boolean) -> Unit) {
        val layar = tekstur.surface
        c.createCaptureSession(listOf(layar, baca.surface), object : CameraCaptureSession.StateCallback() {
            override fun onConfigured(s: CameraCaptureSession) {
                if (ditutup) return siap(false)
                try {
                    s.setRepeatingRequest(c.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                        addTarget(layar)
                        addTarget(baca.surface)
                        set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
                    }.build(), null, tangan)
                    siap(true)
                } catch (_: Exception) {
                    siap(false)
                }
            }

            override fun onConfigureFailed(s: CameraCaptureSession) = siap(false)
        }, tangan)
    }

    /** Ukuran yang dipunya keduanya, paling dekat dengan 1280 x 720: cukup tajam untuk QR di layar, ringan diurai. */
    private fun pilih(a: List<Size>, b: List<Size>): Size =
        a.filter { it in b }.ifEmpty { b }.minBy { kotlin.math.abs(it.width * it.height - 1280 * 720) + if (it.width * 9 == it.height * 16) 0 else 200_000 }

    private fun urai(r: ImageReader) {
        val g = r.acquireLatestImage() ?: return
        val teks = g.use {
            val y = it.planes[0]
            val data = ByteArray(y.buffer.remaining()).also(y.buffer::get)
            // Baris terakhir bisa lebih pendek dari langkahnya.
            val lebar = y.rowStride
            val penuh = if (data.size >= lebar * it.height) data else data.copyOf(lebar * it.height)
            val sumber = PlanarYUVLuminanceSource(penuh, lebar, it.height, 0, 0, it.width, it.height, false)
            try {
                pengurai.decodeWithState(BinaryBitmap(HybridBinarizer(sumber))).text
            } catch (_: NotFoundException) {
                null
            } finally {
                pengurai.reset()
            }
        }
        if (teks != null && !ditutup) terbaca(teks)
    }

    fun tutup() {
        if (ditutup) return
        ditutup = true
        tangan.post {
            alat?.close()
            pembaca?.close()
            Handler(ctx.mainLooper).post { tekstur.release() }
            jalur.quitSafely()
        }
    }
}
