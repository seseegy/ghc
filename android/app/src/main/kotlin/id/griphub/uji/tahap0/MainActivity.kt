package id.griphub.uji.tahap0

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine

class MainActivity : FlutterActivity() {
    // Mesin Flutter dipegang prosesnya, bukan layarnya: uji tetap jalan walau Android membuang layar ini.
    override fun provideFlutterEngine(context: Context): FlutterEngine = Jembatan.mesin(context.applicationContext)

    override fun shouldDestroyEngineWithHost(): Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Jembatan.layar = this
    }

    override fun onDestroy() {
        if (Jembatan.layar === this) Jembatan.layar = null
        super.onDestroy()
    }

    fun mintaNotifikasi() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }
}
