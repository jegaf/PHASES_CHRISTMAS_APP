package com.phases.christmasapp;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;

/** Turns the first page of a PDF into a PNG for the on-screen card previews (used by the Python engine). */
public final class PdfRaster {
    private PdfRaster() { }

    public static synchronized String toPngBase64(byte[] pdf, int widthPx) throws Exception {
        File tmp = File.createTempFile("preview", ".pdf");
        try {
            try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(pdf); }
            try (ParcelFileDescriptor fd = ParcelFileDescriptor.open(tmp, ParcelFileDescriptor.MODE_READ_ONLY);
                 PdfRenderer r = new PdfRenderer(fd);
                 PdfRenderer.Page page = r.openPage(0)) {
                int w = Math.max(16, Math.min(widthPx, 4000));
                int h = Math.max(16, Math.round(w * (float) page.getHeight() / page.getWidth()));
                Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                bmp.eraseColor(Color.WHITE);
                page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
                bmp.recycle();
                return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            }
        } finally {
            tmp.delete();
        }
    }
}
