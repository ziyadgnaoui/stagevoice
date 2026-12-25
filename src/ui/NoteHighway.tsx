import { useEffect, useRef } from "react";
import { DUEL_COLORS } from "../game/duel";
import type { Grade } from "../audio/pitchMath";
import { isSingable, type Song } from "../data/types";
import { live } from "../game/live";

const PAST = 1.6;
const FUTURE = 4.2;
const ROWS = 15;
const GRADE_COLOR: Record<Grade, string> = { perfect: "#ffd24a", good: "#4ade80", ok: "#fde047", miss: "rgba(248,113,113,0.55)" };

interface TrailPoint {
  t: number;
  m: number;
  c: string;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  c: string;
}

/**
 * Piste de notes défilante (façon karaoké de salon) : les notes arrivent de la droite,
 * la ligne verticale est « maintenant », la trace lumineuse est la voix du joueur.
 * La hauteur chantée est ramenée à l'octave de la note visée (le jeu note modulo l'octave).
 */
export function NoteHighway({ song, verdicts, parts }: { song: Song; verdicts: Map<number, Grade>; parts?: Int8Array | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const notes = song.notes.map((n, i) => ({ n, i })).filter(({ n }) => isSingable(n));
    const mids = notes.map(({ n }) => n.midi).sort((a, b) => a - b);
    let center = mids.length ? mids[mids.length >> 1] : 60;
    const trail: TrailPoint[] = [];
    const sparks: Spark[] = [];
    let raf = 0;
    let lastFrame = performance.now();

    const fold = (m: number, around: number) => m + 12 * Math.round((around - m) / 12);
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const nowMs = performance.now();
      const dt = Math.min(0.05, (nowMs - lastFrame) / 1000);
      lastFrame = nowMs;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = canvas.clientWidth;
      const H = canvas.clientHeight;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const now = live.songTime - live.latency;
      const pps = W / (PAST + FUTURE);
      const nowX = PAST * pps;
      const rowH = (H - 16) / ROWS;
      const tx = (t: number) => nowX + (t - now) * pps;

      // Centre vertical : suit en douceur les notes visibles.
      const vis = notes.filter(({ n }) => n.start < now + FUTURE && n.start + n.duration > now - PAST);
      if (vis.length) {
        const s = vis.map(({ n }) => n.midi).sort((a, b) => a - b);
        const target = (s[0] + s[s.length - 1]) / 2;
        center += (fold(target, center) - center) * Math.min(1, dt * 1.5);
      }
      const ym = (m: number) => H / 2 - (fold(m, center) - center) * rowH;

      // Lignes de portée discrètes
      for (let k = -7; k <= 7; k++) {
        const m = Math.round(center) + k;
        const y = ym(m);
        ctx.fillStyle = ((m % 12) + 12) % 12 === 0 ? "rgba(255,255,255,0.10)" : "rgba(255,255,255,0.035)";
        ctx.fillRect(0, y, W, 1);
      }

      // Notes
      let current: { m: number; golden: boolean } | null = null;
      for (const { n, i } of vis) {
        const x0 = tx(n.start);
        const x1 = tx(n.start + n.duration);
        const y = ym(n.midi);
        const h = rowH * 0.78;
        const golden = n.type === "golden";
        const freestyle = n.type === "freestyle";
        const isNow = now >= n.start && now < n.start + n.duration;
        const passed = now >= n.start + n.duration;
        const verdict = verdicts.get(i);
        ctx.save();
        if (freestyle) {
          // Note libre / rap : jugée sur le rythme. Contour pointillé, remplissage cyan, verdict une fois passée.
          roundRect(ctx, x0, y - h / 2, Math.max(3, x1 - x0), h, h / 2);
          if (passed) {
            ctx.globalAlpha = 0.7;
            ctx.fillStyle = verdict ? GRADE_COLOR[verdict] : "rgba(255,255,255,0.18)";
          } else ctx.fillStyle = isNow ? "rgba(103,232,249,0.5)" : "rgba(103,232,249,0.16)";
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = "rgba(165,243,252,0.85)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
          continue;
        }
        if (passed) {
          ctx.globalAlpha = 0.85;
          ctx.fillStyle = verdict ? GRADE_COLOR[verdict] : "rgba(255,255,255,0.35)";
        } else {
          const g = ctx.createLinearGradient(0, y - h / 2, 0, y + h / 2);
          if (golden) {
            g.addColorStop(0, "#fff3b0");
            g.addColorStop(1, "#f0a91a");
          } else if (parts && parts[i] >= 0) {
            // Duel : chaque joueur a sa couleur.
            g.addColorStop(0, "rgba(255,255,255,0.95)");
            g.addColorStop(1, DUEL_COLORS[parts[i]]);
          } else {
            g.addColorStop(0, "rgba(255,255,255,0.95)");
            g.addColorStop(1, "rgba(196,132,252,0.95)");
          }
          ctx.fillStyle = g;
          if (golden || isNow) {
            ctx.shadowColor = golden ? "#ffd24a" : parts && parts[i] >= 0 ? DUEL_COLORS[parts[i]] : "#e879f9";
            ctx.shadowBlur = isNow ? 22 : 12;
          }
        }
        roundRect(ctx, x0, y - h / 2, Math.max(3, x1 - x0), h, h / 2);
        ctx.fill();
        // Partie déjà chantée de la note en cours, colorée selon la justesse.
        if (isNow) {
          current = { m: n.midi, golden };
          ctx.shadowBlur = 0;
          ctx.fillStyle = live.grade ? GRADE_COLOR[live.grade] : "rgba(255,255,255,0.25)";
          ctx.globalAlpha = 0.9;
          roundRect(ctx, x0, y - h / 2, Math.max(3, nowX - x0), h, h / 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Trace de la voix
      const playing = live.phase === "playing";
      if (playing && live.sungMidi !== null) {
        const around = current ? current.m : live.targetMidi ?? center;
        const m = fold(live.sungMidi, around);
        const c = live.grade && current ? GRADE_COLOR[live.grade] : "rgba(165,243,252,0.9)";
        trail.push({ t: now, m, c });
        if (live.grade === "perfect" && current && Math.random() < 0.6) {
          sparks.push({ x: nowX, y: ym(m), vx: -40 - Math.random() * 90, vy: (Math.random() - 0.5) * 120, life: 0.6, c: current.golden ? "#fff1a8" : "#ffd24a" });
        }
      } else if (playing) trail.push({ t: now, m: NaN, c: "" });
      while (trail.length && trail[0].t < now - PAST - 0.2) trail.shift();
      ctx.lineCap = "round";
      ctx.lineWidth = 3.5;
      ctx.shadowBlur = 10;
      for (let k = 1; k < trail.length; k++) {
        const a = trail[k - 1];
        const b = trail[k];
        if (!Number.isFinite(a.m) || !Number.isFinite(b.m) || b.t - a.t > 0.1 || Math.abs(b.m - a.m) > 4) continue;
        ctx.strokeStyle = b.c;
        ctx.shadowColor = b.c;
        ctx.beginPath();
        ctx.moveTo(tx(a.t), ym(a.m));
        ctx.lineTo(tx(b.t), ym(b.m));
        ctx.stroke();
      }
      ctx.shadowBlur = 0;

      // Étincelles sur les notes parfaites
      for (let k = sparks.length - 1; k >= 0; k--) {
        const s = sparks[k];
        s.life -= dt;
        if (s.life <= 0) {
          sparks.splice(k, 1);
          continue;
        }
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 160 * dt;
        ctx.globalAlpha = Math.min(1, s.life * 2);
        ctx.fillStyle = s.c;
        ctx.fillRect(s.x, s.y, 2.5, 2.5);
      }
      ctx.globalAlpha = 1;

      // Ligne « maintenant » + curseur de voix
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(0.5, "rgba(255,255,255,0.75)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(nowX - 1, 0, 2, H);
      const last = trail[trail.length - 1];
      if (last && Number.isFinite(last.m) && playing) {
        ctx.beginPath();
        ctx.arc(nowX, ym(last.m), 6.5, 0, Math.PI * 2);
        ctx.fillStyle = last.c;
        ctx.shadowColor = last.c;
        ctx.shadowBlur = 18;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [song, verdicts, parts]);

  return (
    <div className="pointer-events-none absolute left-1/2 top-4 h-[21vh] w-[min(56vw,1000px)] -translate-x-1/2 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-black/55 via-black/35 to-black/55 shadow-[0_0_40px_rgba(168,85,247,0.25)] backdrop-blur-[2px]">
      <canvas ref={ref} className="h-full w-full" />
    </div>
  );
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
