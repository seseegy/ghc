package id.griphub.papan;

import android.content.BroadcastReceiver;
import android.content.ClipDescription;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.inputmethodservice.InputMethodService;
import android.net.Uri;
import android.util.Log;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputContentInfo;
import android.widget.TextView;
import java.util.Arrays;

/**
 * Papan ketik untuk uji emulator. Ia menempel gambar dengan cara yang sama seperti Papan klip Gboard: melihat dulu apakah
 * kolomnya menerima jenis itu, lalu menyerahkan alamat content:// dengan izin baca sementara.
 * Dipakai: am broadcast -a id.griphub.papan.TEMPEL -p id.griphub.papan --es nama lokasi.jpg --es mime image/jpeg
 */
public class Papan extends InputMethodService {
    private final BroadcastReceiver perintah = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            tempel(i.getStringExtra("nama"), i.getStringExtra("mime"));
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        registerReceiver(perintah, new IntentFilter("id.griphub.papan.TEMPEL"), RECEIVER_EXPORTED);
    }

    @Override
    public void onDestroy() {
        unregisterReceiver(perintah);
        super.onDestroy();
    }

    @Override
    public View onCreateInputView() {
        TextView v = new TextView(this);
        v.setText("Papan uji");
        v.setMinHeight(500);
        return v;
    }

    private void tempel(String nama, String mime) {
        EditorInfo kolom = getCurrentInputEditorInfo();
        InputConnection ke = getCurrentInputConnection();
        String[] terima = kolom == null || kolom.contentMimeTypes == null ? new String[0] : kolom.contentMimeTypes;
        boolean boleh = false;
        for (String t : terima) boleh |= ClipDescription.compareMimeTypes(mime, t);
        if (!boleh || ke == null) {
            Log.i("PAPAN", nama + " ditolak: kolomnya hanya menerima " + Arrays.toString(terima));
            return;
        }
        InputContentInfo isi = new InputContentInfo(Uri.parse("content://id.griphub.papan/" + nama), new ClipDescription(nama, new String[] {mime}), null);
        Log.i("PAPAN", nama + " diserahkan: " + ke.commitContent(isi, InputConnection.INPUT_CONTENT_GRANT_READ_URI_PERMISSION, null));
    }
}
