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
