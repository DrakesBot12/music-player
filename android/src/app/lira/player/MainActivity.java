package app.lira.player;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Collections;
import org.json.JSONObject;

/** Лира в окне приложения: сам плеер приходит с сайта и работает без интернета, как и в браузере. */
public class MainActivity extends Activity {
    private static final String HOST = "music-player-gamma-sooty.vercel.app";
    private static final String HOME = "https://" + HOST + "/";
    private static final int PICK_FOLDER = 1, PICK_FILES = 2, ASK_CAMERA = 8;

    private static MainActivity live;
    private final String key = newKey();
    Saves saves;
    Lan lan;
    private Site site;
    private PermissionRequest camera;
    private WebView web;
    private FrameLayout box;
    private Folder folder;
    private Bridge bridge;
    private ValueCallback<Uri[]> chosen;
    private TextView wait;
    private boolean clearBars;

    static String newKey() {
        byte[] b = new byte[24];
        new SecureRandom().nextBytes(b);
        return Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_WRAP);
    }

    /** С погашенным экраном страница должна жить: играть следующий трек и принимать музыку. */
    private static final class LiveWebView extends WebView {
        LiveWebView(Context c) {
            super(c);
        }

        @Override protected void onWindowVisibilityChanged(int v) {
            super.onWindowVisibilityChanged(View.VISIBLE);
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        live = this;
        folder = new Folder(this);
        saves = new Saves(this, folder);
        bridge = new Bridge(this, folder, key);
        site = new Site(this, HOME);
        lan = new Lan("https://" + HOST, () -> tell("lan", "null"));

        boolean edge = Build.VERSION.SDK_INT >= 30 && webViewVersion() >= 144;
        if (edge) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        clearBars = edge;
        box = new FrameLayout(this);
        box.setBackgroundColor(getColor(R.color.night));
        setContentView(box);
        box.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT < 30) return v.onApplyWindowInsets(in);
            // свежий WebView сам говорит странице, где полосы телефона, и Лира рисует под ними; старому оставляем отступы
            if (edge) {
                int ime = in.getInsets(WindowInsets.Type.ime()).bottom;
                v.setPadding(0, 0, 0, ime);
                return in;
            }
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });

        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        // запросы страницы могут идти через её service worker — отвечаем и ему
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) {
                return intercept(r);
            }
        });
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 9);
        openPage(linkOf(getIntent(), HOME));
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private void openPage(String url) {
        web = new LiveWebView(this);
        web.setBackgroundColor(getColor(R.color.night));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setTextZoom(100);
        web.addJavascriptInterface(bridge, "LiraApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        box.addView(web);
        waiting();
        web.loadUrl(url);
    }

    private static int webViewVersion() {
        try {
            return Integer.parseInt(WebView.getCurrentWebViewPackage().versionName.split("\\.")[0]);
        } catch (Exception e) {
            return 0;
        }
    }

    /** Сайт долго не отвечает — вместо чёрного экрана говорим, что делать */
    private void waiting() {
        if (wait != null) box.removeView(wait);
        wait = new TextView(this);
        wait.setText("Открываю Лиру…");
        wait.setTextColor(0xFF9293A3);
        wait.setTextSize(16);
        wait.setGravity(Gravity.CENTER);
        wait.setAlpha(0);
        box.addView(wait);
        wait.animate().alpha(1).setStartDelay(4000).setDuration(400);
    }

    private static String linkOf(Intent i, String or) {
        Uri u = i == null ? null : i.getData();
        return u != null && "https".equals(u.getScheme()) && HOST.equals(u.getHost()) ? u.toString() : or;
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String u = linkOf(i, null);
        if (u != null) web.loadUrl(u);
    }

    // Сама страница всегда «видима», чтобы её не усыпили; о том, что экран погас, говорим отдельно.
    @Override protected void onStart() {
        super.onStart();
        tell("shown", "null");
    }

    @Override protected void onStop() {
        super.onStop();
        tell("hidden", "null");
    }

    /** /_lira/key — ключ моста: чужая рамка прочитать ответ другого сайта не может. */
    private WebResourceResponse intercept(WebResourceRequest r) {
        Uri u = r.getUrl();
        String path = u.getPath();
        if (!HOST.equals(u.getHost()) || path == null) return null;
        if (!path.startsWith("/_lira/")) return "GET".equals(r.getMethod()) ? site.answer(path) : null;
        try {
            if (path.equals("/_lira/key")) return answer(200, "text/plain", text(key));
            if (path.equals("/_lira/do")) return answer(200, "application/json", text(bridge.request(u)));
            if (path.equals("/_lira/lan") && key.equals(u.getQueryParameter("k"))) return answer(200, "application/octet-stream", new ByteArrayInputStream(lan.take()));
            if (path.equals("/_lira/file") && key.equals(u.getQueryParameter("k"))) return answer(200, "application/octet-stream", folder.read(u.getQueryParameter("uri")));
        } catch (Exception e) {
            Log.w("Lira", "Файл не открылся", e);
        }
        return answer(404, "text/plain", text(""));
    }

    private static InputStream text(String s) {
        return new ByteArrayInputStream(s.getBytes(StandardCharsets.UTF_8));
    }

    private static WebResourceResponse answer(int code, String type, InputStream body) {
        return new WebResourceResponse(type, "utf-8", code, code == 200 ? "OK" : "Not Found", Collections.singletonMap("Cache-Control", "no-store"), body);
    }

    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            return intercept(r);
        }

        @Override public void onPageCommitVisible(WebView v, String url) {
            if (wait == null) return;
            wait.animate().cancel();
            box.removeView(wait);
            wait = null;
        }

        @Override public void onPageFinished(WebView v, String url) {
            if (url.startsWith(HOME)) site.opened();
        }

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!r.isForMainFrame() || HOST.equals(u.getHost())) return false;
            if ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (ActivityNotFoundException ignored) {
                    // нет браузера — некуда открывать
                }
            }
            return true;
        }

        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (!r.isForMainFrame()) return;
            if (site.fallBack()) {
                v.loadUrl(HOME);
                return;
            }
            v.loadDataWithBaseURL(HOME, "<meta name=viewport content='width=device-width'>"
                + "<body style='margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:16px;text-align:center;background:#050509;color:#f5f5f8;font:17px/1.5 sans-serif'>"
                + "<b style='font-size:22px'>Лира не открылась</b><span style='color:#9293a3'>Попробуйте ещё раз</span>"
                + "<a href='" + HOME + "' style='background:#f5f5f8;color:#090a10;border-radius:99px;padding:12px 24px;text-decoration:none;font-weight:600'>Попробовать ещё раз</a>", "text/html", "utf-8", null);
        }

        /** Android убил страницу из-за нехватки памяти — открываем заново, а не падаем */
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            stopService(new Intent(MainActivity.this, PlayService.class));
            box.removeView(v);
            v.destroy();
            openPage(HOME);
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        /** Камера — только самой Лире и только для QR-кода; микрофон не даём */
        @Override public void onPermissionRequest(PermissionRequest r) {
            boolean ours = HOST.equals(r.getOrigin().getHost()) && r.getResources().length == 1 && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r.getResources()[0]);
            if (!ours) r.deny();
            else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) r.grant(r.getResources());
            else {
                if (camera != null) camera.deny();
                camera = r;
                requestPermissions(new String[] {Manifest.permission.CAMERA}, ASK_CAMERA);
            }
        }

        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (chosen != null) chosen.onReceiveValue(null);
            chosen = cb;
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE), PICK_FILES);
            return true;
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] what, int[] got) {
        super.onRequestPermissionsResult(code, what, got);
        if (code != ASK_CAMERA || camera == null) return;
        if (got.length > 0 && got[0] == PackageManager.PERMISSION_GRANTED) camera.grant(camera.getResources());
        else camera.deny();
        camera = null;
    }

    void pickFolder() {
        runOnUiThread(() -> startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), PICK_FOLDER));
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        boolean ok = result == RESULT_OK && data != null;
        if (code == PICK_FOLDER) {
            String answer = "null";
            try {
                if (ok) answer = folder.keep(data).toString();
            } catch (Exception e) {
                Log.w("Lira", "Доступ к папке не сохранился", e);
            }
            tell("folder", answer);
        } else if (code == PICK_FILES && chosen != null) {
            Uri[] got = null;
            ClipData many = ok ? data.getClipData() : null;
            if (many != null) {
                got = new Uri[many.getItemCount()];
                for (int i = 0; i < got.length; i++) got[i] = many.getItemAt(i).getUri();
            } else if (ok && data.getData() != null) got = new Uri[] {data.getData()};
            chosen.onReceiveValue(got);
            chosen = null;
        }
    }

    /** Полосы вверху и внизу — в цвет самой Лиры */
    void paintBars(String css) {
        int c = Color.parseColor(css);
        runOnUiThread(() -> {
            box.setBackgroundColor(c);
            if (clearBars) return;
            getWindow().setStatusBarColor(c);
            getWindow().setNavigationBarColor(c);
        });
    }

    static boolean open() {
        return live != null;
    }

    /** Кнопка на шторке, наушниках или экране блокировки */
    static void action(String name, Double time) {
        if (live != null) live.tell("media", new JSONObject(Collections.singletonMap(name, time == null ? 0 : time)).toString());
    }

    private void tell(String event, String json) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("window.__liraApp&&window.__liraApp('" + event + "'," + json + ")", null);
        });
    }

    @Override public void onBackPressed() {
        // сначала закрываем то, что открыто сверху: меню, окно, плеер (backLayers.ts)
        web.evaluateJavascript("!!(window.__liraBack&&window.__liraBack())", closed -> {
            if (web == null || "true".equals(closed)) return;
            if (web.canGoBack()) web.goBack();
            else moveTaskToBack(true); // не закрываем: музыка играет дальше
        });
    }

    @Override protected void onDestroy() {
        if (live == this) live = null;
        stopService(new Intent(this, PlayService.class));
        lan.close(null);
        box.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
