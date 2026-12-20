"use client";
import { useEffect, useState } from "react";
import type { Device } from "@/lib/devices/me";
import { newCode } from "@/lib/devices/room";
import { push, showPair, useDevices } from "@/store/devices";
import { turnSyncOn } from "@/store/sync";
import { toast } from "@/store/ui";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import s from "./devices.module.css";

/** «Добавить устройство»: код на экране, а когда его прочитали — «подключено» */
export function AddDevice({ onClose }: { onClose: () => void }) {
  const [shown, setShown] = useState<{ qr: string; link: string } | null>(null);
  const [reader, setReader] = useState<Device | null>(null);
  const [ok, setOk] = useState<Device | null>(null);
  const [offline, setOffline] = useState(false);
  const near = useDevices((d) => (reader ? d.near[reader.id] : undefined));
  // «согласен» могло потеряться по дороге, но раз устройство пришло в общую комнату, ключ у него уже есть
  const met = ok ?? (near ? reader : null);

  useEffect(() => {
    let off = false;
    let stop: (() => void) | undefined;
    const begin = async () => {
      const key = await turnSyncOn();
      const { default: qrcode } = await import("qrcode-generator");
      if (off || !key) return;
      const code = newCode();
      const link = `${location.origin}/receive/#${code}`;
      const qr = qrcode(0, "M");
      qr.addData(link);
      qr.make();
      stop = showPair(code, key, { read: setReader, met: setOk, offline: () => setOffline(true) });
      setShown({ qr: qr.createSvgTag({ scalable: true, margin: 0 }), link });
    };
    begin().catch((e) => {
      console.warn(e);
      toast("Не получилось: папка с музыкой сейчас недоступна");
      onClose();
    });
    return () => {
      off = true;
      stop?.();
    };
  }, [onClose]);

  if (met)
    return (
      <Modal title="Подключено" onClose={onClose}>
        <div className={s.form}>
          <p className={s.big}>
            <Icon name="check" size={18} /> {met.name}
          </p>
          <p>Лайки, плейлисты и история теперь общие. Музыку можно перенести сейчас или потом, из «Моих устройств».</p>
          <div className={s.end}>
            <button className="btn" onClick={onClose}>
              Потом
            </button>
            <button
              className="btn primary"
              disabled={!near}
              onClick={() => {
                onClose();
                push(met.id);
              }}
            >
              <Icon name="upload" size={16} /> Перенести музыку
            </button>
          </div>
        </div>
      </Modal>
    );
  return (
    <Modal title="Добавить устройство" onClose={onClose}>
      <div className={s.form}>
        {shown && <div className={s.qr} role="img" aria-label="QR-код для подключения" dangerouslySetInnerHTML={{ __html: shown.qr }} />}
        <ol className={s.steps}>
          <li>Откройте Лиру на телефоне.</li>
          <li>Нажмите «Подключить к компьютеру». Если музыка там уже есть, кнопка лежит в «Настройках», «Мои устройства».</li>
          <li>Наведите камеру на код.</li>
        </ol>
        {reader && <p role="status">«{reader.name}» прочитал код. Закончите подключение на нём.</p>}
        {offline && (
          <p className={s.warn} role="alert">
            Нет интернета: он нужен, чтобы устройства нашли друг друга.
          </p>
        )}
        <div className={s.end} style={{ justifyContent: "center" }}>
          <button
            className="btn small"
            disabled={!shown}
            onClick={() =>
              navigator.clipboard.writeText(shown!.link).then(
                () => toast("Ссылка скопирована. Она работает, пока открыто это окно. Чужим её не давайте", undefined, 6000),
                () => toast("Скопировать не получилось"),
              )
            }
          >
            Скопировать ссылку
          </button>
        </div>
      </div>
    </Modal>
  );
}
