import { useState } from "react";
import { challengeFor, currentStreak, dayKey, useDaily } from "../game/daily";
import { TROPHIES, useTrophies } from "../game/progress";
import { useGame } from "../game/store";
import { isDesktop } from "../game/persist";
import { Button, Panel, Slider } from "./common";
import { TrophyCase } from "./Trophies";

const NEWS_VERSION = "0.2.0";
const NEWS_KEY = "stagevoice.news";

/** Carte « Nouveau » : fait découvrir les fonctions de la dernière version (masquable). */
function WhatsNew({ onStudio, onCalibrate }: { onStudio: () => void; onCalibrate: () => void }) {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(NEWS_KEY) === NEWS_VERSION;
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  const hide = () => {
    try {
      localStorage.setItem(NEWS_KEY, NEWS_VERSION);
    } catch {
      /* stockage indisponible : on masque pour la session */
    }
    setHidden(true);
  };
  const items: { icon: string; title: string; text: string; action?: () => void; cta?: string }[] = [
    { icon: "✦", title: "Studio MP3 → partition", text: "Donne un morceau, le jeu écrit la partition (notes, tempo, paroles) et tu la retouches. Mode Rap inclus.", action: onStudio, cta: "Essayer" },
    { icon: "◉", title: "Profil vocal", text: "Radar de tes qualités, tessiture et type de voix après chaque chanson, un coach en direct et un échauffement calé sur ta voix." },
    { icon: "▶", title: "Réécoute et carte de concert", text: "Réécoute ta prestation (musique + voix) et partage une image de ta scène et de ton score." },
    { icon: "⏱", title: "Test de latence", text: "8 clics pour caler ta voix pile sur la musique, même en Bluetooth.", action: onCalibrate, cta: "Régler" },
    { icon: "⚔", title: "Duel à deux", text: "Une ligne chacun son tour au même micro : qui sera couronné ?" },
    { icon: "🔥", title: "Nouvelle scène", text: "Boule à facettes, piste de notes, flammes, lasers, confettis et instruments sur scène." },
  ];
  return (
    <div className="pointer-events-auto min-h-0 overflow-y-auto rounded-2xl border border-white/10 bg-black/45 p-4 shadow-[0_0_40px_rgba(236,72,153,0.18)] backdrop-blur-md">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-xs font-bold uppercase tracking-[0.3em] text-fuchsia-300">Nouveau · v{NEWS_VERSION}</div>
        <button className="rounded-md px-2 text-white/40 hover:bg-white/10 hover:text-white" onClick={hide} aria-label="Masquer les nouveautés">
          ×
        </button>
      </div>
      <ul className="space-y-2">
        {items.map((it) => (
          <li key={it.title} className="flex items-start gap-3">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500/70 to-cyan-400/70 text-xs">{it.icon}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{it.title}</span>
                {it.action && (
                  <button className="rounded-full border border-cyan-300/40 px-2 py-0.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-300/10" onClick={it.action}>
                    {it.cta}
                  </button>
                )}
              </div>
              <div className="text-xs leading-snug text-white/55">{it.text}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Défi du jour : même chanson et même objectif pour tout le monde, série de jours réussis. */
function DailyCard() {
  const daily = useDaily((s) => s.state);
  const setSong = useGame((s) => s.setSong);
  const go = useGame((s) => s.go);
  const today = dayKey();
  const ch = challengeFor(today);
  const done = daily.lastDone === today;
  const streak = currentStreak(daily, today);
  return (
    <div className="glass pointer-events-auto shrink-0 rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <div className="text-xs font-bold uppercase tracking-[0.3em] text-amber-300">🎯 Défi du jour</div>
        <div className="text-xs font-semibold text-white/60">{streak > 0 ? `🔥 Série : ${streak} j` : "Série : 0"}</div>
      </div>
      <div className="mt-2 text-sm">
        <b>{ch.songTitle}</b> · {ch.text}
      </div>
      {done ? (
        <div className="mt-2 text-sm font-semibold text-emerald-300">✓ Réussi aujourd'hui, reviens demain !</div>
      ) : (
        <button
          className="mt-3 rounded-full border border-amber-300/40 px-3 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-300/10"
          onClick={() => {
            setSong(ch.songId);
            go("artist");
          }}
        >
          Relever le défi
        </button>
      )}
    </div>
  );
}

export function MainMenu() {
  const go = useGame((s) => s.go);
  const openCalibration = useGame((s) => s.openCalibration);
  const settings = useGame((s) => s.settings);
  const update = useGame((s) => s.updateSettings);
  const [more, setMore] = useState(false);
  const [trophiesOpen, setTrophiesOpen] = useState(false);
  const trophyCount = useTrophies((s) => TROPHIES.filter((t) => s.unlocked[t.id]).length);

  return (
    <div className="relative flex h-full items-center px-16">
      <div className="pointer-events-auto max-h-full max-w-md overflow-y-auto py-6 pr-1">
        <div className="text-xs font-bold uppercase tracking-[0.5em] text-cyan-300/80">Karaoké 3D</div>
        <h1 className="bg-gradient-to-r from-fuchsia-400 via-pink-300 to-cyan-300 bg-clip-text text-7xl font-black tracking-tighter text-transparent drop-shadow-[0_0_30px_rgba(255,79,216,0.5)] [@media(max-height:760px)]:text-6xl">
          StageVoice
        </h1>
        <p className="mt-3 text-lg text-white/75 [@media(max-height:760px)]:text-base">
          Chantez juste, gardez le rythme et faites vibrer la salle. Votre voix pilote les lumières, l'aura et le public.
        </p>
        <div className="mt-8 flex flex-col gap-3 [@media(max-height:760px)]:mt-5">
          <Button className="py-4 text-xl" onClick={() => go("artist")}>
            Jouer
          </Button>
          <Button variant="ghost" className="border-fuchsia-400/50 bg-fuchsia-500/10" onClick={() => go("studio")}>
            ✦ Studio : créer une partition depuis un MP3
          </Button>
          <div className="grid grid-cols-2 gap-3">
            <Button variant="ghost" onClick={() => openCalibration("menu")}>
              Calibrer le micro
            </Button>
            <Button variant="ghost" className="border-amber-300/40 bg-amber-300/5" onClick={() => setTrophiesOpen(true)}>
              🏆 Trophées {trophyCount}/{TROPHIES.length}
            </Button>
          </div>
        </div>

        <Panel className="mt-8 space-y-4 [@media(max-height:760px)]:mt-5">
          <div>
            <div className="mb-2 text-sm text-white/70">Entrée vocale</div>
            <div className="grid grid-cols-2 gap-2">
              {(["mic", "debug"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => update({ inputMode: m })}
                  className={`rounded-lg border px-3 py-2 text-sm font-semibold transition ${
                    settings.inputMode === m ? "border-fuchsia-400 bg-fuchsia-500/25" : "border-white/15 bg-white/5 hover:bg-white/10"
                  }`}
                >
                  {m === "mic" ? "🎤 Micro" : "⌨️ Sans micro (debug)"}
                </button>
              ))}
            </div>
            {settings.inputMode === "debug" && (
              <p className="mt-2 text-xs text-white/60">
                Touches A W S E D F T G Y H U J = Do … Si (Q Z S E D F T G Y H U J en AZERTY), ou activez « Chant auto » en jeu (F2).
              </p>
            )}
          </div>
          <button
            className="flex w-full items-center justify-between text-sm text-white/70 hover:text-white"
            onClick={() => setMore((m) => !m)}
            aria-expanded={more}
          >
            <span>⚙ Réglages audio et image</span>
            <span className={`transition ${more ? "rotate-180" : ""}`}>▾</span>
          </button>
          {more && (
            <div className="space-y-4">
          <Slider label="Volume de la musique" value={settings.musicVolume} min={0} max={1} step={0.05} onChange={(v) => update({ musicVolume: v })} format={(v) => `${Math.round(v * 100)} %`} />
          <Slider label="Voix guide (mélodie)" value={settings.guideVolume} min={0} max={1} step={0.05} onChange={(v) => update({ guideVolume: v })} format={(v) => `${Math.round(v * 100)} %`} />
          <div className="flex items-center justify-between text-sm">
            <span className="text-white/70">Effets lumineux (bloom)</span>
            <div className="flex gap-1">
              {(["high", "low"] as const).map((g) => (
                <button
                  key={g}
                  onClick={() => update({ graphics: g })}
                  className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${settings.graphics === g ? "border-fuchsia-400 bg-fuchsia-500/25" : "border-white/15 bg-white/5 hover:bg-white/10"}`}
                >
                  {g === "high" ? "Activés" : "Économie"}
                </button>
              ))}
            </div>
          </div>
          <Slider label="Compensation de latence (si les notes « ratent » alors que vous chantez juste)" value={settings.latencyMs} min={-100} max={400} step={5} onChange={(v) => update({ latencyMs: v })} format={(v) => `${v > 0 ? "+" : ""}${v} ms`} />
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.coach} onChange={(e) => update({ coach: e.target.checked })} />
            Coach vocal : courts conseils pendant la chanson
          </label>
            </div>
          )}
        </Panel>
        <p className="mt-4 text-xs text-white/40">
          {isDesktop() ? "Version bureau : scores et bibliothèque enregistrés localement." : "Version navigateur : scores enregistrés dans ce navigateur."} Conseil : jouez au casque pour que le micro n'entende pas la musique.
        </p>
      </div>
      {/* Colonne de droite : défi du jour en haut, nouveautés en bas (qui défilent si l'écran est bas). */}
      <div className="pointer-events-none absolute bottom-8 right-8 top-6 hidden w-[23rem] flex-col justify-between gap-3 lg:flex">
        <DailyCard />
        <WhatsNew onStudio={() => go("studio")} onCalibrate={() => openCalibration("menu")} />
      </div>
      {trophiesOpen && <TrophyCase onClose={() => setTrophiesOpen(false)} />}
    </div>
  );
}
