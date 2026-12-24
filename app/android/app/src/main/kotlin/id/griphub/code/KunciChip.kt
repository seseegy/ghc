package id.griphub.code

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec

/** Kunci P-256 yang dibuat dan tinggal di chip HP. Tidak ada cara mengeluarkan bagian rahasianya. */
object KunciChip {
    private const val NAMA = "griphub"
    private val toko: KeyStore by lazy { KeyStore.getInstance("AndroidKeyStore").apply { load(null) } }

    private fun buat(strongBox: Boolean) {
        val spec = KeyGenParameterSpec.Builder(NAMA, KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
        if (Build.VERSION.SDK_INT >= 28) spec.setIsStrongBoxBacked(strongBox)
        KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore").run {
            initialize(spec.build())
            generateKeyPair()
        }
    }

    /** Chip terpisah (StrongBox) bila ada; kalau tidak, bagian aman di prosesor. */
    private fun siapkan() {
        if (toko.containsAlias(NAMA)) return
        if (Build.VERSION.SDK_INT >= 28) {
            try {
                return buat(true)
            } catch (_: Exception) {
            }
        }
        buat(false)
    }

    /** Titik kunci publik, 65 byte tanpa dimampatkan. */
    @Synchronized
    fun publik(): ByteArray {
        siapkan()
        val w = (toko.getCertificate(NAMA).publicKey as ECPublicKey).w
        fun pas(b: ByteArray) = ByteArray(32).also { b.takeLast(32).toByteArray().run { copyInto(it, 32 - size) } }
        return byteArrayOf(4) + pas(w.affineX.toByteArray()) + pas(w.affineY.toByteArray())
    }

    @Synchronized
    fun tanda(data: ByteArray): ByteArray = Signature.getInstance("SHA256withECDSA").run {
        initSign(toko.getKey(NAMA, null) as PrivateKey)
        update(data)
        sign()
    }

    @Synchronized
    fun hapus() = toko.deleteEntry(NAMA)
}
