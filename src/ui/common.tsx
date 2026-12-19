import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" }) {
  const styles = {
    primary:
      "bg-gradient-to-r from-fuchsia-500 to-cyan-400 text-black shadow-[0_0_24px_rgba(255,79,216,0.45)] hover:brightness-110",
    ghost: "border border-white/20 bg-white/5 text-white hover:bg-white/15",
    danger: "border border-red-400/40 bg-red-500/15 text-red-200 hover:bg-red-500/30",
  }[variant];
  return (
    <button
      {...props}
      className={`pointer-events-auto rounded-xl px-5 py-2.5 font-semibold tracking-wide transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${styles} ${className}`}
    />
  );
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`glass pointer-events-auto rounded-2xl p-6 shadow-2xl ${className}`}>{children}</div>;
}

export function ScreenTitle({ kicker, title }: { kicker: string; title: string }) {
  return (
    <div className="mb-4">
      <div className="text-xs font-bold uppercase tracking-[0.3em] text-fuchsia-300/80">{kicker}</div>
      <h2 className="text-3xl font-black tracking-tight">{title}</h2>
    </div>
  );
}

export function Slider({
  label, value, min, max, step, onChange, format,
}: {
  label: string; value: number; min: number; max: number; step: number;
  onChange: (v: number) => void; format?: (v: number) => string;
}) {
  return (
    <label className="block text-sm">
      <div className="mb-1 flex justify-between text-white/70">
        <span>{label}</span>
        <span className="font-mono text-white">{format ? format(value) : value}</span>
      </div>
      <input type="range" className="w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** Re-rend le composant à chaque image en lisant `read()` (pour le HUD temps réel). */
export function useFrameValue<T>(read: () => T): T {
  const [v, setV] = useState(read);
  const readRef = useRef(read);
  readRef.current = read;
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      setV(readRef.current());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return v;
}

export const DIFFICULTY_LABEL = { easy: "Facile", medium: "Moyen", hard: "Difficile" } as const;
export const DIFFICULTY_COLOR = { easy: "text-emerald-300", medium: "text-amber-300", hard: "text-rose-300" } as const;

export function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}
