package app.lira.player;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Скачивание из Лиры (архив, итоги года, оформление) — в «Загрузки» телефона. */
final class Saves {
    private final MainActivity app;
    private final Folder folder;
    private final Map<Integer, Uri> going = new ConcurrentHashMap<>();

    Saves(MainActivity app, Folder folder) {
        this.app = app;
        this.folder = folder;
    }

    int start(String name) throws Exception {
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, "application/octet-stream");
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        ContentResolver files = app.getContentResolver();
        Uri u = files.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        OutputStream s = u == null ? null : files.openOutputStream(u);
        if (s == null) throw new IOException("Не сохранилось: " + name);
        int id = folder.keepStream(s);
        going.put(id, u);
        return id;
    }

    void finish(int id) throws Exception {
        folder.endWrite(id);
        Uri u = going.remove(id);
        if (u == null) return;
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.IS_PENDING, 0);
        app.getContentResolver().update(u, v, null, null);
        app.runOnUiThread(() -> Toast.makeText(app, "Сохранено в «Загрузки»", Toast.LENGTH_SHORT).show());
    }
}
