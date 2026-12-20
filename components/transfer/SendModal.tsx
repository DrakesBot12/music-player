"use client";
import { useEffect, useRef, useState } from "react";
import { nTracks } from "@/lib/plural";
import { startHost, type Host } from "@/lib/transfer/host";
import { sizeText, type Run } from "@/lib/transfer/messages";
import { chosenTracks, isTrack, makeOffer, parcelSize, type Choice, type Offer, type Quality } from "@/lib/transfer/offer";
import { useLibrary } from "@/store/library";
import { turnSyncOn } from "@/store/sync";
import { flushPendingWrites } from "@/store/library/writes";
import { toast } from "@/store/ui";
import { Seg } from "../panels/controls";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { Progress } from "./Progress";
import s from "./transfer.module.css";

const HINT: Record<Quality, string> = {
  original: "Файлы как есть. Занимают больше всего места.",
  high: "Музыка без сжатия станет AAC 320 кбит/с: на слух почти не отличить, а места нужно втрое меньше.",
  low: "AAC 128 кбит/с: меньше всего места, в хороших наушниках разница слышна.",
};

/** «Передать на телефон»: что и в каком качестве, QR-код, ход передачи */
export function SendModal({ onClose }: { onClose: () => void }) {
  const tracks = useLibrary((l) => l.tracks);
  const data = useLibrary((l) => l.data);
  const [what, setWhat] = useState<Choice["what"]>("all");
  const [lists, setLists] = useState<string[]>([]);
  const [quality, setQuality] = useState<Quality>("high");
  const [counting, setCounting] = useState<string | null>(null);
  const [sent, setSent] = useState<{ offer: Offer; link: string; qr: string } | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const host = useRef<Host | null>(null);
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      host.current?.stop();
    };
  }, []);

  const busy = !!run && run.phase !== "done" && run.phase !== "stopped" && run.total > 0;
  const close = () => {
    if (busy && !confirm("Остановить передачу? То, что уже дошло, останется на телефоне.")) return;
    onClose();
  };
  useEffect(() => {
    if (!busy) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [busy]);

  const playlists = data.playlists.filter((p) => p.trackIds.length);
  const choice: Choice = what === "playlists" ? { what, ids: lists } : { what };
  const count = chosenTracks(tracks, data, choice).length;

  const begin = async () => {
    const root = useLibrary.getState().root;
    if (!root) return;
    setCounting("Смотрю файлы…");
    try {
      flushPendingWrites();
      const offer = await makeOffer(root, tracks, data, choice, quality, (d, n) => d % 10 === 0 && setCounting(`Смотрю файлы: ${d} из ${n}`));
      offer.sync = (await turnSyncOn().catch(() => null)) ?? undefined;
      const { default: qrcode } = await import("qrcode-generator");
      if (gone.current) return;
      const h = startHost(root, offer, setRun);
      host.current = h;
      const link = `${location.origin}/receive/#${h.code}`;
      const qr = qrcode(0, "M");
      qr.addData(link);
      qr.make();
      setSent({ offer, link, qr: qr.createSvgTag({ scalable: true, margin: 0 }) });
    } catch (e) {
      console.warn(e);
      toast("Не получилось прочитать библиотеку. Попробуйте ещё раз");
    } finally {
      setCounting(null);
    }
  };

  if (!sent)
    return (
      <Modal title="Передать на телефон" onClose={close}>
        <div className={s.form}>
          <p>Музыка пойдёт напрямую, в интернете она не сохраняется. Вместе с ней передаются тексты, обложки, фоны, наклейки, лайки и плейлисты, и дальше они сверяются сами.</p>
          <div className={s.field} role="group" aria-label="Что передать">
            <b>Что передать</b>
            <Seg
              value={what}
              onChange={setWhat}
              options={[
                ["all", "Всё"],
                ["liked", "Мне нравится"],
                ["playlists", "Плейлисты"],
              ]}
            />
            {what === "playlists" && (
              <div className={s.lists}>
                {playlists.map((p) => {
                  const on = lists.includes(p.id);
                  return (
                    <button key={p.id} className={s.chip} aria-pressed={on} onClick={() => setLists(on ? lists.filter((x) => x !== p.id) : [...lists, p.id])}>
                      <span>{p.name}</span> {p.trackIds.length}
                    </button>
                  );
                })}
                {!playlists.length && <small>Плейлистов пока нет.</small>}
              </div>
            )}
          </div>
          <div className={s.field} role="group" aria-label="Качество">
            <b>Качество</b>
            <Seg
              value={quality}
              onChange={setQuality}
              options={[
                ["original", "Оригинал"],
                ["high", "Высокое"],
                ["low", "Экономное"],
              ]}
            />
            <small>{HINT[quality]}</small>
          </div>
          <div className={s.end}>
            <button className="btn primary" disabled={!count || !!counting} onClick={begin}>
              {counting ?? (count ? `Показать QR-код · ${nTracks(count)}` : "Выберите, что передать")}
            </button>
          </div>
        </div>
      </Modal>
    );

  const total = sent.offer.parcels.reduce((n, p) => n + parcelSize(p), 0);
  const waiting = !run || ((run.phase === "wait" || run.phase === "offline" || run.phase === "lost") && !run.total);
  return (
    <Modal title="Передать на телефон" onClose={close}>
      <div className={s.form}>
        {waiting ? (
          <>
            <div className={s.qr} role="img" aria-label="QR-код для телефона" dangerouslySetInnerHTML={{ __html: sent.qr }} />
            <ol className={s.steps}>
              <li>Подключите телефон к тому же Wi-Fi и выключите на нём VPN.</li>
              <li>Наведите камеру на код и откройте ссылку.</li>
            </ol>
            <p className={s.center}>
              {run?.phase === "offline" ? "Нет интернета: он нужен, чтобы устройства нашли друг друга." : `${nTracks(sent.offer.parcels.filter(isTrack).length)}, примерно ${sizeText(total)}`}
            </p>
            <div className={s.end} style={{ justifyContent: "center" }}>
              <button
                className="btn small"
                onClick={() =>
                  navigator.clipboard.writeText(sent.link).then(
                    () => toast("Ссылка скопирована. Она работает, пока открыто это окно"),
                    () => toast("Скопировать не получилось"),
                  )
                }
              >
                Скопировать ссылку
              </button>
            </div>
          </>
        ) : run.phase === "done" ? (
          <>
            <p>Готово, музыка на телефоне. Когда добавите новую, передайте ещё раз: поедет только то, чего там нет.</p>
            <div className={s.end}>
              <button className="btn primary" onClick={onClose}>
                <Icon name="check" size={16} /> Хорошо
              </button>
            </div>
          </>
        ) : run.phase === "stopped" ? (
          <>
            <p>
              Остановлено: дошло {run.done} из {run.total}. Их уже можно слушать на телефоне.
            </p>
            <div className={s.end}>
              <button className="btn" onClick={onClose}>
                Закрыть
              </button>
              <button className="btn primary" onClick={() => host.current?.resume()}>
                <Icon name="play" size={16} /> Продолжить
              </button>
            </div>
          </>
        ) : !run.total ? (
          <p>Телефон на связи. Выберите на нём, куда сохранить музыку.</p>
        ) : (
          <Progress run={run} note="Не закрывайте Лиру здесь и не гасите экран телефона." onHalt={() => host.current?.halt()} />
        )}
      </div>
    </Modal>
  );
}
