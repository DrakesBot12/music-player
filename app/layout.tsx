import type { Metadata, Viewport } from "next";
import { AppShell } from "@/components/shell/AppShell";
// Шрифты лежат в public/fonts/ (scripts/fetch-fonts.py) — в интернет за ними не ходим.
import "./fonts.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Лира",
  description: "Личный музыкальный проигрыватель с живыми текстами",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Лира", statusBarStyle: "black-translucent" },
  icons: { icon: [{ url: "/icons/icon.svg", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192" }], apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#090a10",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
