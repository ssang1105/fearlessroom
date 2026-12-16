import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `npm run dev` proxies the FastAPI backend (`make serve`); `make build-web` emits dist/ for it to serve.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 900 },
});
