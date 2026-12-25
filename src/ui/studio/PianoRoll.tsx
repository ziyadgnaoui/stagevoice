import { useEffect, useRef } from "react";
import { noteName } from "../../audio/pitchMath";
import type { StudioPreview } from "../../studio/preview";
import { useStudio, type StudioNote } from "../../studio/store";

export interface TapState {
  /** Instant (s) où la touche de frappe a été enfoncée, ou null. */
  downAt: number | null;
  /** Voix captée pendant une dictée (temps de la chanson, hauteur MIDI). */
  trail?: { t: number; midi: number }[];
}

interface View {
  start: number;
  pps: number;
  lo: number;
  hi: number;
  follow: boolean;
}

type Drag =
  | { kind: "move"; x0: number; y0: number; primary: StudioNote; orig: Map<number, StudioNote>; edited: boolean }
  | { kind: "start" | "end"; x0: number; orig: StudioNote; edited: boolean }
  | { kind: "pan"; x0: number; start0: number; moved: boolean };

const GUTTER = 52;
const RULER = 24;
const EDGE = 7;

/** Piano-roll : notes, courbe de voix détectée, grille du tempo, tête de lecture. */
export function PianoRoll({ preview, tap, onSeek }: { preview: StudioPreview | null; tap: React.MutableRefObject<TapState>; onSeek: (t: number) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ start: 0, pps: 110, lo: 48, hi: 74, follow: true });
  const drag = useRef<Drag | null>(null);
  const size = useRef({ w: 800, h: 400 });
  const lastClick = useRef(0);

  // Ajuste la plage de hauteurs aux notes à l'ouverture.
  useEffect(() => {
    const notes = useStudio.getState().notes;
    if (notes.length) {
      const mids = notes.map((n) => n.midi);
      const lo = Math.min(...mids) - 3;
      const hi = Math.max(...mids) + 3;
      const pad = Math.max(0, 16 - (hi - lo)) / 2;
      view.current.lo = Math.max(24, Math.floor(lo - pad));
      view.current.hi = Math.min(100, Math.ceil(hi + pad));
      view.current.start = Math.max(0, notes[0].start - 1.5);
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const ro = new ResizeObserver(() => {
      const r = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size.current = { w: r.width, h: r.height };
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      canvas.style.width = `${r.width}px`;
      canvas.style.height = `${r.height}px`;
    });
    ro.observe(wrap);
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const st = useStudio.getState();
      preview?.tick(st.notes);
      draw(canvas, size.current, view.current, st, preview, tap.current);
    };
    raf = requestAnimationFrame(loop);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      if (e.ctrlKey || e.metaKey) {
        const t = v.start + (x - GUTTER) / v.pps;
        v.pps = Math.max(20, Math.min(900, v.pps * Math.exp(-e.deltaY * 0.0015)));
        v.start = Math.max(0, t - (x - GUTTER) / v.pps);
      } else if (e.altKey) {
        const d = Math.sign(e.deltaY);
        v.lo = Math.max(24, Math.min(90, v.lo + d));
        v.hi = Math.max(v.lo + 10, Math.min(110, v.hi + d));
      } else {
        v.start = Math.max(0, v.start + (e.deltaX + e.deltaY) / v.pps);
        v.follow = false;
      }
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [preview, tap]);

  const geom = () => {
    const v = view.current;
    const rows = v.hi - v.lo + 1;
    const rh = (size.current.h - RULER) / rows;
    return {
      v,
      rh,
      tx: (t: number) => GUTTER + (t - v.start) * v.pps,
      xt: (x: number) => v.start + (x - GUTTER) / v.pps,
      ym: (m: number) => RULER + (v.hi - m) * rh,
      my: (y: number) => v.hi - Math.floor((y - RULER) / rh),
    };
  };

  const hit = (x: number, y: number): { note: StudioNote; edge: "start" | "end" | null } | null => {
    const g = geom();
    const notes = useStudio.getState().notes;
    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      const x0 = g.tx(n.start);
      const x1 = g.tx(n.end);
      const y0 = g.ym(n.midi);
      if (x >= x0 - 2 && x <= x1 + 2 && y >= y0 && y <= y0 + g.rh) {
        const edge = x1 - x0 > 3 * EDGE ? (x - x0 < EDGE ? "start" : x1 - x < EDGE ? "end" : null) : null;
        return { note: n, edge };
      }
    }
    return null;
  };

  const snapTime = (t: number, free: boolean) => {
    const st = useStudio.getState();
    if (!st.snap || free) return t;
    const step = 60 / st.meta.bpm / 4;
    return st.meta.beatOffset + Math.round((t - st.meta.beatOffset) / step) * step;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    e.currentTarget.setPointerCapture(e.pointerId);
    const st = useStudio.getState();
    const g = geom();
    if (y < RULER) {
      onSeek(Math.max(0, g.xt(x)));
      drag.current = null;
      return;
    }
    const h = hit(x, y);
    const now = performance.now();
    const dbl = now - lastClick.current < 320;
    lastClick.current = now;
    if (h) {
      let sel = st.selected;
      if (e.shiftKey) sel = sel.includes(h.note.id) ? sel.filter((i) => i !== h.note.id) : [...sel, h.note.id];
      else if (!sel.includes(h.note.id)) sel = [h.note.id];
      st.select(sel);
      if (h.edge) drag.current = { kind: h.edge, x0: x, orig: { ...h.note }, edited: false };
      else {
        const orig = new Map<number, StudioNote>();
        for (const n of st.notes) if (sel.includes(n.id)) orig.set(n.id, { ...n });
        drag.current = { kind: "move", x0: x, y0: y, primary: { ...h.note }, orig, edited: false };
      }
      return;
    }
    if (dbl) {
      const t = snapTime(g.xt(x), e.altKey);
      const step = 60 / st.meta.bpm / 2;
      st.addNote(Math.max(0, t), g.my(y), Math.max(0.12, step));
      drag.current = null;
      return;
    }
    if (!e.shiftKey) st.select([]);
    drag.current = { kind: "pan", x0: x, start0: g.v.start, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const d = drag.current;
    const g = geom();
    if (!d) {
      const h = y > RULER ? hit(x, y) : null;
      e.currentTarget.style.cursor = h ? (h.edge ? "ew-resize" : "grab") : y < RULER ? "pointer" : "crosshair";
      return;
    }
    const st = useStudio.getState();
    if (d.kind === "pan") {
      if (Math.abs(x - d.x0) > 3) d.moved = true;
      g.v.start = Math.max(0, d.start0 - (x - d.x0) / g.v.pps);
      g.v.follow = false;
      return;
    }
    const dx = (x - d.x0) / g.v.pps;
    if (Math.abs(x - d.x0) < 2 && (d.kind !== "move" || Math.abs(y - d.y0) < 3)) return;
    if (!d.edited) {
      st.beginEdit();
      d.edited = true;
    }
    if (d.kind === "move") {
      const newStart = Math.max(0, snapTime(d.primary.start + dx, e.altKey));
      const dt = newStart - d.primary.start;
      const dm = Math.round(-(y - d.y0) / g.rh);
      st.live(
        st.notes.map((n) => {
          const o = d.orig.get(n.id);
          return o ? { ...n, start: Math.max(0, o.start + dt), end: Math.max(0, o.start + dt) + (o.end - o.start), midi: o.midi + dm } : n;
        }),
      );
    } else {
      const o = d.orig;
      st.live(
        st.notes.map((n) => {
          if (n.id !== o.id) return n;
          if (d.kind === "start") return { ...n, start: Math.min(o.end - 0.04, Math.max(0, snapTime(o.start + dx, e.altKey))) };
          return { ...n, end: Math.max(o.start + 0.04, snapTime(o.end + dx, e.altKey)) };
        }),
      );
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === "pan" && !d.moved) {
      const rect = e.currentTarget.getBoundingClientRect();
      onSeek(Math.max(0, geom().xt(e.clientX - rect.left)));
    }
  };

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden rounded-xl border border-white/10 bg-[#0b0814]">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 touch-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={(e) => e.preventDefault()}
      />
      <button
        className="absolute bottom-2 right-2 rounded-md bg-white/10 px-2 py-1 text-[11px] text-white/70 hover:bg-white/20"
        onClick={() => (view.current.follow = true)}
      >
        Suivre la lecture
      </button>
    </div>
  );
}

function draw(
  canvas: HTMLCanvasElement,
  size: { w: number; h: number },
  v: View,
  st: ReturnType<typeof useStudio.getState>,
  preview: StudioPreview | null,
  tap: TapState,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = canvas.width / Math.max(1, size.w);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const { w, h } = size;
  const rows = v.hi - v.lo + 1;
  const rh = (h - RULER) / rows;
  const playhead = preview?.time ?? 0;
  const visible = (w - GUTTER) / v.pps;
  if (preview?.playing && v.follow) {
    const px = (playhead - v.start) / visible;
    if (px > 0.72 || px < 0) v.start = Math.max(0, playhead - visible * 0.18);
  }
  const tx = (t: number) => GUTTER + (t - v.start) * v.pps;
  const ym = (m: number) => RULER + (v.hi - m) * rh;
  ctx.clearRect(0, 0, w, h);
  // Lignes du clavier
  for (let m = v.lo; m <= v.hi; m++) {
    const pc = ((m % 12) + 12) % 12;
    const black = [1, 3, 6, 8, 10].includes(pc);
    ctx.fillStyle = black ? "#0e0a18" : "#141024";
    ctx.fillRect(GUTTER, ym(m), w - GUTTER, rh);
    if (pc === 0) {
      ctx.fillStyle = "rgba(255,255,255,0.10)";
      ctx.fillRect(GUTTER, ym(m) + rh - 1, w - GUTTER, 1);
    }
  }
  // Grille du tempo
  const beat = 60 / Math.max(30, st.meta.bpm);
  const firstBeat = Math.floor((v.start - st.meta.beatOffset) / beat);
  for (let b = firstBeat; ; b++) {
    const t = st.meta.beatOffset + b * beat;
    const x = tx(t);
    if (x > w) break;
    if (x < GUTTER) continue;
    const bar = ((b % 4) + 4) % 4 === 0;
    ctx.fillStyle = bar ? "rgba(255,255,255,0.13)" : "rgba(255,255,255,0.045)";
    ctx.fillRect(x, RULER, 1, h - RULER);
    if (bar && v.pps * beat * 4 > 40) {
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.font = "10px ui-monospace, monospace";
      ctx.fillText(String(Math.floor(b / 4) + 1), x + 3, RULER - 12);
    }
  }
  // Courbe de voix détectée
  const c = st.contour;
  if (c) {
    const f0 = Math.max(0, Math.floor(v.start * c.fps));
    const f1 = Math.min(c.midi.length, Math.ceil((v.start + visible) * c.fps) + 1);
    ctx.strokeStyle = "rgba(103,232,249,0.85)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let pen = false;
    for (let f = f0; f < f1; f++) {
      const m = c.midi[f];
      if (!Number.isFinite(m) || m < v.lo - 1 || m > v.hi + 1) {
        pen = false;
        continue;
      }
      const x = tx(f / c.fps);
      const y = ym(m) + rh / 2;
      if (pen) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      pen = true;
    }
    ctx.stroke();
  }
  // Notes
  const sel = new Set(st.selected);
  ctx.font = "600 12px Inter, system-ui, sans-serif";
  ctx.textBaseline = "middle";
  for (const n of st.notes) {
    const x0 = tx(n.start);
    const x1 = tx(n.end);
    if (x1 < GUTTER || x0 > w) continue;
    const y = ym(n.midi);
    const ww = Math.max(2, x1 - x0);
    const type = n.type ?? "normal";
    const grad = ctx.createLinearGradient(0, y, 0, y + rh);
    if (type === "golden") {
      grad.addColorStop(0, "#ffe58a");
      grad.addColorStop(1, "#e0a516");
    } else if (type === "freestyle") {
      grad.addColorStop(0, "rgba(170,170,200,0.45)");
      grad.addColorStop(1, "rgba(120,120,150,0.45)");
    } else {
      grad.addColorStop(0, "#f472d0");
      grad.addColorStop(1, "#8b5cf6");
    }
    ctx.fillStyle = grad;
    roundRect(ctx, x0, y + 1, ww, rh - 2, Math.min(6, rh / 3));
    ctx.fill();
    if (n.conf < 0.5 && type !== "freestyle") {
      ctx.strokeStyle = "#fb923c";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (sel.has(n.id)) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (n.newLine) {
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.fillRect(x0 - 3, RULER, 1, h - RULER);
    }
    const label = n.lyric.replace(/^~/, n.lyric === "~" ? "~" : "");
    if (label && ww > 14) {
      ctx.fillStyle = type === "golden" ? "#2a1a00" : "#ffffff";
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0 + 2, y, ww - 4, rh);
      ctx.clip();
      ctx.fillText(label, x0 + 5, y + rh / 2);
      ctx.restore();
    } else if (label) {
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.fillText(label, x0, y - 7);
    }
  }
  // Frappe en cours (mode tap)
  if (tap.downAt !== null && preview) {
    const x0 = tx(tap.downAt);
    const x1 = tx(preview.time);
    ctx.fillStyle = "rgba(255,210,74,0.45)";
    ctx.fillRect(x0, RULER, Math.max(2, x1 - x0), h - RULER);
  }
  // Voix captée pendant la dictée
  if (tap.trail?.length) {
    ctx.fillStyle = "#fb7185";
    for (const p of tap.trail) {
      const x = tx(p.t);
      if (x >= GUTTER) ctx.fillRect(x - 1.5, ym(p.midi) + rh / 2 - 1.5, 3, 3);
    }
  }
  // Clavier (noms des notes)
  ctx.fillStyle = "#0b0814";
  ctx.fillRect(0, 0, GUTTER, h);
  ctx.font = "10px ui-monospace, monospace";
  for (let m = v.lo; m <= v.hi; m++) {
    const pc = ((m % 12) + 12) % 12;
    if (rh < 9 && pc !== 0) continue;
    ctx.fillStyle = pc === 0 ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.4)";
    ctx.fillText(noteName(m, true), 6, ym(m) + rh / 2);
  }
  // Règle et tête de lecture
  ctx.fillStyle = "#100b1c";
  ctx.fillRect(GUTTER, 0, w - GUTTER, RULER);
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.font = "10px ui-monospace, monospace";
  const stepS = v.pps > 200 ? 1 : v.pps > 60 ? 5 : 10;
  for (let s = Math.ceil(v.start / stepS) * stepS; tx(s) < w; s += stepS) {
    const x = tx(s);
    ctx.fillRect(x, RULER - 6, 1, 6);
    ctx.fillText(`${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`, x + 3, 8);
  }
  const px = tx(playhead);
  if (px >= GUTTER && px <= w) {
    ctx.fillStyle = "#ff4d6d";
    ctx.fillRect(px - 1, 0, 2, h);
    ctx.beginPath();
    ctx.moveTo(px - 6, 0);
    ctx.lineTo(px + 6, 0);
    ctx.lineTo(px, 8);
    ctx.fill();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
