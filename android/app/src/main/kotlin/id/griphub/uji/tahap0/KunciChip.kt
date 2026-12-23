package id.griphub.uji.tahap0

import android.os.Build
import android.os.SystemClock
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec

/** Kunci P-256 yang dibuat dan tinggal di chip HP. Tidak ada cara mengeluarkan bagian rahasianya. */
object KunciChip {
    private const val UTAMA = "uji-utama"
    private val toko: KeyStore by lazy { KeyStore.getInstance("AndroidKeyStore").apply { load(null) } }

    private fun buat(nama: String, strongBox: Boolean) {
        val spec = KeyGenParameterSpec.Builder(nama, KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
        if (Build.VERSION.SDK_INT >= 28) spec.setIsStrongBoxBacked(strongBox)
        KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore").run {
            initialize(spec.build())
            generateKeyPair()
        }
    }

    private fun rahasia(nama: String) = toko.getKey(nama, null) as PrivateKey

    /** Chip terpisah (StrongBox) bila ada; kalau tidak, bagian aman di prosesor (TEE). */
    private fun siapkan() {
        if (toko.containsAlias(UTAMA)) return
        if (Build.VERSION.SDK_INT >= 28) {
            try {
                return buat(UTAMA, true)
            } catch (_: Exception) {
            }
        }
        buat(UTAMA, false)
    }

    private fun tempat(nama: String): String {
        val k = rahasia(nama)
        val info = KeyFactory.getInstance(k.algorithm, "AndroidKeyStore").getKeySpec(k, KeyInfo::class.java)
        if (Build.VERSION.SDK_INT >= 31) {
            return when (info.securityLevel) {
                KeyProperties.SECURITY_LEVEL_STRONGBOX -> "StrongBox"
                KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT -> "TEE"
                KeyProperties.SECURITY_LEVEL_SOFTWARE -> "perangkat lunak"
                else -> "tidak diketahui"
            }
        }
        @Suppress("DEPRECATION")
        return if (info.isInsideSecureHardware) "chip aman" else "perangkat lunak"
    }

    @Synchronized
    fun publik(): Map<String, Any> {
        siapkan()
        val w = (toko.getCertificate(UTAMA).publicKey as ECPublicKey).w
        fun pas(b: ByteArray) = ByteArray(32).also { b.takeLast(32).toByteArray().run { copyInto(it, 32 - size) } }
        return mapOf("titik" to byteArrayOf(4) + pas(w.affineX.toByteArray()) + pas(w.affineY.toByteArray()), "tempat" to tempat(UTAMA))
    }

    fun tanda(data: ByteArray, nama: String = UTAMA): ByteArray = Signature.getInstance("SHA256withECDSA").run {
        initSign(rahasia(nama))
        update(data)
        sign()
    }

    /** Nilai tengah dari lima tanda tangan, di StrongBox dan di TEE. */
    @Synchronized
    fun ukur(): Map<String, Int> {
        val hasil = LinkedHashMap<String, Int>()
        for (strongBox in listOf(true, false)) {
            if (strongBox && Build.VERSION.SDK_INT < 28) continue
            val nama = "uji-ukur"
            try {
                buat(nama, strongBox)
                val lama = List(5) {
                    val t = SystemClock.elapsedRealtime()
                    tanda(ByteArray(300), nama)
                    (SystemClock.elapsedRealtime() - t).toInt()
                }.sorted()
                hasil[tempat(nama)] = lama[2]
            } catch (_: Exception) {
            } finally {
                runCatching { toko.deleteEntry(nama) }
            }
        }
        return hasil
    }
}
