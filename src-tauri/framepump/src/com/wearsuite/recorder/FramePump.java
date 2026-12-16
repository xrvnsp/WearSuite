package com.wearsuite.recorder;

import android.graphics.Rect;
import android.view.SurfaceControl;

import java.lang.reflect.Method;

/**
 * Keeps Android compositing a display while it is being recorded.
 *
 * XR compositors (VITURE's, for example) render straight into the buffer that is on screen, so
 * SurfaceFlinger never hears about new frames and a screen mirror freezes until something else on that
 * display changes. This puts one almost transparent black pixel on the display and changes it at a
 * steady rate, which makes SurfaceFlinger redraw the mirror with whatever the glasses show right now.
 *
 * Run with: CLASSPATH=<jar> app_process / com.wearsuite.recorder.FramePump <displayId> <fps>
 * It stops, and the pixel disappears, when stdin closes: that is, when the adb client that started it exits.
 */
public final class FramePump {
    private static final float ALPHA_A = 1f / 255f;
    private static final float ALPHA_B = 2f / 255f;

    public static void main(String[] args) throws Exception {
        int displayId = Integer.parseInt(args[0]);
        int fps = Math.max(1, Math.min(120, Integer.parseInt(args[1])));

        SurfaceControl.Builder builder = new SurfaceControl.Builder().setName("WearSuiteFramePump");
        SurfaceControl.Builder.class.getMethod("setColorLayer").invoke(builder);
        SurfaceControl pixel = builder.build();

        SurfaceControl.Transaction t = new SurfaceControl.Transaction();
        Class<?> tc = SurfaceControl.Transaction.class;
        tc.getMethod("setLayerStack", SurfaceControl.class, int.class).invoke(t, pixel, layerStackOf(displayId));
        tc.getMethod("setColor", SurfaceControl.class, float[].class).invoke(t, pixel, new float[] {0f, 0f, 0f});
        // A colour layer fills the display unless it is cropped.
        crop(tc, t, pixel, new Rect(0, 0, 1, 1));
        t.setLayer(pixel, Integer.MAX_VALUE).setAlpha(pixel, ALPHA_A).setVisibility(pixel, true).apply();

        Thread watcher = new Thread(() -> {
            try {
                while (System.in.read() >= 0) { }
            } catch (Exception ignored) { }
            System.exit(0);
        });
        watcher.setDaemon(true);
        watcher.start();
        System.out.println("FramePump started display=" + displayId + " fps=" + fps);

        long step = 1_000_000_000L / fps;
        long next = System.nanoTime();
        for (boolean odd = false; ; odd = !odd) {
            t.setAlpha(pixel, odd ? ALPHA_B : ALPHA_A).apply();
            next += step;
            long wait = next - System.nanoTime();
            if (wait > 0) Thread.sleep(wait / 1_000_000L, (int) (wait % 1_000_000L));
            else next = System.nanoTime();
        }
    }

    private static void crop(Class<?> tc, SurfaceControl.Transaction t, SurfaceControl sc, Rect r) throws Exception {
        Method m;
        try {
            m = tc.getMethod("setCrop", SurfaceControl.class, Rect.class);
        } catch (NoSuchMethodException e) {
            m = tc.getMethod("setWindowCrop", SurfaceControl.class, Rect.class);
        }
        m.invoke(t, sc, r);
    }

    private static int layerStackOf(int displayId) throws Exception {
        Class<?> dmg = Class.forName("android.hardware.display.DisplayManagerGlobal");
        Object global = dmg.getMethod("getInstance").invoke(null);
        Object info = dmg.getMethod("getDisplayInfo", int.class).invoke(global, displayId);
        if (info == null) throw new IllegalArgumentException("No display " + displayId);
        return info.getClass().getField("layerStack").getInt(info);
    }
}
