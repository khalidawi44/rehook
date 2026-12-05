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
const beat = () => IS_STATIC ? Promise.resolve() : fetch("/api/heartbeat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: clientId }), keepalive: true }).catch(() => {});
beat();
setInterval(beat, 10_000);
window.addEventListener("pagehide", () => {
  if (!IS_STATIC && typeof navigator.sendBeacon === "function") navigator.sendBeacon(`/api/bye?id=${clientId}`);
});

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
