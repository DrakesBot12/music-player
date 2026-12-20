package app.lira.player;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;

/** Папка с музыкой: выбрана человеком один раз, дальше открывается без вопросов. */
final class Folder {
    private static final int BOTH = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    private final ContentResolver files;
    private final Map<Integer, OutputStream> open = new ConcurrentHashMap<>();
    private final AtomicInteger next = new AtomicInteger(1);

    Folder(Context context) {
        files = context.getContentResolver();
    }

    /** Запомнить доступ к выбранной папке навсегда. */
    JSONObject keep(Intent picked) throws Exception {
        Uri tree = picked.getData();
        files.takePersistableUriPermission(tree, BOTH);
        Uri doc = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        return about(doc);
    }

    JSONObject about(Uri doc) throws Exception {
        try (Cursor c = files.query(doc, COLUMNS, null, null, null)) {
            if (c == null || !c.moveToFirst()) throw new FileNotFoundException(doc.toString());
            return row(doc, c);
        }
    }

    private static final String[] COLUMNS = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED};

    private static JSONObject row(Uri near, Cursor c) throws Exception {
        return new JSONObject()
            .put("uri", DocumentsContract.buildDocumentUriUsingTree(near, c.getString(0)).toString())
            .put("name", c.getString(1))
            .put("dir", Document.MIME_TYPE_DIR.equals(c.getString(2)))
            .put("size", c.getLong(3))
            .put("at", c.getLong(4));
    }

    /** Этот документ внутри папки, которую нам разрешили? Чужие адреса не открываем. */
    boolean allowed(String uri) {
        try {
            Uri u = Uri.parse(uri);
            String tree = DocumentsContract.getTreeDocumentId(u);
            for (UriPermission p : files.getPersistedUriPermissions())
                if (p.isWritePermission() && p.getUri().getAuthority().equals(u.getAuthority()) && DocumentsContract.getTreeDocumentId(p.getUri()).equals(tree)) return true;
        } catch (Exception e) {
            return false;
        }
        return false;
    }

    private Uri check(String uri) {
        if (!allowed(uri)) throw new SecurityException("Нет доступа к папке");
        return Uri.parse(uri);
    }

    JSONArray list(String dir) throws Exception {
        Uri d = check(dir);
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(d, DocumentsContract.getDocumentId(d));
        JSONArray out = new JSONArray();
        try (Cursor c = files.query(children, COLUMNS, null, null, null)) {
            if (c == null) throw new FileNotFoundException(dir);
            while (c.moveToNext()) out.put(row(d, c));
        }
        return out;
    }

    /** Новый файл или папка. Тип общий: по нему Android не дописывает к имени своё расширение. */
    JSONObject create(String dir, String name, boolean folder) throws Exception {
        Uri made = DocumentsContract.createDocument(files, check(dir), folder ? Document.MIME_TYPE_DIR : "application/octet-stream", name);
        if (made == null) throw new IOException("Не создалось: " + name);
        return about(made);
    }

    void remove(String uri) throws Exception {
        DocumentsContract.deleteDocument(files, check(uri));
    }

    InputStream read(String uri) throws Exception {
        return files.openInputStream(check(uri));
    }

    int startWrite(String uri) throws Exception {
        Uri to = check(uri);
        return keepStream(uri.toLowerCase().endsWith(".json") ? new AtOnce(to) : fresh(to));
    }

    private OutputStream fresh(Uri to) throws IOException {
        OutputStream s = files.openOutputStream(to, "wt");
        if (s == null) throw new IOException("Файл не открылся");
        return s;
    }

    /** Лайки и плейлисты: старое стираем, только когда новое уже целиком здесь. Иначе закрытое на полпути приложение оставило бы пустой файл. */
    private final class AtOnce extends ByteArrayOutputStream {
        private final Uri to;

        AtOnce(Uri to) {
            this.to = to;
        }

        @Override public void close() throws IOException {
            try (OutputStream s = fresh(to)) {
                writeTo(s);
            }
        }
    }

    int keepStream(OutputStream s) {
        int id = next.getAndIncrement();
        open.put(id, s);
        return id;
    }

    void write(int id, byte[] part) throws Exception {
        OutputStream s = open.get(id);
        if (s == null) throw new IOException("Файл уже закрыт");
        s.write(part);
    }

    void endWrite(int id) throws Exception {
        OutputStream s = open.remove(id);
        if (s != null) s.close();
    }

    long free() {
        return new android.os.StatFs(android.os.Environment.getExternalStorageDirectory().getPath()).getAvailableBytes();
    }
}
