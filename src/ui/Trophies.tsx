import { useEffect } from "react";
import { TROPHIES, trophyById, useTrophies } from "../game/progress";
import { Button, Panel } from "./common";

/** Annonce des trophées tout juste débloqués (en haut de l'écran, quel que soit l'écran). */
export function TrophyToasts() {
  const fresh = useTrophies((s) => s.fresh);
  const dismiss = useTrophies((s) => s.dismiss);
  useEffect(() => {
    if (!fresh.length) return;
    const id = fresh[0];
    const timer = window.setTimeout(() => dismiss(id), 4500);
    return () => window.clearTimeout(timer);
  }, [fresh, dismiss]);
  const t = fresh.length ? trophyById(fresh[0]) : undefined;
  if (!t) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-5 z-50 flex justify-center">
      <div
        key={t.id}
        className="pointer-events-auto flex animate-[trophyIn_0.5s_ease-out] items-center gap-3 rounded-2xl border border-amber-300/50 bg-black/75 px-5 py-3 shadow-[0_0_40px_rgba(251,191,36,0.45)] backdrop-blur-md"
        onClick={() => dismiss(t.id)}
        role="status"
      >
        <span className="text-3xl">{t.icon}</span>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.3em] text-amber-300">Trophée débloqué{fresh.length > 1 ? ` · +${fresh.length - 1}` : ""}</div>
          <div className="text-lg font-black">{t.title}</div>
          <div className="text-xs text-white/60">{t.text}</div>
        </div>
      </div>
    </div>
  );
}

/** Vitrine de tous les trophées (débloqués en couleur, les autres en attente). */
export function TrophyCase({ onClose }: { onClose: () => void }) {
  const unlocked = useTrophies((s) => s.unlocked);
  const count = TROPHIES.filter((t) => unlocked[t.id]).length;
  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <Panel className="max-h-full w-[min(56rem,100%)] overflow-y-auto">
        <div onClick={(e) => e.stopPropagation()}>
          <div className="mb-4 flex items-center justify-between">
            <div>
              <div className="text-xs font-bold uppercase tracking-[0.3em] text-amber-300/90">Trophées</div>
              <div className="text-2xl font-black">
                {count} / {TROPHIES.length} débloqués
              </div>
            </div>
            <Button variant="ghost" onClick={onClose}>Fermer</Button>
          </div>
          <div className="mb-4 h-2 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-gradient-to-r from-amber-300 to-pink-400" style={{ width: `${(count / TROPHIES.length) * 100}%` }} />
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {TROPHIES.map((t) => {
              const date = unlocked[t.id];
              return (
                <div key={t.id} className={`flex items-start gap-3 rounded-xl border p-3 ${date ? "border-amber-300/40 bg-amber-300/10" : "border-white/10 bg-white/5"}`}>
                  <span className={`text-2xl ${date ? "" : "opacity-30 grayscale"}`}>{t.icon}</span>
                  <div className="min-w-0">
                    <div className={`text-sm font-bold ${date ? "text-white" : "text-white/55"}`}>{t.title}</div>
                    <div className="text-xs text-white/50">{t.text}</div>
                    {date && <div className="mt-0.5 text-[10px] text-amber-200/70">le {new Date(date).toLocaleDateString("fr-FR")}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Panel>
    </div>
  );
}
