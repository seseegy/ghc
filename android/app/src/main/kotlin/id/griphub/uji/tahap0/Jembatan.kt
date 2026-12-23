package id.griphub.uji.tahap0

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.display.DisplayManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.TrafficStats
import android.os.BatteryManager
import android.os.Build
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import android.provider.Settings
import android.view.Display
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.Executors

/** Yang diminta sisi Dart dari Android. Satu untuk seluruh proses. */
object Jembatan {
    var layar: MainActivity? = null
    private var mesin: FlutterEngine? = null
    private val utama = Handler(Looper.getMainLooper())
    private val kerja = Executors.newSingleThreadExecutor()
    private var bukaDicatat = false

    fun mesin(ctx: Context): FlutterEngine = mesin ?: FlutterEngine(ctx).also {
        mesin = it
        pasang(ctx, it)
    }

    private fun pasang(ctx: Context, mesin: FlutterEngine) {
        MethodChannel(mesin.dartExecutor.binaryMessenger, "uji").setMethodCallHandler { m, jawab ->
            /** Keystore dan pembacaan memori bisa puluhan milidetik, jadi tidak di jalur layar. */
            fun latar(isi: () -> Any?) = kerja.execute {
                val r = runCatching(isi)
                utama.post { r.fold({ jawab.success(it) }, { jawab.error("gagal", "${it.javaClass.simpleName}: ${it.message}", null) }) }
            }
            when (m.method) {
                "kunci" -> latar { KunciChip.publik() }
                "tandaTangan" -> latar { KunciChip.tanda(m.arguments as ByteArray) }
                "ukurTanda" -> latar { KunciChip.ukur() }
                "memori" -> latar { Debug.MemoryInfo().also { Debug.getMemoryInfo(it) }.totalPss / 1024 }
                "info" -> jawab.success(info(ctx))
                "lamaBuka" -> {
                    // Hanya untuk proses yang baru dimulai karena app dibuka.
                    jawab.success(if (bukaDicatat) null else (SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime()).toInt())
                    bukaDicatat = true
                }
                "sebabMati" -> latar { sebabMati(ctx) }
                "izinNotifikasi" -> jawab.success(layar?.mintaNotifikasi().let { null })
                "layanan" -> {
                    val i = Intent(ctx, Layanan::class.java).putExtra("teks", m.arguments as String)
                    runCatching { if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i) }
                        .fold({ jawab.success(null) }, { jawab.error("layanan", "${it.message}", null) })
                }
                "layananBerhenti" -> jawab.success(ctx.stopService(Intent(ctx, Layanan::class.java)).let { null })
                "setelanBaterai" -> {
                    runCatching { ctx.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    jawab.success(null)
                }
                else -> jawab.notImplemented()
            }
        }
        EventChannel(mesin.dartExecutor.binaryMessenger, "uji/jaringan").setStreamHandler(object : EventChannel.StreamHandler {
            private var pantau: ConnectivityManager.NetworkCallback? = null
            private val cm = ctx.getSystemService(ConnectivityManager::class.java)

            override fun onListen(arg: Any?, sink: EventChannel.EventSink) {
                pantau = object : ConnectivityManager.NetworkCallback() {
                    private var terakhir: String? = null

                    override fun onCapabilitiesChanged(n: Network, c: NetworkCapabilities) {
                        val jenis = when {
                            c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
                            c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "data seluler"
                            else -> "lainnya"
                        }
                        // Android menandai jaringan ini setelah pemeriksaannya sendiri ke internet berhasil.
                        val siap = c.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                        if ("$n $jenis $siap" == terakhir) return
                        terakhir = "$n $jenis $siap"
                        utama.post { sink.success(mapOf("id" to "$n", "jenis" to jenis, "siap" to siap)) }
                    }

                    override fun onLost(n: Network) {
                        terakhir = null
                        utama.post { sink.success(mapOf("id" to null, "jenis" to null)) }
                    }
                }.also { cm.registerDefaultNetworkCallback(it) }
            }

            override fun onCancel(arg: Any?) {
                pantau?.let { cm.unregisterNetworkCallback(it) }
                pantau = null
            }
        })
    }

    private fun info(ctx: Context): Map<String, Any?> {
        val daya = ctx.getSystemService(PowerManager::class.java)
        val baterai = ctx.getSystemService(BatteryManager::class.java)
        val uid = Process.myUid()
        return mapOf(
            "nama" to "${Build.MANUFACTURER} ${Build.MODEL}",
            "android" to Build.VERSION.RELEASE,
            "hz" to ctx.getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY).refreshRate.toDouble(),
            "folder" to ctx.filesDir.path,
            "layarNyala" to daya.isInteractive,
            "dikecualikan" to daya.isIgnoringBatteryOptimizations(ctx.packageName),
            "baterai" to baterai.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY),
            // isCharging bisa salah saat baterai penuh, jadi yang dibaca adalah colokannya.
            "dicolok" to ((ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0),
            "doze" to (daya.isDeviceIdleMode || (Build.VERSION.SDK_INT >= 33 && daya.isDeviceLightIdleMode)),
            "dibatasi" to (Build.VERSION.SDK_INT >= 28 && ctx.getSystemService(ActivityManager::class.java).isBackgroundRestricted),
            "byte" to TrafficStats.getUidRxBytes(uid) + TrafficStats.getUidTxBytes(uid),
        )
    }

    private fun sebabMati(ctx: Context): String? {
        if (Build.VERSION.SDK_INT < 30) return null
        val x = ctx.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 1).firstOrNull() ?: return null
        return when (x.reason) {
            ApplicationExitInfo.REASON_LOW_MEMORY -> "memori HP penuh"
            ApplicationExitInfo.REASON_USER_REQUESTED -> "dihentikan dari HP atau penghemat baterai"
            ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "dianggap boros"
            ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE -> "app rusak"
            ApplicationExitInfo.REASON_ANR -> "app macet"
            ApplicationExitInfo.REASON_SIGNALED -> "dimatikan sistem, sinyal ${x.status}"
            else -> "kode ${x.reason}"
        }
    }
}
