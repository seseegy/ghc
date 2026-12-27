package id.griphub.papan;

import android.app.Activity;
import android.appwidget.AppWidgetHost;
import android.appwidget.AppWidgetHostView;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.Layout;
import android.util.Log;
import android.util.SizeF;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Layar utama untuk uji emulator: memasang widget app pada ukuran yang diminta, lalu mencatat apa yang benar-benar
 * tergambar. Setiap tulisan disertai letaknya, apakah terpotong, dan seberapa jelas warnanya di atas latarnya.
 *
 * Dipakai: am start -n id.griphub.papan/.Tuan --es pasang "Papan:250x110,PapanIzin:110x110"
 *          am start -n id.griphub.papan/.Tuan --es potret nama
 */
public class Tuan extends Activity {
    private static final String APP = "id.griphub.code";
    private AppWidgetHost tuan;
    private AppWidgetManager m;
    private LinearLayout isi;
    private final Map<Integer, FrameLayout> bingkai = new HashMap<>();
    private final Map<Integer, String> nama = new HashMap<>();
    private final Handler utama = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        m = AppWidgetManager.getInstance(this);
        // Tampilannya dibuat dengan tema layar ini, jadi gelap dan terangnya mengikuti HP.
        tuan = new AppWidgetHost(getApplicationContext(), 7);
        isi = new LinearLayout(this);
        isi.setOrientation(LinearLayout.VERTICAL);
        isi.setGravity(Gravity.CENTER_HORIZONTAL);
        ScrollView s = new ScrollView(this);
        s.addView(isi);
        s.setBackgroundColor(Color.GRAY);
        setContentView(s);
        tuan.startListening();
        if (b == null) kerjakan(getIntent());
        else Log.i("TUAN", "GAGAL layarnya dibuat ulang, jadi widgetnya hilang");
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        kerjakan(i);
    }

    @Override
    protected void onDestroy() {
        tuan.stopListening();
        super.onDestroy();
    }

    private int px(float dp) {
        return Math.round(dp * getResources().getDisplayMetrics().density);
    }

    private void kerjakan(Intent i) {
        try {
            if (i.getStringExtra("pasang") != null) pasang(i.getStringExtra("pasang"));
            if (i.getStringExtra("potret") != null) potret(i.getStringExtra("potret"));
        } catch (Throwable e) {
            Log.i("TUAN", "GAGAL " + Log.getStackTraceString(e));
        }
    }

    private void pasang(String daftar) throws Exception {
        tuan.deleteHost();
        tuan = new AppWidgetHost(getApplicationContext(), 7);
        tuan.startListening();
        isi.removeAllViews();
        bingkai.clear();
        nama.clear();
        JSONObject hasil = new JSONObject();
        for (String satu : daftar.split(",")) {
            String[] x = satu.split("[:x]");
            float w = Float.parseFloat(x[1]), h = Float.parseFloat(x[2]);
            int id = tuan.allocateAppWidgetId();
            Bundle o = new Bundle();
            o.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, (int) w);
            o.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, (int) w);
            o.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, (int) h);
            o.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, (int) h);
            ArrayList<SizeF> ukuran = new ArrayList<>();
            ukuran.add(new SizeF(w, h));
            o.putParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES, ukuran);
            if (!m.bindAppWidgetIdIfAllowed(id, new ComponentName(APP, APP + "." + x[0]), o)) throw new Exception("tidak boleh memasang " + satu);
            FrameLayout f = new FrameLayout(this);
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(px(w), px(h));
            p.bottomMargin = px(8);
            isi.addView(f, p);
            bingkai.put(id, f);
            nama.put(id, satu);
            hasil.put(String.valueOf(id), satu);
        }
        tampilkan();
        Log.i("TUAN", "TERPASANG " + hasil);
    }

    /** Dibuat ulang setiap kali, supaya temanya yang sekarang dan tidak ada sisa gambar sebelumnya. */
    private void tampilkan() {
        for (Map.Entry<Integer, FrameLayout> e : bingkai.entrySet()) {
            AppWidgetHostView v = tuan.createView(this, e.getKey(), m.getAppWidgetInfo(e.getKey()));
            v.setPadding(0, 0, 0, 0);
            e.getValue().removeAllViews();
            e.getValue().addView(v, new FrameLayout.LayoutParams(-1, -1));
        }
    }

    private void potret(String n) {
        tampilkan();
        // Daftar yang bergulir mengisi barisnya sesaat setelah tampil.
        utama.postDelayed(() -> {
            try {
                Bitmap semua = Bitmap.createBitmap(isi.getWidth(), isi.getHeight(), Bitmap.Config.ARGB_8888);
                Canvas c = new Canvas(semua);
                c.drawColor(Color.GRAY);
                isi.draw(c);
                for (Map.Entry<Integer, FrameLayout> e : bingkai.entrySet()) catat(n, e.getKey(), e.getValue(), semua);
                File f = new File(getExternalFilesDir(null), n + ".png");
                try (FileOutputStream o = new FileOutputStream(f)) {
                    semua.compress(Bitmap.CompressFormat.PNG, 100, o);
                }
            } catch (Throwable e) {
                Log.i("TUAN", "GAGAL " + Log.getStackTraceString(e));
            }
            Log.i("TUAN", "SELESAI " + n);
        }, 700);
    }

    private void catat(String n, int id, FrameLayout f, Bitmap semua) throws Exception {
        JSONArray tulisan = new JSONArray();
        List<View> daun = new ArrayList<>();
        kumpulkan(f, daun);
        Rect luar = letak(f);
        int gambar = 0;
        for (View v : daun) {
            Rect r = letak(v);
            // Yang di dalam daftar bergulir boleh terpotong di tepi bawahnya.
            boolean gulir = false;
            Rect tampak = new Rect(r);
            boolean ada = true;
            for (View p = (View) v.getParent(); p != isi; p = (View) p.getParent()) {
                if (p instanceof android.widget.AbsListView) gulir = true;
                ada &= tampak.intersect(letak(p));
            }
            JSONObject x = new JSONObject();
            x.put("di", v.getId() == View.NO_ID ? "" : v.getResources().getResourceEntryName(v.getId()));
            x.put("r", (r.left - luar.left) + "," + (r.top - luar.top) + "," + r.width() + "x" + r.height());
            if (gulir) x.put("gulir", true);
            if (!ada || !tampak.equals(r)) x.put("keluar", true);
            if (!(v instanceof TextView)) {
                gambar++;
                if (!x.has("keluar") || gulir) continue;
                x.put("gambar", true);
                tulisan.put(x);
                continue;
            }
            TextView t = (TextView) v;
            if (t.getText().length() == 0) continue;
            x.put("t", t.getText().toString());
            Layout l = t.getLayout();
            if (l == null) {
                x.put("keluar", true);
            } else {
                int baris = Math.min(l.getLineCount(), t.getMaxLines());
                for (int i = 0; i < baris; i++) if (l.getEllipsisCount(i) > 0) x.put("potong", true);
                if (l.getLineCount() > t.getMaxLines()) x.put("potong", true);
                int perlu = l.getLineBottom(baris - 1) + t.getCompoundPaddingTop() + t.getCompoundPaddingBottom();
                if (perlu > t.getHeight() + 2) x.put("tinggi", perlu - t.getHeight());
            }
            if (ada) x.put("jelas", Math.round(jelas(t.getCurrentTextColor(), latar(semua, tampak)) * 10) / 10.0);
            tulisan.put(x);
        }
        JSONObject x = new JSONObject();
        x.put("n", n);
        x.put("w", nama.get(id));
        x.put("latar", String.format("%06X", semua.getPixel(luar.centerX(), Math.min(luar.top + px(4), semua.getHeight() - 1)) & 0xFFFFFF));
        x.put("gambar", gambar);
        x.put("isi", tulisan);
        // Satu baris log paling panjang sekitar 4.000 huruf.
        String s = x.toString();
        for (int i = 0; i < s.length(); i += 2500) Log.i("TUAN", (i == 0 ? "WIDGET " : "LANJUT ") + s.substring(i, Math.min(s.length(), i + 2500)));
    }

    private void kumpulkan(View v, List<View> ke) {
        if (v.getVisibility() != View.VISIBLE) return;
        if (v instanceof ViewGroup) {
            for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) kumpulkan(((ViewGroup) v).getChildAt(i), ke);
        } else if (v.getWidth() > 0 || v instanceof TextView) {
            ke.add(v);
        }
    }

    private Rect letak(View v) {
        Rect r = new Rect(0, 0, v.getWidth(), v.getHeight());
        isi.offsetDescendantRectToMyCoords(v, r);
        return r;
    }

    /** Warna yang paling banyak di belakang tulisan. */
    private int latar(Bitmap b, Rect r) {
        Map<Integer, Integer> n = new HashMap<>();
        int terbanyak = 0, warna = 0;
        for (int y = Math.max(0, r.top); y < Math.min(b.getHeight(), r.bottom); y += 2)
            for (int x = Math.max(0, r.left); x < Math.min(b.getWidth(), r.right); x += 2) {
                int c = b.getPixel(x, y), k = n.merge(c, 1, Integer::sum);
                if (k > terbanyak) {
                    terbanyak = k;
                    warna = c;
                }
            }
        return warna;
    }

    private double jelas(int a, int b) {
        double x = Color.luminance(a), y = Color.luminance(b);
        return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
    }
}
