import { defineConfig } from "vite";

// The game client. In development, /api calls go to the Node server on port 8787.
export default defineConfig({
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8787" },
  },
  build: {
    outDir: "dist",
    chunkSizeWarningLimit: 1500,
  },
});
