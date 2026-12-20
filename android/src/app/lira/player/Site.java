package app.lira.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.AssetManager;
import android.webkit.WebResourceResponse;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Collections;
import java.util.Locale;

/**
 * Копия плеера внутри приложения: первый запуск не ждёт сайта, даже если он закрыт без VPN.
 * Как только сайт хоть раз открылся, страницы берём у него (и из того, что он сохранил на телефоне):
 * там новее. Из копии тогда идут только файлы, имя которых меняется вместе с содержимым.
 */
final class Site {
    private static final String ROOT = "site", FOREVER = "/_next/static/";
    private static final long RECHECK = 60_000;

    private final AssetManager files;
    private final SharedPreferences memory;
    private final String home;
    /** Пробная сборка: новый сайт ещё не выложен, поэтому всегда показываем свою копию */
    private final boolean trial;
    private volatile boolean own;
    private boolean reachable;
    private long asked;

    Site(Context c, String home) {
        files = c.getAssets();
        memory = c.getSharedPreferences("site", Context.MODE_PRIVATE);
        this.home = home;
        trial = c.getPackageName().endsWith(".trial");
        own = !memory.getBoolean("seen", false);
    }

    WebResourceResponse answer(String path) {
        if (path.startsWith(FOREVER)) return file(path);
        return own && !online() ? file(path.endsWith("/") ? path + "index.html" : path) : null;
    }

    /** Страница открылась: если пришла с сайта, дальше живём с ним. */
    void opened() {
        if (!own || !reachable) return;
        own = false;
        memory.edit().putBoolean("seen", true).apply();
    }

    /** Сайт не открылся и сохранённого нет — вернуться к своей копии. false — уже на ней. */
    boolean fallBack() {
        if (own && !reachable) return false;
        own = true;
        synchronized (this) {
            reachable = false;
            asked = System.currentTimeMillis();
        }
        memory.edit().remove("seen").apply();
        return true;
    }

    /** Отвечает ли сайт. Закрытый провайдером не отказывает, а молчит — ждём недолго и не каждый раз. */
    private synchronized boolean online() {
        if (trial) return false;
        long now = System.currentTimeMillis();
        if (now - asked < RECHECK) return reachable;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(home + "sw.js").openConnection();
            c.setRequestMethod("HEAD");
            c.setConnectTimeout(2500);
            c.setReadTimeout(2500);
            reachable = c.getResponseCode() == 200;
        } catch (IOException e) {
            reachable = false;
        } finally {
            if (c != null) c.disconnect();
        }
        asked = System.currentTimeMillis();
        return reachable;
    }

    private WebResourceResponse file(String path) {
        if (path.contains("..")) return null;
        try {
            InputStream in = files.open(ROOT + path);
            String type = type(path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
            boolean text = type.startsWith("text/") || type.endsWith("json") || type.endsWith("javascript") || type.endsWith("xml");
            return new WebResourceResponse(type, text ? "utf-8" : null, 200, "OK",
                Collections.singletonMap("Cache-Control", path.startsWith(FOREVER) ? "public, max-age=31536000, immutable" : "no-cache"), in);
        } catch (IOException e) {
            return null;
        }
    }

    private static String type(String ext) {
        switch (ext) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "txt": return "text/plain";
            case "json": return "application/json";
            case "webmanifest": return "application/manifest+json";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "jpg": return "image/jpeg";
            case "webp": return "image/webp";
            case "ico": return "image/x-icon";
            case "woff2": return "font/woff2";
            case "wasm": return "application/wasm";
            default: return "application/octet-stream";
        }
    }
}
