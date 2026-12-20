import type { Metadata, Viewport } from "next";
import { AppShell } from "@/components/shell/layout/AppShell";
// Шрифты лежат в public/fonts/ (scripts/fetch-fonts.py) — в интернет за ними не ходим.
import "./fonts.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Лира",
  description: "Личный музыкальный проигрыватель с живыми текстами",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Лира", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      {/* Не через metadata: её теги Next создаёт заново при каждом переходе, и цвет сайта
          (components/theme.ts меняет их на ходу) сбрасывался бы на стандартный. */}
      <head>
        <meta name="theme-color" content="#090a10" />
        <link rel="icon" href="/icons/icon.svg" type="image/svg+xml" />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
