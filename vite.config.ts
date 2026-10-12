import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";

const api = `http://127.0.0.1:${process.env.PORT ?? 3000}`;

export default defineConfig({
  root: "src/web",
  plugins: [tailwindcss(), svelte()],
  resolve: {
    alias: { $shared: fileURLToPath(new URL("./src/shared", import.meta.url)) },
  },
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: { proxy: { "/api": api, "/clips": api } },
});
