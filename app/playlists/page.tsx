"use client";
import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { toast } from "@/store/ui";
import { parseList, matchTrack } from "@/lib/match";
import { PlaylistCover } from "@/components/playlist/PlaylistCover";
import { patchPlaylist } from "@/components/playlist/PlaylistEditor";
import { saveLinkedCover } from "@/lib/playlistCover";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ownPlayStyle } from "@/components/theme";
import t from "@/components/track/track.module.css";
import { nTracks } from "@/lib/plural";
import { fetchYmList, isYmLink, type YmList } from "@/lib/ym";
import { MissingTracks } from "@/components/track/MissingTracks";
import { Seg } from "@/components/panels/controls";
import { Shelf } from "@/components/playlist/Shelf";
import { usePrefs } from "@/store/prefs";

export default function PlaylistsPage() {
  const playlists = useLibrary((l) => l.data.playlists);
  const byId = useLibrary((l) => l.byId);
  const [importOpen, setImportOpen] = useState(false);
  const shelf = usePrefs((p) => p.shelf);
  const lib = useLibrary.getState();

  return (
    <div className="page fade-in">
      <h1>Плейлисты</h1>
      <div className="row" style={{ marginBottom: 24 }}>
        <button className="btn primary" onClick={() => lib.createPlaylist(`Плейлист ${playlists.length + 1}`)}>
          <Icon name="plus" size={16} /> Новый плейлист
        </button>
        <button className="btn" onClick={() => setImportOpen(true)}>
          <Icon name="upload" size={16} /> Импорт из ЯМ
        </button>
        <span className="grow" />
        <Seg
          value={shelf ? "shelf" : "grid"}
          options={[
            ["grid", "Сетка"],
            ["shelf", "Полка"],
          ]}
          onChange={(v) => usePrefs.getState().setVinyl({ shelf: v === "shelf" })}
        />
      </div>
      {shelf && <Shelf />}
      {!shelf && playlists.length === 0 && (
        <EmptyState icon="list" title="Плейлистов пока нет" text="Соберите свой или перенесите плейлист из Яндекс Музыки по ссылке.">
          <button className="btn primary" onClick={() => lib.createPlaylist("Плейлист 1")}>
            <Icon name="plus" size={16} /> Новый плейлист
          </button>
        </EmptyState>
      )}
      <div className={t.grid}>
        {(shelf ? [] : playlists).map((p) => {
          const first = p.trackIds.map((id) => byId[id]).find(Boolean);
          return (
            <div key={p.id} className={t.card}>
              <div className={t.cardCover}>
                <PlaylistCover playlist={p} size="100%" />
                <button
                  className={`play-btn ${t.cardPlay}`}
                  style={ownPlayStyle(first?.color)}
                  aria-label={`Играть: ${p.name}`}
                  onClick={() => usePlayer.getState().playList(p.trackIds.filter((id) => byId[id]))}
                >
                  <Icon name="play" size={20} />
                </button>
              </div>
              <div>
                <Link href={`/playlist/?id=${p.id}`} className={`ellipsis ${t.cardLink}`} style={{ fontWeight: 700, display: "block" }}>{p.name}</Link>
                <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                  {p.kind === "album" ? "Альбом · " : ""}
                  {nTracks(p.trackIds.length)}{p.missing?.length ? ` · не хватает ${p.missing.length}` : ""}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {importOpen && <ImportListModal onClose={() => setImportOpen(false)} />}
    </div>
  );
}

function ImportListModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<"link" | "text">("link");
  const [made, setMade] = useState<{ id: string; name: string; missing: number } | null>(null);
  if (made && made.missing) return <AfterImport made={made} onClose={onClose} />;
  return (
    <Modal title="Импорт плейлиста" onClose={onClose} wide>
      <div style={{ marginBottom: 14 }}>
        <Seg
          value={tab}
          onChange={setTab}
          options={[
            ["link", "По ссылке ЯМ"],
            ["text", "Списком"],
          ]}
        />
      </div>
      {tab === "link" ? (
        <FromLink onMade={(m) => (m.missing ? setMade(m) : onClose())} />
      ) : (
        <FromText onMade={(m) => (m.missing ? setMade(m) : onClose())} />
      )}
    </Modal>
  );
}

type Made = { id: string; name: string; missing: number };

/** Создать плейлист из найденных треков, недостающие запомнить. */
function makePlaylist(
  name: string,
  items: { title: string; artist: string; duration?: number }[],
  extra?: { cover?: string; owner?: string; source?: string; kind?: "album" | "playlist" },
): Made {
  const lib = useLibrary.getState();
  const matched = items.map((it) => ({ it, track: matchTrack(it, lib.tracks) }));
  const ids = [...new Set(matched.filter((m) => m.track).map((m) => m.track!.id))];
  const missing = matched.filter((m) => !m.track).map((m) => m.it);
  const p = lib.createPlaylist(name || "Импорт", ids);
  lib.updateData((d) => {
    const x = d.playlists.find((q) => q.id === p.id);
    if (!x) return;
    if (missing.length) x.missing = missing;
    if (extra) Object.assign(x, extra);
  });
  // обложку из ЯМ сохраняем себе: ссылка без интернета не откроется
  const link = extra?.cover;
  if (link) void saveLinkedCover(link, (fn) => patchPlaylist(p.id, fn));
  toast(`«${p.name}»: нашлось ${ids.length}${missing.length ? `, не хватает ${missing.length}` : ""}`);
  return { id: p.id, name: p.name, missing: missing.length };
}

function FromLink({ onMade }: { onMade: (m: Made) => void }) {
  const helper = useLibrary((l) => l.data.settings.transcriberUrl);
  const tracks = useLibrary((l) => l.tracks);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [list, setList] = useState<YmList | null>(null);
  const [name, setName] = useState("");

  const load = async () => {
    setBusy(true);
    setErr(null);
    setList(null);
    try {
      const l = await fetchYmList(helper, link);
      setList(l);
      setName(l.title);
    } catch (e) {
      const m = (e as Error).message;
      setErr(
        m === "HELPER_OFF"
          ? "Помощник не запущен. Яндекс Музыка отдаёт плейлисты только из России и не пускает сайты напрямую, поэтому ссылку открывает помощник на вашем компьютере: запустите transcriber/start.bat и попробуйте снова. Или вставьте список треков на вкладке «Списком»."
          : m === "HELPER_OLD"
            ? "Помощник устарел — перезапустите transcriber/start.bat, чтобы он научился открывать ссылки ЯМ."
            : m,
      );
    } finally {
      setBusy(false);
    }
  };

  const matched = useMemo(() => (list ? list.tracks.map((it) => ({ it, track: matchTrack(it, tracks) })) : []), [list, tracks]);
  const found = matched.filter((m) => m.track).length;

  return (
    <>
      <p className="muted" style={{ marginTop: 0, lineHeight: 1.55, fontSize: 13 }}>
        Вставьте ссылку на <b>открытый</b> плейлист или альбом Яндекс Музыки. Лира покажет треки и соберёт плейлист из тех, что уже есть в вашей
        библиотеке.
      </p>
      <div className="row" style={{ gap: 8 }}>
        <input
          className="input"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && isYmLink(link) && load()}
          placeholder="https://music.yandex.ru/users/…/playlists/… или /album/…"
          style={{ flex: 1 }}
        />
        <button className="btn primary" onClick={load} disabled={busy || !isYmLink(link)}>
          {busy ? "Открываю…" : "Открыть"}
        </button>
      </div>
      {err && <div style={{ marginTop: 12, fontSize: 13, lineHeight: 1.55, color: "#ffb4a8" }}>{err}</div>}

      {list && (
        <div style={{ marginTop: 16 }}>
          <div className="row" style={{ gap: 16, alignItems: "center" }}>
            {list.cover && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={list.cover} alt="" width={96} height={96} style={{ borderRadius: 10, objectFit: "cover", flexShrink: 0 }} />
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="muted" style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                {list.kind === "album" ? "Альбом" : "Плейлист"}
              </div>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} style={{ fontWeight: 700, margin: "4px 0" }} />
              <div className="muted" style={{ fontSize: 13 }}>
                {list.owner && `${list.owner} · `}
                {nTracks(list.tracks.length)} · в библиотеке нашлось <b style={{ color: "var(--text)" }}>{found}</b>
                {list.total && list.total > list.tracks.length ? ` · ЯМ отдала ${list.tracks.length} из ${list.total}` : ""}
              </div>
            </div>
          </div>
          <div style={{ maxHeight: 280, overflowY: "auto", margin: "12px 0", display: "flex", flexDirection: "column", gap: 2 }}>
            {matched.map(({ it, track }, i) => (
              <div key={i} className="row" style={{ gap: 10, fontSize: 14, minHeight: 28, opacity: track ? 1 : 0.55 }}>
                <span style={{ width: 18, color: track ? "#6ee7a0" : "var(--text-3)" }}>{track ? "✓" : "—"}</span>
                <span className="ellipsis" style={{ flex: 1 }}>
                  <span className="muted">{it.artist ? `${it.artist} — ` : ""}</span>
                  {it.title}
                </span>
              </div>
            ))}
          </div>
          <button
            className="btn primary"
            onClick={() =>
              onMade(makePlaylist(name || list.title, list.tracks, { cover: list.cover ?? undefined, owner: list.owner, source: link.trim(), kind: list.kind }))
            }
          >
            {list.kind === "album" ? "Добавить альбом в Лиру" : "Создать плейлист"}
          </button>
        </div>
      )}
    </>
  );
}

function FromText({ onMade }: { onMade: (m: Made) => void }) {
  const [name, setName] = useState("Мне нравится (ЯМ)");
  const [text, setText] = useState("");
  const tracks = useLibrary((l) => l.tracks);
  // большой вставленный список сопоставляем в фоне, не на каждое нажатие (аудит D-03)
  const deferred = useDeferredValue(text);
  const items = useMemo(() => parseList(deferred), [deferred]);
  const found = useMemo(() => items.filter((it) => matchTrack(it, tracks)).length, [items, tracks]);

  return (
    <>
      <p className="muted" style={{ marginTop: 0, lineHeight: 1.55, fontSize: 13 }}>
        Вставьте список — по треку на строку, в виде <b>Исполнитель — Название</b>. Список можно скопировать из ЯМ или из сервисов экспорта
        плейлистов.
      </p>
      <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Название плейлиста" style={{ marginBottom: 10 }} />
      <textarea className="input" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder={"КАТЯ ЛУПП — Плюшевый мишка\nCharli xcx — 360\n..."} />
      {items.length > 0 && (
        <div className="muted" style={{ margin: "10px 0", fontSize: 13 }}>
          Строк: {items.length} · нашлось в библиотеке: <b style={{ color: "var(--text)" }}>{found}</b> · не хватает: {items.length - found}
        </div>
      )}
      <button className="btn primary" onClick={() => onMade(makePlaylist(name, parseList(text)))} disabled={!items.length}>
        Создать плейлист
      </button>
    </>
  );
}

/** После импорта: каких треков нет — добавить свои файлы или «пофиг». */
function AfterImport({ made, onClose }: { made: Made; onClose: () => void }) {
  const left = useLibrary((l) => l.data.playlists.find((p) => p.id === made.id)?.missing?.length ?? 0);
  return (
    <Modal title={`В библиотеке не нашлось треков: ${made.missing}`} onClose={onClose} wide>
      <p className="muted" style={{ marginTop: 0, lineHeight: 1.55, fontSize: 13 }}>
        Плейлист «{made.name}» собран из треков, которые уже есть. Этих нет. Сама Лира музыку не скачивает — скачайте их там, где вы берёте музыку
        (лупа откроет трек в Яндекс Музыке), и добавьте файлы сюда: они сразу встанут в плейлист.
      </p>
      <MissingTracks playlistId={made.id} compact />
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 14 }}>
        <Link className="btn ghost" href={`/playlist/?id=${made.id}`} onClick={onClose}>
          Открыть плейлист
        </Link>
        <button className="btn" onClick={onClose}>
          {left ? "Пофиг" : "Готово"}
        </button>
      </div>
    </Modal>
  );
}
