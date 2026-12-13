"use client";
import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { statsHere } from "@/lib/stats/base";
import { formatTime, yearOnShow } from "@/lib/stats/year";
import { usePrefs } from "@/store/prefs";
import { useUI } from "@/store/ui";
import { Modal } from "../ui/Modal";
import { useYear } from "./useYear";

const SEEN = "lira:year-seen";

/** Раз в год, на главной: «Ваши итоги готовы». */
export function YearInvite() {
  const [year, setYear] = useState(() => {
    const y = statsHere() ? yearOnShow() : null;
    try {
      return y && localStorage.getItem(SEEN) === String(y) ? null : y;
    } catch {
      return null; // запомнить, что уже показали, негде — не надоедаем
    }
  });
  const home = usePathname() === "/";
  const busy = useUI((u) => u.fullscreen);
  const introSeen = usePrefs((p) => p.introSeen);
  if (!year || !home || busy || !introSeen) return null;
  return <Invite year={year} done={() => setYear(null)} />;
}

function Invite({ year, done }: { year: number; done: () => void }) {
  const y = useYear(year);
  const router = useRouter();
  if (!y) return null;
  const close = () => {
    try {
      localStorage.setItem(SEEN, String(year));
    } catch {}
    done();
  };
  return (
    <Modal title={`Ваши итоги ${year} готовы`} onClose={close}>
      <p style={{ margin: "0 0 20px", lineHeight: 1.6 }}>
        Музыка играла {formatTime(y.sec)}. Посмотрите, кто стал исполнителем года, какой трек звучал чаще всех и каким был каждый месяц.
      </p>
      <div className="row">
        <button
          className="btn primary"
          onClick={() => {
            close();
            router.push("/year/?show");
          }}
        >
          Смотреть
        </button>
        <button className="btn ghost" onClick={close}>
          Позже
        </button>
      </div>
      <p className="muted" style={{ margin: "16px 0 0", fontSize: 13 }}>
        До конца января итоги будут в меню слева.
      </p>
    </Modal>
  );
}
