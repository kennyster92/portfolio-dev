import { federation } from "@module-federation/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The shell is a Module Federation host. Remotes are not hard-coded here:
// they are registered at runtime from `src/projects/registry.ts`, so adding
// a mini project never requires rebuilding the shell config.
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    federation({
      name: "shell",
      remotes: {},
      shared: {
        react: { singleton: true },
        "react-dom": { singleton: true },
      },
    }),
  ],
  server: {
    port: 5173,
    strictPort: true,
    // Mini projects call /api/<id>/… on the page's origin; in production the
    // shell's nginx forwards it to the API container (see docker/nginx/shell.conf).
    proxy: { "/api": "http://localhost:4000" },
  },
  preview: { port: 5173, strictPort: true },
  build: { target: "esnext" },
});
