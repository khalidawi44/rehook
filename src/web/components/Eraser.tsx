import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

// Gomme : on peint sur l'aperçu les zones à effacer (emoji, logo, texte incrusté). À l'export, ces zones sont
// reconstruites à partir des couleurs qui les entourent.

type Stroke = { size: number; pts: [number, number][] };
export type EraserHandle = { undo: () => void; clear: () => void; isEmpty: () => boolean; toMask: () => Promise<Blob> };

/** Calque de peinture posé sur l'aperçu. w et h : taille de travail du masque (même forme que la vidéo). */
export const EraserCanvas = forwardRef<EraserHandle, { w: number; h: number; brush: number; baseUrl?: string | null }>(({ w, h, brush, baseUrl }, ref) => {
  const cv = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const base = useRef<HTMLImageElement | null>(null);
  const baseOff = useRef(false);

  const paint = (ctx: CanvasRenderingContext2D, color: string, withBase: boolean) => {
    if (withBase && base.current && !baseOff.current) {
      // Le masque déjà enregistré : ses zones blanches reprennent la couleur du pinceau.
      const tmp = document.createElement("canvas");
      tmp.width = w;
      tmp.height = h;
      const t = tmp.getContext("2d")!;
      t.drawImage(base.current, 0, 0, w, h);
      const d = t.getImageData(0, 0, w, h);
      const rgb = color === "#ffffff" ? [255, 255, 255] : [255, 40, 40];
      for (let i = 0; i < d.data.length; i += 4) {
        const on = d.data[i] > 127;
        d.data[i] = rgb[0];
        d.data[i + 1] = rgb[1];
        d.data[i + 2] = rgb[2];
        d.data[i + 3] = on ? 255 : 0;
      }
      t.putImageData(d, 0, 0);
      ctx.drawImage(tmp, 0, 0);
    }
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of strokes.current) {
      ctx.lineWidth = s.size;
      ctx.beginPath();
      s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (s.pts.length === 1) ctx.lineTo(s.pts[0][0] + 0.01, s.pts[0][1]);
      ctx.stroke();
    }
  };
  const redraw = () => {
    const c = cv.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    paint(ctx, "#ff2828", true);
  };

  useEffect(() => {
    strokes.current = [];
    baseOff.current = false;
    base.current = null;
    if (baseUrl) {
      const img = new Image();
      img.onload = () => {
        base.current = img;
        redraw();
      };
      img.src = baseUrl;
    }
    redraw();
  }, [baseUrl, w, h]);

  useImperativeHandle(ref, () => ({
    undo: () => {
      if (strokes.current.length) strokes.current.pop();
      else baseOff.current = true;
      redraw();
    },
    clear: () => {
      strokes.current = [];
      baseOff.current = true;
      redraw();
    },
    isEmpty: () => !strokes.current.length && (!base.current || baseOff.current),
    toMask: () =>
      new Promise<Blob>((resolve, reject) => {
        const m = document.createElement("canvas");
        m.width = w;
        m.height = h;
        const ctx = m.getContext("2d")!;
        ctx.fillStyle = "#000000";
        ctx.fillRect(0, 0, w, h);
        paint(ctx, "#ffffff", true);
        m.toBlob((b) => (b ? resolve(b) : reject(new Error("Masque impossible à créer"))), "image/png");
      }),
  }));

  const pos = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h];
  };
  return (
    <canvas
      ref={cv}
      width={w}
      height={h}
      className="absolute inset-0 z-20 h-full w-full cursor-crosshair touch-none rounded-xl opacity-60"
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        // La taille du pinceau est donnée en pourcentage de la largeur de la vidéo.
        strokes.current.push({ size: Math.max(2, (brush / 100) * w), pts: [pos(e)] });
        redraw();
      }}
      onPointerMove={(e) => {
        if (!(e.buttons & 1) && e.pointerType === "mouse") return;
        const s = strokes.current[strokes.current.length - 1];
        if (!s || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        s.pts.push(pos(e));
        redraw();
      }}
    />
  );
});
EraserCanvas.displayName = "EraserCanvas";

/** L'image affichée par l'aperçu, à la forme de la vidéo finale, pour montrer le résultat de la gomme. */
export function grabFrame(video: HTMLVideoElement, W: number, H: number, fit: "cover" | "contain", padColor: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const k = Math.min(1, 1080 / Math.max(W, H));
    const c = document.createElement("canvas");
    c.width = Math.round((W * k) / 2) * 2;
    c.height = Math.round((H * k) / 2) * 2;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = padColor || "#000000";
    ctx.fillRect(0, 0, c.width, c.height);
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return reject(new Error("L'aperçu n'a pas encore d'image : lance la lecture une seconde puis mets en pause."));
    const s = fit === "cover" ? Math.max(c.width / vw, c.height / vh) : Math.min(c.width / vw, c.height / vh);
    ctx.drawImage(video, (c.width - vw * s) / 2, (c.height - vh * s) / 2, vw * s, vh * s);
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("Image impossible à lire"))), "image/jpeg", 0.92);
  });
}

// ---- Effacement visible pendant la lecture ----
// Même principe qu'à l'export, recalculé à chaque image dans le navigateur : chaque zone peinte est remplie à
// partir des pixels qui bordent son rectangle, et le remplissage n'est affiché que sous le coup de brosse.

type LiveMask = { alpha: Uint8ClampedArray; boxes: { x0: number; y0: number; x1: number; y1: number }[] };
const liveCache = new Map<string, Promise<LiveMask>>();

function loadLiveMask(url: string, w: number, h: number): Promise<LiveMask> {
  const key = `${url}|${w}x${h}`;
  if (!liveCache.has(key)) {
    liveCache.set(
      key,
      new Promise<LiveMask>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement("canvas");
          c.width = w;
          c.height = h;
          const ctx = c.getContext("2d", { willReadFrequently: true })!;
          ctx.filter = "blur(1px)";
          ctx.drawImage(img, 0, 0, w, h);
          const d = ctx.getImageData(0, 0, w, h).data;
          const alpha = new Uint8ClampedArray(w * h);
          for (let i = 0; i < w * h; i++) alpha[i] = d[i * 4];
          const seen = new Uint8Array(w * h);
          const boxes: LiveMask["boxes"] = [];
          for (let s = 0; s < w * h; s++) {
            if (seen[s] || alpha[s] < 8) continue;
            const b = { x0: w, y0: h, x1: 0, y1: 0 };
            const stack = [s];
            seen[s] = 1;
            while (stack.length) {
              const p = stack.pop()!;
              const x = p % w;
              const y = (p - x) / w;
              if (x < b.x0) b.x0 = x;
              if (x > b.x1) b.x1 = x;
              if (y < b.y0) b.y0 = y;
              if (y > b.y1) b.y1 = y;
              for (const q of [p + 1, p - 1, p + w, p - w]) {
                if (q < 0 || q >= w * h || seen[q] || alpha[q] < 8) continue;
                if ((q === p + 1 && x === w - 1) || (q === p - 1 && x === 0)) continue;
                seen[q] = 1;
                stack.push(q);
              }
            }
            boxes.push({ x0: Math.max(1, b.x0 - 2), y0: Math.max(1, b.y0 - 2), x1: Math.min(w - 2, b.x1 + 2), y1: Math.min(h - 2, b.y1 + 2) });
          }
          resolve({ alpha, boxes });
        };
        img.onerror = () => reject(new Error("masque illisible"));
        img.src = url;
      }),
    );
  }
  return liveCache.get(key)!;
}

export type LiveZone = { mask: string; start: number; end: number };

/** Calque posé sur l'aperçu : montre l'effacement en direct, en lecture comme à l'arrêt. `zones()` rend les zones du clip affiché. */
export const EraseLive: React.FC<{ video: React.RefObject<HTMLVideoElement | null>; zones: () => LiveZone[]; W: number; H: number; fit: "cover" | "contain" }> = ({ video, zones, W, H, fit }) => {
  const cv = useRef<HTMLCanvasElement>(null);
  const w = 360;
  const h = Math.max(2, Math.round((w * H) / W));
  useEffect(() => {
    const work = document.createElement("canvas");
    work.width = w;
    work.height = h;
    const wctx = work.getContext("2d", { willReadFrequently: true })!;
    let raf = 0;
    let alive = true;
    const ready = new Map<string, LiveMask>();
    const tick = () => {
      if (!alive) return;
      raf = requestAnimationFrame(tick);
      const out = cv.current;
      const v = video.current;
      if (!out || !v) return;
      const ctx = out.getContext("2d")!;
      const t = v.currentTime;
      const active = zones().filter((z) => t >= z.start - 0.001 && t <= z.end + 0.001);
      ctx.clearRect(0, 0, w, h);
      if (!active.length || !v.videoWidth) return;
      const s = fit === "cover" ? Math.max(w / v.videoWidth, h / v.videoHeight) : Math.min(w / v.videoWidth, h / v.videoHeight);
      wctx.fillStyle = "#000";
      wctx.fillRect(0, 0, w, h);
      wctx.drawImage(v, (w - v.videoWidth * s) / 2, (h - v.videoHeight * s) / 2, v.videoWidth * s, v.videoHeight * s);
      for (const z of active) {
        const m = ready.get(z.mask);
        if (!m) {
          loadLiveMask(`/public/masks/${z.mask}`, w, h).then((r) => ready.set(z.mask, r)).catch(() => {});
          continue;
        }
        for (const b of m.boxes) {
          const bw = b.x1 - b.x0 + 3;
          const bh = b.y1 - b.y0 + 3;
          const src = wctx.getImageData(b.x0 - 1, b.y0 - 1, bw, bh);
          const d = src.data;
          const o = ctx.createImageData(bw, bh);
          const at = (x: number, y: number) => (y * bw + x) * 4;
          for (let y = 1; y < bh - 1; y++) {
            const l = at(0, y);
            const r = at(bw - 1, y);
            const wl0 = 1 / y; // poids du bord haut et du bord bas, fixes sur la ligne
            const wb0 = 1 / (bh - 1 - y);
            for (let x = 1; x < bw - 1; x++) {
              const a = m.alpha[(b.y0 - 1 + y) * w + (b.x0 - 1 + x)];
              if (!a) continue;
              const tp = at(x, 0);
              const bt = at(x, bh - 1);
              const wl = 1 / x;
              const wr = 1 / (bw - 1 - x);
              const sum = wl + wr + wl0 + wb0;
              const i = at(x, y);
              o.data[i] = (d[l] * wl + d[r] * wr + d[tp] * wl0 + d[bt] * wb0) / sum;
              o.data[i + 1] = (d[l + 1] * wl + d[r + 1] * wr + d[tp + 1] * wl0 + d[bt + 1] * wb0) / sum;
              o.data[i + 2] = (d[l + 2] * wl + d[r + 2] * wr + d[tp + 2] * wl0 + d[bt + 2] * wb0) / sum;
              o.data[i + 3] = a;
            }
          }
          // putImageData ignore la transparence : on passe par un petit canevas pour superposer proprement.
          const tmp = document.createElement("canvas");
          tmp.width = bw;
          tmp.height = bh;
          tmp.getContext("2d")!.putImageData(o, 0, 0);
          ctx.drawImage(tmp, b.x0 - 1, b.y0 - 1);
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [video, zones, W, H, fit, h]);
  return <canvas ref={cv} width={w} height={h} className="pointer-events-none absolute inset-0 z-10 h-full w-full rounded-xl" />;
};
