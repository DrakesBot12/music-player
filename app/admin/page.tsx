"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { cloudConfigured, deleteCloudTrack, fetchStaleUploads, signOut } from "@/lib/storage/cloud";
import { OwnerLogin } from "@/components/settings/OwnerLogin";
import { nTracks } from "@/lib/plural";

/** Облако владельца: вход, выход и уборка за оборванными загрузками. */
export default function AdminPage() {
  const isAdmin = useLibrary((l) => l.isAdmin);
  return (
    <div className="page fade-in" style={{ maxWidth: 820 }}>
      <h1>Облако</h1>
      {!cloudConfigured ? (
        <p className="muted">Облако не подключено.</p>
      ) : isAdmin ? (
        <Owner />
      ) : (
        <>
          <p className="muted" style={{ lineHeight: 1.5 }}>
            Музыка в облаке открывается только владельцу.
          </p>
          <OwnerLogin onDone={() => toast("Вы вошли как владелец")} />
        </>
      )}
    </div>
  );
}

function Owner() {
  const kind = useLibrary((l) => l.kind);
  const count = useLibrary((l) => l.tracks.length);
  const router = useRouter();
  const [stale, setStale] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchStaleUploads().then(setStale, (e) => toast((e as Error).message));
  }, []);

  const clean = async () => {
    setBusy(true);
    for (const id of stale) await deleteCloudTrack(id).catch(() => {});
    setStale(await fetchStaleUploads().catch(() => []));
    setBusy(false);
  };

  return (
    <>
      <p className="muted" style={{ lineHeight: 1.5 }}>
        {kind === "cloud" ? `Вы вошли как владелец. В облаке ${nTracks(count)}, кроме вас их никто не видит.` : "Вы вошли как владелец."}
      </p>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {kind !== "cloud" && (
          <button className="btn primary" onClick={() => useLibrary.getState().chooseCloud().then(() => router.push("/"))}>
            Открыть облако
          </button>
        )}
        {stale.length > 0 && (
          <button className="btn" disabled={busy} onClick={clean}>
            Убрать оборванные загрузки: {stale.length}
          </button>
        )}
        <button className="btn" onClick={() => signOut()}>
          Выйти
        </button>
      </div>
    </>
  );
}
