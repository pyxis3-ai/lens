import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  server: {
    proxy: { "/api": "http://localhost:3002", "/forward": "http://localhost:3002", "/ws": { target: "ws://localhost:3002", ws: true } },
  },
});
