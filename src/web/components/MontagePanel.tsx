import React, { useCallback, useEffect, useRef, useState } from "react";
import { localStart, localUpdate } from "../tasks";
import { EraseLive, EraserCanvas, grabFrame, type EraserHandle, type LiveZone } from "./Eraser";
import {
  api,
  fmtDuration,
  fmtNum,
  type ClipEffect,
  type ClipSource,
  type Cue,
  type MontageJob,
  type MontageRequest,
  type MontageSources,
  type MusicTrack,
  type Overlay,
  type Project,
  type PublishSource,
  type SubtitleStyle,
  type TextItem,
} from "../api";
import { Field, inputCls } from "./Modal";
import { PublishPanel } from "./PublishPanel";
import { ClipTools, type ClipToolsValue } from "./ClipTools";
import { LayersTool } from "./LayersTool";
import { takePending } from "../montageQueue";

type TClip = {
  uid: string;
  source: ClipSource;
  name: string;
  url: string;
  durationS: number;
  inS: number;
  outS: number;
  mute: boolean;
  volume: number;
  speed: number;
  effects: ClipEffect[];
  smartCrop?: boolean;
  /** Raccord avec le morceau suivant. Absent : le réglage général (onglet Export). */
  joinNext?: { type: string; durationS: number } | null;
} & Omit<ClipToolsValue, "speed" | "mute">;
/** Gomme qui traverse les morceaux : masque peint et période en temps du montage. */
type GErase = { id: string; mask: string; start: number; end: number };

/** Son posé sur la piste son : un fichier de Mes musiques, placé à « start » sur la timeline, coupé de inS à outS. */
type TSound = { id: string; file: string; name: string; url: string; durationS: number; start: number; inS: number; outS: number; volume: number; fadeInS: number; fadeOutS: number };

const PRESETS = [
  { label: "1080x1920 (9:16)", w: 1080, h: 1920 },
  { label: "1080x1080", w: 1080, h: 1080 },
  { label: "1920x1080 (16:9)", w: 1920, h: 1080 },
  { label: "720x1280", w: 720, h: 1280 },
];

const EFFECT_GROUPS: { title: string; items: { key: ClipEffect; label: string }[] }[] = [
  {
    title: "Filtres",
    items: [
      { key: "punch", label: "Punchy" },
      { key: "cinematic", label: "Cinéma" },
      { key: "vintage", label: "Vintage" },
      { key: "sepia", label: "Sépia" },
      { key: "bw", label: "Noir et blanc" },
      { key: "warm", label: "Chaud" },
      { key: "cold", label: "Froid" },
      { key: "dream", label: "Rêve" },
      { key: "glow", label: "Halo" },
      { key: "contrast-hard", label: "Contraste dur" },
      { key: "invert", label: "Négatif" },
      { key: "vignette", label: "Vignette" },
      { key: "sharpen", label: "Netteté" },
      { key: "blur", label: "Flou" },
      { key: "pixelate", label: "Pixels" },
      { key: "teal-orange", label: "Teal et orange" },
      { key: "noir", label: "Film noir" },
      { key: "pastel", label: "Pastel" },
      { key: "faded", label: "Délavé" },
      { key: "vivid", label: "Couleurs vives" },
      { key: "matte", label: "Mat" },
      { key: "neon", label: "Néon" },
      { key: "old-film", label: "Vieux film" },
      { key: "vhs", label: "VHS" },
      { key: "rgb-split", label: "Décalage RVB" },
    ],
  },
  {
    title: "Mouvement et cadre",
    items: [
      { key: "zoom-in", label: "Zoom avant" },
      { key: "zoom-out", label: "Zoom arrière" },
      { key: "shake", label: "Tremblement" },
      { key: "mirror", label: "Miroir" },
      { key: "letterbox", label: "Bandes cinéma" },
      { key: "blur-bg", label: "Fond flou (vidéo horizontale)" },
      { key: "stabilize", label: "Stabiliser" },
      { key: "spin", label: "Rotation continue" },
    ],
  },
  {
    title: "Entrée et sortie",
    items: [
      { key: "fade-in", label: "Fondu entrée" },
      { key: "flash", label: "Flash blanc" },
      { key: "fade-out", label: "Fondu sortie" },
    ],
  },
];

const TRANSITIONS = [
  ["none", "Coupe franche"],
  ["fade", "Fondu enchaîné"],
  ["fadeblack", "Fondu au noir"],
  ["slideleft", "Glissement gauche"],
  ["slideup", "Glissement haut"],
  ["wipeleft", "Volet gauche"],
  ["circleopen", "Cercle ouvert"],
  ["pixelize", "Pixels"],
  ["radial", "Radial"],
  ["smoothleft", "Balayage doux"],
  ["zoomin", "Zoom"],
  ["fadewhite", "Fondu au blanc"],
  ["fadegrays", "Fondu gris"],
  ["dissolve", "Dissolution"],
  ["slideright", "Glissement droite"],
  ["slidedown", "Glissement bas"],
  ["wiperight", "Volet droite"],
  ["wipeup", "Volet haut"],
  ["wipedown", "Volet bas"],
  ["wipetl", "Volet diagonal"],
  ["circleclose", "Cercle fermé"],
  ["circlecrop", "Cercle recadré"],
  ["rectcrop", "Rectangle recadré"],
  ["distance", "Distance"],
  ["smoothright", "Balayage doux droite"],
  ["smoothup", "Balayage doux haut"],
  ["horzopen", "Ouverture horizontale"],
  ["vertopen", "Ouverture verticale"],
  ["horzclose", "Fermeture horizontale"],
  ["diagtl", "Diagonale"],
  ["hlslice", "Lamelles horizontales"],
  ["vuslice", "Lamelles verticales"],
  ["hblur", "Flou horizontal"],
  ["squeezeh", "Écrasement horizontal"],
  ["squeezev", "Écrasement vertical"],
  ["hlwind", "Vent"],
  ["coverleft", "Recouvrement gauche"],
  ["revealleft", "Révélation gauche"],
  ["fadefast", "Fondu rapide"],
  ["fadeslow", "Fondu lent"],
];

const DEFAULT_STYLE: SubtitleStyle = { mode: "karaoke", position: "bottom", size: 84, font: "Anton", color: "#ffffff", highlight: "#facc15", outline: "#000000", box: false, uppercase: true, maxWords: 4, animation: "pop", emojis: false };
const FONTS = ["Anton", "Permanent Marker", "Rubik Spray Paint", "Lobster"];
// Part de la hauteur de ligne occupée par le corps de la lettre, par police (mesuré dans les fichiers de police).
const FONT_K: Record<string, number> = { Anton: 0.577, Lobster: 0.671, "Permanent Marker": 0.701, "Rubik Spray Paint": 0.707 };
// Formats de sortie proposés à l'export.
const OUT_FORMATS = [
  { key: "vertical", label: "TikTok, Reels, Shorts (vertical)", short: "vertical", w: 1080, h: 1920 },
  { key: "horizontal", label: "YouTube, X, Facebook (horizontal)", short: "horizontal", w: 1920, h: 1080 },
  { key: "carre", label: "Instagram, Facebook (carré)", short: "carré", w: 1080, h: 1080 },
  { key: "portrait", label: "Instagram (portrait 4:5)", short: "portrait 4-5", w: 1080, h: 1350 },
  { key: "hd", label: "Horizontal léger (720p)", short: "720p", w: 1280, h: 720 },
];
// Styles de texte tout prêts.
const TEXT_LOOKS: { label: string; look: Partial<TextItem> }[] = [
  { label: "Titre blanc", look: { color: "#ffffff", outlineColor: "#000000", outlineSize: 6, upper: true, size: 150 } },
  { label: "Jaune punchy", look: { color: "#facc15", outlineColor: "#000000", outlineSize: 8, upper: true, size: 170 } },
  { label: "Étiquette noire", look: { color: "#ffffff", bg: { color: "#000000", opacity: 1 }, size: 100 } },
  { label: "Étiquette blanche", look: { color: "#000000", bg: { color: "#ffffff", opacity: 1 }, size: 100 } },
  { label: "Signature", look: { font: "Lobster", color: "#ffffff", outlineSize: 3, size: 90, y: 0.9, x: 0.5 } },
  { label: "Tag", look: { font: "Permanent Marker", color: "#ff4d4d", outlineColor: "#ffffff", outlineSize: 5, rotate: -6, size: 140 } },
];

type Template = {
  key: string;
  label: string;
  desc: string;
  style: Partial<SubtitleStyle>;
  transition: { type: string; durationS: number };
  fadeS: number;
  texts: (total: number) => Omit<TextItem, "id">[];
  effects?: ClipEffect[];
  musicVolume?: number;
};
const TEMPLATES: Template[] = [
  {
    key: "storytime",
    label: "Storytime",
    desc: "Accroche POV en haut, karaoké jaune, fondu entre les scènes.",
    style: { mode: "karaoke", animation: "pop", position: "bottom", highlight: "#facc15", font: "Anton", emojis: true },
    transition: { type: "fade", durationS: 0.3 },
    fadeS: 0.3,
    texts: (t) => [{ text: "POV : …", start: 0, end: Math.min(3, t), x: 0.5, y: 0.18, size: 84, color: "#ffffff", font: "Anton", animation: "pop" }],
    effects: ["punch"],
  },
  {
    key: "avant-apres",
    label: "Avant / Après",
    desc: "Deux parties, titres AVANT et APRÈS, volet entre les deux.",
    style: { mode: "block", position: "bottom", font: "Anton" },
    transition: { type: "wipeleft", durationS: 0.4 },
    fadeS: 0.2,
    texts: (t) => [
      { text: "AVANT", start: 0, end: t / 2, x: 0.5, y: 0.15, size: 110, color: "#f87171", font: "Anton", animation: "pop" },
      { text: "APRÈS", start: t / 2, end: t, x: 0.5, y: 0.15, size: 110, color: "#4ade80", font: "Anton", animation: "pop" },
    ],
  },
  {
    key: "top3",
    label: "Top 3",
    desc: "Numéros 3, 2, 1 sur trois tiers, glissement entre les clips.",
    style: { mode: "karaoke", animation: "box", position: "bottom", highlight: "#38bdf8", font: "Anton" },
    transition: { type: "slideleft", durationS: 0.35 },
    fadeS: 0.2,
    texts: (t) => ["3", "2", "1"].map((n, i) => ({ text: `N°${n}`, start: (i * t) / 3, end: ((i + 1) * t) / 3, x: 0.5, y: 0.14, size: 120, color: "#ffffff", font: "Anton", animation: "pop" as const })),
  },
  {
    key: "reaction",
    label: "Réaction",
    desc: "Bandes cinéma, zoom lent, sous-titres au centre, gros emojis.",
    style: { mode: "karaoke", animation: "bounce", position: "center", highlight: "#fb7185", font: "Permanent Marker", emojis: true, size: 92 },
    transition: { type: "fadeblack", durationS: 0.25 },
    fadeS: 0.2,
    texts: () => [],
    effects: ["letterbox", "zoom-in"],
  },
  {
    key: "teaser",
    label: "Teaser",
    desc: "Flash blanc au début, contraste dur, titre choc puis « la suite en commentaire ».",
    style: { mode: "block", position: "center", font: "Anton", size: 96, box: true },
    transition: { type: "zoomin", durationS: 0.3 },
    fadeS: 0.4,
    texts: (t) => [
      { text: "TU VAS PAS LE CROIRE", start: 0, end: Math.min(2.5, t), x: 0.5, y: 0.5, size: 100, color: "#ffffff", font: "Anton", animation: "pop" },
      { text: "La suite en commentaire 👇", start: Math.max(0, t - 2.5), end: t, x: 0.5, y: 0.8, size: 64, color: "#facc15", font: "Anton", animation: "fade" },
    ],
    effects: ["contrast-hard", "flash"],
  },
  {
    key: "astuce",
    label: "Astuce / Tuto",
    desc: "Étapes numérotées, karaoké sobre, cinéma doux.",
    style: { mode: "karaoke", animation: "none", position: "bottom", highlight: "#4ade80", font: "Anton", size: 76 },
    transition: { type: "smoothleft", durationS: 0.3 },
    fadeS: 0.3,
    texts: (t) => [{ text: "Étape 1", start: 0, end: Math.min(3, t), x: 0.5, y: 0.16, size: 80, color: "#4ade80", font: "Anton", animation: "pop" }],
    effects: ["cinematic"],
  },
];

const uid = () => Math.random().toString(36).slice(2, 9);
const clipLen = (c: TClip) => (c.outS - c.inS) / c.speed + (c.freeze && c.freeze.durationS > 0 ? Math.min(10, c.freeze.durationS) : 0);
const fmtS = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

function probeDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => resolve(Number.isFinite(v.duration) ? v.duration : 10);
    v.onerror = () => resolve(10);
    v.src = url;
  });
}

/** Image d'un élément, avec une couleur rendue transparente si « enlever le fond » est demandé (même règle qu'à l'export). */
const keyedCache = new Map<string, string>();
const KeyedImg: React.FC<{ src: string; removeBg: { color: string; tol: number } | null; style: React.CSSProperties }> = ({ src, removeBg, style }) => {
  const key = removeBg ? `${src}|${removeBg.color}|${removeBg.tol.toFixed(2)}` : "";
  const [url, setUrl] = useState(key ? (keyedCache.get(key) ?? "") : "");
  useEffect(() => {
    if (!removeBg) return setUrl("");
    if (keyedCache.has(key)) return setUrl(keyedCache.get(key)!);
    let alive = true;
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 700 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const d = ctx.getImageData(0, 0, c.width, c.height);
      const n = parseInt(removeBg.color.replace("#", "").slice(0, 6), 16);
      const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      const lim = removeBg.tol * removeBg.tol * 255 * 255 * 3;
      for (let i = 0; i < d.data.length; i += 4) {
        const dr = d.data[i] - r;
        const dg = d.data[i + 1] - g;
        const db = d.data[i + 2] - b;
        if (dr * dr + dg * dg + db * db <= lim) d.data[i + 3] = 0;
      }
      ctx.putImageData(d, 0, 0);
      const out = c.toDataURL("image/png");
      keyedCache.set(key, out);
      if (alive) setUrl(out);
    };
    img.src = src;
    return () => { alive = false; };
  }, [key]);
  return <img src={removeBg && url ? url : src} alt="" draggable={false} className="pointer-events-none" style={style} />;
};

export const MontagePanel: React.FC<{ notify: (m: string) => void }> = ({ notify }) => {
  const [sources, setSources] = useState<MontageSources | null>(null);
  const [libTab, setLibTab] = useState<"videos" | "captures" | "renders" | "music">("videos");
  const [q, setQ] = useState("");
  const [libSort, setLibSort] = useState<"recent" | "views" | "duration" | "name">("recent");
  const [libFollowed, setLibFollowed] = useState(false);
  const [libFav, setLibFav] = useState(false);
  const [libImported, setLibImported] = useState(false);
  const [libBig, setLibBig] = useState(false);
  const [bigPreview, setBigPreview] = useState(false);
  const [clips, setClips] = useState<TClip[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [head, setHead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [out, setOut] = useState({ w: 1080, h: 1920 });
  const [fit, setFit] = useState<"cover" | "contain">("cover");
  // Format automatique : le cadre prend la forme de la première vidéo (verticale, carrée ou horizontale) tant qu'on ne choisit pas une taille à la main.
  const [autoOut, setAutoOut] = useState(true);
  const [transition, setTransition] = useState({ type: "none", durationS: 0.4 });
  const [fade, setFade] = useState(0.3);
  const [name, setName] = useState("");
  const [tool, setTool] = useState<"clip" | "music" | "subs" | "texts" | "layers" | "export">("clip");
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const [padColor, setPadColor] = useState("#000000");
  // Sortie de l'export : vidéo MP4, ou seulement le son (MP3, WAV).
  const [outKind, setOutKind] = useState<"video" | "mp3" | "wav">("video");
  // Musique
  const [music, setMusic] = useState<MusicTrack[]>([]);
  const [musicSel, setMusicSel] = useState("");
  // Ce que l'utilisateur a cliqué en dernier (clip, texte, logo, zone de gomme, musique) : c'est lui que Suppr supprime.
  const [picked, setPicked] = useState<{ kind: "clip" | "text" | "overlay" | "zone" | "gzone" | "music" | "sound"; id: string; n?: number; label: string } | null>(null);
  const [musicOpts, setMusicOpts] = useState({ volume: 0.2, startS: 0, fadeInS: 1, fadeOutS: 2, duck: true, lenS: 0 });
  // Piste son : sons posés librement sur la timeline (ils peuvent déborder d'un clip sur le suivant).
  const [sounds, setSounds] = useState<TSound[]>([]);
  const soundsRef = useRef(sounds);
  soundsRef.current = sounds;
  const soundEls = useRef(new Map<string, HTMLAudioElement>());
  const [mergeBusy, setMergeBusy] = useState(false);
  // Gommes qui traversent les morceaux (elles ne sont plus liées à une seule vidéo).
  const [gErases, setGErases] = useState<GErase[]>([]);
  const gErasesRef = useRef(gErases);
  gErasesRef.current = gErases;
  // Pendant qu'on étire une gomme de morceau au-delà de ce morceau, elle devient une gomme qui traverse : on retient laquelle.
  const convertedZones = useRef(new Map<string, string>());
  const [mergePct, setMergePct] = useState(0);
  const [musicBusy, setMusicBusy] = useState(false);
  // Sous-titres
  const [cues, setCues] = useState<Cue[]>([]);
  const [style, setStyle] = useState<SubtitleStyle>(DEFAULT_STYLE);
  const [subsBusy, setSubsBusy] = useState(false);
  const [subsLang, setSubsLang] = useState("fr");
  // Textes
  const [texts, setTexts] = useState<TextItem[]>([]);
  const [exports, setExports] = useState<MontageJob[]>([]);
  const [uploading, setUploading] = useState(false);
  const [publish, setPublish] = useState<{ source: PublishSource; title: string } | null>(null);
  const [cover, setCover] = useState<{ on: boolean; atS: number; title: string }>({ on: false, atS: 1, title: "" });
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState("Mon montage");
  const [showThumbs, setShowThumbs] = useState(true);
  const [silBusy, setSilBusy] = useState(false);
  const [transBusy, setTransBusy] = useState(false);
  const [trendsOpen] = useState(false);
  void trendsOpen;
  const historyRef = useRef<{ past: string[]; future: string[]; last: string }>({ past: [], future: [], last: "" });
  const restoringRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const musicRef = useRef<HTMLAudioElement>(null);
  const clipsRef = useRef(clips);
  clipsRef.current = clips;
  const headRef = useRef(head);
  headRef.current = head;

  const loadSources = useCallback(() => api.montageSources().then(setSources).catch(() => {}), []);
  const loadMusic = useCallback(() => api.music().then(setMusic).catch(() => {}), []);
  useEffect(() => {
    loadSources();
    loadMusic();
    api.montages().then(setExports).catch(() => {});
  }, [loadSources, loadMusic]);

  useEffect(() => {
    if (!exports.some((e) => e.status === "running")) return;
    const t = setInterval(() => api.montages().then(setExports).catch(() => {}), 2000);
    return () => clearInterval(t);
  }, [exports]);

  const td = transition.type !== "none" && clips.length > 1 ? transition.durationS : 0;
  // Son seul : pas de vidéo dans la timeline, mais une musique choisie. La timeline prend alors la longueur du morceau gardé.
  const musicDur = musicSel ? music.find((m) => m.file === musicSel)?.durationS ?? 0 : 0;
  const soundsEnd = Math.max(0, ...sounds.map((x) => x.start + (x.outS - x.inS)));
  const hasMusic = !!musicSel && musicDur > 0;
  const audioOnly = !clips.length && (hasMusic || sounds.length > 0);
  const musicLen = Math.max(0.1, Math.min(musicDur - musicOpts.startS, musicOpts.lenS > 0 ? musicOpts.lenS : musicDur - musicOpts.startS));
  // Passer en son seul choisit tout de suite une sortie son (une vidéo sans image n'a pas de sens).
  useEffect(() => {
    if (audioOnly) setOutKind((k) => (k === "video" ? "mp3" : k));
  }, [audioOnly]);
  const audioOnlyRef = useRef(audioOnly);
  audioOnlyRef.current = audioOnly;
  /** Durée du fondu à la jonction entre le morceau i et le suivant (0 : coupe franche). Même règle qu'à l'export. */
  const joinOf = (i: number, list = clips) => {
    const c = list[i];
    const j = c?.joinNext ? (c.joinNext.type === "none" ? null : c.joinNext) : transition.type !== "none" ? transition : null;
    if (!j || !list[i + 1]) return null;
    const d = Math.min(1.5, Math.max(0.1, j.durationS));
    return clipLen(c) > d * 2 + 0.1 && clipLen(list[i + 1]) > d * 2 + 0.1 ? { type: j.type, d } : null;
  };
  const tdSum = clips.slice(0, -1).reduce((a, _, i) => a + (joinOf(i)?.d ?? 0), 0);
  void td;
  const total = audioOnly ? Math.max(0.1, hasMusic ? musicLen : 0, soundsEnd) : Math.max(0, clips.reduce((a, c) => a + clipLen(c), 0) - tdSum);
  // Valeurs lues par l'horloge de lecture (son seul) sans la relancer à chaque rendu.
  const live2 = useRef({ total, musicLen, startS: musicOpts.startS, volume: musicOpts.volume, hasMusic });
  live2.current = { total, musicLen, startS: musicOpts.startS, volume: musicOpts.volume, hasMusic };

  /** Met chaque son de la piste son à la bonne position pour l'instant t (et le joue si on lit). */
  const syncSounds = (t: number, play: boolean) => {
    for (const x of soundsRef.current) {
      const el = soundEls.current.get(x.id);
      if (!el) continue;
      const len = x.outS - x.inS;
      if (t >= x.start && t < x.start + len) {
        const target = x.inS + (t - x.start);
        if (Math.abs(el.currentTime - target) > 0.3) el.currentTime = target;
        el.volume = Math.min(1, x.volume);
        if (play) {
          if (el.paused) el.play().catch(() => {});
        } else el.pause();
      } else if (!el.paused) el.pause();
    }
  };
  const pauseSounds = () => soundEls.current.forEach((el) => el.pause());

  const locate = (t: number, list = clipsRef.current) => {
    let acc = 0;
    for (let i = 0; i < list.length; i++) {
      const len = clipLen(list[i]);
      if (t < acc + len || i === list.length - 1) return { index: i, local: list[i].inS + Math.max(0, Math.min(len, t - acc)) * list[i].speed, start: acc };
      acc += len;
    }
    return null;
  };

  const loadedFor = useRef<string | null>(null);
  // Vidéos importées longues : le fichier se télécharge encore. On suit l'avancement et on recharge l'aperçu quand il est prêt.
  const [dl, setDl] = useState<Record<string, { pct: number | null; error: string | null; ready: boolean }>>({});
  const [srcGen, setSrcGen] = useState(0);
  useEffect(() => {
    const ids = [...new Set(clips.filter((c) => c.source.kind === "video").map((c) => c.source.id))];
    const todo = ids.filter((id) => !dl[id]?.ready && !dl[id]?.error);
    if (!todo.length) return;
    let alive = true;
    const tick = async () => {
      const next: typeof dl = {};
      for (const id of todo) {
        try {
          const r = await fetch(`/api/videos/${id}/source-state?start=1`).then((x) => x.json());
          next[id] = { pct: r.pct ?? null, error: r.error ?? null, ready: !!r.ready };
        } catch {
          /* réessai au prochain tour */
        }
      }
      if (!alive) return;
      const became = Object.entries(next).some(([id, s]) => s.ready && !dl[id]?.ready && dl[id] !== undefined);
      if (Object.entries(next).some(([id, s]) => JSON.stringify(s) !== JSON.stringify(dl[id]))) setDl((d) => ({ ...d, ...next }));
      if (became) {
        loadedFor.current = null;
        setSrcGen((g) => g + 1);
      }
    };
    const t0 = setTimeout(tick, Object.keys(dl).length ? 2500 : 0);
    const t = setInterval(tick, 2500);
    return () => {
      alive = false;
      clearTimeout(t0);
      clearInterval(t);
    };
  }, [clips, dl]);
  const waitingDl = Object.entries(dl).filter(([id, s]) => !s.ready && clips.some((c) => c.source.kind === "video" && c.source.id === id));
  const seekTo = useCallback((t: number, play: boolean) => {
    if (audioOnlyRef.current) {
      const m = musicRef.current;
      const L = live2.current;
      if (m && m.src && L.hasMusic) {
        const apply = () => {
          m.volume = Math.min(1, L.volume);
          if (t < L.musicLen) {
            m.currentTime = L.startS + t;
            if (play) m.play().catch(() => {});
            else m.pause();
          } else m.pause();
        };
        if (m.readyState >= 1) apply();
        else m.onloadedmetadata = apply;
      }
      syncSounds(t, play);
      return;
    }
    syncSounds(t, play);
    const v = videoRef.current;
    const loc = locate(t);
    if (!v || !loc) return;
    const c = clipsRef.current[loc.index];
    if (loadedFor.current !== c.uid) {
      loadedFor.current = c.uid;
      v.src = c.url;
    }
    v.muted = c.mute;
    v.volume = Math.min(1, c.volume);
    v.playbackRate = c.speed;
    const apply = () => {
      v.currentTime = loc.local;
      if (play) v.play().catch(() => {});
    };
    if (v.readyState >= 1) apply();
    else v.onloadedmetadata = apply;
    const m = musicRef.current;
    if (m && m.src) {
      m.currentTime = (musicOpts.startS + t) % Math.max(1, m.duration || 1e9);
      m.volume = Math.min(1, musicOpts.volume);
      if (play) m.play().catch(() => {});
      else m.pause();
    }
  }, [musicOpts.startS, musicOpts.volume, audioOnly]);

  // Pendant la lecture : la piste son suit la barre rouge. En son seul (pas de vidéo), une horloge fait avancer la barre.
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let clock = headRef.current;
    const id = setInterval(() => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      if (!audioOnlyRef.current) return syncSounds(headRef.current, true);
      const L = live2.current;
      clock += dt;
      if (clock >= L.total) {
        musicRef.current?.pause();
        pauseSounds();
        setPlaying(false);
        setHead(0);
        return;
      }
      setHead(clock);
      const m = musicRef.current;
      if (m && m.src && L.hasMusic) {
        if (clock < L.musicLen) {
          const target = L.startS + clock;
          if (Math.abs(m.currentTime - target) > 0.35) m.currentTime = target;
          if (m.paused) m.play().catch(() => {});
        } else if (!m.paused) m.pause();
      }
      syncSounds(clock, true);
    }, 100);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  // Première vidéo posée : l'aperçu la charge tout de suite (et le cadre prend sa forme).
  const firstUid = clips.length === 1 ? clips[0].uid : "";
  useEffect(() => {
    if (firstUid) seekTo(0, false);
  }, [firstUid, seekTo]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      if (!playing) return;
      const list = clipsRef.current;
      const loc = locate(headRef.current, list);
      if (!loc) return;
      const c = list[loc.index];
      const global = loc.start + (v.currentTime - c.inS) / c.speed;
      if (v.currentTime >= c.outS - 0.03) {
        const nextStart = loc.start + clipLen(c);
        if (loc.index + 1 < list.length) {
          setHead(nextStart + 0.001);
          seekTo(nextStart + 0.001, true);
        } else {
          v.pause();
          musicRef.current?.pause();
          pauseSounds();
          setPlaying(false);
          setHead(0);
        }
        return;
      }
      setHead(Math.max(loc.start, global));
    };
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
  }, [playing, seekTo]);

  const togglePlay = () => {
    if (!clips.length && !audioOnly) return;
    if (playing) {
      videoRef.current?.pause();
      musicRef.current?.pause();
      pauseSounds();
      setPlaying(false);
    } else {
      setPlaying(true);
      seekTo(head, true);
    }
  };
  // Fichier d'origine arrivé : l'aperçu recharge la vidéo à l'endroit de la barre rouge.
  useEffect(() => {
    if (srcGen) seekTo(head, playing);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcGen]);
  const goTo = (t: number) => {
    const tt = Math.max(0, Math.min(total, t));
    setHead(tt);
    seekTo(tt, playing);
    // Le morceau sous la barre rouge devient le morceau sélectionné : les outils (gomme, effets) s'appliquent à lui.
    const loc = locate(tt);
    if (loc && clipsRef.current[loc.index]) setSel(clipsRef.current[loc.index].uid);
  };
  // À la pause aussi : on travaille sur le morceau où la lecture s'est arrêtée.
  useEffect(() => {
    if (playing) return;
    const loc = locate(headRef.current);
    if (loc && clipsRef.current[loc.index]) setSel(clipsRef.current[loc.index].uid);
  }, [playing]);
  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ kind: "scrub" } | { kind: "trim"; uid: string; edge: "in" | "out"; startX: number; inS: number; outS: number } | null>(null);
  const timelineLen = audioOnly ? total : total + tdSum;
  const xToTime = (clientX: number) => {
    const r = trackRef.current?.getBoundingClientRect();
    if (!r || !r.width) return 0;
    return ((clientX - r.left) / r.width) * total;
  };
  const onTrackDown = (e: React.PointerEvent) => {
    if (!clips.length && !audioOnly) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { kind: "scrub" };
    goTo(xToTime(e.clientX));
  };
  const onTrackMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    if (d.kind === "scrub") return goTo(xToTime(e.clientX));
    const r = trackRef.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    const dt = ((e.clientX - d.startX) / r.width) * Math.max(0.01, timelineLen);
    const c = clipsRef.current.find((x) => x.uid === d.uid);
    if (!c) return;
    if (d.edge === "in") update(d.uid, { inS: Math.max(0, Math.min(d.outS - 0.1, d.inS + dt * c.speed)) });
    else update(d.uid, { outS: Math.min(c.durationS, Math.max(d.inS + 0.1, d.outS + dt * c.speed)) });
  };
  const onTrackUp = () => (dragRef.current = null);
  // Barre d'une piste : déplacée ou étirée à la souris, sans bouger le curseur de lecture.
  type Lane = { key: string; label: string; color: string; start: number; end: number; min?: number; max?: number; fixed?: boolean; active?: boolean; set: (start: number, end: number) => void; pick: () => void };
  const dragLane = (e: React.PointerEvent, l: Lane, mode: "move" | "start" | "end") => {
    e.stopPropagation();
    e.preventDefault();
    l.pick();
    if (l.fixed) return;
    const r = trackRef.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    const sx = e.clientX;
    const lo = l.min ?? 0;
    const hi = l.max ?? total;
    const len = l.end - l.start;
    const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    const round = (v: number) => Math.round(v * 100) / 100;
    const move = (ev: PointerEvent) => {
      const dt = ((ev.clientX - sx) / r.width) * total;
      if (mode === "move") {
        const ns = clamp(l.start + dt, lo, Math.max(lo, hi - len));
        l.set(round(ns), round(ns + len));
      } else if (mode === "start") l.set(round(clamp(l.start + dt, lo, l.end - 0.05)), l.end);
      else l.set(l.start, round(clamp(l.end + dt, l.start + 0.05, hi)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      convertedZones.current.clear();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const startTrim = (e: React.PointerEvent, c: TClip, edge: "in" | "out") => {
    e.stopPropagation();
    (trackRef.current as HTMLElement | null)?.setPointerCapture(e.pointerId);
    dragRef.current = { kind: "trim", uid: c.uid, edge, startX: e.clientX, inS: c.inS, outS: c.outS };
    setSel(c.uid);
    setTool("clip");
  };

  // Raccourcis : espace lecture, flèches ±0,1 s (Maj : ±1 s), S couper, I/O début/fin, Suppr.
  const actionsRef = useRef<{ togglePlay: () => void; split: () => void; setIn: () => void; setOut: () => void; unpick: () => void; remove: () => void; duplicate: () => void }>({ unpick: () => {}, togglePlay: () => {}, split: () => {}, setIn: () => {}, setOut: () => {}, remove: () => {}, duplicate: () => {} });
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      const a = actionsRef.current;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") { e.preventDefault(); a.duplicate(); return; }
      if (e.ctrlKey || e.metaKey) return;
      if (e.code === "Space") { e.preventDefault(); a.togglePlay(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); goToRef.current(headRef.current - (e.shiftKey ? 1 : 0.1)); }
      else if (e.key === "ArrowRight") { e.preventDefault(); goToRef.current(headRef.current + (e.shiftKey ? 1 : 0.1)); }
      else if (e.key === "s" || e.key === "S") a.split();
      else if (e.key === "i" || e.key === "I") a.setIn();
      else if (e.key === "o" || e.key === "O") a.setOut();
      else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); a.remove(); }
      else if (e.key === "Escape") a.unpick();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const consumePending = async () => {
    for (const p of takePending()) await add(p.source, p.name, p.url, p.durationS);
  };
  useEffect(() => {
    const h = () => consumePending();
    window.addEventListener("rehook:goto-montage", h);
    return () => window.removeEventListener("rehook:goto-montage", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const add = async (src: ClipSource, label: string, url: string, known?: number | null) => {
    const d = known && known > 0 ? known : await probeDuration(url);
    const c: TClip = { uid: uid(), source: src, name: label, url, durationS: d, inS: 0, outS: d, mute: false, volume: 1, speed: 1, effects: [] };
    setClips((cs) => [...cs, c]);
    setSel(c.uid);
    setTool("clip");
  };
  const update = (id: string, patch: Partial<TClip>) => setClips((cs) => cs.map((c) => (c.uid === id ? { ...c, ...patch } : c)));
  const selected = clips.find((c) => c.uid === sel) ?? null;
  const selStart = selected ? (() => { let acc = 0; for (const c of clips) { if (c.uid === selected.uid) return acc; acc += clipLen(c); } return 0; })() : 0;

  const splitAtHead = () => {
    if (picked?.kind === "sound") {
      const x = sounds.find((y) => y.id === picked.id);
      if (!x) return;
      const at = x.inS + (head - x.start);
      if (head <= x.start + 0.05 || at >= x.outS - 0.05) return notify("Place la barre rouge à l'intérieur du son");
      const b: TSound = { ...x, id: uid(), start: head, inS: at, fadeInS: 0 };
      setSounds((ss) => ss.flatMap((y) => (y.id === x.id ? [{ ...y, outS: at, fadeOutS: 0 }, b] : [y])));
      setPicked({ kind: "sound", id: b.id, label: `le son « ${b.name.slice(0, 30)} »` });
      return;
    }
    const loc = locate(head);
    if (!loc) return;
    const c = clips[loc.index];
    if (loc.local <= c.inS + 0.05 || loc.local >= c.outS - 0.05) return notify("Place le curseur à l'intérieur du clip");
    const a: TClip = { ...c, uid: uid(), outS: loc.local };
    const b: TClip = { ...c, uid: uid(), inS: loc.local };
    setClips((cs) => [...cs.slice(0, loc.index), a, b, ...cs.slice(loc.index + 1)]);
    setSel(b.uid);
  };
  const setInHere = () => {
    const loc = locate(head);
    if (!loc) return;
    const c = clips[loc.index];
    if (loc.local < c.outS - 0.05) update(c.uid, { inS: Math.max(0, loc.local) });
  };
  const setOutHere = () => {
    const loc = locate(head);
    if (!loc) return;
    const c = clips[loc.index];
    if (loc.local > c.inS + 0.05) update(c.uid, { outS: Math.min(c.durationS, loc.local) });
  };
  const move = (dir: -1 | 1) => {
    if (!selected) return;
    const i = clips.findIndex((c) => c.uid === selected.uid);
    const j = i + dir;
    if (j < 0 || j >= clips.length) return;
    const next = clips.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setClips(next);
  };
  /** Suppr : enlève seulement ce qui a été cliqué en dernier. Rien de cliqué : rien n'est supprimé. */
  const remove = () => {
    if (!picked) return notify("Clique d'abord sur ce que tu veux supprimer (une barre, un texte, un logo, un morceau), puis Suppr.");
    if (picked.kind === "text") setTexts((ts) => ts.filter((t) => t.id !== picked.id));
    else if (picked.kind === "overlay") setOverlays((os) => os.filter((o) => o.id !== picked.id));
    else if (picked.kind === "music") setMusicSel("");
    else if (picked.kind === "sound") setSounds((ss) => ss.filter((x) => x.id !== picked.id));
    else if (picked.kind === "gzone") setGErases((gs) => gs.filter((x) => x.id !== picked.id));
    else if (picked.kind === "zone") {
      const c = clips.find((x) => x.uid === picked.id);
      if (c) setZones(c, zonesOf(c).filter((_, m) => m !== picked.n));
    } else {
      setClips((cs) => cs.filter((c) => c.uid !== picked.id));
      setSel(null);
    }
    notify(`Supprimé : ${picked.label}. Ctrl+Z pour annuler.`);
    setPicked(null);
  };
  const duplicate = () => {
    if (!selected) return;
    const i = clips.findIndex((c) => c.uid === selected.uid);
    setClips((cs) => [...cs.slice(0, i + 1), { ...selected, uid: uid() }, ...cs.slice(i + 1)]);
  };
  /** Ctrl+D : duplique ce qui est sélectionné (morceau, son, texte, logo ou image), la copie se pose juste après. */
  const duplicatePicked = () => {
    if (!picked) return notify("Clique d'abord sur ce que tu veux dupliquer (un morceau, un son, un texte, un logo), puis Ctrl+D.");
    if (picked.kind === "clip") {
      const i = clips.findIndex((c) => c.uid === picked.id);
      if (i < 0) return;
      const copy = { ...clips[i], uid: uid() };
      setClips((cs) => [...cs.slice(0, i + 1), copy, ...cs.slice(i + 1)]);
      setSel(copy.uid);
      setPicked({ ...picked, id: copy.uid });
    } else if (picked.kind === "sound") {
      const x = sounds.find((y) => y.id === picked.id);
      if (!x) return;
      const copy = { ...x, id: uid(), start: x.start + (x.outS - x.inS) };
      setSounds((ss) => [...ss, copy]);
      setPicked({ ...picked, id: copy.id });
    } else if (picked.kind === "text") {
      const t = texts.find((y) => y.id === picked.id);
      if (!t) return;
      const len = t.end - t.start;
      const copy = { ...t, id: uid(), start: t.end, end: t.end + len, full: false };
      setTexts((ts) => [...ts, copy]);
      setPicked({ ...picked, id: copy.id });
    } else if (picked.kind === "overlay") {
      const o = overlays.find((y) => y.id === picked.id);
      if (!o) return;
      const len = o.end - o.start;
      const copy = { ...o, id: uid(), start: o.end, end: o.end + len, full: false };
      setOverlays((os) => [...os, copy]);
      setPicked({ ...picked, id: copy.id });
    } else if (picked.kind === "gzone") {
      const g = gErases.find((y) => y.id === picked.id);
      if (!g) return;
      const copy = { ...g, id: uid(), start: g.end, end: g.end + (g.end - g.start) };
      setGErases((gs) => [...gs, copy]);
      setPicked({ ...picked, id: copy.id });
    } else return notify("Cet élément ne se duplique pas (musique de fond, gomme d'un seul morceau : étire-la d'abord au-delà du morceau).");
    notify(`Dupliqué : ${picked.label}. La copie est juste après.`);
  };
  /** Ajoute un son de Mes musiques sur la piste son, à l'instant donné (par défaut : la barre rouge). */
  const addSound = (file: string, at?: number) => {
    const m = music.find((x) => x.file === file);
    if (!m) return;
    const d = m.durationS ?? 10;
    const x: TSound = { id: uid(), file, name: m.name, url: m.url, durationS: d, start: Math.max(0, at ?? headRef.current), inS: 0, outS: d, volume: 1, fadeInS: 0, fadeOutS: 0 };
    setSounds((ss) => [...ss, x]);
    setTool("music");
    setPicked({ kind: "sound", id: x.id, label: `le son « ${m.name.slice(0, 30)} »` });
  };
  const updateSound = (id: string, patch: Partial<TSound>) => setSounds((ss) => ss.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  actionsRef.current = { togglePlay, split: splitAtHead, setIn: setInHere, setOut: setOutHere, remove, duplicate: duplicatePicked, unpick: () => setPicked(null) };

  const toggleEffect = (e: ClipEffect) => {
    if (!selected) return;
    const has = selected.effects.includes(e);
    update(selected.uid, { effects: has ? selected.effects.filter((x) => x !== e) : [...selected.effects, e] });
  };

  // ---- Annuler / rétablir et sauvegarde automatique ----------------------------
  const snapshot = () => JSON.stringify({ clips, cues, texts, style, out, autoOut, fit, transition, fade, musicSel, musicOpts, name, cover, overlays, padColor, sounds, gErases });
  const restore = (json: string) => {
    restoringRef.current = true;
    try {
      const st = JSON.parse(json) as { clips: TClip[]; cues: Cue[]; texts: TextItem[]; style: SubtitleStyle; out: { w: number; h: number }; fit: "cover" | "contain"; transition: { type: string; durationS: number }; fade: number; musicSel: string; musicOpts: typeof musicOpts; name: string; cover: typeof cover; overlays?: Overlay[]; padColor?: string };
      setOverlays(st.overlays ?? []);
      setSounds((st as { sounds?: TSound[] }).sounds ?? []);
      setGErases((st as { gErases?: GErase[] }).gErases ?? []);
      setPadColor(st.padColor ?? "#000000");
      setClips(st.clips ?? []);
      setCues(st.cues ?? []);
      setTexts(st.texts ?? []);
      setStyle({ ...DEFAULT_STYLE, ...(st.style ?? {}) });
      if (st.out) setOut(st.out);
      setAutoOut((st as { autoOut?: boolean }).autoOut ?? true);
      if (st.fit) setFit(st.fit);
      if (st.transition) setTransition(st.transition);
      if (typeof st.fade === "number") setFade(st.fade);
      setMusicSel(st.musicSel ?? "");
      if (st.musicOpts) setMusicOpts({ ...st.musicOpts, lenS: (st.musicOpts as { lenS?: number }).lenS ?? 0 });
      setName(st.name ?? "");
      if (st.cover) setCover(st.cover);
    } finally {
      setTimeout(() => (restoringRef.current = false), 50);
    }
  };
  useEffect(() => {
    const h = historyRef.current;
    const cur = snapshot();
    if (restoringRef.current || cur === h.last) return;
    const t = setTimeout(() => {
      if (h.last) h.past.push(h.last);
      if (h.past.length > 60) h.past.shift();
      h.future = [];
      h.last = cur;
      try {
        localStorage.setItem("rehook.montage.autosave", cur);
      } catch {
        // stockage indisponible
      }
      if (projectId) api.saveProject({ id: projectId, name: projectName, state: JSON.parse(cur) }).catch(() => {});
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clips, cues, texts, style, out, autoOut, fit, transition, fade, musicSel, musicOpts, name, cover, overlays, padColor, sounds, gErases]);
  const undo = () => {
    const h = historyRef.current;
    // Un changement fait il y a moins d'une demi-seconde n'est pas encore dans l'historique : on l'y met d'abord,
    // sinon Ctrl+Z sauterait une étape de trop.
    const cur = snapshot();
    if (cur !== h.last) {
      if (h.last) h.past.push(h.last);
      h.last = cur;
      h.future = [];
    }
    const prev = h.past.pop();
    if (!prev) return;
    h.future.push(h.last);
    h.last = prev;
    restore(prev);
  };
  const redo = () => {
    const h = historyRef.current;
    const next = h.future.pop();
    if (!next) return;
    h.past.push(h.last);
    h.last = next;
    restore(next);
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Reprise automatique du dernier montage au chargement.
  useEffect(() => {
    api.projects().then(setProjects).catch(() => {});
    try {
      const saved = localStorage.getItem("rehook.montage.autosave");
      if (saved && JSON.parse(saved).clips?.length) {
        restore(saved);
        historyRef.current.last = saved;
        notify("Dernier montage repris automatiquement");
      }
    } catch {
      // rien à reprendre
    }
    // Les clips « envoyés au montage » depuis un autre écran s'ajoutent après la reprise.
    consumePending();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const saveAsProject = async () => {
    const n = prompt("Nom du projet", projectName) ?? "";
    if (!n.trim()) return;
    const p = await api.saveProject({ id: projectId ?? undefined, name: n.trim(), state: JSON.parse(snapshot()) });
    setProjectId(p.id);
    setProjectName(p.name);
    setProjects(await api.projects());
    notify("Projet enregistré");
  };
  const openProject = async (id: string) => {
    const p = await api.project(id);
    restore(JSON.stringify(p.state));
    setProjectId(p.id);
    setProjectName(p.name);
    notify(`Projet « ${p.name} » ouvert`);
  };
  const newProject = () => {
    if (clips.length && !confirm("Vider la timeline pour un nouveau montage ?")) return;
    setClips([]); setCues([]); setTexts([]); setStyle(DEFAULT_STYLE); setMusicSel(""); setName(""); setProjectId(null); setProjectName("Mon montage"); setCover({ on: false, atS: 1, title: "" });
    setSel(null); setHead(0);
  };

  // ---- Modèles -----------------------------------------------------------------
  const applyTemplate = (t: Template) => {
    setStyle({ ...DEFAULT_STYLE, ...t.style });
    setTransition(t.transition);
    setFade(t.fadeS);
    setTexts(t.texts(Math.max(3, total)).map((x) => ({ ...x, id: uid() })));
    if (t.effects?.length) setClips((cs) => cs.map((c) => ({ ...c, effects: [...new Set([...c.effects, ...t.effects!])] })));
    if (typeof t.musicVolume === "number") setMusicOpts((m) => ({ ...m, volume: t.musicVolume! }));
    setTool("subs");
    notify(`Modèle « ${t.label} » appliqué`);
  };

  // ---- Silences, recadrage, tempo, traduction ------------------------------------
  const cutSilences = async () => {
    if (!selected) return;
    setSilBusy(true);
    try {
      const r = await api.silences(selected.source, selected.inS, selected.outS);
      if (r.segments.length <= 1) return notify("Pas de silence net dans ce clip");
      const parts: TClip[] = r.segments.map((sg) => ({ ...selected, uid: uid(), inS: sg.start, outS: sg.end }));
      setClips((cs) => {
        const i = cs.findIndex((c) => c.uid === selected.uid);
        return [...cs.slice(0, i), ...parts, ...cs.slice(i + 1)];
      });
      notify(`${r.segments.length} morceaux parlés gardés, silences retirés`);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setSilBusy(false);
    }
  };
  const snapToBeat = () => {
    const track = music.find((m) => m.file === musicSel);
    if (!track?.bpm) return notify("Choisis d'abord une musique dont le tempo est connu");
    const beat = 60 / track.bpm;
    let acc = 0;
    setClips((cs) =>
      cs.map((c) => {
        const len = clipLen(c);
        const target = Math.max(beat, Math.round(len / beat) * beat);
        acc += target;
        const outS = Math.min(c.durationS, c.inS + target * c.speed);
        return { ...c, outS };
      }),
    );
    notify(`Coupes calées sur ${track.bpm} bpm (un temps = ${beat.toFixed(2)} s)`);
  };
  const translateSubs = async (to: string) => {
    if (!cues.length) return notify("Pas de sous-titres à traduire");
    setTransBusy(true);
    try {
      const r = await api.translateCues(cues, to);
      setCues(r.cues);
      notify("Sous-titres traduits");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setTransBusy(false);
    }
  };

  const request = (): MontageRequest => ({
    name: name || undefined,
    clips: clips.map((c) => ({
      source: c.source,
      inS: c.inS,
      outS: c.outS,
      mute: c.mute,
      volume: c.volume,
      speed: c.speed,
      effects: c.effects,
      smartCrop: c.smartCrop,
      reverse: c.reverse,
      rotate: c.rotate,
      flipH: c.flipH,
      flipV: c.flipV,
      adjust: c.adjust ?? null,
      zoom: c.zoom ?? null,
      freeze: c.freeze ?? null,
      audio: c.audio ?? null,
      chroma: c.chroma ?? null,
      mask: c.mask ?? "none",
      erase: c.erase ?? null,
      erases: c.erases ?? [],
      joinNext: c.joinNext ?? null,
    })),
    width: out.w,
    height: out.h,
    fit,
    music: musicSel ? { file: musicSel, ...musicOpts, startS: Math.max(0, musicOpts.startS), lenS: Math.max(0, musicOpts.lenS) } : null,
    fadeS: fade,
    transition: transition.type === "none" ? null : transition,
    subtitles: cues.length ? { cues, style } : null,
    texts,
    cover: cover.on ? { atS: cover.atS, title: cover.title } : null,
    overlays,
    padColor,
    outKind,
    erases: gErases.map((g) => ({ mask: g.mask, start: Math.round(g.start * 1000) / 1000, end: Math.round(g.end * 1000) / 1000 })),
    sounds: sounds.map((x) => ({ id: x.id, file: x.file, start: x.start, inS: x.inS, outS: x.outS, volume: x.volume, fadeInS: x.fadeInS, fadeOutS: x.fadeOutS })),
  });

  const exportNow = async () => {
    if (!clips.length && !audioOnly) return notify("Ajoute au moins une vidéo, ou choisis une musique pour un son seul");
    if (!clips.length && outKind === "video") return notify("Sans vidéo, choisis Son MP3 ou Son WAV");
    try {
      const extra = outKind === "video" ? OUT_FORMATS.filter((f) => outFormats.includes(f.key) && (f.w !== out.w || f.h !== out.h)) : [];
      const made = extra.length ? await api.startMontageFormats(request(), extra.map((f) => ({ w: f.w, h: f.h, label: f.short })), formatMode) : [await api.startMontage(request())];
      setExports((e) => [...made, ...e]);
      setTool("export");
      notify(outKind !== "video" ? `Export du son lancé : un fichier ${outKind.toUpperCase()}.` : extra.length ? `Export lancé : la vidéo finale, puis ${extra.length} autre(s) format(s).` : "Export lancé : un seul fichier, tous les morceaux assemblés.");
    } catch (e) {
      notify((e as Error).message);
    }
  };

  // Formats supplémentaires à sortir en plus du format du montage, et façon de les remplir.
  const [outFormats, setOutFormats] = useState<string[]>([]);
  const [formatMode, setFormatMode] = useState<"blur" | "crop" | "bars">("blur");
  /** Deux morceaux se recollent s'ils viennent de la même vidéo et se suivent sans trou. */
  const canJoin = (a: TClip, b: TClip | undefined) => !!b && a.source.kind === b.source.kind && a.source.id === b.source.id && Math.abs(a.outS - b.inS) < 0.03 && a.speed === b.speed;
  const joinPair = (a: TClip, b: TClip): TClip => ({ ...a, outS: b.outS, erase: null, erases: [...(a.erase ? [{ mask: a.erase, start: a.inS, end: a.outS }] : []), ...(a.erases ?? []), ...(b.erase ? [{ mask: b.erase, start: b.inS, end: b.outS }] : []), ...(b.erases ?? [])] });
  const joinNext = () => {
    const i = clips.findIndex((c) => c.uid === sel);
    if (i < 0) return notify("Clique d'abord un morceau.");
    if (!canJoin(clips[i], clips[i + 1])) return notify("« Recoller » sert seulement à annuler une coupe dans la même vidéo. Pour assembler deux vidéos différentes en une seule : « 🔗 Fusionner avec le suivant ».");
    setClips((cs) => [...cs.slice(0, i), joinPair(cs[i], cs[i + 1]), ...cs.slice(i + 2)]);
    notify("Morceaux recollés. Ctrl+Z pour annuler.");
  };
  const joinAll = () => {
    const outList: TClip[] = [];
    for (const c of clips) {
      const last = outList[outList.length - 1];
      if (last && canJoin(last, c)) outList[outList.length - 1] = joinPair(last, c);
      else outList.push(c);
    }
    if (outList.length === clips.length) return notify("Rien à recoller : aucune coupe à annuler. Pour assembler deux vidéos différentes en une seule : clique la première, puis « 🔗 Fusionner avec le suivant ».");
    const n = clips.length - outList.length;
    setClips(outList);
    setSel(outList[0]?.uid ?? null);
    notify(`${n} coupe(s) recollée(s). Ctrl+Z pour annuler.`);
  };
  const [urlImport, setUrlImport] = useState("");
  const importFromUrl = async () => {
    const u = urlImport.trim();
    if (!/tiktok\.com/.test(u)) return notify("Colle un lien TikTok (tiktok.com/...).");
    setUploading(true);
    try {
      const r = await api.import(u);
      if (r.errors.length) notify(r.errors[0]);
      const src = await api.montageSources();
      setSources(src);
      const id = r.ids[0];
      const v = src.videos.find((x) => x.id === String(id));
      if (!v) return notify("Vidéo importée mais introuvable dans le chutier.");
      await add({ kind: "video", id: v.id }, v.name, v.url, v.durationS);
      setUrlImport("");
      setLibTab("videos");
      notify("Vidéo TikTok ajoutée au montage (et gardée dans le chutier).");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setUploading(false);
    }
  };
  const uploadVideo = async (file: File) => {
    setUploading(true);
    const name = file.name.replace(/\.[^.]+$/, "");
    // Suivi dans « 📥 Tâches » : l'envoi (barre qui monte), puis la mise en place côté Rehook.
    const t = localStart(`« ${name} » (${(file.size / 1048576).toFixed(0)} Mo)`, "Montage, chutier Enregistrements");
    notify("Envoi lancé : suis la barre dans « 📥 Tâches », en haut. Tu peux continuer à travailler.");
    try {
      const { jobId } = await api.uploadCaptureAsync(file, name, 0, (p) => localUpdate(t, { progress: p * 0.9 }));
      localUpdate(t, { label: `« ${name} » : envoyée, mise en place…`, progress: 0.9 });
      let j = await api.captureJob(jobId);
      while (j.status === "running") {
        await new Promise((r) => setTimeout(r, 1000));
        j = await api.captureJob(jobId);
      }
      if (j.status === "error" || !j.capture) throw new Error(j.error ?? "Conversion échouée");
      localUpdate(t, { status: "done", progress: 1, endedAt: Date.now(), label: `« ${name} » (${fmtDuration(j.capture.durationS)})`, url: j.capture.url });
      notify(`Fichier importé (${fmtDuration(j.capture.durationS)}) : chutier Enregistrements.`);
      await loadSources();
      setLibTab("captures");
    } catch (e) {
      localUpdate(t, { status: "error", endedAt: Date.now(), error: (e as Error).message });
      notify((e as Error).message);
    } finally {
      setUploading(false);
    }
  };
  const uploadMusic = async (file: File) => {
    setMusicBusy(true);
    try {
      const r = await api.uploadMusic(file, file.name);
      await loadMusic();
      setMusicSel(r.file);
      notify("Musique ajoutée");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setMusicBusy(false);
    }
  };
  const extractAudio = async (c: TClip) => {
    setMusicBusy(true);
    try {
      const r = await api.extractMusic(c.source, `son de ${c.name.slice(0, 40)}`, c.inS, c.outS);
      await loadMusic();
      setMusicSel(r.file);
      setLibTab("music");
      notify("Son du clip enregistré dans la musique");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setMusicBusy(false);
    }
  };

  /** Détacher le son : le son du morceau devient un son libre sur la piste son (il peut déborder sur le clip suivant), le morceau devient muet. */
  const detachAudio = async (c: TClip) => {
    setMusicBusy(true);
    try {
      let at = 0;
      for (const x of clips) {
        if (x.uid === c.uid) break;
        at += clipLen(x);
      }
      const r = await api.extractMusic(c.source, `son de ${c.name.slice(0, 40)}`, c.inS, c.outS);
      const list = await api.music();
      setMusic(list);
      const m = list.find((x) => x.file === r.file);
      const d = m?.durationS ?? c.outS - c.inS;
      const x: TSound = { id: uid(), file: r.file, name: m?.name ?? r.file, url: m?.url ?? "", durationS: d, start: at, inS: 0, outS: d, volume: c.volume, fadeInS: 0, fadeOutS: 0 };
      setSounds((ss) => [...ss, x]);
      update(c.uid, { mute: true });
      setPicked({ kind: "sound", id: x.id, label: `le son « ${x.name.slice(0, 30)} »` });
      notify(c.speed !== 1 ? "Son détaché (à vitesse normale : le morceau est accéléré ou ralenti, le son non). Glisse-le où tu veux sur la piste son." : "Son détaché : il est sur la piste son, sous les clips. Glisse-le ou étire-le, il peut déborder sur le clip suivant.");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setMusicBusy(false);
    }
  };
  /** Ajouter aux voix (Fabrice, 18/12/2026) : le passage du son (début → fin dans le son) devient une voix du Labo des voix,
   * musique et bruits retirés, utilisable pour faire dire des textes et dans le studio Miftâh. */
  const [voixBusy, setVoixBusy] = useState("");
  const soundToVoice = async (x: TSound) => {
    const name = window.prompt("Nom de cette voix (elle s'ajoute dans l'onglet Voix et dans le studio Miftâh)", x.name.replace(/^son de /, "").slice(0, 40));
    if (!name) return;
    setVoixBusy("Envoi…");
    try {
      const r = await fetch("/api/voix/modeles/depuis-son", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: x.file, debut: x.inS, fin: x.outS, name, isoler: true }) });
      const d = (await r.json()) as { id?: number; error?: string };
      if (!r.ok || !d.id) throw new Error(d.error || "Envoi refusé");
      for (;;) {
        await new Promise((ok) => setTimeout(ok, 1500));
        const jb = (await (await fetch(`/api/voix/jobs/${d.id}`)).json()) as { status: string; step: string; progress: number; error?: string };
        if (jb.status === "erreur") throw new Error(jb.error || "Échec");
        if (jb.status === "terminé") {
          notify(`${jb.step} : elle est dans l'onglet 🗣️ Voix et dans les voix du studio Miftâh.`);
          break;
        }
        setVoixBusy(`${Math.round(jb.progress * 100)} %`);
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setVoixBusy("");
    }
  };
  /** Fusionner : le morceau sélectionné et le suivant deviennent une seule vidéo (rangée dans Enregistrements). */
  const mergeWithNext = async () => {
    const id = picked?.kind === "clip" ? picked.id : sel;
    const i = clips.findIndex((c) => c.uid === id);
    if (i < 0) return notify("Clique d'abord sur le premier des deux morceaux à fusionner.");
    if (i + 1 >= clips.length) return notify("Il n'y a pas de morceau après celui-ci.");
    setMergeBusy(true);
    try {
      const full = request();
      const a = clips[i];
      const b = clips[i + 1];
      const nm = `fusion ${a.name.slice(0, 25)} + ${b.name.slice(0, 25)}`;
      setMergePct(0);
      notify(`Fusion lancée (${fmtDuration(clipLen(a) + clipLen(b))} de vidéo). Le pourcentage s'affiche sur le bouton, tu peux continuer à travailler.`);
      const job = await api.startMerge({ ...full, clips: full.clips.slice(i, i + 2), erases: [], sounds: [], outKind: "video" }, nm);
      let st = await api.mergeStatus(job.id);
      while (st.status === "running") {
        setMergePct(st.progress);
        await new Promise((r) => setTimeout(r, 1500));
        st = await api.mergeStatus(job.id);
      }
      if (st.status === "error" || !st.capture) throw new Error("Fusion impossible : " + (st.error ?? "erreur"));
      const cap = st.capture;
      const c: TClip = { uid: uid(), source: { kind: "capture", id: cap.id }, name: cap.name, url: cap.url, durationS: cap.durationS, inS: 0, outS: cap.durationS, mute: false, volume: 1, speed: 1, effects: [], joinNext: b.joinNext };
      setClips((cs) => {
        const k = cs.findIndex((x) => x.uid === a.uid);
        return k >= 0 && cs[k + 1]?.uid === b.uid ? [...cs.slice(0, k), c, ...cs.slice(k + 2)] : [...cs, c];
      });
      setSel(c.uid);
      setPicked({ kind: "clip", id: c.uid, label: `le morceau « ${c.name.slice(0, 30)} »` });
      notify("Fusionnés en une seule vidéo (aussi rangée dans Enregistrements). Ctrl+Z pour revenir aux deux morceaux.");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setMergeBusy(false);
    }
  };

  const generateSubs = async () => {
    if (!clips.length) return notify("Ajoute d'abord des clips");
    setSubsBusy(true);
    try {
      const r = await api.transcribeMontage(request(), subsLang);
      setCues(r.cues);
      notify(`${r.cues.length} sous-titre(s) (${r.provider === "openai" ? "OpenAI" : "Whisper local"})`);
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setSubsBusy(false);
    }
  };
  const updateCue = (id: string, patch: Partial<Cue>) => setCues((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const addCue = () => setCues((cs) => [...cs, { id: uid(), start: head, end: Math.min(total || head + 2, head + 2), text: "Nouveau texte", words: [] }].sort((a, b) => a.start - b.start));
  const addText = (look: Partial<TextItem> = {}) => {
    const id = uid();
    setTexts((ts) => [...ts, { id, text: "Ton texte", start: 0, end: Math.round((total || 3) * 10) / 10, full: true, x: 0.5, y: 0.25, size: 130, color: "#ffffff", font: "Anton", animation: "none", outlineColor: "#000000", outlineSize: 4, shadow: true, ...look }]);
    setSelText(id);
  };
  const [selText, setSelText] = useState("");
  // Gomme : zones peintes sur l'aperçu, chacune avec son début et sa fin dans le clip.
  const [erasing, setErasing] = useState<{ index: number | null; base: string | null } | null>(null);
  const [brush, setBrush] = useState(8);
  const [eraseBusy, setEraseBusy] = useState(false);
  const [eraseShot, setEraseShot] = useState<string | null>(null);
  const [eraseStep, setEraseStep] = useState(0.5);
  const eraserRef = useRef<EraserHandle>(null);
  const FRAME = 1 / 30;
  // L'image fixe « exacte de l'export » ne doit pas masquer la lecture.
  useEffect(() => {
    if (playing) setEraseShot(null);
  }, [playing]);
  /** Zones du clip (l'ancienne gomme « tout le clip » compte comme une zone). */
  // Seules comptent les zones qui tombent dans ce morceau (après une coupe, chaque morceau garde les siennes).
  const zonesOf = (c: TClip): LiveZone[] =>
    [...(c.erase ? [{ mask: c.erase, start: c.inS, end: c.outS }] : []), ...(c.erases ?? [])]
      .filter((z) => z.end > c.inS + 0.001 && z.start < c.outS - 0.001)
      .map((z) => ({ ...z, start: Math.max(z.start, c.inS), end: Math.min(z.end, c.outS) }));
  const setZones = (c: TClip, z: LiveZone[]) => update(c.uid, { erase: null, erases: z.map((x) => ({ ...x, start: Math.round(x.start * 1000) / 1000, end: Math.round(x.end * 1000) / 1000 })) });
  /** Instant affiché, en secondes de la vidéo source du clip. */
  const srcTime = (c: TClip) => Math.max(c.inS, Math.min(c.outS, videoRef.current?.currentTime ?? c.inS));
  const liveZones = useCallback((): LiveZone[] => {
    const loc = locate(headRef.current);
    const c = loc ? clipsRef.current[loc.index] : null;
    if (!c || !loc || erasing) return [];
    // Gommes qui traversent : ramenées au temps de la vidéo du morceau affiché.
    const g = gErasesRef.current
      .map((z) => ({ mask: z.mask, start: c.inS + (z.start - loc.start) * c.speed, end: c.inS + (z.end - loc.start) * c.speed }))
      .filter((z) => z.end > c.inS && z.start < c.outS);
    return [...zonesOf(c), ...g];
  }, [erasing]);
  const showErase = async (mask: string) => {
    const v = videoRef.current;
    if (!v) return;
    const frame = await grabFrame(v, out.w, out.h, fit, padColor);
    const img = await api.erasePreview(frame, mask);
    setEraseShot((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(img);
    });
  };
  /** Enregistre la peinture. `next` : la zone s'arrête un pas plus loin, le curseur avance et on repeint la suite. */
  const applyErase = async (c: TClip, next: boolean) => {
    const h = eraserRef.current;
    if (!h || !erasing) return;
    setEraseBusy(true);
    try {
      const zones = zonesOf(c);
      const t = srcTime(c);
      if (h.isEmpty()) {
        if (erasing.index !== null) setZones(c, zones.filter((_, n) => n !== erasing.index));
        setErasing(null);
        return;
      }
      const { file } = await api.saveEraseMask(await h.toMask());
      if (erasing.index !== null && !next) {
        setZones(c, zones.map((z, n) => (n === erasing.index ? { ...z, mask: file } : z)));
        setErasing(null);
        notify("Zone retouchée.");
        return;
      }
      const end = next ? Math.min(c.outS, t + eraseStep) : c.outS;
      const added = { mask: file, start: t, end };
      const list = erasing.index !== null ? zones.map((z, n) => (n === erasing.index ? { ...added, start: z.start } : z)) : [...zones, added];
      setZones(c, list);
      if (next && end < c.outS - 0.01) {
        // On avance d'un pas et on repart de la même peinture, à corriger si l'élément a bougé.
        goTo(selStart + (end - c.inS) / c.speed);
        setErasing({ index: null, base: file });
        notify("Zone enregistrée. Ajuste la peinture pour la suite, puis continue.");
      } else {
        setErasing(null);
        notify(next ? "Fin du morceau atteinte." : "Zone enregistrée jusqu'à la fin de ce morceau. Règle sa fin avec « Finit ici » si besoin.");
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setEraseBusy(false);
    }
  };
  // Un texte « sur toute la vidéo » suit la durée du montage.
  useEffect(() => {
    if (total <= 0) return;
    if (texts.some((t) => t.full && (t.start !== 0 || Math.abs(t.end - total) > 0.05))) setTexts((list) => list.map((t) => (t.full ? { ...t, start: 0, end: Math.round(total * 10) / 10 } : t)));
  }, [total, texts]);
  // Déplacer un texte sur l'aperçu, ou le grossir en tirant son point vert.
  const dragText = (e: React.PointerEvent<HTMLElement>, t: TextItem, mode: "move" | "size") => {
    e.preventDefault();
    e.stopPropagation();
    const box = (e.currentTarget.closest("[data-preview]") as HTMLElement | null)?.getBoundingClientRect();
    if (!box) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / box.width;
      const dy = (ev.clientY - sy) / box.height;
      setTexts((list) => list.map((x) => (x.id !== t.id ? x : mode === "move" ? { ...x, x: clamp(t.x + dx, 0.02, 0.98), y: clamp(t.y + dy, 0.02, 0.98) } : { ...x, size: Math.round(clamp(t.size * (1 + (dx + dy) * 2), 14, 400)) })));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    setSelText(t.id);
    setTool("texts");
    setPicked({ kind: "text", id: t.id, label: `le texte « ${t.text.split("\n")[0].slice(0, 30)} »` });
  };
  const updateText = (id: string, patch: Partial<TextItem>) => setTexts((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  // Aperçu des sous-titres et textes au temps courant.
  const activeCue = cues.find((c) => head >= c.start && head <= c.end);
  const activeTexts = texts.filter((t) => head >= t.start && head <= t.end);
  const activeOverlays = overlays.filter((o) => head >= o.start && head <= o.end);
  // Un élément « sur toute la vidéo » (logo, marque) suit la durée du montage quand on ajoute ou coupe des clips.
  useEffect(() => {
    if (total <= 0) return;
    if (overlays.some((o) => o.full && (o.start !== 0 || Math.abs(o.end - total) > 0.05))) setOverlays((list) => list.map((o) => (o.full ? { ...o, start: 0, end: Math.round(total * 10) / 10 } : o)));
  }, [total, overlays]);
  // Déplacer ou redimensionner un élément directement sur l'aperçu, à la souris ou au doigt.
  const [selOverlay, setSelOverlay] = useState("");
  const dragOverlay = (e: React.PointerEvent<HTMLElement>, o: Overlay, mode: "move" | "size" | "width" | "height") => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget.closest("[data-overlay]") as HTMLElement | null;
    const box = (e.currentTarget.closest("[data-preview]") as HTMLElement | null)?.getBoundingClientRect();
    if (!box || !el) return;
    const sx = e.clientX;
    const sy = e.clientY;
    // Hauteur affichée au départ, en fraction de l'aperçu : sert quand on passe en taille libre.
    const h0 = o.h ?? el.getBoundingClientRect().height / box.height;
    const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / box.width;
      const dy = (ev.clientY - sy) / box.height;
      setOverlays((list) =>
        list.map((x) => {
          if (x.id !== o.id) return x;
          if (mode === "move") return { ...x, x: clamp(o.x + dx, 0, 0.98), y: clamp(o.y + dy, 0, 0.98) };
          if (mode === "width") return { ...x, w: clamp(o.w + dx, 0.05, 1), h: h0 };
          if (mode === "height") return { ...x, h: clamp(h0 + dy, 0.03, 1) };
          const k = clamp(o.w + dx, 0.05, 1) / o.w;
          return { ...x, w: o.w * k, ...(o.h ? { h: clamp(o.h * k, 0.03, 1) } : {}) };
        }),
      );
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    setSelOverlay(o.id);
    setTool("layers");
    setPicked({ kind: "overlay", id: o.id, label: o.kind === "image" ? `l'image ${o.file ?? ""}` : "la vidéo incrustée" });
  };
  const lanes: Lane[] = (() => {
    const out: Lane[] = [];
    texts.forEach((t) =>
      out.push({ key: `t${t.id}`, label: `🔤 ${t.text.split("\n")[0] || "Texte"}`, color: "bg-sky-400", start: t.start, end: t.end, active: picked?.kind === "text" && picked.id === t.id, set: (a, b) => updateText(t.id, { start: a, end: b, full: false }), pick: () => { setSelText(t.id); setTool("texts"); setPicked({ kind: "text", id: t.id, label: `le texte « ${t.text.split("\n")[0].slice(0, 30)} »` }); } }),
    );
    overlays.forEach((o) =>
      out.push({ key: `o${o.id}`, label: o.kind === "image" ? `🏷️ ${(o.file ?? "image").replace(/\.[^.]+$/, "")}` : "🎞️ Vidéo incrustée", color: "bg-violet-400", start: o.start, end: o.end, active: picked?.kind === "overlay" && picked.id === o.id, set: (a, b) => setOverlays((list) => list.map((x) => (x.id === o.id ? { ...x, start: a, end: b, full: false } : x))), pick: () => { setSelOverlay(o.id); setTool("layers"); setPicked({ kind: "overlay", id: o.id, label: o.kind === "image" ? `l'image ${o.file ?? ""}` : "la vidéo incrustée" }); } }),
    );
    let acc = 0;
    clips.forEach((c) => {
      const cs = acc;
      acc += clipLen(c);
      const zones = zonesOf(c);
      zones.forEach((z, n) =>
        out.push({
          key: `g${c.uid}${n}`,
          label: `🧽 Gomme ${n + 1}`,
          color: "bg-red-400",
          start: cs + (z.start - c.inS) / c.speed,
          end: cs + (z.end - c.inS) / c.speed,
          min: 0,
          max: total,
          active: picked?.kind === "zone" && picked.id === c.uid && picked.n === n,
          // Dans son morceau : bornes en temps de la vidéo source. Étirée ou glissée au-delà du morceau : elle devient
          // une gomme qui traverse les morceaux (même masque), en temps du montage.
          set: (a, b) => {
            const key = `${c.uid}:${n}`;
            const gid = convertedZones.current.get(key);
            if (gid) return setGErases((gs) => gs.map((g) => (g.id === gid ? { ...g, start: a, end: b } : g)));
            if (a < cs - 0.01 || b > cs + clipLen(c) + 0.01) {
              const id = uid();
              convertedZones.current.set(key, id);
              setGErases((gs) => [...gs, { id, mask: zones[n].mask, start: a, end: b }]);
              setZones(c, zones.filter((_, m) => m !== n));
              setPicked({ kind: "gzone", id, label: "la gomme qui traverse les morceaux" });
              notify("La gomme déborde du morceau : elle traverse maintenant les morceaux (même zone effacée).");
              return;
            }
            setZones(c, zones.map((x, m) => (m === n ? { ...x, start: c.inS + (a - cs) * c.speed, end: c.inS + (b - cs) * c.speed } : x)));
          },
          pick: () => { setSel(c.uid); setTool("clip"); setPicked({ kind: "zone", id: c.uid, n, label: `la zone de gomme ${n + 1}` }); },
        }),
      );
    });
    gErases.forEach((g, n) =>
      out.push({
        key: `G${g.id}`,
        label: `🧽 Gomme ↔ ${n + 1}`,
        color: "bg-red-500",
        start: g.start,
        end: g.end,
        active: picked?.kind === "gzone" && picked.id === g.id,
        set: (a, b) => setGErases((gs) => gs.map((x) => (x.id === g.id ? { ...x, start: a, end: b } : x))),
        pick: () => setPicked({ kind: "gzone", id: g.id, label: `la gomme ↔ ${n + 1} (traverse les morceaux)` }),
      }),
    );
    for (const x of sounds) {
      const s0 = x.start;
      const len0 = x.outS - x.inS;
      const e0 = s0 + len0;
      const in0 = x.inS;
      const out0 = x.outS;
      out.push({
        key: `s${x.id}`,
        label: `🔊 ${x.name}`,
        color: "bg-emerald-400",
        start: s0,
        end: e0,
        // Son seul : la piste peut s'allonger. Avec des vidéos : jusqu'à la fin du montage.
        max: audioOnly ? e0 + (x.durationS - out0) + 600 : undefined,
        active: picked?.kind === "sound" && picked.id === x.id,
        set: (a, b) =>
          updateSound(
            x.id,
            a === s0
              ? { outS: Math.max(in0 + 0.1, Math.min(x.durationS, in0 + (b - a))) } // bord droit : la fin du son
              : b === e0
                ? (() => {
                    const ni = Math.max(0, Math.min(out0 - 0.1, in0 + (a - s0))); // bord gauche : le début du son
                    return { inS: ni, start: Math.max(0, s0 + (ni - in0)) };
                  })()
                : { start: a }, // glisser : déplacer
          ),
        pick: () => { setTool("music"); setPicked({ kind: "sound", id: x.id, label: `le son « ${x.name.slice(0, 30)} »` }); },
      });
    }
    if (audioOnly && hasMusic)
      out.push({
        key: "music",
        label: `🎵 ${musicSel.replace(/\.[^.]+$/, "")} (${fmtS(musicOpts.startS)} → ${fmtS(musicOpts.startS + musicLen)})`,
        color: "bg-fuchsia-400",
        start: 0,
        end: musicLen,
        max: Math.max(0.1, musicDur - musicOpts.startS),
        active: picked?.kind === "music",
        // Tirer le bord gauche coupe le début du morceau, le bord droit coupe la fin.
        set: (a, b) => setMusicOpts((o) => ({ ...o, startS: Math.round((o.startS + a) * 100) / 100, lenS: Math.round((b - a) * 100) / 100 })),
        pick: () => { setTool("music"); setPicked({ kind: "music", id: "music", label: "la musique" }); },
      });
    else if (musicSel && total > 0 && clips.length) out.push({ key: "music", label: `🎵 ${musicSel.replace(/\.[^.]+$/, "")}`, color: "bg-fuchsia-400", start: 0, end: total, fixed: true, active: picked?.kind === "music", set: () => {}, pick: () => { setTool("music"); setPicked({ kind: "music", id: "music", label: "la musique" }); } });
    return out;
  })();
  const stickerUrl = (file?: string) => `/public/stickers/${encodeURIComponent(file ?? "")}`;
  const pipSources: { label: string; source: ClipSource; durationS: number | null }[] = [
    ...(sources?.videos ?? []).map((v) => ({ label: v.name, source: { kind: "video" as const, id: v.id }, durationS: v.durationS })),
    ...(sources?.captures ?? []).map((c) => ({ label: `Enregistrement : ${c.name}`, source: { kind: "capture" as const, id: c.id }, durationS: c.durationS as number | null })),
    ...(sources?.renders ?? []).map((r) => ({ label: r.name, source: { kind: "render" as const, id: r.id }, durationS: null as number | null })),
  ];
  const previewScale = 420 / 1920;

  // Aperçu en direct des effets du clip courant (approximation CSS de ce que fera l'export).
  const live = (() => {
    const loc = locate(head);
    const c = loc ? clips[loc.index] : null;
    if (!c) return { filter: "", transform: "", opacity: 1, vignette: false, letterbox: false, pixelate: false, clipPath: "", borderRadius: "" };
    const span = Math.max(0.05, c.outS - c.inS);
    const p = Math.max(0, Math.min(1, (loc!.local - c.inS) / span));
    const local = loc!.local - c.inS;
    const remaining = c.outS - loc!.local;
    const f: string[] = [];
    let transform = "";
    let opacity = 1;
    for (const e of c.effects) {
      if (e === "bw") f.push("grayscale(1)");
      if (e === "sepia") f.push("sepia(1)");
      if (e === "vintage") f.push("sepia(.45) contrast(1.1) saturate(.85) brightness(.95)");
      if (e === "cinematic") f.push("contrast(1.12) saturate(1.05) hue-rotate(-6deg)");
      if (e === "warm") f.push("sepia(.25) saturate(1.2)");
      if (e === "cold") f.push("hue-rotate(18deg) saturate(.9)");
      if (e === "punch") f.push("contrast(1.18) saturate(1.25)");
      if (e === "contrast-hard") f.push("contrast(1.4) brightness(.97) saturate(.9)");
      if (e === "invert") f.push("invert(1)");
      if (e === "blur") f.push("blur(5px)");
      if (e === "glow") f.push("brightness(1.12) contrast(1.05) saturate(1.1)");
      if (e === "dream") f.push("saturate(1.15) brightness(1.08) blur(0.6px)");
      if (e === "sharpen") f.push("contrast(1.06)");
      if (e === "mirror") transform += " scaleX(-1)";
      if (e === "zoom-in") transform += ` scale(${(1 + 0.25 * p).toFixed(3)})`;
      if (e === "zoom-out") transform += ` scale(${(1.25 - 0.25 * p).toFixed(3)})`;
      if (e === "shake") transform += ` translate(${(Math.sin(head * 37) * 1.2).toFixed(2)}%, ${(Math.cos(head * 29) * 1.2).toFixed(2)}%) scale(1.06)`;
      if (e === "fade-in" && local < 0.35) opacity = Math.min(opacity, local / 0.35);
      if (e === "fade-out" && remaining < 0.35) opacity = Math.min(opacity, Math.max(0, remaining / 0.35));
    }
    for (const e of c.effects) {
      if (e === "teal-orange") f.push("contrast(1.08) saturate(1.1) sepia(.15) hue-rotate(-10deg)");
      if (e === "noir") f.push("grayscale(1) contrast(1.35) brightness(.95)");
      if (e === "pastel") f.push("contrast(.9) brightness(1.06) saturate(.8)");
      if (e === "faded") f.push("contrast(.85) saturate(.75) brightness(1.04)");
      if (e === "vivid") f.push("saturate(1.6) contrast(1.12)");
      if (e === "matte") f.push("contrast(.88) saturate(.9) brightness(1.05)");
      if (e === "neon") f.push("saturate(1.8) contrast(1.2) hue-rotate(12deg)");
      if (e === "old-film") f.push("grayscale(.88) sepia(.3) contrast(1.1)");
      if (e === "vhs") f.push("saturate(1.25) contrast(.95) blur(0.7px)");
      if (e === "spin") transform += ` rotate(${((local / Math.max(0.5, span / c.speed)) * 360).toFixed(1)}deg)`;
    }
    const adj = c.adjust;
    if (adj) {
      if (adj.brightness) f.push(`brightness(${(1 + adj.brightness).toFixed(3)})`);
      if (adj.contrast !== undefined && adj.contrast !== 1) f.push(`contrast(${adj.contrast.toFixed(3)})`);
      if (adj.saturation !== undefined && adj.saturation !== 1) f.push(`saturate(${adj.saturation.toFixed(3)})`);
      if (adj.gamma !== undefined && adj.gamma !== 1) f.push(`brightness(${Math.pow(adj.gamma, 0.5).toFixed(3)})`);
      if (adj.temperature) f.push(adj.temperature > 0 ? `sepia(${(adj.temperature * 0.5).toFixed(3)}) saturate(${(1 + adj.temperature * 0.3).toFixed(3)})` : `hue-rotate(${(adj.temperature * 25).toFixed(1)}deg) saturate(${(1 + adj.temperature * 0.15).toFixed(3)})`);
      if (adj.hue) f.push(`hue-rotate(${adj.hue}deg)`);
      if (adj.sharpen && adj.sharpen > 0) f.push(`contrast(${(1 + adj.sharpen * 0.05).toFixed(3)})`);
      if (adj.opacity !== undefined && adj.opacity < 1) opacity = Math.min(opacity, adj.opacity);
    }
    if (c.rotate) transform += ` rotate(${c.rotate}deg)`;
    if (c.flipH) transform += " scaleX(-1)";
    if (c.flipV) transform += " scaleY(-1)";
    if (c.zoom && (c.zoom.start !== 1 || c.zoom.end !== 1)) {
      const zz = c.zoom.start + (c.zoom.end - c.zoom.start) * p;
      const tx = (0.5 - c.zoom.x) * (zz - 1) * 100;
      const ty = (0.5 - c.zoom.y) * (zz - 1) * 100;
      transform += ` translate(${tx.toFixed(2)}%, ${ty.toFixed(2)}%) scale(${zz.toFixed(3)})`;
    }
    let clipPath = "";
    let borderRadius = "";
    if (c.mask === "circle") clipPath = "circle(50% at 50% 50%)";
    else if (c.mask === "rounded") borderRadius = "12%";
    else if (c.mask === "diamond") clipPath = "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)";
    else if (c.mask === "star") clipPath = "polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)";
    else if (c.mask === "heart") clipPath = "polygon(50% 95%, 15% 60%, 5% 40%, 10% 20%, 25% 10%, 40% 15%, 50% 28%, 60% 15%, 75% 10%, 90% 20%, 95% 40%, 85% 60%)";
    const flash = c.effects.includes("flash") && local < 0.25 ? 1 - local / 0.25 : 0;
    return { filter: f.join(" "), transform: transform.trim(), opacity, flash, vignette: c.effects.includes("vignette"), letterbox: c.effects.includes("letterbox"), pixelate: c.effects.includes("pixelate"), clipPath, borderRadius };
  })();

  type LibItem = { id: string; name: string; durationS: number | null; cover: string | null; url: string; views?: number; postedAt?: number | null };
  const lib: LibItem[] = !sources
    ? []
    : libTab === "videos"
      ? sources.videos
          .filter((v) => !q || v.name.toLowerCase().includes(q.toLowerCase()))
          .filter((v) => !libFollowed || v.followed)
          .filter((v) => !libFav || v.favorite)
          .filter((v) => !libImported || v.imported)
          .sort((a, b) =>
            libSort === "views" ? b.views - a.views : libSort === "duration" ? (b.durationS ?? 0) - (a.durationS ?? 0) : libSort === "name" ? a.handle.localeCompare(b.handle) : (b.postedAt ?? 0) - (a.postedAt ?? 0),
          )
      : libTab === "captures"
        ? sources.captures.filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase())).map((c) => ({ ...c, cover: null }))
        : libTab === "renders"
          ? sources.renders.filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase())).map((r) => ({ ...r, durationS: null, cover: null }))
          : [];
  const removeFromLib = async (src: ClipSource, label: string) => {
    if (!confirm(`Supprimer « ${label} » de Rehook ?`)) return;
    try {
      if (src.kind === "video") await api.deleteVideo(Number(src.id));
      else if (src.kind === "capture") await api.deleteCapture(src.id);
      else await api.deleteJob(Number(src.id));
      await loadSources();
      notify("Supprimé");
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const toolBtn = (k: typeof tool, label: string) => (
    <button key={k} onClick={() => setTool(k)} className={`rounded-lg px-3 py-1.5 text-xs ${tool === k ? "bg-zinc-100 text-black" : "border border-zinc-700 hover:bg-zinc-800"}`}>
      {label}
    </button>
  );

  return (
    <div className="my-4 grid gap-4 xl:grid-cols-[300px_1fr]">
      {publish ? <PublishPanel source={publish.source} title={publish.title} onClose={() => setPublish(null)} notify={notify} /> : null}
      {/* Chutier */}
      <div className="min-w-0 space-y-2 rounded-xl border border-zinc-800 p-3">
        <div className="flex flex-wrap gap-1 text-xs">
          {(["videos", "captures", "renders", "music"] as const).map((t) => (
            <button key={t} onClick={() => setLibTab(t)} className={`rounded-lg px-2 py-1 ${libTab === t ? "bg-zinc-100 text-black" : "border border-zinc-700 hover:bg-zinc-800"}`}>
              {t === "videos" ? "Vidéos" : t === "captures" ? "Enregistrements" : t === "renders" ? "Recréations" : "🎵 Musiques"}
            </button>
          ))}
        </div>
        {libTab === "music" ? (
          <>
            <label className="block cursor-pointer rounded-lg border border-dashed border-zinc-700 p-2 text-center text-xs text-zinc-400 hover:bg-zinc-800">
              {musicBusy ? "Traitement…" : "+ Importer une musique (mp3, wav, m4a…)"}
              <input type="file" accept="audio/*,video/*" className="hidden" disabled={musicBusy} onChange={(e) => e.target.files?.[0] && uploadMusic(e.target.files[0])} />
            </label>
            <ul className="scrollbar-thin max-h-[520px] space-y-1 overflow-y-auto text-sm">
              {music.map((m) => (
                <li key={m.file} draggable onDragStart={(e) => { e.dataTransfer.setData("application/rehook-music", m.file); e.dataTransfer.effectAllowed = "copy"; }} onDoubleClick={() => addSound(m.file)} title="Glisse vers la timeline ou double-clic : le son se pose sur la piste son. « Fond » : musique sous tout le montage." className={`flex cursor-grab flex-wrap items-center gap-2 rounded-lg border p-1.5 ${musicSel === m.file ? "border-green-500" : "border-zinc-800"}`}>
                  <div className="min-w-0 basis-full">
                    <div className="truncate" title={m.name}>{m.name}</div>
                    <div className="text-xs text-zinc-500">{m.durationS ? fmtDuration(m.durationS) : ""}</div>
                  </div>
                  <audio src={m.url} controls className="h-7 w-28" preload="none" />
                  <button onClick={() => { setMusicSel(m.file); setTool("music"); }} title="Musique de fond, sous tout le montage" className="rounded-lg bg-green-500 px-2 py-1 text-xs font-semibold text-black hover:bg-green-400">Fond</button>
                  <button onClick={() => addSound(m.file)} title="Pose ce son sur la piste son, à la barre rouge (il se déplace et s'étire librement)" className="rounded-lg border border-emerald-500 px-2 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-950">+ Son</button>
                  <button onClick={() => confirm(`Supprimer « ${m.name} » ?`) && api.deleteMusic(m.file).then(loadMusic)} className="text-xs text-red-300 hover:underline">✕</button>
                </li>
              ))}
              {!music.length ? <li className="p-3 text-center text-xs text-zinc-500">Aucune musique. Importe un fichier, ou extrais le son d'un clip (outil Clip).</li> : null}
            </ul>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrer" className={inputCls + " min-w-24 flex-1"} />
              {libTab === "videos" ? (
                <select value={libSort} onChange={(e) => setLibSort(e.target.value as typeof libSort)} className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-2 text-xs" title="Trier">
                  <option value="recent">Récentes</option>
                  <option value="views">Plus vues</option>
                  <option value="duration">Plus longues</option>
                  <option value="name">Par compte</option>
                </select>
              ) : null}
              <button onClick={() => setLibBig(!libBig)} className={`rounded-lg border px-2 py-2 text-xs ${libBig ? "border-green-500 text-green-300" : "border-zinc-700 hover:bg-zinc-800"}`} title="Grandes vignettes">🔍</button>
            </div>
            {libTab === "videos" ? (
              <div className="flex gap-2 text-xs text-zinc-400">
                <label className="flex items-center gap-1"><input type="checkbox" checked={libImported} onChange={(e) => setLibImported(e.target.checked)} className="accent-green-500" /> Importées</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={libFollowed} onChange={(e) => setLibFollowed(e.target.checked)} className="accent-green-500" /> Comptes suivis</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={libFav} onChange={(e) => setLibFav(e.target.checked)} className="accent-green-500" /> ⭐ Favoris</label>
                <span className="ml-auto">{lib.length}</span>
              </div>
            ) : null}
            <div className="flex gap-1">
              <input value={urlImport} onChange={(e) => setUrlImport(e.target.value)} onKeyDown={(e) => e.key === "Enter" && importFromUrl()} placeholder="Lien TikTok à mettre dans le montage" className={inputCls + " flex-1 text-xs"} disabled={uploading} />
              <button onClick={importFromUrl} disabled={uploading || !urlImport.trim()} className="rounded-lg bg-green-500 px-2 py-1 text-xs font-semibold text-black hover:bg-green-400 disabled:opacity-50" title="Télécharge la vidéo TikTok et l'ajoute à la timeline">{uploading ? "…" : "+ URL"}</button>
            </div>
            <label className="block cursor-pointer rounded-lg border border-dashed border-zinc-700 p-2 text-center text-xs text-zinc-400 hover:bg-zinc-800">
              {uploading ? "Import en cours…" : "+ Importer une vidéo (PC ou téléphone)"}
              <input type="file" accept="video/*" className="hidden" disabled={uploading} onChange={(e) => e.target.files?.[0] && uploadVideo(e.target.files[0])} />
            </label>
            <ul className={`scrollbar-thin max-h-[60vh] overflow-y-auto text-sm ${libBig ? "grid grid-cols-2 gap-2" : "space-y-1"}`}>
              {lib.map((s) => {
                const src: ClipSource = { kind: libTab === "videos" ? "video" : libTab === "captures" ? "capture" : "render", id: s.id };
                const thumb = s.cover ?? (src.kind !== "video" ? api.thumbsUrl(src) : null);
                return (
                  <li
                    key={s.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("application/rehook-clip", JSON.stringify({ src, name: s.name, url: s.url, durationS: s.durationS }))}
                    onDoubleClick={() => add(src, s.name, s.url, s.durationS)}
                    className={`cursor-grab rounded-lg border border-zinc-800 p-1.5 hover:border-zinc-600 ${libBig ? "" : "flex items-center gap-2"}`}
                    title="Double-clic ou glisser vers la timeline"
                  >
                    {thumb ? (
                      <img src={thumb} alt="" className={libBig ? "mb-1 h-40 w-full rounded object-cover" : "h-16 w-11 rounded object-cover"} loading="lazy" />
                    ) : (
                      <span className={`grid place-items-center rounded bg-zinc-800 text-xs ${libBig ? "mb-1 h-40 w-full" : "h-16 w-11"}`}>🎞</span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate" title={s.name}>{s.name}</div>
                      <div className="text-xs text-zinc-500">
                        {s.durationS ? fmtDuration(s.durationS) : ""}
                        {typeof s.views === "number" && s.views > 0 ? ` · ${fmtNum(s.views)} vues` : ""}
                      </div>
                      <div className="mt-1 flex gap-1">
                        <button onClick={() => add(src, s.name, s.url, s.durationS)} className="rounded-lg bg-green-500 px-2 py-0.5 text-xs font-semibold text-black hover:bg-green-400">+ Ajouter</button>
                        <button onClick={() => removeFromLib(src, s.name)} className="rounded-lg border border-red-900 px-2 py-0.5 text-xs text-red-300 hover:bg-red-950" title="Supprimer de Rehook">🗑</button>
                      </div>
                    </div>
                  </li>
                );
              })}
              {!lib.length ? <li className="p-3 text-center text-xs text-zinc-500">Rien ici pour l'instant.</li> : null}
            </ul>
          </>
        )}
      </div>

      {/* Aperçu, timeline, outils */}
      <div className="min-w-0 space-y-3">
        <div className={`grid gap-3 ${bigPreview || out.w > out.h ? "" : "lg:grid-cols-[auto_1fr]"}`}>
          {/* Écran large : l'aperçu reste collé en haut quand on descend dans les réglages. */}
          <div className={`lg:sticky lg:top-0 lg:z-10 lg:bg-[#0b0b10] lg:py-1 ${out.w > out.h ? "" : "self-start"}`}>
          <div data-preview className="relative mx-auto max-w-full [container-type:size] rounded-xl border border-zinc-800 bg-black" style={out.w > out.h ? { width: "100%", maxWidth: `calc(${bigPreview ? 78 : 34}vh * ${out.w / out.h})`, aspectRatio: `${out.w} / ${out.h}` } : { height: bigPreview ? "78vh" : 420, maxHeight: bigPreview ? "78vh" : "52vh", aspectRatio: `${out.w} / ${out.h}` }} onDoubleClick={() => setBigPreview(!bigPreview)} title="Double-clic : agrandir ou réduire">
            <video
              ref={videoRef}
              playsInline
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (!autoOut || clips.length !== 1 || !v.videoWidth || !v.videoHeight) return;
                const r = v.videoWidth / v.videoHeight;
                const next = r > 1.2 ? { w: 1920, h: 1080 } : r < 0.8 ? { w: 1080, h: 1920 } : { w: 1080, h: 1080 };
                if (next.w !== out.w || next.h !== out.h) setOut(next);
              }}
              className="h-full w-full rounded-xl"
              style={{ objectFit: fit, filter: live.filter || undefined, transform: live.transform || undefined, opacity: live.opacity, imageRendering: live.pixelate ? "pixelated" : undefined, clipPath: live.clipPath || undefined, borderRadius: live.borderRadius || undefined, backgroundColor: fit === "contain" ? padColor : undefined }}
            />
            {waitingDl.length ? (
              <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-xl bg-black/80 p-4 text-center text-sm text-zinc-200">
                {waitingDl.map(([id, s]) => {
                  const name = clips.find((c) => c.source.kind === "video" && c.source.id === id)?.name ?? "la vidéo";
                  return s.error ? (
                    <div key={id} className="text-red-300">Impossible de télécharger « {name} » : {s.error}</div>
                  ) : (
                    <div key={id} className="w-full max-w-sm">
                      <div>Téléchargement de « {name} »{s.pct != null ? ` : ${s.pct} %` : "…"}</div>
                      <div className="mt-1 h-2 overflow-hidden rounded bg-zinc-800"><div className="h-full bg-red-500 transition-all" style={{ width: `${s.pct ?? 2}%` }} /></div>
                      <div className="mt-1 text-xs text-zinc-400">Une vidéo longue peut prendre plusieurs minutes. Tu peux continuer à préparer le montage, l'aperçu s'affiche dès que c'est fini.</div>
                    </div>
                  );
                })}
              </div>
            ) : null}
            {/* La gomme agit sur la vidéo : son calque est juste au-dessus d'elle, sous les logos, images et textes ajoutés. */}
            <EraseLive video={videoRef} zones={liveZones} W={out.w} H={out.h} fit={fit} />
            {activeOverlays.map((o) =>
              o.kind === "image" ? (
                <div
                  key={o.id}
                  data-overlay
                  onPointerDown={(e) => dragOverlay(e, o, "move")}
                  onDoubleClick={(e) => e.stopPropagation()}
                  title="Glisse pour déplacer. Coin : agrandir. Bords : largeur ou hauteur libre."
                  className={`group absolute cursor-move touch-none select-none outline-1 outline-dashed ${selOverlay === o.id ? "outline-green-400" : "outline-transparent hover:outline-green-400"}`}
                  style={{ left: `${o.x * 100}%`, top: `${o.y * 100}%`, width: `${o.w * 100}%`, height: o.h ? `${o.h * 100}%` : undefined, opacity: o.opacity ?? 1, transform: o.rotate ? `rotate(${o.rotate}deg)` : undefined }}
                >
                  <div
                    className="h-full w-full overflow-hidden"
                    style={{
                      boxSizing: "border-box",
                      background: o.border ? o.border.color : undefined,
                      padding: o.border ? `${o.border.size * o.w * 100}%` : undefined,
                      borderRadius: o.shape === "circle" ? "50%" : o.shape === "rounded" ? "12%" : undefined,
                      aspectRatio: o.shape === "circle" && !o.h ? "1" : undefined,
                    }}
                  >
                    <div className="h-full w-full" style={{ boxSizing: "border-box", background: o.bg ? o.bg.color : undefined, padding: o.bg ? `${o.bg.pad * o.w * 100}%` : undefined }}>
                      <KeyedImg src={stickerUrl(o.file)} removeBg={o.removeBg ?? null} style={{ display: "block", width: "100%", height: o.h || o.shape === "circle" ? "100%" : undefined, objectFit: o.shape === "circle" && !o.h ? "cover" : "fill", transform: `scale(${o.flipH ? -1 : 1}, ${o.flipV ? -1 : 1})` }} />
                    </div>
                  </div>
                  {(
                    [
                      ["size", "-bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full"],
                      ["width", "-right-1.5 top-1/2 h-6 w-3 -translate-y-1/2 cursor-ew-resize rounded"],
                      ["height", "-bottom-1.5 left-1/2 h-3 w-6 -translate-x-1/2 cursor-ns-resize rounded"],
                    ] as const
                  ).map(([mode, cls]) => (
                    <span key={mode} onPointerDown={(e) => dragOverlay(e, o, mode)} className={`absolute border-2 border-black bg-green-400 ${cls} ${selOverlay === o.id ? "" : "opacity-0 group-hover:opacity-100"}`} />
                  ))}
                </div>
              ) : (
                <div
                  key={o.id}
                  className="pointer-events-none absolute grid place-items-center border border-dashed border-green-400/70 bg-black/40 text-[10px] text-green-200"
                  style={{ left: `${o.x * 100}%`, top: `${o.y * 100}%`, width: `${o.w * 100}%`, aspectRatio: o.shape === "circle" ? "1" : "9 / 16", opacity: o.opacity ?? 1, borderRadius: o.shape === "circle" ? "50%" : o.shape === "rounded" ? "12%" : undefined }}
                >
                  vidéo incrustée (export)
                </div>
              ),
            )}
            {erasing && selected ? <EraserCanvas ref={eraserRef} w={Math.round(out.w / 2)} h={Math.round(out.h / 2)} brush={brush} baseUrl={erasing.base ? `/public/masks/${erasing.base}` : null} /> : null}
            {eraseShot && !erasing ? (
              <div className="absolute inset-0 z-20" onDoubleClick={(e) => e.stopPropagation()}>
                <img src={eraseShot} alt="" className="h-full w-full rounded-xl object-fill" />
                <button onClick={() => setEraseShot(null)} className="absolute right-2 top-2 rounded-lg bg-black/80 px-2 py-1 text-xs text-white">Fermer l'aperçu ✕</button>
                <span className="absolute bottom-2 left-2 rounded bg-black/70 px-2 py-0.5 text-[11px] text-zinc-200">Résultat de la gomme sur cette image</span>
              </div>
            ) : null}
            {live.vignette ? <div className="pointer-events-none absolute inset-0 rounded-xl" style={{ background: "radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,0.75) 100%)" }} /> : null}
            {live.letterbox ? (
              <>
                <div className="pointer-events-none absolute left-0 top-0 h-[10%] w-full bg-black" />
                <div className="pointer-events-none absolute bottom-0 left-0 h-[10%] w-full bg-black" />
              </>
            ) : null}
            {live.flash ? <div className="pointer-events-none absolute inset-0 rounded-xl bg-white" style={{ opacity: live.flash }} /> : null}
            <audio ref={musicRef} src={musicSel ? music.find((m) => m.file === musicSel)?.url : undefined} loop />
            {sounds.map((x) => (
              <audio key={x.id} ref={(el) => { if (el) soundEls.current.set(x.id, el); else soundEls.current.delete(x.id); }} src={x.url} preload="auto" />
            ))}
            {activeCue ? (
              <div
                className="pointer-events-none absolute left-2 right-2 flex flex-wrap justify-center gap-x-1 text-center font-bold uppercase leading-tight"
                style={{
                  fontFamily: `"${style.font}", Anton, Impact, sans-serif`,
                  fontSize: style.size * previewScale * (out.h / 1920) * (1920 / out.h),
                  bottom: style.y === undefined && style.position === "bottom" ? 420 * previewScale : undefined,
                  top: style.y !== undefined ? `${style.y * 100}%` : style.position === "top" ? 260 * previewScale : style.position === "center" ? "45%" : undefined,
                  transform: style.y !== undefined ? "translateY(-50%)" : undefined,
                  textShadow: "0 0 6px #000, 0 2px 0 #000",
                  background: style.box ? "rgba(0,0,0,0.5)" : undefined,
                }}
              >
                {(activeCue.words.length ? activeCue.words : activeCue.text.split(/\s+/).map((t) => ({ text: t, start: activeCue.start, end: activeCue.end }))).map((w, i) => (
                  (() => {
                    const active = style.mode === "karaoke" && head >= w.start && head <= w.end + 0.05;
                    const box = active && style.animation === "box";
                    return (
                      <span
                        key={i}
                        style={{
                          color: box ? "#101010" : active ? style.highlight : style.color,
                          background: box ? style.highlight : undefined,
                          borderRadius: box ? 6 : undefined,
                          padding: box ? "0 4px" : undefined,
                          display: "inline-block",
                          transform: active && (style.animation === "pop" || style.animation === "bounce") ? "scale(1.18)" : undefined,
                          transition: "transform 80ms",
                        }}
                      >
                        {style.uppercase ? w.text.toUpperCase() : w.text}
                      </span>
                    );
                  })()
                ))}
                {style.emojis ? <span>{activeCue.text.match(/(argent|amour|rire|feu|peur|choc|police|maman|papa|chat|chien|secret|regarde)/i) ? "✨" : ""}</span> : null}
              </div>
            ) : null}
            {activeTexts.map((t) => {
              const em = (px: number) => `${(px / 1920) * 100}cqh`;
              const o = t.bg ? 0 : (t.outlineSize ?? 4);
              // L'export mesure la taille sur la hauteur de ligne de la police, pas sur la lettre : même règle ici, pour que l'aperçu soit fidèle.
              const k = FONT_K[t.font] ?? 0.6;
              return (
                <div
                  key={t.id}
                  data-text
                  onPointerDown={(e) => dragText(e, t, "move")}
                  onDoubleClick={(e) => e.stopPropagation()}
                  title="Glisse pour déplacer, tire le point vert pour grossir"
                  className={`group absolute cursor-move touch-none select-none whitespace-pre text-center font-bold outline-1 outline-dashed ${selText === t.id ? "outline-green-400" : "outline-transparent hover:outline-green-400"}`}
                  style={{
                    left: `${t.x * 100}%`,
                    top: `${t.y * 100}%`,
                    transform: `translate(-50%, -50%) rotate(${t.rotate ?? 0}deg)`,
                    fontFamily: `"${t.font || "Anton"}", Impact, sans-serif`,
                    fontStyle: t.italic ? "italic" : undefined,
                    fontSize: em(t.size * k),
                    lineHeight: 1 / k,
                    color: t.color,
                    WebkitTextStroke: o ? `${em(o * 2)} ${t.outlineColor ?? "#000000"}` : undefined,
                    paintOrder: "stroke fill",
                    textShadow: t.shadow === false || t.bg ? undefined : `${em(3)} ${em(3)} 0 rgba(0,0,0,0.75)`,
                    background: t.bg ? `color-mix(in srgb, ${t.bg.color} ${Math.round(t.bg.opacity * 100)}%, transparent)` : undefined,
                    padding: t.bg ? em(t.size * 0.22) : undefined,
                  }}
                >
                  {t.upper ? t.text.toLocaleUpperCase("fr-FR") : t.text}
                  <span onPointerDown={(e) => dragText(e, t, "size")} className={`absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-black bg-green-400 ${selText === t.id ? "" : "opacity-0 group-hover:opacity-100"}`} />
                </div>
              );
            })}
          </div>
          </div>
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-1">
              <select onChange={(e) => { const t = TEMPLATES.find((x) => x.key === e.target.value); if (t) applyTemplate(t); e.target.value = ""; }} defaultValue="" className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs" title="Modèle de montage">
                <option value="">🧩 Modèle…</option>
                {TEMPLATES.map((t) => <option key={t.key} value={t.key} title={t.desc}>{t.label}</option>)}
              </select>
              <button onClick={undo} className="rounded-lg border border-zinc-700 px-2 py-1.5 text-xs hover:bg-zinc-800" title="Annuler (Ctrl+Z)">↶</button>
              <button onClick={redo} className="rounded-lg border border-zinc-700 px-2 py-1.5 text-xs hover:bg-zinc-800" title="Rétablir (Ctrl+Y)">↷</button>
              <select onChange={(e) => { if (e.target.value === "__new") newProject(); else if (e.target.value) openProject(e.target.value); e.target.value = ""; }} defaultValue="" className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-xs" title="Projets">
                <option value="">📁 {projectId ? projectName : "Projets…"}</option>
                <option value="__new">Nouveau montage</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button onClick={saveAsProject} className="rounded-lg border border-zinc-700 px-2 py-1.5 text-xs hover:bg-zinc-800" title="Enregistrer comme projet">💾</button>
              <span className="mx-1 h-5 w-px bg-zinc-700" />
              {toolBtn("clip", "🎬 Clip et effets")}
              {toolBtn("music", "🎵 Musique")}
              {toolBtn("subs", "💬 Sous-titres")}
              {toolBtn("texts", "🔤 Textes")}
              {toolBtn("layers", `🏷️ Logo et éléments${overlays.length ? ` (${overlays.length})` : ""}`)}
              {toolBtn("export", "📤 Export")}
            </div>
            <div className="scrollbar-thin max-h-[380px] overflow-y-auto rounded-xl border border-zinc-800 p-3 text-sm">
              {tool === "clip" ? (
                selected ? (
                  <div className="space-y-3">
                    <div className="truncate font-medium">{selected.name}</div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <Field label="Début (s)">
                        <input type="number" step="0.1" min={0} value={selected.inS.toFixed(2)} onChange={(e) => update(selected.uid, { inS: Math.max(0, Math.min(selected.outS - 0.05, Number(e.target.value))) })} className={inputCls} />
                      </Field>
                      <Field label="Fin (s)">
                        <input type="number" step="0.1" min={0} value={selected.outS.toFixed(2)} onChange={(e) => update(selected.uid, { outS: Math.min(selected.durationS, Math.max(selected.inS + 0.05, Number(e.target.value))) })} className={inputCls} />
                      </Field>
                      <Field label="Vitesse">
                        <select value={selected.speed} onChange={(e) => update(selected.uid, { speed: Number(e.target.value) })} className={inputCls}>
                          {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((s) => <option key={s} value={s}>x{s}</option>)}
                        </select>
                      </Field>
                      <Field label={`Volume ${Math.round(selected.volume * 100)} %`}>
                        <input type="range" min={0} max={2} step={0.05} value={selected.volume} onChange={(e) => update(selected.uid, { volume: Number(e.target.value) })} className="w-full accent-green-500" />
                      </Field>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <button onClick={() => update(selected.uid, { mute: !selected.mute })} className="rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800">{selected.mute ? "🔇 Son coupé" : "🔊 Son du clip"}</button>
                      <button onClick={() => extractAudio(selected)} disabled={musicBusy} className="rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800">🎵 Extraire le son vers la musique</button>
                      <button onClick={() => detachAudio(selected)} disabled={musicBusy} title="Le son passe sur la piste son, libre : il peut déborder sur le clip suivant" className="rounded-lg border border-emerald-600 px-2 py-1 text-xs text-emerald-300 hover:bg-emerald-950">🔊 Détacher le son sur la piste son</button>
                      <button onClick={() => { setPicked({ kind: "clip", id: selected.uid, label: `le morceau « ${selected.name.slice(0, 30)} »` }); setTimeout(mergeWithNext, 0); }} disabled={mergeBusy || clips.findIndex((c) => c.uid === selected.uid) >= clips.length - 1} className="rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800 disabled:opacity-40">{mergeBusy ? `Fusion ${Math.round(mergePct * 100)} %` : "🔗 Fusionner avec le suivant"}</button>
                      <button onClick={cutSilences} disabled={silBusy} className="rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800">{silBusy ? "Analyse…" : "✂️ Couper les silences"}</button>
                      <button onClick={() => update(selected.uid, { smartCrop: !selected.smartCrop })} className={`rounded-lg border px-2 py-1 text-xs ${selected.smartCrop ? "border-green-500 text-green-300" : "border-zinc-700 hover:bg-zinc-800"}`} title="Recadrage vertical centré sur les personnes détectées (à l'export)">🙂 Recadrer sur les personnes</button>
                      <button onClick={() => move(-1)} className="rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800">◀ Avant</button>
                      <button onClick={() => move(1)} className="rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800">Après ▶</button>
                      <button onClick={duplicate} className="rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800">Dupliquer</button>
                      {clips.findIndex((c) => c.uid === selected.uid) < clips.length - 1 ? (
                        <div className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-zinc-700 p-2 text-xs">
                          <span className="font-medium">⋈ Raccord avec le morceau suivant :</span>
                          <select
                            value={selected.joinNext ? selected.joinNext.type : "general"}
                            onChange={(e) => {
                              const v = e.target.value;
                              update(selected.uid, { joinNext: v === "general" ? null : { type: v, durationS: selected.joinNext?.durationS ?? (transition.type !== "none" ? transition.durationS : 0.6) } });
                            }}
                            className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1"
                          >
                            <option value="general">Comme le réglage général ({TRANSITIONS.find(([k]) => k === transition.type)?.[1] ?? "Coupe franche"})</option>
                            {TRANSITIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                          </select>
                          {selected.joinNext && selected.joinNext.type !== "none" ? (
                            <label className="flex items-center gap-1">Durée <input type="number" step="0.1" min={0.1} max={1.5} value={selected.joinNext.durationS} onChange={(e) => update(selected.uid, { joinNext: { ...selected.joinNext!, durationS: Math.max(0.1, Math.min(1.5, Number(e.target.value))) } })} className="w-16 rounded border border-zinc-700 bg-zinc-900 px-1 py-0.5" /> s</label>
                          ) : null}
                          <span className="text-zinc-500">Les deux vidéos se mêlent à la jonction. Visible à l'export (l'aperçu enchaîne sans fondu).</span>
                        </div>
                      ) : null}
                      <button onClick={() => { if (!selected) return; setClips((cs) => cs.filter((c) => c.uid !== selected.uid)); setSel(null); setPicked(null); notify("Morceau supprimé. Ctrl+Z pour annuler."); }} className="rounded-lg border border-red-900 px-2 py-1 text-xs text-red-300 hover:bg-red-950">Supprimer ce morceau</button>
                    </div>
                    <div className="space-y-2">
                      {EFFECT_GROUPS.map((g) => (
                        <div key={g.title}>
                          <div className="mb-1 text-xs uppercase tracking-wide text-zinc-500">{g.title} (visibles à l'export)</div>
                          <div className="flex flex-wrap gap-1">
                            {g.items.map((e) => (
                              <button key={e.key} onClick={() => toggleEffect(e.key)} className={`rounded-lg border px-2 py-1 text-xs ${selected.effects.includes(e.key) ? "border-green-500 bg-green-500/10 text-green-300" : "border-zinc-700 hover:bg-zinc-800"}`}>
                                {e.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="rounded-lg border border-zinc-700 p-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">🧽 Gomme</span>
                        <span className="text-xs text-zinc-400">efface un emoji, un logo ou un texte incrusté et refait le fond avec les couleurs d'à côté</span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1 text-xs">
                        <span className="text-zinc-400">Se placer :</span>
                        <button onClick={() => goTo(head - FRAME / selected.speed)} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800" title="Reculer d'une image">◀ image</button>
                        <button onClick={() => goTo(head + FRAME / selected.speed)} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800" title="Avancer d'une image">image ▶</button>
                        <span className="ml-1 font-mono text-zinc-300">{fmtS(Math.max(0, head - selStart))} dans ce morceau</span>
                        <span className="text-zinc-500">(morceau de {fmtS(selStart)} à {fmtS(selStart + clipLen(selected))} du montage)</span>
                      </div>
                      {erasing ? (
                        <div className="mt-2 space-y-2">
                          <p className="text-xs text-green-300">Peins en rouge, sur l'aperçu, ce qui doit disparaître à partir de cette image. Déborde un peu autour.</p>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <label className="flex items-center gap-1">Taille de la brosse<input type="range" min={2} max={30} value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="w-28 accent-green-500" /></label>
                            <button onClick={() => eraserRef.current?.undo()} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800">↶ Annuler le trait</button>
                            <button onClick={() => eraserRef.current?.clear()} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800">Tout enlever</button>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <button onClick={() => applyErase(selected, false)} disabled={eraseBusy} className="rounded-lg bg-green-500 px-3 py-1.5 font-semibold text-black disabled:opacity-50">{eraseBusy ? "Enregistrement…" : erasing.index !== null ? "✅ Enregistrer la retouche" : "✅ Appliquer jusqu'à la fin de ce morceau"}</button>
                            <button onClick={() => applyErase(selected, true)} disabled={eraseBusy} className="rounded-lg border border-green-600 px-3 py-1.5 font-semibold text-green-300 disabled:opacity-50" title="L'élément bouge : cette peinture ne vaut que pour la durée choisie, puis tu ajustes pour la suite">✅ Appliquer pour</button>
                            <select value={eraseStep} onChange={(e) => setEraseStep(Number(e.target.value))} className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1.5">
                              <option value={FRAME}>1 image</option>
                              <option value={0.1}>0,1 s</option>
                              <option value={0.2}>0,2 s</option>
                              <option value={0.5}>0,5 s</option>
                              <option value={1}>1 s</option>
                              <option value={2}>2 s</option>
                            </select>
                            <span className="text-zinc-400">puis continuer</span>
                            <button onClick={() => setErasing(null)} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800">Arrêter</button>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2 space-y-2 text-xs">
                          <button onClick={() => { videoRef.current?.pause(); setPlaying(false); setEraseShot(null); setErasing({ index: null, base: null }); }} className="rounded-lg bg-green-500 px-3 py-1.5 font-semibold text-black">＋ Peindre une zone à effacer à partir d'ici</button>
                          {zonesOf(selected).map((z, n) => {
                            const zones = zonesOf(selected);
                            const t = srcTime(selected);
                            const on = t >= z.start && t <= z.end;
                            const local = (x: number) => fmtS(Math.max(0, (x - selected.inS) / selected.speed));
                            return (
                              <div key={n} className={`flex flex-wrap items-center gap-1 rounded-lg border px-2 py-1 ${on ? "border-green-500" : "border-zinc-800"}`}>
                                <span className="font-medium">Zone {n + 1}</span>
                                <span className="font-mono text-zinc-300">de {local(z.start)} à {local(z.end)}</span>
                                <button onClick={() => goTo(selStart + (z.start - selected.inS) / selected.speed)} className="rounded-lg border border-zinc-700 px-1.5 py-0.5 hover:bg-zinc-800">Y aller</button>
                                <button onClick={() => setZones(selected, zones.map((x, m) => (m === n ? { ...x, start: Math.min(t, x.end - FRAME) } : x)))} className="rounded-lg border border-zinc-700 px-1.5 py-0.5 hover:bg-zinc-800" title="La zone commence à l'image affichée">⇤ Commence ici</button>
                                <button onClick={() => setZones(selected, zones.map((x, m) => (m === n ? { ...x, end: Math.max(t, x.start + FRAME) } : x)))} className="rounded-lg border border-zinc-700 px-1.5 py-0.5 hover:bg-zinc-800" title="La zone s'arrête à l'image affichée">Finit ici ⇥</button>
                                <button onClick={() => { videoRef.current?.pause(); setPlaying(false); setErasing({ index: n, base: z.mask }); }} className="rounded-lg border border-zinc-700 px-1.5 py-0.5 hover:bg-zinc-800">Retoucher</button>
                                <button onClick={() => setZones(selected, zones.filter((_, m) => m !== n))} className="rounded-lg border border-red-900 px-1.5 py-0.5 text-red-300">Supprimer</button>
                              </div>
                            );
                          })}
                          {zonesOf(selected).length ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-green-300">L'effacement se voit pendant la lecture : appuie sur « Lire ».</span>
                              <button onClick={() => { const z = zonesOf(selected).find((x) => srcTime(selected) >= x.start && srcTime(selected) <= x.end); if (z) showErase(z.mask).catch((e: Error) => notify(e.message)); else notify("Aucune zone active sur cette image."); }} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800">Image exacte de l'export</button>
                              <button onClick={() => setZones(selected, [])} className="rounded-lg border border-red-900 px-2 py-1 text-red-300">Tout retirer</button>
                            </div>
                          ) : null}
                        </div>
                      )}
                      <p className="mt-1 text-[11px] text-zinc-500">La gomme agit sur le morceau où se trouve la barre rouge de la timeline : place la barre, ou clique le morceau. Couper un clip ne coupe pas le son : les morceaux s'enchaînent, chacun avec son son. Élément fixe : une seule zone suffit, règle son début et sa fin. Élément qui bouge : peins-le, « Appliquer pour » une courte durée (jusqu'à 1 image), ajuste la peinture, et ainsi de suite. Le fond est recalculé à chaque image.</p>
                    </div>
                    <ClipTools clip={selected} update={(patch) => update(selected.uid, patch)} sources={pipSources.map((p) => ({ label: p.label, source: p.source }))} />
                    <div className="text-xs text-zinc-500">Dans le montage : de {fmtS(selStart)} à {fmtS(selStart + clipLen(selected))}.</div>
                  </div>
                ) : (
                  <p className="text-zinc-500">Sélectionne un clip dans la timeline, ou ajoute-en un depuis le chutier.</p>
                )
              ) : null}

              {tool === "music" ? (
                <div className="space-y-3">
                  {(() => {
                    const x = picked?.kind === "sound" ? sounds.find((y) => y.id === picked.id) : null;
                    if (!x) return sounds.length ? <p className="text-xs text-zinc-400">Piste son : {sounds.length} son(s). Clique une barre verte 🔊 de la timeline pour la régler.</p> : <p className="text-xs text-zinc-400">Piste son : chutier 🎵 Musiques, « + Son » (ou glisse le son sur la timeline). Les sons se placent où tu veux et peuvent déborder d'un clip sur le suivant.</p>;
                    const len = x.outS - x.inS;
                    return (
                      <div className="rounded-lg border border-emerald-700 p-2">
                        <div className="mb-1 flex items-center gap-2 text-sm font-medium">🔊 {x.name}<span className="ml-auto text-xs text-zinc-400">{fmtS(x.start)} → {fmtS(x.start + len)}</span></div>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <Field label="Place sur la timeline (s)"><input type="number" step="0.1" min={0} value={Math.round(x.start * 100) / 100} onChange={(e) => updateSound(x.id, { start: Math.max(0, Number(e.target.value)) })} className={inputCls} /></Field>
                          <Field label="Début dans le son (s)"><input type="number" step="0.1" min={0} value={Math.round(x.inS * 100) / 100} onChange={(e) => updateSound(x.id, { inS: Math.max(0, Math.min(x.outS - 0.1, Number(e.target.value))) })} className={inputCls} /></Field>
                          <Field label="Fin dans le son (s)"><input type="number" step="0.1" min={0} value={Math.round(x.outS * 100) / 100} onChange={(e) => updateSound(x.id, { outS: Math.min(x.durationS, Math.max(x.inS + 0.1, Number(e.target.value))) })} className={inputCls} /></Field>
                          <Field label={`Volume ${Math.round(x.volume * 100)} %`}><input type="range" min={0} max={2} step={0.05} value={x.volume} onChange={(e) => updateSound(x.id, { volume: Number(e.target.value) })} className="w-full accent-green-500" /></Field>
                          <Field label="Fondu entrée (s)"><input type="number" step="0.5" min={0} value={x.fadeInS} onChange={(e) => updateSound(x.id, { fadeInS: Math.max(0, Number(e.target.value)) })} className={inputCls} /></Field>
                          <Field label="Fondu sortie (s)"><input type="number" step="0.5" min={0} value={x.fadeOutS} onChange={(e) => updateSound(x.id, { fadeOutS: Math.max(0, Number(e.target.value)) })} className={inputCls} /></Field>
                          <button onClick={() => updateSound(x.id, { start: Math.round(head * 100) / 100 })} className="mt-5 rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800">Placer à la barre rouge</button>
                          <button onClick={() => soundToVoice(x)} disabled={Boolean(voixBusy)} title="Garde seulement la voix de ce passage (musique retirée) et l'ajoute aux voix pour créer des vidéos. Coupe d'abord le son pour ne garder qu'un passage où la voix parle seule (10 à 40 s)." className="mt-5 rounded-lg border border-amber-600 px-2 py-1 text-xs text-amber-300 hover:bg-amber-950 disabled:opacity-50">{voixBusy ? `🗣️ Voix ${voixBusy}` : "🗣️ Ajouter aux voix"}</button>
                          <div className="mt-5 flex gap-1">
                            <button onClick={duplicatePicked} className="flex-1 rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800">⧉ Dupliquer</button>
                            <button onClick={remove} className="flex-1 rounded-lg border border-red-900 px-2 py-1 text-xs text-red-300 hover:bg-red-950">Supprimer</button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                  <Field label="Piste musicale">
                    <select value={musicSel} onChange={(e) => setMusicSel(e.target.value)} className={inputCls}>
                      <option value="">Aucune</option>
                      {music.map((m) => <option key={m.file} value={m.file}>{m.name}{m.durationS ? ` (${fmtDuration(m.durationS)}` : ""}{m.bpm ? `, ${m.bpm} bpm)` : m.durationS ? ")" : ""}</option>)}
                    </select>
                  </Field>
                  <p className="text-xs text-zinc-500">Importer ou extraire des musiques : onglet 🎵 Musiques du chutier. Pour remplacer le son d'un clip par la musique, coupe son son (outil Clip, « Son coupé »).</p>
                  {musicSel ? (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <Field label={`Volume ${Math.round(musicOpts.volume * 100)} %`}>
                        <input type="range" min={0} max={1.5} step={0.05} value={musicOpts.volume} onChange={(e) => setMusicOpts({ ...musicOpts, volume: Number(e.target.value) })} className="w-full accent-green-500" />
                      </Field>
                      <Field label="Départ dans la musique (s)">
                        <input type="number" step="0.5" min={0} value={musicOpts.startS} onChange={(e) => setMusicOpts({ ...musicOpts, startS: Number(e.target.value) })} className={inputCls} />
                      </Field>
                      {!clips.length ? (
                        <Field label="Durée gardée (s, 0 = jusqu'à la fin)">
                          <input type="number" step="0.5" min={0} value={musicOpts.lenS} onChange={(e) => setMusicOpts({ ...musicOpts, lenS: Math.max(0, Number(e.target.value)) })} className={inputCls} />
                        </Field>
                      ) : null}
                      <Field label="Fondu entrée (s)">
                        <input type="number" step="0.5" min={0} value={musicOpts.fadeInS} onChange={(e) => setMusicOpts({ ...musicOpts, fadeInS: Number(e.target.value) })} className={inputCls} />
                      </Field>
                      <Field label="Fondu sortie (s)">
                        <input type="number" step="0.5" min={0} value={musicOpts.fadeOutS} onChange={(e) => setMusicOpts({ ...musicOpts, fadeOutS: Number(e.target.value) })} className={inputCls} />
                      </Field>
                      <label className="col-span-2 flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={musicOpts.duck} onChange={(e) => setMusicOpts({ ...musicOpts, duck: e.target.checked })} className="accent-green-500" />
                        Baisser la musique quand on parle
                      </label>
                      <button onClick={snapToBeat} className="col-span-2 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs hover:bg-zinc-800">🥁 Caler les coupes sur le rythme ({music.find((m) => m.file === musicSel)?.bpm ?? "?"} bpm)</button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {tool === "subs" ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select value={subsLang} onChange={(e) => setSubsLang(e.target.value)} className={inputCls + " max-w-40"}>
                      {[["fr", "Français"], ["en", "Anglais"], ["es", "Espagnol"], ["de", "Allemand"], ["it", "Italien"], ["pt", "Portugais"], ["auto", "Détecter"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                    <button onClick={generateSubs} disabled={subsBusy || !clips.length} className="rounded-lg bg-green-500 px-3 py-1.5 text-xs font-semibold text-black hover:bg-green-400 disabled:opacity-50">
                      {subsBusy ? "Transcription en cours…" : "✨ Générer les sous-titres automatiquement"}
                    </button>
                    <button onClick={addCue} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs hover:bg-zinc-800">+ Ajouter au curseur</button>
                    {cues.length ? <button onClick={() => setCues([])} className="rounded-lg border border-red-900 px-3 py-1.5 text-xs text-red-300 hover:bg-red-950">Tout effacer</button> : null}
                    {cues.length ? (
                      <select onChange={(e) => { if (e.target.value) translateSubs(e.target.value); e.target.value = ""; }} defaultValue="" disabled={transBusy} className={inputCls + " max-w-44"}>
                        <option value="">{transBusy ? "Traduction…" : "🌍 Traduire en…"}</option>
                        {[["en", "Anglais"], ["es", "Espagnol"], ["de", "Allemand"], ["it", "Italien"], ["pt", "Portugais"], ["fr", "Français"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                    ) : null}
                  </div>
                  <p className="text-xs text-zinc-500">La première transcription locale télécharge le modèle (environ 80 Mo) ; avec OPENAI_API_KEY dans .env, c'est Whisper en ligne, plus rapide.</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Field label="Style">
                      <select value={style.mode} onChange={(e) => setStyle({ ...style, mode: e.target.value as "karaoke" | "block" })} className={inputCls}>
                        <option value="karaoke">Karaoké mot à mot</option>
                        <option value="block">Bloc classique</option>
                      </select>
                    </Field>
                    <Field label="Position">
                      <select value={style.position} onChange={(e) => setStyle({ ...style, position: e.target.value as SubtitleStyle["position"] })} className={inputCls}>
                        <option value="bottom">Bas</option>
                        <option value="center">Centre</option>
                        <option value="top">Haut</option>
                      </select>
                    </Field>
                    <Field label={`Taille ${style.size}`}>
                      <input type="range" min={40} max={160} step={2} value={style.size} onChange={(e) => setStyle({ ...style, size: Number(e.target.value) })} className="w-full accent-green-500" />
                    </Field>
                    <Field label="Animation du mot">
                      <select value={style.animation} onChange={(e) => setStyle({ ...style, animation: e.target.value as SubtitleStyle["animation"] })} className={inputCls}>
                        <option value="pop">Grossit</option>
                        <option value="box">Surlignage coloré</option>
                        <option value="bounce">Rebond</option>
                        <option value="none">Couleur seule</option>
                      </select>
                    </Field>
                    <Field label="Police">
                      <select value={style.font} onChange={(e) => setStyle({ ...style, font: e.target.value })} className={inputCls}>
                        {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
                      </select>
                    </Field>
                    <Field label={`Hauteur ${style.y !== undefined ? Math.round(style.y * 100) + " %" : "auto"}`}>
                      <input type="range" min={0.1} max={0.95} step={0.01} value={style.y ?? (style.position === "top" ? 0.15 : style.position === "center" ? 0.5 : 0.78)} onChange={(e) => setStyle({ ...style, y: Number(e.target.value) })} className="w-full accent-green-500" />
                    </Field>
                    <Field label="Mots par ligne">
                      <input type="number" min={1} max={10} value={style.maxWords} onChange={(e) => setStyle({ ...style, maxWords: Number(e.target.value) })} className={inputCls} />
                    </Field>
                    <Field label="Couleur"><input type="color" value={style.color} onChange={(e) => setStyle({ ...style, color: e.target.value })} className="h-9 w-full" /></Field>
                    <Field label="Mot en cours"><input type="color" value={style.highlight} onChange={(e) => setStyle({ ...style, highlight: e.target.value })} className="h-9 w-full" /></Field>
                    <Field label="Contour"><input type="color" value={style.outline} onChange={(e) => setStyle({ ...style, outline: e.target.value })} className="h-9 w-full" /></Field>
                    <div className="flex flex-col gap-1 pt-5 text-xs">
                      <label className="flex items-center gap-2"><input type="checkbox" checked={style.uppercase} onChange={(e) => setStyle({ ...style, uppercase: e.target.checked })} className="accent-green-500" /> Majuscules</label>
                      <label className="flex items-center gap-2"><input type="checkbox" checked={style.box} onChange={(e) => setStyle({ ...style, box: e.target.checked })} className="accent-green-500" /> Fond sombre</label>
                      <label className="flex items-center gap-2"><input type="checkbox" checked={style.emojis} onChange={(e) => setStyle({ ...style, emojis: e.target.checked })} className="accent-green-500" /> Emojis auto</label>
                    </div>
                  </div>
                  <ul className="space-y-1">
                    {cues.map((c) => (
                      <li key={c.id} className={`flex items-center gap-1 rounded-lg border p-1 ${activeCue?.id === c.id ? "border-green-500" : "border-zinc-800"}`}>
                        <input type="number" step="0.1" value={c.start.toFixed(1)} onChange={(e) => updateCue(c.id, { start: Number(e.target.value) })} className={inputCls + " w-20"} />
                        <input type="number" step="0.1" value={c.end.toFixed(1)} onChange={(e) => updateCue(c.id, { end: Number(e.target.value) })} className={inputCls + " w-20"} />
                        <input value={c.text} onChange={(e) => updateCue(c.id, { text: e.target.value })} className={inputCls + " flex-1"} />
                        <button onClick={() => goTo(c.start)} className="rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800" title="Aller à ce sous-titre">▶</button>
                        <button onClick={() => setCues((cs) => cs.filter((x) => x.id !== c.id))} className="px-1 text-xs text-red-300">✕</button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {tool === "layers" ? <LayersTool overlays={overlays} setOverlays={(f) => setOverlays(f)} head={head} total={total} videoSources={pipSources} notify={notify} /> : null}

              {tool === "texts" ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1">
                    <button onClick={() => addText()} className="rounded-lg bg-green-500 px-3 py-2 text-sm font-semibold text-black hover:bg-green-400">＋ Ajouter un texte</button>
                    <span className="ml-1 text-xs text-zinc-500">ou un style tout prêt :</span>
                    {TEXT_LOOKS.map((l) => (
                      <button key={l.label} onClick={() => addText(l.look)} className="rounded-lg border border-zinc-700 px-2 py-1.5 text-xs hover:bg-zinc-800">{l.label}</button>
                    ))}
                  </div>
                  {texts.map((t) => (
                    <div key={t.id} onPointerDown={() => setSelText(t.id)} className={`space-y-2 rounded-lg border p-2 ${selText === t.id ? "border-green-500" : "border-zinc-800"}`}>
                      <div className="flex gap-1">
                        <textarea value={t.text} rows={Math.min(4, t.text.split("\n").length)} onChange={(e) => updateText(t.id, { text: e.target.value })} placeholder="Ton texte (Entrée pour aller à la ligne)" className={inputCls + " flex-1"} />
                        <div className="flex flex-col gap-1">
                          <button onClick={() => setTexts((ts) => [...ts, { ...t, id: uid(), y: Math.min(0.95, t.y + 0.08) }])} className="rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800" title="Dupliquer">⧉</button>
                          <button onClick={() => setTexts((ts) => ts.filter((x) => x.id !== t.id))} className="rounded-lg border border-red-900 px-2 py-1 text-xs text-red-300" title="Supprimer">✕</button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <Field label="Police">
                          <select value={t.font} onChange={(e) => updateText(t.id, { font: e.target.value })} className={inputCls} style={{ fontFamily: `"${t.font}"` }}>
                            {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: `"${f}"` }}>{f}</option>)}
                          </select>
                        </Field>
                        <Field label={`Taille ${t.size}`}><input type="range" min={30} max={400} value={t.size} onChange={(e) => updateText(t.id, { size: Number(e.target.value) })} className="w-full accent-green-500" /></Field>
                        <Field label="Couleur du texte"><input type="color" value={t.color} onChange={(e) => updateText(t.id, { color: e.target.value })} className="h-9 w-full" /></Field>
                        <Field label={`Rotation ${t.rotate ?? 0}°`}><input type="range" min={-45} max={45} value={t.rotate ?? 0} onChange={(e) => updateText(t.id, { rotate: Number(e.target.value) })} className="w-full accent-green-500" /></Field>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                        <label className="flex items-center gap-1">
                          <input type="checkbox" checked={!t.bg && (t.outlineSize ?? 4) > 0} disabled={!!t.bg} onChange={(e) => updateText(t.id, { outlineSize: e.target.checked ? 4 : 0 })} className="accent-green-500" /> Contour
                          {!t.bg && (t.outlineSize ?? 4) > 0 ? <><input type="color" value={t.outlineColor ?? "#000000"} onChange={(e) => updateText(t.id, { outlineColor: e.target.value })} className="h-6 w-8" /><input type="range" min={1} max={16} value={t.outlineSize ?? 4} onChange={(e) => updateText(t.id, { outlineSize: Number(e.target.value) })} className="w-20 accent-green-500" /></> : null}
                        </label>
                        <label className="flex items-center gap-1">
                          <input type="checkbox" checked={!!t.bg} onChange={(e) => updateText(t.id, { bg: e.target.checked ? { color: "#000000", opacity: 1 } : null })} className="accent-green-500" /> Fond (étiquette)
                          {t.bg ? <><input type="color" value={t.bg.color} onChange={(e) => updateText(t.id, { bg: { ...t.bg!, color: e.target.value } })} className="h-6 w-8" /><span className="text-zinc-400">opacité</span><input type="range" min={0.2} max={1} step={0.05} value={t.bg.opacity} onChange={(e) => updateText(t.id, { bg: { ...t.bg!, opacity: Number(e.target.value) } })} className="w-20 accent-green-500" /></> : null}
                        </label>
                        <label className="flex items-center gap-1"><input type="checkbox" checked={t.shadow !== false && !t.bg} disabled={!!t.bg} onChange={(e) => updateText(t.id, { shadow: e.target.checked })} className="accent-green-500" /> Ombre</label>
                        <label className="flex items-center gap-1"><input type="checkbox" checked={!!t.upper} onChange={(e) => updateText(t.id, { upper: e.target.checked })} className="accent-green-500" /> MAJUSCULES</label>
                        <label className="flex items-center gap-1"><input type="checkbox" checked={!!t.italic} onChange={(e) => updateText(t.id, { italic: e.target.checked })} className="accent-green-500" /> Penché</label>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <label className="flex items-center gap-1"><input type="checkbox" checked={!!t.full} onChange={(e) => updateText(t.id, e.target.checked ? { full: true, start: 0, end: Math.round((total || 3) * 10) / 10 } : { full: false })} className="accent-green-500" /> Sur toute la vidéo</label>
                        {!t.full ? (
                          <>
                            <span className="text-zinc-400">de</span>
                            <input type="number" step="0.1" min={0} value={t.start.toFixed(1)} onChange={(e) => updateText(t.id, { start: Number(e.target.value) })} className={inputCls + " w-20"} />
                            <span className="text-zinc-400">à</span>
                            <input type="number" step="0.1" min={0} value={t.end.toFixed(1)} onChange={(e) => updateText(t.id, { end: Number(e.target.value) })} className={inputCls + " w-20"} />
                            <span className="text-zinc-400">s</span>
                          </>
                        ) : null}
                        <button onClick={() => updateText(t.id, { full: false, start: Math.round(head * 10) / 10, end: Math.max(t.end, Math.round(head * 10) / 10 + 0.5) })} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800" title="Le texte apparaît à l'endroit du curseur">⇤ apparaît ici</button>
                        <button onClick={() => updateText(t.id, { full: false, end: Math.round(head * 10) / 10 })} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800" title="Le texte disparaît à l'endroit du curseur">disparaît ici ⇥</button>
                        <select value={t.animation} onChange={(e) => updateText(t.id, { animation: e.target.value as TextItem["animation"] })} className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1" title="Arrivée du texte">
                          <option value="none">Arrivée : fixe</option>
                          <option value="pop">Arrivée : pop</option>
                          <option value="fade">Arrivée : fondu</option>
                        </select>
                        <select value="" onChange={(e) => { const [x, y] = e.target.value.split(",").map(Number); if (!Number.isNaN(y)) updateText(t.id, { x, y }); }} className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1">
                          <option value="">Placer…</option>
                          <option value="0.5,0.12">En haut</option>
                          <option value="0.5,0.5">Au centre</option>
                          <option value="0.5,0.85">En bas</option>
                        </select>
                      </div>
                    </div>
                  ))}
                  <p className="text-xs text-zinc-500">{texts.length ? "Sur l'aperçu : glisse un texte pour le déplacer, tire son point vert pour le grossir. Place le curseur de la timeline sur le moment où le texte est visible pour le voir." : "Titres, accroches, pseudo, slogan : ajoute un texte, il se pose sur toute la vidéo. Tu le déplaces ensuite à la souris sur l'aperçu."}</p>
                </div>
              ) : null}

              {tool === "export" ? (
                <div className="space-y-3">
                  <div className="rounded-lg border border-zinc-700 p-2">
                    <div className="mb-1 text-sm font-medium">Que veux-tu sortir ?</div>
                    <div className="flex flex-wrap gap-1">
                      {([["video", "🎬 Vidéo MP4"], ["mp3", "🎵 Son MP3"], ["wav", "🎵 Son WAV"]] as const).map(([k, l]) => (
                        <button key={k} onClick={() => setOutKind(k)} className={`rounded-lg border px-3 py-1.5 text-xs ${outKind === k ? "border-green-500 text-green-300" : "border-zinc-700 hover:bg-zinc-800"}`}>{outKind === k ? "✓ " : ""}{l}</button>
                      ))}
                    </div>
                    {outKind !== "video" ? <p className="mt-1 text-xs text-zinc-400">Seulement le son du montage : les morceaux coupés, leurs volumes, la musique et les fondus. Les images, textes et sous-titres ne sont pas dans le fichier. {outKind === "mp3" ? "MP3 320 kb/s, léger." : "WAV 48 kHz, sans perte, plus lourd."}</p> : null}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button onClick={() => setAutoOut(!autoOut)} title="Le cadre prend la forme de la première vidéo du montage" className={`rounded-lg border px-2 py-1 text-xs ${autoOut ? "border-green-500 text-green-300" : "border-zinc-700 hover:bg-zinc-800"}`}>Auto (forme de la vidéo)</button>
                    {PRESETS.map((p) => (
                      <button key={p.label} onClick={() => { setAutoOut(false); setOut({ w: p.w, h: p.h }); }} className={`rounded-lg border px-2 py-1 text-xs ${out.w === p.w && out.h === p.h ? "border-green-500 text-green-300" : "border-zinc-700 hover:bg-zinc-800"}`}>{p.label}</button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Field label="Largeur"><input type="number" value={out.w} onChange={(e) => { setAutoOut(false); setOut({ ...out, w: Number(e.target.value) }); }} className={inputCls} /></Field>
                    <Field label="Hauteur"><input type="number" value={out.h} onChange={(e) => { setAutoOut(false); setOut({ ...out, h: Number(e.target.value) }); }} className={inputCls} /></Field>
                    <Field label="Cadrage">
                      <select value={fit} onChange={(e) => setFit(e.target.value as "cover" | "contain")} className={inputCls}>
                        <option value="cover">Remplir (recadre)</option>
                        <option value="contain">Tout voir (bandes noires)</option>
                      </select>
                    </Field>
                    <Field label="Fondu début et fin (s)"><input type="number" step="0.1" min={0} max={5} value={fade} onChange={(e) => setFade(Number(e.target.value))} className={inputCls} /></Field>
                    {fit === "contain" ? <Field label="Couleur des bandes"><input type="color" value={padColor} onChange={(e) => setPadColor(e.target.value)} className="h-9 w-full" /></Field> : null}
                    <Field label="Transition entre clips">
                      <select value={transition.type} onChange={(e) => setTransition({ ...transition, type: e.target.value })} className={inputCls}>
                        {TRANSITIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                    </Field>
                    <Field label="Durée transition (s)"><input type="number" step="0.1" min={0.1} max={1.5} value={transition.durationS} onChange={(e) => setTransition({ ...transition, durationS: Number(e.target.value) })} className={inputCls} /></Field>
                    <Field label="Nom du fichier"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="mon-montage" className={inputCls} /></Field>
                    <label className="col-span-2 flex items-center gap-2 text-sm sm:col-span-4"><input type="checkbox" checked={cover.on} onChange={(e) => setCover({ ...cover, on: e.target.checked })} className="accent-green-500" /> Image de couverture (image à l'instant choisi + titre)</label>
                    {cover.on ? (
                      <>
                        <Field label="Instant (s)"><input type="number" step="0.5" min={0} value={cover.atS} onChange={(e) => setCover({ ...cover, atS: Number(e.target.value) })} className={inputCls} /></Field>
                        <button onClick={() => setCover({ ...cover, atS: Math.round(head * 10) / 10 })} className="mt-5 rounded-lg border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-800">Prendre le curseur</button>
                        <div className="col-span-2"><Field label="Titre sur la couverture"><input value={cover.title} onChange={(e) => setCover({ ...cover, title: e.target.value })} className={inputCls} placeholder="Gros titre" /></Field></div>
                      </>
                    ) : null}
                  </div>
                  {outKind === "video" ? (
                  <div className="rounded-lg border border-zinc-700 p-2">
                    <div className="text-sm font-medium">Sortir aussi dans d'autres formats</div>
                    <p className="text-xs text-zinc-400">La vidéo finale est faite au format du montage ({out.w}x{out.h}), puis déclinée. Tout (gomme, logos, textes) est repris tel quel.</p>
                    <div className="mt-2 grid gap-1 sm:grid-cols-2">
                      {OUT_FORMATS.map((f) => {
                        const same = f.w === out.w && f.h === out.h;
                        return (
                          <label key={f.key} className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${same ? "border-green-700 text-green-300" : "border-zinc-800"}`}>
                            <input type="checkbox" checked={same || outFormats.includes(f.key)} disabled={same} onChange={(e) => setOutFormats((l) => (e.target.checked ? [...l, f.key] : l.filter((k) => k !== f.key)))} className="accent-green-500" />
                            <span>{f.label} <span className="text-zinc-500">{f.w}x{f.h}</span>{same ? " · format du montage" : ""}</span>
                          </label>
                        );
                      })}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-zinc-400">Quand la forme change :</span>
                      <select value={formatMode} onChange={(e) => setFormatMode(e.target.value as typeof formatMode)} className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1">
                        <option value="blur">Fond flou (rien n'est coupé)</option>
                        <option value="crop">Recadrer pour remplir (les bords sont coupés)</option>
                        <option value="bars">Bandes noires</option>
                      </select>
                      <button onClick={() => setOutFormats(OUT_FORMATS.map((f) => f.key))} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800">Tout cocher</button>
                      <button onClick={() => setOutFormats([])} className="rounded-lg border border-zinc-700 px-2 py-1 hover:bg-zinc-800">Aucun</button>
                    </div>
                  </div>
                  ) : null}
                  <button onClick={exportNow} disabled={!clips.length && !(audioOnly && outKind !== "video")} className="w-full rounded-xl bg-green-500 px-4 py-2 text-sm font-semibold text-black hover:bg-green-400 disabled:opacity-50">
                    {!clips.length && !audioOnly ? "Ajoute une vidéo, ou choisis une musique (onglet Musique) pour un son seul" : !clips.length && outKind === "video" ? "Sans vidéo : choisis Son MP3 ou Son WAV ci-dessus" : outKind !== "video" ? `Exporter le son en un seul fichier ${outKind.toUpperCase()} (${clips.length > 1 ? `${clips.length} morceaux assemblés, ` : ""}${fmtS(total)})` : <>Exporter la vidéo finale en un seul fichier MP4 ({clips.length > 1 ? `${clips.length} morceaux assemblés, ` : ""}{fmtS(total)}{outFormats.length ? `, + ${OUT_FORMATS.filter((f) => outFormats.includes(f.key) && (f.w !== out.w || f.h !== out.h)).length} autre(s) format(s)` : ""}{cues.length ? `, ${cues.length} sous-titres` : ""}{texts.length ? `, ${texts.length} texte(s)` : ""})</>}
                  </button>
                  <ul className="space-y-2">
                    {exports.map((e) => (
                      <li key={e.id} className="rounded-lg border border-zinc-800 p-2">
                        <div className="flex items-center gap-2">
                          <span className={`h-2 w-2 rounded-full ${e.status === "done" ? "bg-green-500" : e.status === "error" ? "bg-red-500" : "animate-pulse bg-amber-400"}`} />
                          <span className="truncate font-medium">{e.name}</span>
                          <span className="ml-auto text-xs text-zinc-500">{e.status === "running" ? `${Math.round(e.progress * 100)} %` : fmtDuration(e.durationS)}</span>
                        </div>
                        {e.status === "running" ? <div className="mt-1 h-1.5 overflow-hidden rounded bg-zinc-800"><div className="h-full bg-green-500" style={{ width: `${e.progress * 100}%` }} /></div> : null}
                        {e.status === "error" ? <div className="mt-1 text-xs text-red-300">{e.error}</div> : null}
                        {e.url ? (
                          <div className="mt-2 flex gap-2">
                            {e.kind === "mp3" || e.kind === "wav" ? <audio src={e.url} controls className="w-56 self-center" /> : <video src={e.url} controls className="h-36 rounded bg-black" />}
                            {e.coverUrl ? <img src={e.coverUrl} alt="" className="h-36 rounded" /> : null}
                            <div className="flex flex-col justify-end gap-1">
                              {e.kind === "mp3" || e.kind === "wav" ? (
                                <button onClick={() => api.montageToMusic(e.id).then((r) => { notify(`Ajouté à Mes musiques : ${r.file}`); loadMusic(); }).catch((x: Error) => notify(x.message))} className="rounded-lg bg-green-500 px-3 py-1.5 text-xs font-semibold text-black hover:bg-green-400">🎵 Ajouter à Mes musiques</button>
                              ) : (
                                <button onClick={() => setPublish({ source: { kind: "montage", id: e.id }, title: e.name })} className="rounded-lg bg-green-500 px-3 py-1.5 text-xs font-semibold text-black hover:bg-green-400">📣 Publier partout</button>
                              )}
                              {e.coverUrl ? <a href={e.coverUrl} download className="rounded-lg border border-zinc-700 px-3 py-1.5 text-center text-xs hover:bg-zinc-800">Couverture</a> : null}
                              <a href={e.url} download={`${(e.name || "montage").replace(/[\\/:*?"<>|]/g, "")}.${e.kind && e.kind !== "video" ? e.kind : "mp4"}`} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-center text-xs hover:bg-zinc-800">Télécharger{e.kind && e.kind !== "video" ? ` ${e.kind.toUpperCase()}` : ""}</a>
                            </div>
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Écran large : lecture et timeline restent collées en bas pendant qu'on règle les outils. */}
        <div className="montage-dock space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button onClick={togglePlay} className="rounded-lg bg-zinc-100 px-3 py-1.5 font-semibold text-black hover:bg-white">{playing ? "❚❚ Pause" : "▶ Lire"}</button>
          <button onClick={() => setBigPreview(!bigPreview)} className="rounded-lg border border-zinc-700 px-2 py-1.5 text-xs hover:bg-zinc-800" title="Agrandir l'aperçu">{bigPreview ? "⤡ Réduire" : "⤢ Agrandir"}</button>
          <span className="font-mono text-xs text-zinc-400">{fmtS(head)} / {fmtS(total)}</span>
          <span className="mx-2 h-5 w-px bg-zinc-700" />
          <button onClick={splitAtHead} className="rounded-lg border border-zinc-700 px-3 py-1.5 hover:bg-zinc-800">✂ Couper au curseur</button>
          <button onClick={joinNext} className="rounded-lg border border-zinc-700 px-3 py-1.5 hover:bg-zinc-800" title="Recolle le morceau cliqué avec le suivant (annule une coupe)">⛓ Recoller au suivant</button>
          <button onClick={joinAll} className="rounded-lg border border-zinc-700 px-3 py-1.5 hover:bg-zinc-800" title="Annule toutes les coupes qui peuvent l'être">⛓ Tout recoller</button>
          <button onClick={setInHere} className="rounded-lg border border-zinc-700 px-3 py-1.5 hover:bg-zinc-800">[ Début ici</button>
          <button onClick={setOutHere} className="rounded-lg border border-zinc-700 px-3 py-1.5 hover:bg-zinc-800">Fin ici ]</button>
          <button onClick={() => goTo(head - 1)} className="rounded-lg border border-zinc-700 px-2 py-1.5 hover:bg-zinc-800">-1 s</button>
          <button onClick={() => goTo(head - 0.1)} className="rounded-lg border border-zinc-700 px-2 py-1.5 hover:bg-zinc-800">-0,1</button>
          <button onClick={() => goTo(head + 0.1)} className="rounded-lg border border-zinc-700 px-2 py-1.5 hover:bg-zinc-800">+0,1</button>
          <button onClick={() => goTo(head + 1)} className="rounded-lg border border-zinc-700 px-2 py-1.5 hover:bg-zinc-800">+1 s</button>
          <label className="flex items-center gap-1 text-xs text-zinc-400"><input type="checkbox" checked={showThumbs} onChange={(e) => setShowThumbs(e.target.checked)} className="accent-green-500" /> Miniatures et onde</label>
          {picked ? (
            <span className="flex flex-wrap items-center gap-1 rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-200">
              Sélection : {picked.label}
              {picked.kind !== "zone" && picked.kind !== "music" ? <button onClick={duplicatePicked} className="rounded border border-zinc-600 px-1.5 hover:bg-zinc-700" title="Ctrl+D">⧉ Dupliquer</button> : null}
              {picked.kind === "zone" ? <span className="text-zinc-400">Étire-la ou glisse-la au-delà du morceau : elle traverse les morceaux suivants.</span> : null}
              {picked.kind === "sound" ? <button onClick={splitAtHead} className="rounded border border-zinc-600 px-1.5 hover:bg-zinc-700" title="S">✂ Couper ici</button> : null}
              {picked.kind === "sound" ? <button onClick={() => { const x = sounds.find((y) => y.id === picked.id); if (x) soundToVoice(x); }} disabled={Boolean(voixBusy)} title="Garde seulement la voix de ce passage et l'ajoute aux voix pour créer des vidéos" className="rounded border border-amber-600 px-1.5 text-amber-300 hover:bg-amber-950 disabled:opacity-50">{voixBusy ? `🗣️ Voix ${voixBusy}` : "🗣️ Ajouter aux voix"}</button> : null}
              {picked.kind === "clip" && clips.findIndex((c) => c.uid === picked.id) < clips.length - 1 ? <button onClick={mergeWithNext} disabled={mergeBusy} className="rounded border border-zinc-600 px-1.5 hover:bg-zinc-700 disabled:opacity-50">{mergeBusy ? `Fusion ${Math.round(mergePct * 100)} %` : "🔗 Fusionner avec le suivant"}</button> : null}
              {picked.kind === "clip" ? <button onClick={() => { const c = clips.find((x) => x.uid === picked.id); if (c) detachAudio(c); }} disabled={musicBusy} className="rounded border border-zinc-600 px-1.5 hover:bg-zinc-700 disabled:opacity-50">🔊 Détacher le son</button> : null}
              <button onClick={remove} className="rounded border border-red-900 px-1.5 text-red-300 hover:bg-red-950" title="Suppr">Supprimer</button>
              <span className="text-zinc-500">Échap pour lâcher</span>
            </span>
          ) : null}
          <span className="ml-auto text-xs text-zinc-500">Glisse sur la barre, tire les bords d'un clip. Sous les clips : chaque ajout a sa barre, à glisser ou à étirer. Clavier : espace, ← →, S, I, O, Suppr, Ctrl+Z / Ctrl+Y.</span>
        </div>
        <div
          ref={trackRef}
          onDragOver={(e) => { if (e.dataTransfer.types.includes("application/rehook-clip") || e.dataTransfer.types.includes("application/rehook-music")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
          onDrop={(e) => {
            const mf = e.dataTransfer.getData("application/rehook-music");
            if (mf) {
              e.preventDefault();
              addSound(mf, total > 0 ? xToTime(e.clientX) : 0);
              notify("Son posé sur la piste son, là où tu l'as lâché.");
              return;
            }
            const raw = e.dataTransfer.getData("application/rehook-clip");
            if (!raw) return;
            e.preventDefault();
            const d = JSON.parse(raw) as { src: ClipSource; name: string; url: string; durationS: number | null };
            add(d.src, d.name, d.url, d.durationS);
          }}
          className="relative min-h-24 w-full cursor-col-resize select-none overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 touch-none"
          onPointerDown={onTrackDown}
          onPointerMove={onTrackMove}
          onPointerUp={onTrackUp}
          onPointerCancel={onTrackUp}
        >
          {!clips.length ? <div className="grid h-full place-items-center px-2 text-center text-xs text-zinc-500">{audioOnly ? "🎬 Partie vidéo vide : son seul. Les sons sont sur la piste son, en dessous : glisse-les, tire leurs bords, Ctrl+D pour dupliquer, puis Export en Son MP3 ou WAV." : musicSel ? "Glisse ici des vidéos du chutier. Ta musique se placera dessous, dans la partie son." : "Glisse ici des vidéos du chutier (ou double-clic dessus, ou « + Ajouter »). Pour un son : chutier 🎵 Musiques, « + Son » ou glisse-le ici."}</div> : null}
          <div className="flex h-14">
            {clips.map((c, i) => (
              <div
                key={c.uid}
                onPointerDown={() => {
                  setSel(c.uid);
                  setTool("clip");
                  setPicked({ kind: "clip", id: c.uid, label: `le morceau « ${c.name.slice(0, 30)} »` });
                }}
                style={{ width: `${(clipLen(c) / Math.max(0.01, timelineLen)) * 100}%`, background: `hsl(${(i * 67) % 360} 45% ${sel === c.uid ? 38 : 24}%)` }}
                className={`relative h-full overflow-hidden border-r border-black/50 px-3 py-1 text-xs ${sel === c.uid ? "ring-2 ring-inset ring-green-400" : ""}`}
                title={`${c.name} : ${fmtS(c.inS)} à ${fmtS(c.outS)}`}
              >
                {zonesOf(c).map((z, n) => (
                  <div key={`gz${n}`} title="Zone de gomme" className="pointer-events-none absolute bottom-0 z-10 h-1.5 bg-red-500" style={{ left: `${((z.start - c.inS) / Math.max(0.01, c.outS - c.inS)) * 100}%`, width: `${Math.max(0.5, ((z.end - z.start) / Math.max(0.01, c.outS - c.inS)) * 100)}%` }} />
                ))}
                {showThumbs ? (
                  <div
                    className="pointer-events-none absolute inset-0 opacity-70"
                    style={{
                      backgroundImage: c.source.kind === "video" && !dl[c.source.id]?.ready ? undefined : `url(${api.thumbsUrl(c.source)}?g=${srcGen})`,
                      backgroundSize: `${(c.durationS / Math.max(0.1, c.outS - c.inS)) * 100}% 100%`,
                      backgroundPosition: `${(c.inS / Math.max(0.1, c.durationS - (c.outS - c.inS))) * 100}% 0`,
                      backgroundRepeat: "no-repeat",
                    }}
                  />
                ) : null}
                {showThumbs && !c.mute ? (
                  <div
                    className="pointer-events-none absolute bottom-0 left-0 h-1/3 w-full opacity-80"
                    style={{
                      backgroundImage: c.source.kind === "video" && !dl[c.source.id]?.ready ? undefined : `url(${api.waveUrl(c.source)}?g=${srcGen})`,
                      backgroundSize: `${(c.durationS / Math.max(0.1, c.outS - c.inS)) * 100}% 100%`,
                      backgroundPosition: `${(c.inS / Math.max(0.1, c.durationS - (c.outS - c.inS))) * 100}% 0`,
                      backgroundRepeat: "no-repeat",
                    }}
                  />
                ) : null}
                <div className="relative truncate font-medium drop-shadow">{c.name}</div>
                <div className="relative truncate text-[10px] opacity-90 drop-shadow">{fmtS(c.inS)} → {fmtS(c.outS)} {c.speed !== 1 ? `· x${c.speed}` : ""} {c.mute ? "· 🔇" : ""} {c.effects.length ? `· ${c.effects.length} effet(s)` : ""}</div>
                {i < clips.length - 1 ? (
                  <button
                    onPointerDown={(e) => { e.stopPropagation(); setSel(c.uid); setTool("clip"); setPicked({ kind: "clip", id: c.uid, label: `le morceau « ${c.name.slice(0, 30)} »` }); }}
                    title="Raccord avec le morceau suivant : clique pour choisir un fondu (outil Clip)"
                    className="absolute bottom-1 right-3 z-20 rounded bg-black/70 px-1 text-[10px] text-white hover:bg-black"
                  >
                    {joinOf(i) ? `⋈ ${TRANSITIONS.find(([k]) => k === joinOf(i)!.type)?.[1] ?? "fondu"}` : "| coupe"}
                  </button>
                ) : null}
                <div onPointerDown={(e) => startTrim(e, c, "in")} className="absolute left-0 top-0 h-full w-2 cursor-ew-resize bg-white/20 hover:bg-green-400/70" title="Tirer pour couper le début" />
                <div onPointerDown={(e) => startTrim(e, c, "out")} className="absolute right-0 top-0 h-full w-2 cursor-ew-resize bg-white/20 hover:bg-green-400/70" title="Tirer pour couper la fin" />
              </div>
            ))}
          </div>
          <div className="relative h-5 border-t border-zinc-800">
            {cues.map((c) => (
              <div key={c.id} className="absolute top-1 h-3 rounded bg-yellow-400/70" style={{ left: `${(c.start / Math.max(0.01, total)) * 100}%`, width: `${Math.max(0.3, ((c.end - c.start) / Math.max(0.01, total)) * 100)}%` }} title={c.text} />
            ))}
          </div>
          {/* Pistes : tout ce qu'on ajoute (textes, logos et images, zones de gomme, musique) a sa barre sous les clips,
              avec son nom. On la glisse pour la déplacer, on tire ses bords pour l'allonger ou la raccourcir. */}
          {lanes.map((l) => (
            <div key={l.key} className="relative h-6 border-t border-zinc-800/60">
              <div
                onPointerDown={(e) => dragLane(e, l, "move")}
                title={`${l.label} : de ${fmtS(l.start)} à ${fmtS(l.end)}${l.fixed ? "" : ". Glisse pour déplacer, tire un bord pour changer la durée."}`}
                className={`absolute top-0.5 flex h-5 items-center overflow-hidden rounded text-[10px] font-medium text-black ${l.color} ${l.fixed ? "cursor-default opacity-70" : "cursor-grab active:cursor-grabbing"} ${l.active ? "ring-2 ring-white" : ""}`}
                style={{ left: `${(l.start / Math.max(0.01, total)) * 100}%`, width: `${Math.max(0.6, ((l.end - l.start) / Math.max(0.01, total)) * 100)}%`, minWidth: 14 }}
              >
                {!l.fixed ? <span onPointerDown={(e) => dragLane(e, l, "start")} className="h-full w-1.5 shrink-0 cursor-ew-resize bg-black/40 hover:bg-black/70" /> : null}
                <span className="min-w-0 flex-1 truncate px-1">{l.label}</span>
                {!l.fixed ? <span onPointerDown={(e) => dragLane(e, l, "end")} className="h-full w-1.5 shrink-0 cursor-ew-resize bg-black/40 hover:bg-black/70" /> : null}
              </div>
            </div>
          ))}
          {total > 0 ? <div className="pointer-events-none absolute top-0 h-full w-0.5 bg-red-500" style={{ left: `${(head / total) * 100}%` }} /> : null}
        </div>
        </div>
      </div>
    </div>
  );
};
