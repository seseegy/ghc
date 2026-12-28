package id.griphub.code

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context

/**
 * Menanyakan hasil pesan terjadwal ke server milik pengguna, sebentar saja, setelah waktunya tiba. Android yang memilih
 * saatnya: HP yang sedang tidur boleh menundanya sampai bangun. Yang ditanyakan dan yang dikabarkan ditentukan sisi Dart.
 */
class PemeriksaJadwal : JobService() {
    override fun onStartJob(p: JobParameters): Boolean {
        kini = this to p
        Jembatan.siapkan(applicationContext)
        Jembatan.aksi(mapOf("jadwal" to "periksa"))
        return true
    }

    /** Dihentikan Android sebelum selesai, misalnya karena jaringannya hilang: dicoba lagi nanti. */
    override fun onStopJob(p: JobParameters): Boolean {
        kini = null
        nanti = null
        return true
    }

    companion object {
        private const val NOMOR = 71

        /** Yang sedang jalan. Hanya disentuh di jalur utama. */
        private var kini: Pair<PemeriksaJadwal, JobParameters>? = null

        /** Diatur selagi pemeriksaan berjalan. Android menghentikan yang sedang jalan kalau nomornya dipasang lagi. */
        private var nanti: (() -> Unit)? = null

        /** Paling cepat pada waktu itu, dan hanya kalau ada jaringan. Null: tidak ada yang perlu ditanyakan. */
        fun atur(ctx: Context, pada: Long?) {
            if (kini != null) {
                nanti = { atur(ctx, pada) }
                return
            }
            val j = ctx.getSystemService(JobScheduler::class.java)
            if (pada == null) return j.cancel(NOMOR)
            j.schedule(
                JobInfo.Builder(NOMOR, ComponentName(ctx, PemeriksaJadwal::class.java))
                    .setMinimumLatency((pada - System.currentTimeMillis()).coerceAtLeast(0))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true)
                    .build(),
            )
        }

        fun usai() {
            kini?.let { (s, p) -> s.jobFinished(p, false) }
            kini = null
            nanti?.invoke()
            nanti = null
        }
    }
}
