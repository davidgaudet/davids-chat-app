import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the client (Vite, :5173) and the API server (:3001) are two
// processes. Proxying /api — including the WebSocket upgrade at /api/ws — lets
// the browser talk to a single origin, the same as in production, so the app
// code never needs to know the server's address.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": { target: "http://localhost:3001", ws: true },
    },
  },
});
