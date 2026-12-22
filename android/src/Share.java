package io.github.highroutewx.highroute;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/** Lends an exported route to the app that the reader picks in the share menu, to read only. There is one file at a time. */
public class Share extends ContentProvider {
    static final String TYPE = "application/gpx+xml";

    static File folder(Context c) { return new File(c.getCacheDir(), "share"); }

    /** Writes the file and gives its address for other apps */
    static Uri put(Context c, String name, String text) throws IOException {
        File in = folder(c);
        in.mkdirs();
        File[] old = in.listFiles();
        if (old != null) for (File f : old) f.delete();
        String safe = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", " ").trim();
        if (safe.isEmpty() || safe.startsWith(".")) safe = "Route.gpx";
        try (FileOutputStream out = new FileOutputStream(new File(in, safe))) { out.write(text.getBytes(StandardCharsets.UTF_8)); }
        return new Uri.Builder().scheme("content").authority(c.getPackageName() + ".share").appendPath(safe).build();
    }

    File at(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        File f = name == null || name.contains("/") || name.startsWith(".") ? null : new File(folder(getContext()), name);
        if (f == null || !f.isFile()) throw new FileNotFoundException();
        return f;
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return TYPE; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(at(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    /** The name and the size, which other apps ask for first */
    @Override public Cursor query(Uri uri, String[] want, String where, String[] with, String order) {
        String[] columns = want != null ? want : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor out = new MatrixCursor(columns, 1);
        try {
            File f = at(uri);
            Object[] row = new Object[columns.length];
            for (int i = 0; i < columns.length; i++)
                row[i] = OpenableColumns.DISPLAY_NAME.equals(columns[i]) ? f.getName() : OpenableColumns.SIZE.equals(columns[i]) ? (Object) f.length() : null;
            out.addRow(row);
        } catch (FileNotFoundException gone) { /* no rows */ }
        return out;
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String where, String[] with) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String where, String[] with) { throw new UnsupportedOperationException(); }
}
