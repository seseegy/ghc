package id.griphub.ujiikon;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.Locale;

/**
 * App kecil terpisah untuk melihat apa yang dilakukan layar utama HP saat ikon sebuah app ditukar (Draf 7). Penukarannya
 * terjadi setelah app ditinggalkan, persis seperti nanti di GripHub Code. App ini tidak menyentuh GripHub Code.
 */
public class Uji extends Activity {
    private SharedPreferences catatan;
    private TextView keadaan;
    private Button tukar;
    private boolean menunggu;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        catatan = getSharedPreferences("uji", MODE_PRIVATE);
        setTitle("Uji ikon GripHub");
        LinearLayout isi = new LinearLayout(this);
        isi.setOrientation(LinearLayout.VERTICAL);
        int p = Math.round(24 * getResources().getDisplayMetrics().density);
        isi.setPadding(p, p, p, p);
        tulis(isi, "1. Geser ikon app ini ke tempat yang kamu ingat di layar utama.\n\n2. Tekan tombol di bawah, lalu kembali ke layar utama.\n\n3. Tunggu 10 detik. Lihat apakah ikonnya berganti di tempat yang sama, pindah, hilang, atau muncul dua.\n\n4. Ulangi sekali lagi dari langkah 2, lalu nyalakan ulang HP dan lihat lagi.", 16);
        tukar = new Button(this);
        tukar.setAllCaps(false);
        tukar.setOnClickListener(v -> {
            menunggu = !menunggu;
            tampil();
        });
        isi.addView(tukar);
        keadaan = tulis(isi, "", 16);
        tulis(isi, "Kalau ikonnya hilang, GripHub Code tetap aman karena ini app terpisah. Hapus app ini lewat Pengaturan HP, bagian Aplikasi, Uji ikon GripHub.", 14);
        tulis(isi, hp(), 12);
        ScrollView s = new ScrollView(this);
        s.addView(isi);
        s.setOnApplyWindowInsetsListener((v, i) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets x = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(x.left, x.top, x.right, x.bottom);
                return WindowInsets.CONSUMED;
            }
            return v.onApplyWindowInsets(i);
        });
        setContentView(s);
    }

    private TextView tulis(LinearLayout isi, String t, int besar) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(besar);
        v.setTextIsSelectable(true);
        v.setPadding(0, 0, 0, Math.round(16 * getResources().getDisplayMetrics().density));
        isi.addView(v);
        return v;
    }

    private String hp() {
        ResolveInfo r = getPackageManager().resolveActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME), PackageManager.MATCH_DEFAULT_ONLY);
        return Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + ", " + Build.DISPLAY + "\nLayar utama: " + (r == null ? "tidak diketahui" : r.activityInfo.packageName);
    }

    private ComponentName nama(String n) {
        return new ComponentName(this, "id.griphub.ujiikon." + n);
    }

    private boolean ngantuk() {
        return getPackageManager().getComponentEnabledSetting(nama("Ngantuk")) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    private void tampil() {
        tukar.setText(menunggu ? "Siap. Sekarang kembali ke layar utama" : "Tukar ikon saat saya keluar");
        long pada = catatan.getLong("pada", 0);
        keadaan.setText("Ikon sekarang: " + (ngantuk() ? "Ngantuk" : "Semangat") + "\n" + (pada == 0 ? "Belum pernah ditukar" : "Sudah ditukar " + catatan.getInt("kali", 0) + " kali, terakhir " + new SimpleDateFormat("HH.mm.ss", Locale.ROOT).format(new Date(pada))));
    }

    @Override
    protected void onResume() {
        super.onResume();
        tampil();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        Log.i("UJIIKON", "DITUTUP");
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (!menunggu || isChangingConfigurations()) return;
        menunggu = false;
        boolean n = ngantuk();
        ComponentName mati = nama(n ? "Ngantuk" : "Semangat"), hidup = nama(n ? "Semangat" : "Ngantuk");
        int ya = PackageManager.COMPONENT_ENABLED_STATE_ENABLED, tidak = PackageManager.COMPONENT_ENABLED_STATE_DISABLED, f = PackageManager.DONT_KILL_APP;
        PackageManager m = getPackageManager();
        // Sekaligus kalau bisa, supaya layar utama tidak pernah melihat dua ikon atau tanpa ikon.
        if (Build.VERSION.SDK_INT >= 33) {
            m.setComponentEnabledSettings(Arrays.asList(new PackageManager.ComponentEnabledSetting(hidup, ya, f), new PackageManager.ComponentEnabledSetting(mati, tidak, f)));
        } else {
            m.setComponentEnabledSetting(hidup, ya, f);
            m.setComponentEnabledSetting(mati, tidak, f);
        }
        catatan.edit().putInt("kali", catatan.getInt("kali", 0) + 1).putLong("pada", System.currentTimeMillis()).apply();
        Log.i("UJIIKON", "DITUKAR " + hidup.getShortClassName());
    }
}
