import { noteName } from "../audio/pitchMath";
import type { ArtistDef } from "../game/artists";
import type { VocalProfile } from "../game/performance";
import type { ScoreSnapshot } from "../game/scoring";

/**
 * « Carte de concert » : une image 1080 × 1350 (format portrait des réseaux sociaux) qui résume
 * la prestation, avec une photo de la scène 3D, le score, le rang, le profil vocal et les trophées.
 * Tout est dessiné localement dans un canvas 2D : aucune ressource externe.
 */

export const RANK_COLOR: Record<string, string> = { S: "#ffd24a", A: "#4ade80", B: "#38bdf8", C: "#c084fc", D: "#f87171" };

export interface CardData {
  songTitle: string;
  songArtist: string;
  artist: Pick<ArtistDef, "name" | "genre" | "light" | "aura">;
  score: number;
  rank: string;
  accuracy: number;
  maxCombo: number;
  counts: ScoreSnapshot["counts"];
  isBest: boolean;
  profile?: VocalProfile;
  trophies: { icon: string; title: string }[];
  date: Date;
  /** Duel à deux : les deux joueurs (nom, points, justesse) et le gagnant (-1 = égalité). */
  duel?: { players: { name: string; score: number; accuracy: number }[]; winner: number };
  /** Image de la scène 3D (canvas WebGL), facultative. */
  scene?: CanvasImageSource | null;
  sceneSize?: { width: number; height: number };
}

export const CARD_W = 1080;
export const CARD_H = 1350;
const FONT = '"Avenir Next", "Segoe UI", "Helvetica Neue", system-ui, sans-serif';
const EMOJI = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';

/** Coupe un texte trop long avec « … » pour qu'il tienne dans `max` pixels. */
export function fitText(measure: (s: string) => number, text: string, max: number): string {
  if (measure(text) <= max) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measure(text.slice(0, mid).trimEnd() + "…") <= max) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo).trimEnd() + "…";
}

/** Rectangle source qui remplit la zone cible sans déformer l'image (comme `object-fit: cover`). */
export function coverRect(sw: number, sh: number, dw: number, dh: number, focusY = 0.45) {
  const scale = Math.max(dw / sw, dh / sh);
  const w = dw / scale;
  const h = dh / scale;
  return { sx: (sw - w) / 2, sy: Math.max(0, Math.min(sh - h, (sh - h) * focusY)), sw: w, sh: h };
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function drawRadar(c: CanvasRenderingContext2D, axes: VocalProfile["axes"], cx: number, cy: number, R: number, color: string) {
  const n = axes.length;
  const pt = (i: number, f: number) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * R * f, cy + Math.sin(a) * R * f] as const;
  };
  c.lineWidth = 1.5;
  for (const f of [0.25, 0.5, 0.75, 1]) {
    c.beginPath();
    for (let i = 0; i < n; i++) {
      const [x, y] = pt(i, f);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.closePath();
    c.strokeStyle = `rgba(255,255,255,${f === 1 ? 0.22 : 0.09})`;
    c.stroke();
  }
  c.beginPath();
  axes.forEach((ax, i) => {
    const [x, y] = pt(i, Math.max(0.04, ax.value / 100));
    if (i) c.lineTo(x, y);
    else c.moveTo(x, y);
  });
  c.closePath();
  c.fillStyle = alpha(color, 0.35);
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = color;
  c.shadowColor = color;
  c.shadowBlur = 18;
  c.stroke();
  c.shadowBlur = 0;
  c.font = `600 24px ${FONT}`;
  c.textBaseline = "middle";
  axes.forEach((ax, i) => {
    const [x, y] = pt(i, 1.2);
    c.textAlign = Math.abs(x - cx) < 8 ? "center" : x > cx ? "left" : "right";
    c.fillStyle = "rgba(255,255,255,0.75)";
    c.fillText(ax.label, x, y - 13);
    c.fillStyle = "#ffffff";
    c.font = `800 26px ${FONT}`;
    c.fillText(String(Math.round(ax.value)), x, y + 15);
    c.font = `600 24px ${FONT}`;
  });
}

/** Dessine la carte dans un canvas (1080 × 1350). */
export function drawScoreCard(canvas: HTMLCanvasElement, d: CardData): void {
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Canvas 2D indisponible");
  const [colA, colB] = d.artist.light;
  const rankColor = RANK_COLOR[d.rank] ?? "#ffffff";

  // Fond
  const bg = c.createLinearGradient(0, 0, 0, CARD_H);
  bg.addColorStop(0, "#0d0818");
  bg.addColorStop(1, "#05030a");
  c.fillStyle = bg;
  c.fillRect(0, 0, CARD_W, CARD_H);

  // Photo de la scène, fondue dans le fond
  const photoH = 560;
  if (d.scene && d.sceneSize && d.sceneSize.width > 0 && d.sceneSize.height > 0) {
    const r = coverRect(d.sceneSize.width, d.sceneSize.height, CARD_W, photoH);
    c.drawImage(d.scene, r.sx, r.sy, r.sw, r.sh, 0, 0, CARD_W, photoH);
  } else {
    const g = c.createLinearGradient(0, 0, CARD_W, photoH);
    g.addColorStop(0, alpha(colA, 0.55));
    g.addColorStop(1, alpha(colB, 0.35));
    c.fillStyle = g;
    c.fillRect(0, 0, CARD_W, photoH);
  }
  const fade = c.createLinearGradient(0, photoH * 0.45, 0, photoH);
  fade.addColorStop(0, "rgba(13,8,24,0)");
  fade.addColorStop(1, "rgba(13,8,24,1)");
  c.fillStyle = fade;
  c.fillRect(0, 0, CARD_W, photoH + 1);
  // Halo aux couleurs de l'artiste, par-dessus la photo et le fond (pas de raccord visible).
  const glow = c.createRadialGradient(CARD_W * 0.8, CARD_H * 0.62, 40, CARD_W * 0.8, CARD_H * 0.62, 700);
  glow.addColorStop(0, alpha(colA, 0.24));
  glow.addColorStop(1, alpha(colA, 0));
  c.fillStyle = glow;
  c.fillRect(0, 0, CARD_W, CARD_H);
  const top = c.createLinearGradient(0, 0, 0, 140);
  top.addColorStop(0, "rgba(5,3,10,0.7)");
  top.addColorStop(1, "rgba(5,3,10,0)");
  c.fillStyle = top;
  c.fillRect(0, 0, CARD_W, 140);

  // En-tête
  c.textBaseline = "alphabetic";
  c.textAlign = "left";
  c.font = `900 40px ${FONT}`;
  c.fillStyle = "#ffffff";
  c.shadowColor = colA;
  c.shadowBlur = 24;
  c.fillText("STAGEVOICE", 60, 82);
  c.shadowBlur = 0;
  c.textAlign = "right";
  c.font = `600 28px ${FONT}`;
  c.fillStyle = "rgba(255,255,255,0.8)";
  c.fillText(d.date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }), CARD_W - 60, 80);

  // Titre
  const X = 60;
  const W = CARD_W - 2 * X;
  c.textAlign = "left";
  c.font = `600 26px ${FONT}`;
  c.fillStyle = alpha(colA, 1);
  c.fillText(
    fitText(
      (s) => c.measureText(s).width,
      `${d.duel ? "⚔ DUEL · " : ""}EN CONCERT AVEC ${d.artist.name.toUpperCase()} · ${d.artist.genre.toUpperCase()}`,
      W,
    ),
    X,
    500,
  );
  c.font = `900 72px ${FONT}`;
  c.fillStyle = "#ffffff";
  c.fillText(fitText((s) => c.measureText(s).width, d.songTitle, W), X, 580);
  c.font = `500 36px ${FONT}`;
  c.fillStyle = "rgba(255,255,255,0.6)";
  c.fillText(fitText((s) => c.measureText(s).width, d.songArtist, W), X, 628);

  // Score et rang
  c.font = `900 132px ${FONT}`;
  c.fillStyle = "#ffffff";
  c.fillText(d.score.toLocaleString("fr-FR"), X - 4, 770);
  c.font = `700 30px ${FONT}`;
  c.fillStyle = d.isBest ? "#ffd24a" : "rgba(255,255,255,0.55)";
  c.fillText(d.duel ? "SCORE D'ÉQUIPE" : d.isBest ? "★ NOUVEAU RECORD" : "POINTS", X, 815);
  c.textAlign = "right";
  c.font = `900 260px ${FONT}`;
  c.fillStyle = rankColor;
  c.shadowColor = rankColor;
  c.shadowBlur = 50;
  c.fillText(d.rank, CARD_W - X, 820);
  c.shadowBlur = 0;

  // Statistiques
  const tiles: [string, string, string][] = [
    ["PRÉCISION", `${d.accuracy.toFixed(1).replace(".", ",")} %`, "#ffffff"],
    ["COMBO MAX", String(d.maxCombo), "#ffffff"],
    ["PARFAIT", String(d.counts.perfect), "#ffd24a"],
    ["RATÉ", String(d.counts.miss), "#f87171"],
  ];
  const tw = (W - 3 * 20) / 4;
  tiles.forEach(([label, value, color], i) => {
    const x = X + i * (tw + 20);
    roundRect(c, x, 850, tw, 110, 22);
    c.fillStyle = "rgba(255,255,255,0.07)";
    c.fill();
    c.textAlign = "left";
    c.font = `700 20px ${FONT}`;
    c.fillStyle = "rgba(255,255,255,0.55)";
    c.fillText(label, x + 24, 890);
    c.font = `900 46px ${FONT}`;
    c.fillStyle = color;
    c.fillText(value, x + 24, 940);
  });

  // Profil vocal (ou duel)
  const p = d.profile;
  if (d.duel) drawDuel(c, d.duel, X, 1000, W);
  else if (p && p.axes.length >= 3) {
    drawRadar(c, p.axes, X + 200, 1140, 100, d.artist.aura);
    const tx = X + 460;
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.font = `700 22px ${FONT}`;
    c.fillStyle = "rgba(103,232,249,0.9)";
    c.fillText("PROFIL VOCAL", tx, 1030);
    let y = 1078;
    if (p.voiceType) {
      c.font = `800 40px ${FONT}`;
      c.fillStyle = "#ffffff";
      c.fillText(fitText((s) => c.measureText(s).width, p.voiceType, CARD_W - X - tx), tx, y);
      y += 44;
    }
    if (p.range) {
      c.font = `500 28px ${FONT}`;
      c.fillStyle = "rgba(255,255,255,0.75)";
      c.fillText(`Tessiture : ${noteName(p.range[0], true)} à ${noteName(p.range[1], true)}`, tx, y);
      y += 40;
    }
    if (p.strength) {
      c.font = `500 26px ${FONT}`;
      c.fillStyle = "rgba(255,255,255,0.6)";
      c.fillText(fitText((s) => c.measureText(s).width, `Point fort : ${p.strength}`, CARD_W - X - tx), tx, y);
      y += 40;
    }
    if (d.trophies.length) drawTrophies(c, d.trophies, tx, y, CARD_W - X - tx, Math.max(1, Math.floor((1280 - y) / 38) + 1));
  } else if (d.trophies.length) drawTrophies(c, d.trophies, X, 1030, W, 6);

  // Pied de page
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.font = `600 22px ${FONT}`;
  c.fillStyle = "rgba(255,255,255,0.35)";
  c.fillText("Chanté sur StageVoice, le karaoké 3D qui écoute ta voix", CARD_W / 2, CARD_H - 34);
  const bar = c.createLinearGradient(0, 0, CARD_W, 0);
  bar.addColorStop(0, colA);
  bar.addColorStop(1, colB);
  c.fillStyle = bar;
  c.fillRect(0, CARD_H - 10, CARD_W, 10);
}

const DUEL_COLORS = ["#ff4fd8", "#33e6ff"];

function drawDuel(c: CanvasRenderingContext2D, duel: NonNullable<CardData["duel"]>, x: number, y: number, w: number) {
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.font = `700 22px ${FONT}`;
  c.fillStyle = "rgba(255,255,255,0.6)";
  c.fillText(duel.winner < 0 ? "DUEL · ÉGALITÉ PARFAITE" : `DUEL · VICTOIRE DE ${duel.players[duel.winner].name.toUpperCase()}`, x, y + 22);
  const bw = (w - 20) / 2;
  duel.players.slice(0, 2).forEach((pl, k) => {
    const bx = x + k * (bw + 20);
    const by = y + 44;
    const color = DUEL_COLORS[k];
    roundRect(c, bx, by, bw, 210, 24);
    c.fillStyle = alpha(color, 0.14);
    c.fill();
    if (duel.winner === k) {
      c.lineWidth = 4;
      c.strokeStyle = color;
      c.shadowColor = color;
      c.shadowBlur = 20;
      c.stroke();
      c.shadowBlur = 0;
    }
    c.font = `800 40px ${FONT}`;
    c.fillStyle = "#ffffff";
    const crown = duel.winner === k ? " 👑" : "";
    c.fillText(fitText((s) => c.measureText(s).width, pl.name, bw - 90) + crown, bx + 28, by + 62);
    c.font = `900 72px ${FONT}`;
    c.fillStyle = color;
    c.fillText(pl.score.toLocaleString("fr-FR"), bx + 26, by + 142);
    c.font = `600 26px ${FONT}`;
    c.fillStyle = "rgba(255,255,255,0.7)";
    c.fillText(`Justesse ${Math.round(pl.accuracy)} %`, bx + 28, by + 186);
  });
}

function drawTrophies(c: CanvasRenderingContext2D, trophies: CardData["trophies"], x: number, y: number, maxW: number, rows: number) {
  const shown = trophies.length > rows ? trophies.slice(0, Math.max(1, rows - 1)) : trophies;
  c.textAlign = "left";
  c.textBaseline = "middle";
  shown.forEach((t, i) => {
    const ty = y + i * 38;
    c.font = `28px ${EMOJI}`;
    c.fillText(t.icon, x, ty);
    c.font = `700 24px ${FONT}`;
    c.fillStyle = "#fde68a";
    c.fillText(fitText((s) => c.measureText(s).width, t.title, maxW - 48), x + 44, ty);
  });
  if (trophies.length > shown.length) {
    c.font = `500 22px ${FONT}`;
    c.fillStyle = "rgba(255,255,255,0.5)";
    const k = trophies.length - shown.length;
    c.fillText(`+ ${k} autre${k > 1 ? "s" : ""} trophée${k > 1 ? "s" : ""}`, x + 44, y + shown.length * 38);
  }
}

/** Image de la scène 3D telle qu'affichée (le canvas WebGL garde son image : preserveDrawingBuffer). */
export function sceneSnapshot(): { scene: HTMLCanvasElement; sceneSize: { width: number; height: number } } | null {
  const el = document.querySelector<HTMLCanvasElement>("#stage3d canvas");
  if (!el || el.width === 0 || el.height === 0) return null;
  return { scene: el, sceneSize: { width: el.width, height: el.height } };
}

export function renderScoreCard(d: CardData): Promise<Blob> {
  const canvas = document.createElement("canvas");
  drawScoreCard(canvas, d);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Image impossible à créer"))), "image/png"),
  );
}
