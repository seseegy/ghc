package id.griphub.papan;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;

/** Gambar milik papan uji: foto yang membawa lokasi, GIF dua gambar, dan berkas yang bukan gambar. */
public class Isi extends ContentProvider {
    private static final String GERAK = "R0lGODlhDAAMAIEAAMgoKAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFAAAACwAAAAADAAMAAAIFgABCBxIsKDBgwgTKlzIsKHDhxARBgQAIfkEARQAAQAsAAAAAAwADACBKCjIAAAAAAAAAAAACBYAAQgcSLCgwYMIEypcyLChw4cQEQYEADs=";

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = new File(getContext().getCacheDir(), uri.getLastPathSegment());
        try (FileOutputStream o = new FileOutputStream(f)) {
            switch (f.getName()) {
                case "lokasi.jpg":
                    Bitmap b = Bitmap.createBitmap(640, 480, Bitmap.Config.ARGB_8888);
                    b.eraseColor(Color.rgb(90, 140, 60));
                    b.compress(Bitmap.CompressFormat.JPEG, 90, o);
                    break;
                case "gerak.gif":
                    o.write(Base64.decode(GERAK, Base64.DEFAULT));
                    break;
                default:
                    o.write("bukan gambar".getBytes());
            }
        } catch (IOException e) {
            throw new FileNotFoundException(e.toString());
        }
        try {
            if (f.getName().endsWith(".jpg")) {
                ExifInterface x = new ExifInterface(f.getPath());
                x.setAttribute(ExifInterface.TAG_GPS_LATITUDE, "6/1,12/1,0/1");
                x.setAttribute(ExifInterface.TAG_GPS_LATITUDE_REF, "S");
                x.setAttribute(ExifInterface.TAG_GPS_LONGITUDE, "106/1,49/1,0/1");
                x.setAttribute(ExifInterface.TAG_GPS_LONGITUDE_REF, "E");
                x.setAttribute(ExifInterface.TAG_MODEL, "KAMERA-UJI");
                x.saveAttributes();
                if (!new String(java.nio.file.Files.readAllBytes(f.toPath()), "ISO-8859-1").contains("KAMERA-UJI")) throw new IOException("lokasinya tidak tertulis");
            }
        } catch (IOException e) {
            throw new FileNotFoundException(e.toString());
        }
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public String getType(Uri uri) {
        String n = uri.getLastPathSegment();
        return n.endsWith(".jpg") ? "image/jpeg" : n.endsWith(".gif") ? "image/gif" : "image/png";
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] a, String b, String[] c, String d) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues v) {
        return null;
    }

    @Override
    public int delete(Uri uri, String a, String[] b) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues v, String a, String[] b) {
        return 0;
    }
}
