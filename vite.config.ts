import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Les attributs « crossorigin » ajoutés par Vite font charger le script et la feuille de style sans les
// cookies de connexion quand la page est servie derrière un accès privé (port privé de Codespaces) : page vide.
const sansCrossorigin = {
  name: "rehook-sans-crossorigin",
  transformIndexHtml: (html: string) => html.replace(/ crossorigin(="[^"]*")?/g, ""),
};

export default defineConfig({
  plugins: [react(), tailwindcss(), sansCrossorigin],
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": "http://localhost:3001",
      "/covers": "http://localhost:3001",
      "/renders": "http://localhost:3001",
    },
  },
  // Chemins relatifs : la même interface marche à la racine (serveur) et dans un sous-dossier (GitHub Pages).
  base: "./",
  build: { outDir: "dist", emptyOutDir: true },
});
