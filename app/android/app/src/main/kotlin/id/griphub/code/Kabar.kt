package id.griphub.code

import android.Manifest
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.provider.Settings
import android.widget.Toast
import org.json.JSONObject

/** Notifikasi chat. Isinya ditulis sisi Dart (`keadaan/pengabar.dart`); di sini hanya ditampilkan. */
object Kabar {
    private const val NOMOR = 2
    const val BALASAN = "balasan"
    private fun m(ctx: Context) = ctx.getSystemService(NotificationManager::class.java)

    fun boleh(ctx: Context) = m(ctx).areNotificationsEnabled() && (Build.VERSION.SDK_INT < 33 || ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)

    fun bukaSetelan(ctx: Context) {
        val i = if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName) else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}"))
        ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** Saluran bisa diatur sendiri-sendiri di setelan Android. */
    private fun saluran(ctx: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        m(ctx).createNotificationChannels(
            listOf(
                NotificationChannel("tanya", ctx.getString(R.string.kabar_tanya), NotificationManager.IMPORTANCE_HIGH),
                NotificationChannel("selesai", ctx.getString(R.string.kabar_selesai), NotificationManager.IMPORTANCE_DEFAULT),
                NotificationChannel("jaga", ctx.getString(R.string.kabar_jaga), NotificationManager.IMPORTANCE_LOW).also { it.setShowBadge(false) },
                // Island tidak muncul dari saluran prioritas rendah. Yang ini setara bawaan, tetapi tanpa suara dan getar.
                NotificationChannel("jaga_pulau", ctx.getString(R.string.kabar_pulau), NotificationManager.IMPORTANCE_DEFAULT).also {
                    it.setShowBadge(false)
                    it.setSound(null, null)
                    it.enableVibration(false)
                },
            ),
        )
    }

    @Suppress("DEPRECATION")
    private fun bangun(ctx: Context, saluran: String): Notification.Builder {
        saluran(ctx)
        val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(ctx, saluran) else Notification.Builder(ctx).setPriority(if (saluran == "tanya") Notification.PRIORITY_HIGH else if (saluran == "jaga") Notification.PRIORITY_LOW else Notification.PRIORITY_DEFAULT)
        return b.setSmallIcon(R.drawable.ic_nempel).setColor(0xFF5F5CF5.toInt())
    }

    private fun buka(ctx: Context, chat: String?): PendingIntent {
        val i = Intent(ctx, LayarUtama::class.java).setAction(Intent.ACTION_MAIN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        // Alamatnya hanya pembeda, supaya notifikasi dua chat tidak berbagi satu tujuan.
        if (chat != null) i.setData(Uri.fromParts("chat", chat, null)).putExtra("chat", chat)
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun jawab(ctx: Context, chat: String, a: Map<*, *>): Intent {
        val id = "${a["id"]}"
        return Intent(ctx, PenerimaAksi::class.java).setData(Uri.fromParts("aksi", "$chat/$id", null)).putExtra("chat", chat).putExtra("aksi", id).putExtra("tanya", a["tanya"] as String?).putExtra("sidik", a["sidik"] as String?).putExtra("aman", a["aman"] == true)
    }

    private fun aksi(ctx: Context, chat: String, a: Map<*, *>): Notification.Action {
        val i = jawab(ctx, chat, a)
        val petunjuk = a["petunjuk"] as String?
        // Balasan ditulis Android ke dalam intent ini, jadi yang satu itu harus bisa diubah.
        val ubah = if (petunjuk == null || Build.VERSION.SDK_INT < 31) PendingIntent.FLAG_UPDATE_CURRENT or (if (petunjuk == null) PendingIntent.FLAG_IMMUTABLE else 0) else PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        val b = Notification.Action.Builder(Icon.createWithResource(ctx, R.drawable.ic_nempel), "${a["label"]}", PendingIntent.getBroadcast(ctx, 0, i, ubah))
        if (petunjuk != null) b.addRemoteInput(RemoteInput.Builder(BALASAN).setLabel(petunjuk).build())
        if (Build.VERSION.SDK_INT >= 31) b.setAuthenticationRequired(a["aman"] != true)
        return b.build()
    }

    /** Menolak izin dari pengingatnya. Diperiksa lagi seperti tombol lainnya. */
    fun tolak(ctx: Context, a: JSONObject, ingat: String): PendingIntent {
        val x = mapOf("id" to a.getString("id"), "tanya" to a.getString("tanya"), "sidik" to a.getString("sidik"), "aman" to true)
        return PendingIntent.getBroadcast(ctx, 0, jawab(ctx, a.getString("chat"), x).putExtra("ingat", ingat), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    fun tampil(ctx: Context, x: Map<*, *>) {
        val chat = x["chat"] as String
        val pulau = x["pulau"] as? Map<*, *>
        val b = bangun(ctx, x["saluran"] as String)
            .setContentTitle(x["judul"] as String)
            .setContentText(x["isi"] as String)
            .setContentIntent(buka(ctx, chat))
            .setAutoCancel(true)
            .setOnlyAlertOnce(x["diam"] == true)
            .setWhen((x["waktu"] as Number).toLong())
            .setShowWhen(true)
            .setCategory(if (x["saluran"] == "tanya") Notification.CATEGORY_MESSAGE else Notification.CATEGORY_STATUS)
            // Di layar kunci yang menyembunyikan isi, yang tampil hanya bahwa ada kabar.
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(bangun(ctx, x["saluran"] as String).setContentTitle(ctx.getString(R.string.app)).setContentText(x["publik"] as String).build())
        for (a in x["aksi"] as List<*>) b.addAction(aksi(ctx, chat, a as Map<*, *>))
        // Island butuh notifikasi polos. Yang belum diizinkan sistem tetap mendapat isi panjangnya.
        if (pulau == null || Pulau.keadaan(ctx) != "boleh") b.setStyle(Notification.BigTextStyle().bigText((x["panjang"] ?: x["isi"]) as String))
        val n = b.build()
        if (pulau != null) Pulau.tempel(ctx, n, pulau, buka(ctx, chat)) { PendingIntent.getBroadcast(ctx, 0, jawab(ctx, chat, it), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
        m(ctx).notify(chat, NOMOR, n)
    }

    fun tutup(ctx: Context, chat: String) = m(ctx).cancel(chat, NOMOR)

    fun aktif(ctx: Context): List<String> = m(ctx).activeNotifications.filter { it.id == NOMOR }.mapNotNull { it.tag }

    fun penjaga(ctx: Context, judul: String, isi: String, pulau: Map<*, *>? = null): Notification {
        val chat = pulau?.get("chat") as String?
        val n = bangun(ctx, if (pulau == null) "jaga" else "jaga_pulau").setContentTitle(judul).setContentText(isi).setOngoing(true).setShowWhen(false).setOnlyAlertOnce(true).setContentIntent(buka(ctx, chat)).build()
        // Tidak ada tombol yang menjawab di notifikasi ini.
        if (pulau != null) Pulau.tempel(ctx, n, pulau, buka(ctx, chat)) { buka(ctx, chat) }
        return n
    }

    private const val NOMOR_CONTOH = 4

    fun contoh(ctx: Context, x: Map<*, *>) {
        val n = bangun(ctx, "jaga_pulau").setContentTitle(x["judul"] as String).setContentText(x["langkah"] as String).setContentIntent(buka(ctx, null)).setAutoCancel(true).setOnlyAlertOnce(true).build()
        Pulau.tempel(ctx, n, x, buka(ctx, null)) { buka(ctx, null) }
        m(ctx).notify(NOMOR_CONTOH, n)
    }

    fun tutupContoh(ctx: Context) = m(ctx).cancel(NOMOR_CONTOH)
}

/** Tombol dan balasan di notifikasi. Diteruskan ke sisi Dart, yang memeriksa lagi pertanyaannya sebelum menjawab. */
class PenerimaAksi : BroadcastReceiver() {
    override fun onReceive(ctx: Context, i: Intent) {
        val chat = i.getStringExtra("chat") ?: return
        // Android 12 ke atas meminta kunci layar sendiri. Di bawah itu, yang memberi izin tidak berlaku selagi terkunci.
        if (!i.getBooleanExtra("aman", false) && ctx.getSystemService(KeyguardManager::class.java).isDeviceLocked) {
            // Tombol di kartu island bisa ditekan selagi terkunci; tanpa ini tekanannya terasa hilang.
            Toast.makeText(ctx, R.string.kabar_buka_kunci, Toast.LENGTH_SHORT).show()
            return
        }
        val balasan = RemoteInput.getResultsFromIntent(i)?.getCharSequence(Kabar.BALASAN)?.toString()
        i.getStringExtra("ingat")?.let { Pengingat.tutup(ctx, it) }
        val asal = i.getStringExtra("asal")
        if (asal == "papan") IsiPapan.ditolak(ctx, chat, i.getStringExtra("tanya") ?: "")
        // Prosesnya dijaga selama menyambung dan mengirim jawabannya; sisi Dart yang menghentikannya.
        PenjagaKerja.atur(ctx, true, ctx.getString(R.string.app), ctx.getString(R.string.kabar_mengirim))
        Jembatan.siapkan(ctx.applicationContext)
        Jembatan.aksi(mapOf("chat" to chat, "aksi" to i.getStringExtra("aksi"), "tanya" to i.getStringExtra("tanya"), "sidik" to i.getStringExtra("sidik"), "teks" to balasan, "asal" to asal))
    }
}

/**
 * Menjaga sambungan ke server selama ada chat yang bekerja dan app tidak di depan, supaya permintaan izin dan hasilnya
 * sampai ke notifikasi. Dinyalakan dan dihentikan sisi Dart. Tidak ada layanan lain yang ikut melihat isinya.
 */
class PenjagaKerja : Service() {
    private var bangun: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        @Suppress("DEPRECATION")
        val n = Kabar.penjaga(this, intent?.getStringExtra("judul") ?: getString(R.string.app), intent?.getStringExtra("isi") ?: "", intent?.getSerializableExtra("pulau") as? Map<*, *>)
        if (Build.VERSION.SDK_INT >= 34) startForeground(3, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(3, n)
        if (intent == null) {
            // Dihidupkan ulang Android tanpa sisi Dart yang tahu; tidak ada yang perlu dijaga.
            stopSelf()
            return START_NOT_STICKY
        }
        tahan(intent.getBooleanExtra("bangun", true))
        kini = this
        return START_NOT_STICKY
    }

    /** Habis sendiri kalau sisi Dart tidak memperpanjangnya, jadi CPU tidak pernah tertahan tanpa alasan. */
    private fun tahan(ya: Boolean) {
        val b = bangun ?: getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "griphub:kerja").also {
            it.setReferenceCounted(false)
            bangun = it
        }
        if (ya) b.acquire(10 * 60_000L) else if (b.isHeld) b.release()
    }

    override fun onDestroy() {
        if (kini === this) kini = null
        bangun?.let { if (it.isHeld) it.release() }
        // Ikon yang tadi menunggu agent selesai tidak perlu menunggu pemeriksaan berikutnya.
        if (kini == null && !Jembatan.tampak) Ikon.ditinggal(applicationContext)
        super.onDestroy()
    }

    companion object {
        /** Yang sedang jalan. Hanya disentuh di jalur utama. */
        private var kini: PenjagaKerja? = null
        val jalan get() = kini != null

        fun atur(ctx: Context, nyala: Boolean, judul: String = "", isi: String = "", bangun: Boolean = true, pulau: Map<*, *>? = null) {
            // Yang sudah jalan diperbarui langsung. Memintanya ke Android lagi bisa ditolak selagi app di belakang, padahal
            // kerjaan yang lama justru paling butuh diperpanjang.
            val ada = kini
            if (nyala && ada != null) {
                ada.tahan(bangun)
                ada.getSystemService(NotificationManager::class.java).notify(3, Kabar.penjaga(ada, judul, isi, pulau))
                return
            }
            kini = null
            val i = Intent(ctx, PenjagaKerja::class.java).putExtra("judul", judul).putExtra("isi", isi).putExtra("bangun", bangun)
            if (pulau != null) i.putExtra("pulau", HashMap(pulau))
            if (!nyala) ctx.stopService(i) else if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
        }
    }
}
