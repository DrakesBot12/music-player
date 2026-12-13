"use client";
import { useCallback, useEffect, useState } from "react";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import {
  cloudConfigured,
  deleteCloudTrack,
  dismissRequest,
  fetchRequests,
  fetchStaleUploads,
  signIn,
  signOut,
  type DeleteRequest,
} from "@/lib/storage/cloud";
import { Icon } from "@/components/ui/Icon";

/** Панель владельца: вход и запросы на удаление треков из общей библиотеки. */
export default function AdminPage() {
  const isAdmin = useLibrary((l) => l.isAdmin);

  if (!cloudConfigured) {
    return (
      <div className="page fade-in">
        <h1>Владелец</h1>
        <p className="muted">Общая библиотека не подключена.</p>
      </div>
    );
  }
  return <div className="page fade-in" style={{ maxWidth: 820 }}>{isAdmin ? <Requests /> : <Login />}</div>;
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await signIn(email.trim(), password);
      toast("Вы вошли как владелец");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1>Вход для владельца</h1>
      <p className="muted" style={{ lineHeight: 1.5 }}>
        Владелец может менять и удалять треки общей библиотеки и разбирать запросы на удаление.
      </p>
      <form onSubmit={submit} style={{ display: "grid", gap: 10, maxWidth: 360 }}>
        <input className="input" type="email" autoComplete="username" placeholder="Почта" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input
          className="input"
          type="password"
          autoComplete="current-password"
          placeholder="Пароль"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {error && <div style={{ color: "var(--danger, #ff6b6b)", fontSize: 13 }}>{error}</div>}
        <button className="btn primary" disabled={busy}>
          {busy ? "Вхожу…" : "Войти"}
        </button>
      </form>
    </>
  );
}

function Requests() {
  const [list, setList] = useState<DeleteRequest[] | null>(null);
  const [stale, setStale] = useState<string[]>([]);
  const [busy, setBusy] = useState<number | "stale" | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([fetchRequests(), fetchStaleUploads()]);
      setList(r);
      setStale(s);
    } catch (e) {
      toast((e as Error).message);
      setList([]);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const remove = async (r: DeleteRequest) => {
    const title = r.tracks?.meta.title ?? "трек";
    if (!confirm(`Удалить «${title}» из общей библиотеки? Это нельзя отменить.`)) return;
    setBusy(r.id);
    const lib = useLibrary.getState();
    try {
      if (lib.kind === "cloud" && lib.byId[r.track_id]) {
        // не удалился — почему, уже сказали; «удалён» тогда писать нельзя
        if (!(await lib.deleteTrack(r.track_id))) return;
      } else await deleteCloudTrack(r.track_id);
      toast(`«${title}» удалён`);
      await load();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const reject = async (r: DeleteRequest) => {
    setBusy(r.id);
    try {
      await dismissRequest(r.id);
      setList((l) => l?.filter((x) => x.id !== r.id) ?? null);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const clean = async () => {
    setBusy("stale");
    for (const id of stale) await deleteCloudTrack(id).catch(() => {});
    setBusy(null);
    toast("Брошенные загрузки удалены");
    load();
  };

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <h1>Запросы на удаление</h1>
        <button className="btn small ghost" onClick={() => signOut()}>
          Выйти
        </button>
      </div>

      {list === null && <p className="muted">Загружаю…</p>}
      {list?.length === 0 && <p className="muted">Запросов нет.</p>}
      <div style={{ display: "grid", gap: 10 }}>
        {list?.map((r) => (
          <div key={r.id} className="card" style={{ padding: 14, display: "grid", gap: 8 }}>
            <div style={{ fontWeight: 600 }} className="ellipsis">
              {r.tracks ? `${r.tracks.meta.title} — ${r.tracks.meta.artist}` : "Трек уже удалён"}
            </div>
            <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.5 }}>{r.reason}</div>
            <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <span className="muted" style={{ fontSize: 12 }}>
                {new Date(r.created_at).toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" })}
              </span>
              <span className="row" style={{ gap: 8 }}>
                <button className="btn small ghost" disabled={busy === r.id} onClick={() => reject(r)}>
                  Отклонить
                </button>
                <button className="btn small danger" disabled={busy === r.id} onClick={() => remove(r)}>
                  <Icon name="trash" size={14} /> Удалить трек
                </button>
              </span>
            </div>
          </div>
        ))}
      </div>

      {stale.length > 0 && (
        <p className="muted" style={{ marginTop: 24 }}>
          Брошенных на полпути загрузок: {stale.length}.{" "}
          <button className="btn small" disabled={busy === "stale"} onClick={clean}>
            Очистить
          </button>
        </p>
      )}
    </>
  );
}
