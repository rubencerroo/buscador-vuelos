import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // En desarrollo, /api va al servidor de wrangler (npm run pages en otra terminal, puerto 8788)
  server: { proxy: { "/api": "http://localhost:8788" } },
});
