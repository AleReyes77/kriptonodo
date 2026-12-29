import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Si el servidor vive en otra dirección (sitio en IPFS), la política de seguridad tiene que nombrarlo.
const servidor = process.env.VITE_KRIPTONODO_SERVIDOR;

export default defineConfig({
  root: "web",
  // Rutas relativas: el mismo paquete sirve en un dominio, en IPFS o dentro de una app.
  base: "./",
  plugins: [
    react(),
    {
      name: "servidor-aparte",
      transformIndexHtml: (html) =>
        servidor ? html.replace("connect-src 'self'", `connect-src 'self' ${new URL(servidor).origin}`) : html,
    },
  ],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    assetsDir: "activos",
    // La política de seguridad solo admite fuentes que vengan como archivo del propio sitio.
    assetsInlineLimit: 0,
    target: "es2022",
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 900,
  },
});
