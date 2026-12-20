package app.lira.player;

import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.io.FileNotFoundException;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Мост между страницей и телефоном. Объект виден и чужим рамкам на странице (клипы YouTube),
 * поэтому каждый вызов — с ключом, который может прочитать только сама Лира (MainActivity.intercept).
 * Быстрое — методами ниже, работа с папкой — запросами /_lira/do: они не останавливают страницу.
 */
final class Bridge {
    private final MainActivity app;
    private final Folder folder;
    private final String key;

    Bridge(MainActivity app, Folder folder, String key) {
        this.app = app;
        this.folder = folder;
        this.key = key;
    }

    private interface Job {
        Object run() throws Exception;
    }

    private String safe(String k, Job job) {
        try {
            if (!key.equals(k)) throw new SecurityException("Не тот ключ");
            Object got = job.run();
            return new JSONObject().put("ok", got == null ? true : got).toString();
        } catch (Exception e) {
            String text = String.valueOf(e.getMessage());
            // имена — как у ошибок браузера: код Лиры различает их одинаково
            String name = "Error";
            if (text.contains("ENOSPC") || text.contains("No space")) name = "QuotaExceededError";
            else if (e instanceof SecurityException) name = "NotAllowedError";
            else if (e instanceof FileNotFoundException || text.contains("FileNotFound") || text.contains("Missing file")) name = "NotFoundError";
            try {
                return new JSONObject().put("error", name).put("text", text).toString();
            } catch (JSONException x) {
                return "{\"error\":\"Error\"}";
            }
        }
    }

    /** Запросы страницы к папке: /_lira/do?k=…&op=… */
    String request(Uri u) {
        String uri = u.getQueryParameter("uri");
        String name = u.getQueryParameter("name");
        return safe(u.getQueryParameter("k"), () -> {
            switch (String.valueOf(u.getQueryParameter("op"))) {
                case "allowed": return folder.allowed(uri);
                case "list": return folder.list(uri);
                case "file": return folder.create(uri, name, false);
                case "dir": return folder.create(uri, name, true);
                case "remove": folder.remove(uri); return null;
                case "write": return folder.startWrite(uri);
                case "save": return app.saves.start(name);
                case "close": folder.endWrite(Integer.parseInt(name)); return null;
                case "saved": app.saves.finish(Integer.parseInt(name)); return null;
                case "free": return folder.free();
                default: throw new IllegalArgumentException("Неизвестная команда");
            }
        });
    }

    @JavascriptInterface public String write(String k, int id, String part) {
        return safe(k, () -> {
            folder.write(id, Base64.decode(part, Base64.DEFAULT));
            return null;
        });
    }

    @JavascriptInterface public String pick(String k) {
        return safe(k, () -> {
            app.pickFolder();
            return null;
        });
    }

    /** Что играет — для шторки и экрана блокировки */
    @JavascriptInterface public String media(String k, String json) {
        return safe(k, () -> {
            PlayService.media(app, new JSONObject(json));
            return null;
        });
    }

    /** Идёт передача: не засыпать, пока она не закончится */
    @JavascriptInterface public String hold(String k, boolean on) {
        return safe(k, () -> {
            PlayService.hold(app, on);
            return null;
        });
    }

    /** Как телефон назван в его настройках */
    @JavascriptInterface public String name(String k) {
        return safe(k, () -> {
            String own = Settings.Global.getString(app.getContentResolver(), Settings.Global.DEVICE_NAME);
            return own == null || own.trim().isEmpty() ? Build.MANUFACTURER + " " + Build.MODEL : own.trim();
        });
    }

    /** Приём музыки по Wi-Fi (Lan.java): открыть, ответить компьютеру, закрыть */
    @JavascriptInterface public String lanOpen(String k) {
        return safe(k, () -> app.lan.open(MainActivity.newKey()));
    }

    @JavascriptInterface public String lanSay(String k, String text) {
        return safe(k, () -> {
            app.lan.say(text);
            return null;
        });
    }

    @JavascriptInterface public String lanClose(String k, String token) {
        return safe(k, () -> {
            app.lan.close(token);
            return null;
        });
    }

    @JavascriptInterface public String color(String k, String css) {
        return safe(k, () -> {
            app.paintBars(css);
            return null;
        });
    }

    /** Номер сборки оболочки: по нему Лира узнаёт, что вышла новая */
    @JavascriptInterface public int version() {
        try {
            return (int) app.getPackageManager().getPackageInfo(app.getPackageName(), 0).getLongVersionCode();
        } catch (Exception e) {
            return 0;
        }
    }
}
