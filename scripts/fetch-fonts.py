"""
Скачать шрифты интерфейса с Google Fonts в public/fonts/ и собрать app/fonts.css.
Запускать один раз (или чтобы обновить шрифты):  python scripts/fetch-fonts.py
После этого приложение и сборка не ходят за шрифтами в интернет.
"""
import os
import re
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "public", "fonts")
CSS_PATH = os.path.join(ROOT, "app", "fonts.css")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"

# (семейство в API, папка, какие наборы символов брать; None = все)
FAMILIES = [
    ("Manrope:wght@200..800", "manrope", {"latin", "latin-ext", "cyrillic", "cyrillic-ext"}),
    ("PT+Sans+Narrow:wght@400;700", "pt-sans-narrow", {"latin", "latin-ext", "cyrillic", "cyrillic-ext"}),
    ("Oswald:wght@200..700", "oswald", {"latin", "latin-ext", "cyrillic", "cyrillic-ext"}),
    ("Caveat:wght@600", "caveat", {"latin", "latin-ext", "cyrillic", "cyrillic-ext"}),
    ("Noto+Sans+KR:wght@100..900", "noto-sans-kr", None),
    ("Noto+Sans+SC:wght@100..900", "noto-sans-sc", None),
]


def get(url: str) -> bytes:
    """Скачать с повторами: соединение с Google бывает нестабильным."""
    for attempt in range(6):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception as e:
            if attempt == 5:
                raise
            print(f"  повтор ({e.__class__.__name__})")
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"не скачалось: {url}")  # сюда не доходим: последняя попытка бросает сама


def find(pattern: str, block: str) -> str:
    """Первая группа из блока @font-face; нет её — Google поменял формат, лучше сказать об этом прямо."""
    m = re.search(pattern, block)
    if m is None:
        raise ValueError(f"в ответе Google Fonts не нашлось {pattern!r}:\n{block}")
    return m.group(1)


def main():
    parts = ["/* Сгенерировано scripts/fetch-fonts.py — шрифты лежат локально в public/fonts/ */\n"]
    total = 0
    for fam, folder, keep in FAMILIES:
        css = get(f"https://fonts.googleapis.com/css2?family={fam}&display=swap").decode()
        os.makedirs(os.path.join(OUT_DIR, folder), exist_ok=True)
        # у корейского и китайского ~120 частей без подписей — нумеруем их сами
        blocks = re.findall(r"(?:/\*\s*([\w\-]+)\s*\*/\s*)?(@font-face\s*\{.*?\})", css, re.S)
        n = 0
        for i, (subset, block) in enumerate(blocks):
            subset = subset or f"part{i:03d}"
            if keep is not None and subset not in keep:
                continue
            url = find(r"url\((https://[^)]+\.woff2)\)", block)
            weight = find(r"font-weight:\s*([\d ]+);", block).replace(" ", "-")
            name = f"{subset.strip('[]')}-{weight}.woff2"
            path = os.path.join(OUT_DIR, folder, name)
            if not os.path.exists(path):
                data = get(url)
                with open(path, "wb") as f:
                    f.write(data)
            total += os.path.getsize(path)
            parts.append(block.replace(url, f"/fonts/{folder}/{name}") + "\n")
            n += 1
        print(f"{folder}: {n} файлов")
    with open(CSS_PATH, "w", encoding="utf-8") as f:
        f.write("\n".join(parts))
    print(f"готово: {total / 1e6:.1f} МБ, {CSS_PATH}")


if __name__ == "__main__":
    main()
