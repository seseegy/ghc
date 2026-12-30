package id.griphub.code

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper

/**
 * Menjaga sambungan pairing selama pengguna berpindah ke Termux untuk menyetujui empat katanya. Hanya hidup selama pairing,
 * dan berhenti sendiri setelah tiga menit.
 */
class PenjagaPairing : Service() {
    private val jam = Handler(Looper.getMainLooper())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val m = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) m.createNotificationChannel(NotificationChannel("pairing", getString(R.string.pairing), NotificationManager.IMPORTANCE_LOW))
        @Suppress("DEPRECATION")
        val n = (if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, "pairing") else Notification.Builder(this))
            .setSmallIcon(R.drawable.ic_nempel)
            .setContentTitle(getString(R.string.pairing))
            .setContentText(getString(R.string.pairing_isi))
            .setOngoing(true)
            .setContentIntent(PendingIntent.getActivity(this, 0, packageManager.getLaunchIntentForPackage(packageName), PendingIntent.FLAG_IMMUTABLE))
            .build()
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(1, n)
        jalan = true
        jam.removeCallbacksAndMessages(null)
        jam.postDelayed({ stopSelf() }, 180_000)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        jalan = false
        jam.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    companion object {
        var jalan = false
            private set

        fun atur(ctx: Context, nyala: Boolean) {
            val i = Intent(ctx, PenjagaPairing::class.java)
            if (!nyala) ctx.stopService(i) else if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
        }
    }
}
