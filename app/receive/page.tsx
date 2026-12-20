"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { isCode } from "@/lib/devices/room";
import { startJoin } from "@/store/devices";

/** Сюда ведёт QR-код, если его прочитала обычная камера: запоминаем код и открываем Лиру */
export default function ReceivePage() {
  const router = useRouter();
  useEffect(() => {
    const code = location.hash.slice(1);
    startJoin(isCode(code) ? code : null);
    router.replace("/");
  }, [router]);
  return null;
}
