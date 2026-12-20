import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const backend = `http://127.0.0.1:${process.env.PORT ?? 8787}`;

export default defineConfig({
  root: "web",
  plugins: [react()],
  server: {
    port: 5173,
    host: "127.0.0.1",
    // Список core-виджетов один на сервер и фронтенд и лежит в server/widgets.ts,
    // то есть выше корня web/ — разрешаем читать файлы из корня репозитория.
    fs: { allow: [".."] },
    proxy: {
      "/api": backend,
      "/ws": { target: backend, ws: true },
    },
  },
  build: {
    outDir: "../dist/web",
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
  },
});
