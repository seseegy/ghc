package id.griphub.uji.tahap0

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

/** Menjaga proses dan prosesor tetap hidup selama uji berjalan, dengan notifikasi tetap. */
class Layanan : Service() {
    private var kunciBangun: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val manajer = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            manajer.createNotificationChannel(NotificationChannel("uji", "Uji berjalan", NotificationManager.IMPORTANCE_LOW))
        }
        @Suppress("DEPRECATION")
        val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, "uji") else Notification.Builder(this)
        val notif = b.setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle("Uji GripHub Code")
            .setContentText(intent?.getStringExtra("teks") ?: "Uji berjalan")
            .setOngoing(true)
            .setContentIntent(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            .build()
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(1, notif)
        if (kunciBangun == null) {
            kunciBangun = (getSystemService(Context.POWER_SERVICE) as PowerManager)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ujigriphub:sambungan")
                .apply { acquire(100 * 60 * 1000L) }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        kunciBangun?.let { if (it.isHeld) it.release() }
        kunciBangun = null
        super.onDestroy()
    }
}
