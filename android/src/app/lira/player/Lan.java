package app.lira.player;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Приём музыки по Wi-Fi: пока идёт перенос, компьютер приносит сюда зашифрованные посылки, а страница их забирает.
 * Адрес со случайным ключом компьютер узнаёт из зашифрованного сообщения; остальным — отказ.
 * Внутрь приложения попадают только сами посылки: к папке и настройкам отсюда дороги нет.
 */
final class Lan {
    private static final int MAX = 16 * 1024 * 1024, AHEAD = 8, QUIET = 30_000;
    private static final byte HELLO = 0, PARCEL = 1, GONE = 2;

    private final String site;
    private final Runnable news;
    private Session now;

    Lan(String site, Runnable news) {
        this.site = site;
        this.news = news;
    }

    private static final class Session {
        ServerSocket ear;
        String token;
        final LinkedBlockingQueue<byte[]> in = new LinkedBlockingQueue<>();
        final LinkedBlockingQueue<String> out = new LinkedBlockingQueue<>();
        /** Каждое «привет» — новый разговор: хвост прошлого не мешает */
        volatile int talk;
        volatile boolean on;
        volatile long heard;
    }

    synchronized JSONObject open(String token) throws Exception {
        close(null);
        Session s = new Session();
        s.token = token;
        s.ear = new ServerSocket(0);
        now = s;
        thread("lira-lan", () -> {
            while (!s.ear.isClosed()) {
                try {
                    Socket c = s.ear.accept();
                    thread("lira-lan-in", () -> serve(s, c));
                } catch (IOException e) {
                    return;
                }
            }
        });
        thread("lira-lan-watch", () -> {
            while (!s.ear.isClosed()) {
                try {
                    Thread.sleep(5000);
                } catch (InterruptedException e) {
                    return;
                }
                if (s.on && System.currentTimeMillis() - s.heard > QUIET) gone(s);
            }
        });
        return new JSONObject().put("port", s.ear.getLocalPort()).put("token", token).put("ips", addresses());
    }

    /** token — чей приём закрываем: запоздалое «закрой» не тронет новый. null — любой. */
    synchronized void close(String token) {
        if (now == null || token != null && !token.equals(now.token)) return;
        try {
            now.ear.close();
        } catch (IOException ignored) {
            // и так закрыт
        }
        now = null;
    }

    synchronized void say(String text) {
        if (now != null) now.out.add(text);
    }

    /** Следующая посылка странице; пусто — пока нет */
    byte[] take() {
        Session s;
        synchronized (this) {
            s = now;
        }
        byte[] b = s == null ? null : s.in.poll();
        return b == null ? new byte[0] : b;
    }

    private static void thread(String name, Runnable r) {
        Thread t = new Thread(r, name);
        t.setDaemon(true);
        t.start();
    }

    /** Адреса в домашней сети. Мобильный интернет и VPN не годятся. */
    private static JSONArray addresses() throws Exception {
        JSONArray out = new JSONArray();
        for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
            String name = n.getName().toLowerCase(Locale.ROOT);
            if (!n.isUp() || n.isLoopback() || n.isPointToPoint() || name.startsWith("tun") || name.startsWith("ppp") || name.startsWith("rmnet") || name.startsWith("ccmni")) continue;
            for (InterfaceAddress a : n.getInterfaceAddresses()) {
                InetAddress ip = a.getAddress();
                if (ip instanceof Inet4Address && ip.isSiteLocalAddress()) out.put(ip.getHostAddress());
            }
        }
        return out;
    }

    private void gone(Session s) {
        s.on = false;
        s.in.add(new byte[] {GONE});
        news.run();
    }

    private void serve(Session s, Socket c) {
        try (Socket socket = c) {
            socket.setSoTimeout(60_000);
            socket.setTcpNoDelay(true);
            DataInputStream in = new DataInputStream(new BufferedInputStream(socket.getInputStream(), 1 << 16));
            OutputStream out = socket.getOutputStream();
            while (!s.ear.isClosed()) {
                String first = line(in);
                if (first == null || first.isEmpty()) return;
                int size = 0;
                for (String h; (h = line(in)) != null && !h.isEmpty(); ) {
                    int at = h.indexOf(':');
                    if (at > 0 && h.substring(0, at).trim().equalsIgnoreCase("content-length")) size = Integer.parseInt(h.substring(at + 1).trim());
                }
                String[] req = first.split(" ");
                String[] path = req.length > 1 ? req[1].split("/") : new String[0];
                // чужого не слушаем: ни ключа — ни ответа, ни чтения посылки
                boolean own = path.length > 2 && s.token.equals(path[1]);
                if (!own || size < 0 || size > MAX) {
                    answer(out, "404 Not Found", "");
                    return;
                }
                if (req[0].equals("OPTIONS")) {
                    answer(out, "204 No Content", "");
                    continue;
                }
                byte[] body = new byte[size + 1];
                in.readFully(body, 1, size);
                act(s, path, body, out);
            }
        } catch (Exception ignored) {
            // компьютер ушёл; пропажу заметит сторож
        }
    }

    /** /ключ/ok — проверить адрес, /ключ/hi — знакомство, дальше /ключ/номер/p — посылка, /o — забрать ответ, /bye — пока */
    private void act(Session s, String[] path, byte[] body, OutputStream out) throws Exception {
        s.heard = System.currentTimeMillis();
        if (path[2].equals("ok")) {
            answer(out, "200 OK", "");
            return;
        }
        if (path[2].equals("hi")) {
            int talk;
            synchronized (s) {
                talk = ++s.talk;
                s.in.clear();
                s.out.clear();
                s.on = true;
                s.in.add(new byte[] {HELLO});
            }
            news.run();
            answer(out, "200 OK", String.valueOf(talk));
            return;
        }
        if (path.length < 4 || !path[2].equals(String.valueOf(s.talk)) || !s.on) {
            answer(out, "410 Gone", "");
            return;
        }
        int talk = s.talk;
        switch (path[3]) {
            case "p":
                // страница не успевает записывать — придерживаем компьютер, а не память
                while (s.in.size() >= AHEAD && s.talk == talk && !s.ear.isClosed()) {
                    Thread.sleep(10);
                    s.heard = System.currentTimeMillis();
                }
                body[0] = PARCEL;
                synchronized (s) {
                    if (s.talk == talk) s.in.add(body);
                }
                news.run();
                answer(out, "200 OK", "");
                return;
            case "o":
                StringBuilder all = new StringBuilder();
                String one = s.out.poll(10, TimeUnit.SECONDS);
                for (; one != null; one = s.out.poll()) all.append(one).append('\n');
                answer(out, "200 OK", all.toString());
                return;
            case "bye":
                gone(s);
                answer(out, "200 OK", "");
                return;
            default:
                answer(out, "404 Not Found", "");
        }
    }

    private void answer(OutputStream out, String status, String text) throws IOException {
        byte[] b = text.getBytes(StandardCharsets.UTF_8);
        out.write(("HTTP/1.1 " + status + "\r\nContent-Length: " + b.length
            + "\r\nContent-Type: text/plain\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: " + site
            + "\r\nAccess-Control-Allow-Methods: GET, POST\r\nAccess-Control-Allow-Private-Network: true\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.write(b);
        out.flush();
    }

    private static String line(InputStream in) throws IOException {
        StringBuilder s = new StringBuilder();
        for (int c; (c = in.read()) >= 0; ) {
            if (c == '\n') return s.toString().trim();
            if (s.length() > 8192) throw new IOException("Слишком длинная строка");
            s.append((char) c);
        }
        return s.length() == 0 ? null : s.toString();
    }
}
