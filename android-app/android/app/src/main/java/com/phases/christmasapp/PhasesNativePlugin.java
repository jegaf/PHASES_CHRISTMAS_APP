package com.phases.christmasapp;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.hardware.display.DisplayManager;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.StatFs;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.Display;

import androidx.activity.result.ActivityResult;

import com.chaquo.python.PyObject;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native side of PHASES CHRISTMAS APP on Android: files, file pickers, media import,
 * Downloads, the Python Bingo Cards engine and the external-display stage.
 */
@CapacitorPlugin(name = "PhasesNative")
public class PhasesNativePlugin extends Plugin {
    private static PhasesNativePlugin instance;
    private final ExecutorService io = Executors.newSingleThreadExecutor();      // file writes, in order
    private final ExecutorService work = Executors.newFixedThreadPool(2);        // imports, copies
    private final ExecutorService engine = Executors.newSingleThreadExecutor();  // one card command at a time
    private PyObject bridge;
    private StagePresentation presentation;
    private DisplayManager displays;
    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        instance = this;
        displays = (DisplayManager) getContext().getSystemService(Context.DISPLAY_SERVICE);
        displays.registerDisplayListener(new DisplayManager.DisplayListener() {
            @Override public void onDisplayAdded(int id) { displayChanged(); }
            @Override public void onDisplayRemoved(int id) { displayChanged(); }
            @Override public void onDisplayChanged(int id) { }
        }, main);
    }

    // ------------------------------------------------------------------ folders and saved data
    private File dataDir() { return mk(new File(getContext().getFilesDir(), "christmas")); }
    private File bingoDir() { return mk(new File(getContext().getFilesDir(), "bingo")); }
    private File exportDir() { return mk(new File(getContext().getFilesDir(), "exports")); }
    private static File mk(File f) { f.mkdirs(); return f; }

    @PluginMethod
    public void info(PluginCall call) {
        work.execute(() -> {
            try {
                File data = dataDir();
                mk(new File(data, "media")); mk(new File(data, "thumbs")); mk(new File(data, "bingo"));
                File bingo = bingoDir();
                mk(new File(bingo, "projects")); mk(new File(bingo, "templates"));
                JSObject json = new JSObject();
                for (File dir : new File[]{data, new File(data, "bingo")}) {
                    File[] list = dir.listFiles();
                    if (list == null) continue;
                    for (File f : list) {
                        String n = f.getName();
                        if (f.isFile() && (n.endsWith(".json") || n.endsWith(".json.bak"))) json.put(f.getAbsolutePath(), readText(f));
                    }
                }
                JSArray files = new JSArray();
                for (File dir : new File[]{new File(data, "media"), new File(data, "thumbs"), new File(bingo, "projects")}) {
                    File[] list = dir.listFiles();
                    if (list != null) for (File f : list) if (f.isFile()) files.put(f.getAbsolutePath());
                }
                JSObject ret = new JSObject();
                ret.put("dataDir", data.getAbsolutePath());
                ret.put("bingoDir", bingo.getAbsolutePath());
                ret.put("exportDir", exportDir().getAbsolutePath());
                ret.put("cacheDir", getContext().getCacheDir().getAbsolutePath());
                ret.put("version", version());
                ret.put("json", json);
                ret.put("files", files);
                call.resolve(ret);
            } catch (Exception e) { call.reject(e.getMessage(), e); }
        });
    }

    private String version() {
        try {
            PackageInfo p = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            return p.versionName;
        } catch (Exception e) { return "?"; }
    }

    /** Crash-safe write: temp file, fsync, keep the previous version as .bak, rename. */
    @PluginMethod
    public void writeJson(PluginCall call) {
        String path = call.getString("path"); String text = call.getString("text", "");
        io.execute(() -> {
            try {
                File f = new File(path); mk(f.getParentFile());
                File tmp = new File(path + ".tmp");
                try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(text.getBytes(StandardCharsets.UTF_8)); out.getFD().sync(); }
                if (f.exists()) copy(f, new File(path + ".bak"));
                if (!tmp.renameTo(f)) { copy(tmp, f); tmp.delete(); }
                call.resolve();
            } catch (Exception e) { call.reject(e.getMessage(), e); }
        });
    }

    @PluginMethod
    public void writeText(PluginCall call) {
        String path = call.getString("path"); String text = call.getString("text", "");
        io.execute(() -> {
            try { File f = new File(path); mk(f.getParentFile()); try (FileOutputStream o = new FileOutputStream(f)) { o.write(text.getBytes(StandardCharsets.UTF_8)); } call.resolve(); }
            catch (Exception e) { call.reject(e.getMessage(), e); }
        });
    }

    /** Read a small text file (e.g. a Bingo results game file the user picked). Limit 50 MB. */
    @PluginMethod
    public void readText(PluginCall call) {
        String path = call.getString("path");
        io.execute(() -> {
            try {
                File f = new File(path);
                if (f.length() > 50L * 1024 * 1024) { call.reject("The file is too large"); return; }
                byte[] buf = new byte[(int) f.length()];
                try (java.io.FileInputStream in = new java.io.FileInputStream(f)) { int off = 0, n; while (off < buf.length && (n = in.read(buf, off, buf.length - off)) > 0) off += n; }
                JSObject r = new JSObject(); r.put("text", new String(buf, StandardCharsets.UTF_8)); call.resolve(r);
            } catch (Exception e) { call.reject(e.getMessage(), e); }
        });
    }

    @PluginMethod
    public void writeBase64(PluginCall call) {
        String path = call.getString("path"); String data = call.getString("data", "");
        io.execute(() -> {
            try { File f = new File(path); mk(f.getParentFile()); try (FileOutputStream o = new FileOutputStream(f)) { o.write(Base64.decode(data, Base64.DEFAULT)); } call.resolve(); }
            catch (Exception e) { call.reject(e.getMessage(), e); }
        });
    }

    @PluginMethod
    public void deleteFile(PluginCall call) {
        String path = call.getString("path");
        io.execute(() -> { if (path != null) new File(path).delete(); call.resolve(); });
    }

    @PluginMethod
    public void moveFile(PluginCall call) {
        String from = call.getString("from"), to = call.getString("to");
        io.execute(() -> {
            try {
                File a = new File(from), b = new File(to); mk(b.getParentFile());
                if (b.exists()) b.delete();
                if (!a.renameTo(b)) { copy(a, b); a.delete(); }
                call.resolve();
            } catch (Exception e) { call.reject(e.getMessage(), e); }
        });
    }

    /** Copy a picked file (content:// uri) to a path inside the app. */
    @PluginMethod
    public void copyUri(PluginCall call) {
        String uri = call.getString("uri"), to = call.getString("to");
        work.execute(() -> {
            try {
                File b = new File(to); mk(b.getParentFile());
                try (InputStream in = resolver().openInputStream(Uri.parse(uri)); OutputStream out = new FileOutputStream(b)) { pipe(in, out, null); }
                JSObject r = new JSObject(); r.put("path", b.getAbsolutePath()); call.resolve(r);
            } catch (Exception e) { call.reject("The file could not be read: " + e.getMessage(), e); }
        });
    }

    // ------------------------------------------------------------------ media import
    /** Copies a picked media file into the app (hashing it on the way) and reads its tags and cover art. */
    @PluginMethod
    public void importMedia(PluginCall call) {
        String uri = call.getString("uri"), dir = call.getString("dir"), artDir = call.getString("artDir");
        work.execute(() -> {
            File tmp = null;
            try {
                Uri u = Uri.parse(uri);
                long size = sizeOf(u);
                File d = mk(new File(dir));
                if (size > 0) {
                    long free = new StatFs(d.getAbsolutePath()).getAvailableBytes();
                    if (free < size + 50L * 1024 * 1024) throw new IOException("Not enough free storage space");
                }
                tmp = new File(d, ".import_" + System.nanoTime() + ".tmp");
                MessageDigest sha = MessageDigest.getInstance("SHA-256");
                long copied;
                try (InputStream in = resolver().openInputStream(u); OutputStream out = new FileOutputStream(tmp)) { copied = pipe(in, out, sha); }
                StringBuilder hex = new StringBuilder();
                for (byte b : sha.digest()) hex.append(String.format("%02x", b));
                JSObject r = new JSObject();
                r.put("tmp", tmp.getAbsolutePath()); r.put("hash", hex.toString()); r.put("size", copied);
                MediaMetadataRetriever mmr = new MediaMetadataRetriever();
                try {
                    mmr.setDataSource(tmp.getAbsolutePath());
                    r.put("readable", true);
                    r.put("title", mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE));
                    r.put("artist", mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST));
                    r.put("albumArtist", mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST));
                    r.put("album", mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM));
                    String dur = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                    r.put("durationMs", dur == null ? 0 : Long.parseLong(dur));
                    r.put("hasVideo", "yes".equals(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO)));
                    r.put("hasAudio", "yes".equals(mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO)));
                    byte[] pic = mmr.getEmbeddedPicture();
                    if (pic != null && pic.length > 0) {
                        boolean png = pic.length > 4 && (pic[0] & 0xff) == 0x89 && pic[1] == 'P' && pic[2] == 'N' && pic[3] == 'G';
                        File art = new File(mk(new File(artDir)), ".art_" + System.nanoTime() + (png ? ".png" : ".jpg"));
                        try (FileOutputStream o = new FileOutputStream(art)) { o.write(pic); }
                        r.put("artFile", art.getAbsolutePath()); r.put("artExt", png ? "png" : "jpg");
                    }
                } catch (Exception e) {
                    r.put("readable", false);
                } finally {
                    try { mmr.release(); } catch (Exception ignored) { }
                }
                call.resolve(r);
            } catch (Exception e) {
                if (tmp != null) tmp.delete();
                call.reject(e.getMessage() == null ? "The file could not be read" : e.getMessage(), e);
            }
        });
    }

    // ------------------------------------------------------------------ pickers
    @PluginMethod
    public void pickFiles(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        JSArray types = call.getArray("types");
        String[] mimes = new String[0];
        try { if (types != null) mimes = types.toList().toArray(new String[0]); } catch (Exception ignored) { }
        i.setType(mimes.length == 1 ? mimes[0] : "*/*");
        if (mimes.length > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, mimes);
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, call.getBoolean("multiple", false));
        startActivityForResult(call, i, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        JSArray items = new JSArray();
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            List<Uri> uris = new ArrayList<>();
            if (data.getClipData() != null) for (int k = 0; k < data.getClipData().getItemCount(); k++) uris.add(data.getClipData().getItemAt(k).getUri());
            else if (data.getData() != null) uris.add(data.getData());
            for (Uri u : uris) {
                try { resolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception ignored) { }
                JSObject it = new JSObject(); it.put("uri", u.toString()); it.put("name", nameOf(u)); items.put(it);
            }
        }
        JSObject r = new JSObject(); r.put("items", items); call.resolve(r);
    }

    @PluginMethod
    public void pickFolder(PluginCall call) {
        startActivityForResult(call, new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), "pickedFolder");
    }

    @ActivityCallback
    private void pickedFolder(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) { JSObject r = new JSObject(); r.put("items", new JSArray()); call.resolve(r); return; }
        Uri tree = data.getData();
        try { resolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception ignored) { }
        work.execute(() -> {
            List<String[]> found = new ArrayList<>();
            walk(tree, DocumentsContract.getTreeDocumentId(tree), "", 0, found);
            Collections.sort(found, (a, b) -> a[0].compareToIgnoreCase(b[0]));
            JSArray items = new JSArray();
            for (String[] f : found) { JSObject it = new JSObject(); it.put("uri", f[1]); it.put("name", f[2]); items.put(it); }
            JSObject r = new JSObject(); r.put("items", items); call.resolve(r);
        });
    }

    private void walk(Uri tree, String docId, String rel, int depth, List<String[]> out) {
        if (depth > 8) return;
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, docId);
        try (Cursor c = resolver().query(children, new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE}, null, null, null)) {
            if (c == null) return;
            while (c.moveToNext()) {
                String id = c.getString(0), name = c.getString(1), mime = c.getString(2);
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) walk(tree, id, rel + name + "/", depth + 1, out);
                else out.add(new String[]{rel + name, DocumentsContract.buildDocumentUriUsingTree(tree, id).toString(), name});
            }
        } catch (Exception ignored) { }
    }

    // ------------------------------------------------------------------ Downloads / opening files
    /** Copies an exported file to Download/PHASES (visible in the Files app, printable, shareable). */
    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String path = call.getString("path"), name = call.getString("name"), mime = call.getString("mime", "application/octet-stream");
        work.execute(() -> {
            try {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/PHASES");
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri u = resolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (u == null) throw new IOException("Could not create the file in Downloads");
                try (InputStream in = new FileInputStream(path); OutputStream out = resolver().openOutputStream(u)) { pipe(in, out, null); }
                ContentValues done = new ContentValues(); done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver().update(u, done, null, null);
                JSObject r = new JSObject(); r.put("uri", u.toString()); r.put("display", "Download/PHASES/" + nameOf(u)); call.resolve(r);
            } catch (Exception e) { call.reject("Could not save to Downloads: " + e.getMessage(), e); }
        });
    }

    @PluginMethod
    public void openUri(PluginCall call) {
        try {
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(Uri.parse(call.getString("uri")), call.getString("mime", "*/*"));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(Intent.createChooser(i, "Open with"));
            call.resolve();
        } catch (Exception e) { call.reject("No app found to open this file.", e); }
    }

    // ------------------------------------------------------------------ Bingo Cards engine (Python)
    @PluginMethod
    public void engineStart(PluginCall call) {
        String dataDir = call.getString("dataDir");
        engine.execute(() -> {
            try {
                if (!Python.isStarted()) Python.start(new AndroidPlatform(getContext()));
                if (bridge == null) bridge = Python.getInstance().getModule("android_bridge");
                String info = bridge.callAttr("start", dataDir, exportDir().getAbsolutePath()).toString();
                JSObject r = new JSObject(); r.put("json", info); call.resolve(r);
            } catch (Throwable e) { call.reject(String.valueOf(e.getMessage()), e instanceof Exception ? (Exception) e : null); }
        });
    }

    @PluginMethod
    public void engineCall(PluginCall call) {
        String json = call.getString("json");
        engine.execute(() -> {
            try {
                if (bridge == null) throw new IllegalStateException("The Bingo Cards engine is not running.");
                JSObject r = new JSObject(); r.put("json", bridge.callAttr("call", json).toString()); call.resolve(r);
            } catch (Throwable e) { call.reject(String.valueOf(e.getMessage()), e instanceof Exception ? (Exception) e : null); }
        });
    }

    /** Called from Python (android_bridge.py) for progress events. */
    public static void emitEngineEvent(String json) {
        PhasesNativePlugin p = instance;
        if (p == null) return;
        JSObject e = new JSObject(); e.put("json", json);
        p.notifyListeners("engineEvent", e);
    }

    // ------------------------------------------------------------------ external display (stage)
    private Display presentationDisplay() {
        Display[] list = displays.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION);
        return list.length > 0 ? list[0] : null;
    }

    private void displayChanged() {
        Display d = presentationDisplay();
        if (presentation != null && (d == null || presentation.getDisplay().getDisplayId() != d.getDisplayId())) {
            presentation.dismiss(); presentation = null;
        }
        JSObject r = new JSObject(); r.put("name", d == null ? null : d.getName());
        notifyListeners("display", r);
    }

    @PluginMethod
    public void displayStatus(PluginCall call) {
        Display d = presentationDisplay();
        JSObject r = new JSObject(); r.put("name", d == null ? null : d.getName()); call.resolve(r);
    }

    @PluginMethod
    public void presentationShow(PluginCall call) {
        main.post(() -> {
            try {
                Display d = presentationDisplay();
                if (d == null) { call.reject("No external display"); return; }
                if (presentation == null) {
                    presentation = new StagePresentation(getActivity(), d, this);
                    presentation.show();
                }
                call.resolve();
            } catch (Exception e) { call.reject(e.getMessage(), e); }
        });
    }

    @PluginMethod
    public void stageSend(PluginCall call) {
        StagePresentation p = presentation;
        if (p != null) p.send(call.getString("json"));
        call.resolve();
    }

    void onStageMessage(String json) {
        JSObject e = new JSObject(); e.put("json", json);
        notifyListeners("stageMessage", e);
    }

    // ------------------------------------------------------------------ helpers
    private ContentResolver resolver() { return getContext().getContentResolver(); }

    private String nameOf(Uri u) {
        try (Cursor c = resolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (Exception ignored) { }
        String s = u.getLastPathSegment();
        return s == null ? "file" : s.substring(s.lastIndexOf('/') + 1);
    }

    private long sizeOf(Uri u) {
        try (Cursor c = resolver().query(u, new String[]{OpenableColumns.SIZE}, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) return c.getLong(0);
        } catch (Exception ignored) { }
        return -1;
    }

    private static long pipe(InputStream in, OutputStream out, MessageDigest sha) throws IOException {
        if (in == null) throw new IOException("The file could not be opened");
        byte[] buf = new byte[256 * 1024]; long n = 0; int r;
        while ((r = in.read(buf)) > 0) { out.write(buf, 0, r); if (sha != null) sha.update(buf, 0, r); n += r; }
        out.flush();
        return n;
    }

    private static void copy(File a, File b) throws IOException {
        try (InputStream in = new FileInputStream(a); OutputStream out = new FileOutputStream(b)) { pipe(in, out, null); }
    }

    private static String readText(File f) throws IOException {
        try (InputStream in = new FileInputStream(f)) {
            java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); pipe(in, o, null);
            return o.toString("UTF-8");
        }
    }
}
