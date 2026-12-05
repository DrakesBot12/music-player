import type { NextConfig } from "next";

// Приложение полностью клиентское: статическая сборка без сервера.
// Музыка и тексты живут на устройстве пользователя, не на хостинге.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  reactCompiler: true,
};

export default nextConfig;
