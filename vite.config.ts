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
  // Matches the server binary's ID (scripts/compile.sh); "dev" under `make dev`.
  define: { __BUILD_ID__: JSON.stringify(process.env.BUILD_ID ?? "dev") },
  server: { proxy: { "/api": api, "/clips": api } },
});
