import type { Song } from "../data/types";

/**
 * Persistance locale en fichiers JSON.
 * - Dans Electron : via l'API exposée par le preload (dossier userData de l'app).
 * - Dans un navigateur (`npm run web`) : repli sur localStorage, l'audio importé
 *   n'est alors conservé que pendant la session.
 */
interface DesktopApi {
  isDesktop: true;
  loadScores(): Promise<BestScores>;
  saveScores(data: BestScores): Promise<void>;
  loadLibrary(): Promise<Song[]>;
  saveLibrary(data: Song[]): Promise<void>;
  writeAudio(name: string, bytes: Uint8Array): Promise<string>;
  readAudio(name: string): Promise<Uint8Array>;
  deleteAudio(name: string): Promise<void>;
}

declare global {
  interface Window {
    stagevoice?: DesktopApi;
  }
}

export interface BestScore {
  score: number;
  accuracy: number;
  rank: string;
  artistId: string;
  date: string;
}

/** Meilleur score par identifiant de chanson. */
export type BestScores = Record<string, BestScore>;

const api = () => (typeof window !== "undefined" ? window.stagevoice : undefined);
export const isDesktop = () => !!api();

const LS_SCORES = "stagevoice.scores";
const LS_LIBRARY = "stagevoice.library";
const sessionAudio = new Map<string, ArrayBuffer>();

function lsGet<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function loadScores(): Promise<BestScores> {
  const a = api();
  return a ? a.loadScores() : lsGet<BestScores>(LS_SCORES, {});
}

export async function saveScores(data: BestScores): Promise<void> {
  const a = api();
  if (a) await a.saveScores(data);
  else localStorage.setItem(LS_SCORES, JSON.stringify(data));
}

export async function loadLibrary(): Promise<Song[]> {
  const a = api();
  const list = a ? await a.loadLibrary() : lsGet<Song[]>(LS_LIBRARY, []);
  return Array.isArray(list) ? list : [];
}

export async function saveLibrary(songs: Song[]): Promise<void> {
  const a = api();
  if (a) await a.saveLibrary(songs);
  else localStorage.setItem(LS_LIBRARY, JSON.stringify(songs));
}

export async function storeAudio(name: string, bytes: ArrayBuffer): Promise<string> {
  const a = api();
  if (a) return a.writeAudio(name, new Uint8Array(bytes));
  sessionAudio.set(name, bytes);
  return name;
}

export async function readAudio(name: string): Promise<ArrayBuffer | null> {
  const a = api();
  if (a) {
    try {
      const u8 = await a.readAudio(name);
      return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
    } catch {
      return null;
    }
  }
  return sessionAudio.get(name) ?? null;
}

export async function deleteAudio(name: string): Promise<void> {
  const a = api();
  if (a) await a.deleteAudio(name);
  else sessionAudio.delete(name);
}
