import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./App";
import { IS_STATIC } from "./staticApi";

// Pas de service worker sur une adresse Codespaces : il intercepte les requêtes et gêne la connexion GitHub du port privé.
const hostedDev = /\.github\.dev$/.test(location.hostname) || IS_STATIC;
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  if (hostedDev) navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  else window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

// Battement de cœur : dit au serveur qu'un onglet est ouvert (arrêt automatique du lanceur).
const clientId = sessionStorage.getItem("rehook.client") ?? Math.random().toString(36).slice(2, 12);
sessionStorage.setItem("rehook.client", clientId);
// Si le serveur ne répond plus (Rehook arrêté), un bandeau le dit clairement
// au lieu des « Failed to fetch » sur chaque bouton.
let misses = 0;
const offBanner = (show: boolean) => {
  let el = document.getElementById("rehook-off");
  if (!show) { el?.remove(); return; }
  if (el) return;
  el = document.createElement("div");
  el.id = "rehook-off";
  el.style.cssText = "position:fixed;left:0;right:0;top:0;z-index:99999;background:#b91c1c;color:#fff;padding:14px 18px;font:600 16px system-ui;text-align:center;box-shadow:0 4px 14px rgba(0,0,0,.5)";
  el.textContent = "Rehook est arrêté : les boutons ne marchent plus. Relance-le avec son raccourci (lanceur), puis recharge cette page (F5).";
  document.body.appendChild(el);
};
const beat = () => IS_STATIC ? Promise.resolve() : fetch("/api/heartbeat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: clientId }), keepalive: true })
  .then((r) => { if (!r.ok) throw new Error(String(r.status)); misses = 0; offBanner(false); })
  .catch(() => { if (++misses >= 2) offBanner(true); });
beat();
setInterval(beat, 10_000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") beat(); });
window.addEventListener("pagehide", () => {
  if (!IS_STATIC && typeof navigator.sendBeacon === "function") navigator.sendBeacon(`/api/bye?id=${clientId}`);
});

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
