"""
Локальный помощник авторасшифровки для msc.

Слушает только 127.0.0.1 (по умолчанию порт 8765) и делает из аудио LRC-текст
с привязкой ко времени — по строкам или по словам — через faster-whisper.

  GET  /health      → {ok, model, device, ready}
  POST /jobs        multipart: file, language ("" | ru | en | ko | zh ...), words ("1" | "0")  → {id}
  GET  /jobs/<id>   → {status: queued|running|done|error, progress 0–1, lrc?, language?, error?}
  GET  /ym?url=…    → публичный плейлист/альбом Яндекс Музыки: {kind, title, owner, cover, tracks:[{title, artist, duration, cover}]}
                      (только список треков; ЯМ отдаёт его лишь из России — поэтому запрос идёт с этого компьютера)

Запуск: start.bat (или  python server.py --model small --port 8765).
"""

from __future__ import annotations

import argparse
import json
import os
import queue
import re
import sys
import tempfile
import threading
import time
import traceback
import uuid
from email.parser import BytesParser
from email.policy import default as email_policy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_UPLOAD = 400 * 1024 * 1024  # 400 МБ хватит и на длинный flac
MAX_PENDING = 3  # заданий в очереди и в работе разом

# Каким сайтам можно обращаться к помощнику (аудит A-05). Чужая открытая
# страница в браузере тоже «с этого компьютера» — её не пускаем.
ALLOWED_ORIGINS = {
    "https://music-player-gamma-sooty.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:4173",
}
PORT = {"value": 8765}

# Модель качаем обычным HTTP: новый протокол hf-xet на медленном канале почти стоит.
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "0")

JOBS: dict[str, dict] = {}
JOBS_LOCK = threading.Lock()
TASKS: "queue.Queue[tuple[str, str, str | None, bool]]" = queue.Queue()
STATE = {"model": None, "device": None, "ready": False, "error": None}
OPTS = {"vad": True}
MODEL = None


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


# ── модель ──────────────────────────────────────────────────────────


def add_cuda_dll_dirs():
    """На Windows библиотеки CUDA из pip-пакетов nvidia-* надо показать загрузчику DLL."""
    if os.name != "nt":
        return
    try:
        import nvidia  # type: ignore
    except ImportError:
        return
    for base in getattr(nvidia, "__path__", []):
        for sub in ("cublas", "cudnn"):
            d = os.path.join(base, sub, "bin")
            if os.path.isdir(d):
                os.add_dll_directory(d)
                os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")


def pick_device(pref: str) -> str:
    if pref in ("cpu", "cuda"):
        return pref
    try:
        import ctranslate2

        if ctranslate2.get_cuda_device_count() > 0:
            return "cuda"
    except Exception:
        pass
    return "cpu"


def load_model(name: str | None, device_pref: str):
    global MODEL
    from faster_whisper import WhisperModel

    add_cuda_dll_dirs()
    device = pick_device(device_pref)
    attempts = []
    if device == "cuda":
        attempts.append(("cuda", "float16", name or "large-v3-turbo"))
    attempts.append(("cpu", "int8", name or "small"))
    last = None
    for dev, compute, model_name in attempts:
        try:
            STATE.update(model=model_name, device=dev)
            log(f"загружаю модель {model_name} ({dev}, {compute}) — в первый раз она скачается…")
            MODEL = WhisperModel(model_name, device=dev, compute_type=compute, cpu_threads=os.cpu_count() or 4)
            STATE.update(ready=True, error=None)
            log(f"модель готова: {model_name} на {'видеокарте' if dev == 'cuda' else 'процессоре'}")
            return
        except Exception as e:  # нет CUDA-библиотек и т. п. — пробуем дальше
            last = e
            log(f"не вышло на {dev}: {e}")
    STATE.update(error=str(last))
    raise RuntimeError(f"модель не загрузилась: {last}")


# ── из слов в строки LRC ────────────────────────────────────────────

SENTENCE_END = tuple(".!?…。！？")
SOFT_BREAK = tuple(",;:，、；：")


def max_chars_for(lang: str | None) -> int:
    if lang in ("zh", "ja", "yue"):
        return 14
    if lang == "ko":
        return 22
    return 40


def split_lines(segments: list[list], lang: str | None) -> list[list]:
    """Слова → строки текста. Режем по границам фраз Whisper, паузам, знакам препинания и длине."""
    limit = max_chars_for(lang)
    lines: list[list] = []
    for words in segments:
        cur: list = []
        for w in words:
            if cur:
                text = "".join(x.word for x in cur).strip()
                prev = cur[-1].word.strip()
                gap = w.start - cur[-1].end
                if (
                    gap > 0.65
                    or len(text) >= limit
                    or prev.endswith(SENTENCE_END)
                    or (prev.endswith(SOFT_BREAK) and len(text) >= limit * 0.55)
                ):
                    lines.append(cur)
                    cur = []
            cur.append(w)
        if cur:
            lines.append(cur)
    return lines


def fmt(t: float) -> str:
    # сначала округляем до сотых, потом делим на минуты — иначе 59.996 даёт «00:60.00»
    m, cs = divmod(round(max(0.0, t) * 100), 6000)
    return f"{m:02d}:{cs // 100:02d}.{cs % 100:02d}"


def clean_word(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def to_lrc(lines: list[list], with_words: bool, lang: str | None, model: str) -> str:
    out = [f"[la:{lang or ''}]", f"[re:msc transcriber · faster-whisper {model}]", ""]
    for i, words in enumerate(lines):
        start = words[0].start
        if with_words:
            parts = []
            for j, w in enumerate(words):
                core = clean_word(w.word)
                if not core:
                    continue
                nxt = words[j + 1].word if j + 1 < len(words) else ""
                sep = " " if nxt.startswith(" ") else ""
                parts.append(f"<{fmt(w.start)}>{core}{sep}")
            text = "".join(parts).rstrip()
        else:
            text = clean_word("".join(w.word for w in words))
        if not text:
            continue
        out.append(f"[{fmt(start)}]{text}")
        # Долгий проигрыш после строки — пустая строка, чтобы текст не «висел».
        end = words[-1].end
        nxt_start = lines[i + 1][0].start if i + 1 < len(lines) else None
        if nxt_start is None or nxt_start - end > 4.0:
            out.append(f"[{fmt(end + 0.8)}]")
    return "\n".join(out) + "\n"


# Фразы, которые Whisper «слышит» в тишине и проигрышах (выучил из субтитров).
HALLUCINATIONS = re.compile(
    r"субтитр|dimatorzok|продолжение следует|редактор субтитров|корректор|"
    r"thanks? for watching|subscribe|amara\.org|請不吝點贊|字幕|구독|시청해 주셔서",
    re.IGNORECASE,
)


def is_hallucination(text: str) -> bool:
    return bool(HALLUCINATIONS.search(text or ""))


# ── работа ──────────────────────────────────────────────────────────


def set_job(jid: str, **kw):
    with JOBS_LOCK:
        JOBS[jid].update(kw)


def run_job(jid: str, path: str, language: str | None, with_words: bool):
    set_job(jid, status="running", progress=0.01)
    t0 = time.time()
    try:
        segments, info = MODEL.transcribe(
            path,
            language=language or None,
            word_timestamps=True,
            vad_filter=OPTS["vad"],
            # порог ниже обычного: пение поверх музыки VAD часто принимает за «не речь»
            vad_parameters={"min_silence_duration_ms": 500, "threshold": 0.3},
            condition_on_previous_text=False,  # меньше зацикливаний на припевах
            beam_size=5,
        )
        duration = max(1.0, float(info.duration or 1))
        log(f"[{jid[:6]}] язык {info.language} ({info.language_probability:.0%}), длина {duration:.0f} с")
        groups: list[list] = []
        for seg in segments:
            if seg.words and not is_hallucination(seg.text):
                groups.append(list(seg.words))
            set_job(jid, progress=min(0.99, seg.end / duration))
        lines = split_lines(groups, info.language)
        lrc = to_lrc(lines, with_words, info.language, STATE["model"] or "")
        set_job(jid, status="done", progress=1.0, lrc=lrc, language=info.language)
        log(f"[{jid[:6]}] готово за {time.time() - t0:.0f} с, строк: {len(lines)}")
    except Exception as e:
        traceback.print_exc()
        set_job(jid, status="error", error=f"Ошибка расшифровки: {e}")
    finally:
        try:
            os.remove(path)
        except OSError:
            pass


def worker(model_name: str | None, device: str):
    try:
        load_model(model_name, device)
    except Exception as e:
        log(str(e))
        # Все задания, которые придут, сразу получат ошибку.
    while True:
        jid, path, language, with_words = TASKS.get()
        if MODEL is None:
            set_job(jid, status="error", error=f"Модель не загрузилась: {STATE['error']}")
            continue
        run_job(jid, path, language, with_words)


def forget_old_jobs():
    with JOBS_LOCK:
        if len(JOBS) <= 30:
            return
        for jid in sorted(JOBS, key=lambda k: JOBS[k]["created"])[: len(JOBS) - 30]:
            if JOBS[jid]["status"] in ("done", "error"):
                del JOBS[jid]


# ── HTTP ────────────────────────────────────────────────────────────


# ── Яндекс Музыка: список треков публичного плейлиста или альбома ─────────

YM_API = "https://api.music.yandex.net"


def ym_target(link: str):
    """Ссылка → (вид, адрес API) или None."""
    from urllib.parse import urlparse, quote

    try:
        u = urlparse(link.strip())
    except ValueError:
        return None
    if not re.search(r"(^|\.)yandex\.[a-z]+$", u.hostname or ""):
        return None
    p = u.path
    m = re.search(r"/users/([^/]+)/playlists/(\d+)", p)
    if m:
        return "playlist", f"{YM_API}/users/{quote(m.group(1))}/playlists/{m.group(2)}"
    m = re.search(r"/playlists/([\w.-]+)", p)
    if m:
        return "playlist", f"{YM_API}/playlist/{quote(m.group(1))}"
    m = re.search(r"/album/(\d+)", p)
    if m:
        return "album", f"{YM_API}/albums/{m.group(1)}/with-tracks"
    return None


def ym_fetch(link: str) -> tuple[int, dict]:
    import urllib.request
    import urllib.error

    target = ym_target(link)
    if not target:
        return 400, {"error": "Это не похоже на ссылку на плейлист или альбом Яндекс Музыки"}
    kind, url = target
    try:
        req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=20) as r:
            j = json.loads(r.read().decode("utf-8")).get("result") or {}
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return 404, {"error": "Не найдено — возможно, плейлист закрыт (приватный)"}
        if e.code == 451:
            return 502, {"error": "Яндекс Музыка недоступна из этой страны (нужен российский интернет или VPN в РФ)"}
        return 502, {"error": f"Яндекс Музыка ответила {e.code}"}
    except Exception as e:  # noqa: BLE001
        return 502, {"error": f"Не удалось связаться с Яндекс Музыкой: {e}"}

    def cover(uri):
        return f"https://{uri.replace('%%', '400x400')}" if uri else None

    def names(x):
        return ", ".join(a.get("name", "") for a in (x.get("artists") or []) if a.get("name"))

    def item(t):
        if not t or not t.get("title"):
            return None
        title = t["title"] + (f" ({t['version']})" if t.get("version") else "")
        d = t.get("durationMs")
        return {"title": title, "artist": names(t), "duration": round(d / 1000) if d else None, "cover": cover(t.get("coverUri"))}

    if kind == "album":
        tracks = [x for vol in (j.get("volumes") or []) for x in map(item, vol) if x]
        return 200, {"kind": "album", "title": j.get("title", ""), "owner": names(j), "cover": cover(j.get("coverUri")), "tracks": tracks}
    if j.get("visibility") and j["visibility"] != "public":
        return 403, {"error": "Плейлист приватный — откройте к нему доступ в ЯМ"}
    tracks = [x for x in (item(e.get("track")) for e in (j.get("tracks") or [])) if x]
    owner = (j.get("owner") or {}).get("name", "")
    return 200, {
        "kind": "playlist",
        "title": j.get("title", ""),
        "owner": owner,
        "cover": cover((j.get("cover") or {}).get("uri") or j.get("ogImage")),
        "tracks": tracks,
        "total": j.get("trackCount"),
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "msc-transcriber/1.0"

    def log_message(self, fmt_, *args):  # без шума в консоли на каждый опрос
        pass

    def cors(self):
        origin = self.headers.get("Origin")
        if origin and origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "*")
            # Chrome: запросы с сайта в интернете к 127.0.0.1 (Private Network Access)
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Vary", "Origin")

    def allowed(self) -> bool:
        """Только свои сайты и только по адресу 127.0.0.1/localhost (защита от DNS rebinding)."""
        host = (self.headers.get("Host") or "").lower()
        port = PORT["value"]
        if host not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            self.send_json(403, {"error": "чужой адрес"})
            return False
        origin = self.headers.get("Origin")
        if origin and origin not in ALLOWED_ORIGINS:
            self.send_json(403, {"error": "этому сайту нельзя — добавьте его: --allow-origin"})
            return False
        return True

    def send_json(self, code: int, obj: dict):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        if not self.allowed():
            return
        self.send_response(204)
        self.cors()
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self):
        if not self.allowed():
            return
        if self.path.rstrip("/") == "/health":
            return self.send_json(
                200,
                {"ok": True, "model": STATE["model"], "device": STATE["device"], "ready": STATE["ready"], "error": STATE["error"]},
            )
        if self.path.startswith("/ym?") or self.path.startswith("/ym/?"):
            from urllib.parse import urlparse, parse_qs

            link = (parse_qs(urlparse(self.path).query).get("url") or [""])[0]
            code, body = ym_fetch(link)
            return self.send_json(code, body)
        m = re.fullmatch(r"/jobs/([0-9a-f]{32})/?", self.path)
        if m:
            with JOBS_LOCK:
                job = JOBS.get(m.group(1))
                job = dict(job) if job else None
            if not job:
                return self.send_json(404, {"error": "нет такого задания"})
            job.pop("created", None)
            return self.send_json(200, job)
        self.send_json(404, {"error": "не найдено"})

    def do_POST(self):
        if not self.allowed():
            return
        if self.path.rstrip("/") != "/jobs":
            return self.send_json(404, {"error": "не найдено"})
        with JOBS_LOCK:
            pending = sum(1 for j in JOBS.values() if j["status"] in ("queued", "running"))
        if pending >= MAX_PENDING:
            return self.send_json(429, {"error": "помощник занят — дождитесь, пока закончатся текущие расшифровки"})
        ctype = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length") or 0)
        if not ctype.startswith("multipart/form-data") or length <= 0:
            return self.send_json(400, {"error": "ожидается multipart/form-data с файлом"})
        if length > MAX_UPLOAD:
            return self.send_json(413, {"error": "файл слишком большой"})
        body = self.rfile.read(length)
        msg = BytesParser(policy=email_policy).parsebytes(
            b"Content-Type: " + ctype.encode("latin-1") + b"\r\nMIME-Version: 1.0\r\n\r\n" + body
        )
        fields: dict[str, str] = {}
        file_bytes = None
        file_name = "audio"
        for part in msg.iter_parts():
            name = part.get_param("name", header="content-disposition")
            data = part.get_payload(decode=True) or b""
            if name == "file":
                file_bytes = data
                file_name = part.get_filename() or file_name
            elif name:
                fields[name] = data.decode("utf-8", "replace").strip()
        del body, msg  # не держать в памяти вторую копию файла
        if not file_bytes:
            return self.send_json(400, {"error": "нет файла"})

        suffix = os.path.splitext(file_name)[1][:8] or ".audio"
        fd, path = tempfile.mkstemp(prefix="msc-", suffix=suffix)
        with os.fdopen(fd, "wb") as f:
            f.write(file_bytes)

        language = fields.get("language") or None
        if language in ("auto", ""):
            language = None
        with_words = fields.get("words") == "1"
        jid = uuid.uuid4().hex
        with JOBS_LOCK:
            JOBS[jid] = {"status": "queued", "progress": 0.0, "created": time.time()}
        forget_old_jobs()
        TASKS.put((jid, path, language, with_words))
        log(f"[{jid[:6]}] новое задание: {file_name} ({len(file_bytes) / 1e6:.1f} МБ), язык {language or 'авто'}, {'по словам' if with_words else 'по строкам'}")
        self.send_json(200, {"id": jid})


def main():
    ap = argparse.ArgumentParser(description="Помощник авторасшифровки для msc")
    ap.add_argument("--port", type=int, default=int(os.environ.get("MSC_PORT", 8765)))
    ap.add_argument(
        "--model",
        default=os.environ.get("MSC_MODEL") or None,
        help="tiny | base | small | medium | large-v3 | large-v3-turbo (по умолчанию: small на процессоре, large-v3-turbo на видеокарте NVIDIA)",
    )
    ap.add_argument("--device", default=os.environ.get("MSC_DEVICE", "auto"), choices=["auto", "cpu", "cuda"])
    ap.add_argument("--no-vad", action="store_true", help="не вырезать тишину (если пропадают тихие куплеты)")
    ap.add_argument(
        "--allow-origin",
        action="append",
        default=[],
        help="ещё один сайт, которому можно обращаться к помощнику (например, https://мой-домен.ru); можно несколько раз",
    )
    args = ap.parse_args()
    OPTS["vad"] = not args.no_vad
    PORT["value"] = args.port
    ALLOWED_ORIGINS.update(o.rstrip("/") for o in args.allow_origin)

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")

    threading.Thread(target=worker, args=(args.model, args.device), daemon=True).start()
    httpd = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    log(f"помощник msc слушает http://127.0.0.1:{args.port}  (закрыть — Ctrl+C или закрыть окно)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
