"use client";
import { useEffect, useRef, useState } from "react";
import { isCode } from "@/lib/devices/room";
import s from "./devices.module.css";

type Read = (v: HTMLVideoElement) => Promise<string | null>;
interface Detector {
  detect(v: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

/** Читать умеет сам телефон; где не умеет (iPhone), берём маленькую библиотеку */
async function reader(): Promise<Read> {
  const own = (window as unknown as { BarcodeDetector?: new (o: object) => Detector }).BarcodeDetector;
  if (own) {
    try {
      const d = new own({ formats: ["qr_code"] });
      const probe = document.createElement("canvas");
      probe.width = probe.height = 16;
      probe.getContext("2d");
      await d.detect(probe);
      return async (v) => (await d.detect(v))[0]?.rawValue ?? null;
    } catch {
      // есть только на словах
    }
  }
  const { default: jsQR } = await import("jsqr");
  const c = document.createElement("canvas");
  return async (v) => {
    const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
    c.width = Math.round(v.videoWidth * k);
    c.height = Math.round(v.videoHeight * k);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(v, 0, 0, c.width, c.height);
    return jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data ?? null;
  };
}

/** Код из ссылки в QR; чужой QR — null */
function codeOf(text: string): string | null {
  try {
    const u = new URL(text);
    const code = u.hash.slice(1);
    return u.pathname.startsWith("/receive") && isCode(code) ? code : null;
  } catch {
    return null;
  }
}

/** Камера, которая ищет QR-код Лиры */
export function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [trouble, setTrouble] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } });
      } catch (e) {
        console.warn("Камера не открылась", e);
        if (!off)
          setTrouble(
            (e as DOMException).name === "NotAllowedError"
              ? "Лире не разрешили камеру. Разрешите её в настройках телефона и попробуйте ещё раз."
              : "Камера не открылась. Закройте другие приложения с камерой и попробуйте ещё раз.",
          );
        return;
      }
      if (off) return stream.getTracks().forEach((t) => t.stop());
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => {});
      const read = await reader();
      const look = async () => {
        if (off) return;
        const text = v.videoWidth ? await read(v).catch(() => null) : null;
        if (off) return;
        const code = text ? codeOf(text) : null;
        if (code) {
          navigator.vibrate?.(40);
          return onCode(code);
        }
        if (text) setTrouble("Это другой QR-код. Нужен тот, что показывает Лира на компьютере.");
        timer = setTimeout(look, 150);
      };
      void look();
    };
    void open();
    return () => {
      off = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);

  return (
    <>
      <div className={s.cam}>
        <video ref={video} muted playsInline aria-label="Камера" />
      </div>
      {trouble && (
        <p className={s.warn} role="alert">
          {trouble}
        </p>
      )}
    </>
  );
}
