package com.phases.christmasapp;

import android.annotation.SuppressLint;
import android.app.Presentation;
import android.content.Context;
import android.os.Bundle;
import android.view.Display;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * The audience ("stage") screen on an external display: HDMI / USB-C / wireless display.
 * It shows the same stage.html as the in-app stage, served from the app like Capacitor does
 * (https://localhost/... from the app's web files, /_capacitor_file_/... from the app's storage).
 */
public class StagePresentation extends Presentation {
    private static final String ORIGIN = "https://localhost";
    private static final String FILE_PREFIX = "/_capacitor_file_";
    private final PhasesNativePlugin plugin;
    private WebView web;

    public StagePresentation(Context outer, Display display, PhasesNativePlugin plugin) {
        super(outer, display);
        this.plugin = plugin;
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(getContext());
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        web.setBackgroundColor(0xFF000000);
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public void post(String json) { plugin.onStageMessage(json); }
        }, "PhasesStageBridge");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                if (!"localhost".equals(req.getUrl().getHost())) return null;
                String p = req.getUrl().getPath();
                if (p == null || p.equals("/")) p = "/stage.html";
                try {
                    if (p.startsWith(FILE_PREFIX)) return fileResponse(new File(p.substring(FILE_PREFIX.length())), req.getRequestHeaders());
                    InputStream in = getContext().getAssets().open("public" + p);
                    return new WebResourceResponse(mime(p), mime(p).startsWith("text/") || p.endsWith(".js") ? "utf-8" : null, in);
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(), null);
                }
            }
        });
        setContentView(web);
        web.loadUrl(ORIGIN + "/stage.html");
    }

    /** Media files with HTTP range support, so videos can seek. */
    private static WebResourceResponse fileResponse(File f, Map<String, String> headers) throws IOException {
        long len = f.length();
        String range = null;
        for (Map.Entry<String, String> h : headers.entrySet()) if ("range".equalsIgnoreCase(h.getKey())) range = h.getValue();
        Map<String, String> out = new HashMap<>();
        out.put("Accept-Ranges", "bytes");
        out.put("Access-Control-Allow-Origin", "*");
        FileInputStream in = new FileInputStream(f);
        if (range != null && range.startsWith("bytes=")) {
            String[] parts = range.substring(6).split("-", 2);
            long start = parts[0].isEmpty() ? 0 : Long.parseLong(parts[0].trim());
            long end = parts.length > 1 && !parts[1].trim().isEmpty() ? Long.parseLong(parts[1].trim()) : len - 1;
            end = Math.min(end, len - 1);
            long skipped = 0; while (skipped < start) { long k = in.skip(start - skipped); if (k <= 0) break; skipped += k; }
            out.put("Content-Range", "bytes " + start + "-" + end + "/" + len);
            out.put("Content-Length", String.valueOf(end - start + 1));
            return new WebResourceResponse(mime(f.getName()), null, 206, "Partial Content", out, in);
        }
        out.put("Content-Length", String.valueOf(len));
        return new WebResourceResponse(mime(f.getName()), null, 200, "OK", out, in);
    }

    private static String mime(String name) {
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase();
        switch (ext) {
            case "html": return "text/html";
            case "js": return "application/javascript";
            case "css": return "text/css";
            case "mkv": return "video/x-matroska";
            case "m4a": return "audio/mp4";
            default:
                String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                return m == null ? "application/octet-stream" : m;
        }
    }

    /** A message from the app (JSON object) to the stage page. */
    void send(String json) {
        if (web == null) return;
        web.post(() -> web.evaluateJavascript("window.__phFromHost && window.__phFromHost(" + json + ")", null));
    }

    @Override
    public void onDetachedFromWindow() {
        if (web != null) { web.destroy(); web = null; }
        super.onDetachedFromWindow();
    }
}
