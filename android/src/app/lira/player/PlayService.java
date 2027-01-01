package app.lira.player;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Base64;
import android.util.Log;
import org.json.JSONObject;

/** Держит Лиру живой, пока играет музыка или идёт передача, и показывает кнопки на шторке. */
public class PlayService extends Service {
    private static final String CHANNEL = "play";
    private static final int NOTE = 1;
    /** Сколько после паузы ещё не отпускаем: чтобы музыка продолжилась с кнопки наушников */
    private static final long LINGER = 10 * 60 * 1000L;
    private static final long LONGEST = 6 * 60 * 60 * 1000L;
    private static final Handler main = new Handler(Looper.getMainLooper());

    // состояние общее: страница может прислать его раньше, чем служба запустится
    private static PlayService live;
    private static String title = "", artist = "";
    private static Bitmap cover;
    private static boolean playing, holding;
    private static long duration, position;
    private static float rate = 1;

    private MediaSession session;
    private PowerManager.WakeLock awake;
    private WifiManager.WifiLock wifi;
    private final Runnable rest = () -> {
        stopForeground(STOP_FOREGROUND_DETACH);
    };
    /** Выдернули наушники — пауза, а не музыка на всю комнату */
    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            if (playing) MainActivity.action("pause", null);
        }
    };

    static void media(Context c, JSONObject m) {
        main.post(() -> {
            if (m.optBoolean("stop")) {
                playing = false;
                title = artist = "";
                cover = null;
                if (live != null && !holding) live.stopSelf();
                return;
            }
            if (m.has("title")) {
                title = m.optString("title");
                artist = m.optString("artist");
                cover = null;
            }
            if (m.has("cover")) {
                byte[] b = Base64.decode(m.optString("cover"), Base64.DEFAULT);
                cover = BitmapFactory.decodeByteArray(b, 0, b.length);
            }
            if (m.has("playing")) playing = m.optBoolean("playing");
            if (m.has("position")) {
                position = (long) (m.optDouble("position", 0) * 1000);
                duration = (long) (m.optDouble("duration", 0) * 1000);
                rate = (float) m.optDouble("rate", 1);
            }
            touch(c);
        });
    }

    static void hold(Context c, boolean on) {
        main.post(() -> {
            holding = on;
            if (!on && title.isEmpty() && live != null) live.stopSelf();
            else touch(c);
        });
    }

    private static void touch(Context c) {
        if (live != null) live.show();
        else if (playing || holding) {
            try {
                c.startForegroundService(new Intent(c, PlayService.class));
            } catch (Exception e) {
                Log.w("Lira", "Служба не запустилась", e);
            }
        }
    }

    @Override public void onCreate() {
        live = this;
        getSystemService(NotificationManager.class).createNotificationChannel(new NotificationChannel(CHANNEL, "Музыка", NotificationManager.IMPORTANCE_LOW));
        awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "lira:play");
        awake.setReferenceCounted(false);
        wifi = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "lira:transfer");
        wifi.setReferenceCounted(false);
        registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        session = new MediaSession(this, "Лира");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { MainActivity.action("play", null); }
            @Override public void onPause() { MainActivity.action("pause", null); }
            @Override public void onStop() { MainActivity.action("pause", null); }
            @Override public void onSkipToNext() { MainActivity.action("nexttrack", null); }
            @Override public void onSkipToPrevious() { MainActivity.action("previoustrack", null); }
            @Override public void onSeekTo(long ms) { MainActivity.action("seekto", ms / 1000.0); }
        });
        session.setActive(true);
    }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        show();
        if (!MainActivity.open()) stopSelf(); // уведомление пережило само приложение
        else if (i != null && i.getAction() != null) MainActivity.action(i.getAction(), null);
        return START_NOT_STICKY;
    }

    private Notification.Action button(int icon, String name, String action) {
        PendingIntent p = PendingIntent.getForegroundService(this, 0, new Intent(this, PlayService.class).setAction(action), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), name, p).build();
    }

    private void show() {
        session.setMetadata(new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, duration)
            .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover)
            .build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, position, playing ? rate : 0)
            .build());

        Notification.Builder n = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_note)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(playing || holding)
            .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE));
        if (title.isEmpty()) n.setContentTitle("Передача музыки").setContentText("Лира переносит треки");
        else
            n.setContentTitle(title).setContentText(artist).setLargeIcon(cover)
                .addAction(button(R.drawable.ic_prev, "Назад", "previoustrack"))
                .addAction(button(R.drawable.ic_thumb_down, "Не нравится", "dislike"))
                .addAction(playing ? button(R.drawable.ic_pause, "Пауза", "pause") : button(R.drawable.ic_play, "Играть", "play"))
                .addAction(button(R.drawable.ic_thumb_up, "Нравится", "like"))
                .addAction(button(R.drawable.ic_next, "Дальше", "nexttrack"))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 2, 4));

        int type = (holding ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0) | (playing || !holding ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK : 0);
        try {
            startForeground(NOTE, n.build(), type);
        } catch (Exception e) {
            Log.w("Lira", "Не показалось на шторке", e);
        }
        main.removeCallbacks(rest);
        if (playing || holding) awake.acquire(LONGEST);
        else {
            awake.release();
            main.postDelayed(rest, LINGER);
        }
        if (holding) wifi.acquire();
        else wifi.release();
    }

    /** Смахнули приложение — музыка тоже останавливается */
    @Override public void onTaskRemoved(Intent i) {
        stopSelf();
    }

    @Override public void onTimeout(int id, int type) {
        stopSelf();
    }

    @Override public void onDestroy() {
        live = null;
        playing = holding = false;
        main.removeCallbacks(rest);
        unregisterReceiver(unplugged);
        awake.release();
        wifi.release();
        session.release();
        getSystemService(NotificationManager.class).cancel(NOTE);
    }

    @Override public IBinder onBind(Intent i) {
        return null;
    }
}
