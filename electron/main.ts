import { app, BrowserWindow, ipcMain, screen, session, shell, type IpcMainInvokeEvent } from "electron";
import { promises as fs } from "node:fs";
import path from "node:path";

const isDev = process.argv.includes("--dev");
const DEV_URL = "http://localhost:5173";

/** Dossier de données persistantes : scores, bibliothèque importée, fichiers audio. */
const dataDir = () => path.join(app.getPath("userData"), "stagevoice-data");
const audioDir = () => path.join(dataDir(), "audio");
const scoresFile = () => path.join(dataDir(), "scores.json");
const libraryFile = () => path.join(dataDir(), "library.json");

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await fs.rename(tmp, file);
}

/** Limites des données reçues du renderer (défense en profondeur). */
const MAX_AUDIO_BYTES = 200 * 1024 * 1024;
const MAX_JSON_BYTES = 20 * 1024 * 1024;

/** N'accepte les appels IPC que depuis la page du jeu (fichier local ou serveur de dev). */
function assertTrustedSender(e: IpcMainInvokeEvent): void {
  const url = e.senderFrame?.url ?? "";
  const ok = isDev ? url.startsWith(DEV_URL) : url.startsWith("file://");
  if (!ok) throw new Error("Expéditeur IPC non autorisé");
}

function assertJsonSize(data: unknown, kind: "object" | "array"): void {
  const okType = kind === "array" ? Array.isArray(data) : !!data && typeof data === "object" && !Array.isArray(data);
  if (!okType) throw new Error("Données invalides");
  if (JSON.stringify(data).length > MAX_JSON_BYTES) throw new Error("Données trop volumineuses");
}

/** Empêche toute traversée de dossier dans les noms de fichiers audio. */
function safeAudioName(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, "_");
  if (!base || base.startsWith(".")) throw new Error("Nom de fichier audio invalide");
  return base;
}

function registerIpc(): void {
  const handle = (channel: string, fn: (...args: any[]) => unknown) =>
    ipcMain.handle(channel, (e, ...args) => {
      assertTrustedSender(e);
      return fn(...args);
    });
  handle("scores:load", () => readJson(scoresFile(), {}));
  handle("scores:save", (data: unknown) => {
    assertJsonSize(data, "object");
    return writeJson(scoresFile(), data);
  });
  handle("library:load", () => readJson(libraryFile(), []));
  handle("library:save", (data: unknown) => {
    assertJsonSize(data, "array");
    return writeJson(libraryFile(), data);
  });
  handle("audio:write", async (name: string, bytes: Uint8Array) => {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > MAX_AUDIO_BYTES) throw new Error("Fichier audio invalide ou trop volumineux");
    if (!/\.(mp3|wav|ogg|oga|m4a|aac|flac|webm|opus)$/i.test(String(name))) throw new Error("Format audio non pris en charge");
    const file = path.join(audioDir(), safeAudioName(name));
    await fs.mkdir(audioDir(), { recursive: true });
    await fs.writeFile(file, Buffer.from(bytes));
    return path.basename(file);
  });
  handle("audio:read", async (name: string) => {
    const buf = await fs.readFile(path.join(audioDir(), safeAudioName(name)));
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  });
  handle("audio:delete", async (name: string) => {
    await fs.rm(path.join(audioDir(), safeAudioName(name)), { force: true });
  });
}

function createWindow(): void {
  // Fenêtre adaptée à l'écran (ex. portable 1920×1080 à 150 % = 1280×720 utiles).
  const area = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.min(1440, Math.round(area.width * 0.94));
  const height = Math.min(900, Math.round(area.height * 0.94));
  const win = new BrowserWindow({
    width,
    height,
    minWidth: Math.min(1024, width),
    minHeight: Math.min(600, height),
    backgroundColor: "#05030a",
    title: "StageVoice",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Les liens externes s'ouvrent dans le navigateur système, jamais dans l'app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });

  // Aucune navigation hors de l'application, aucune <webview>.
  win.webContents.on("will-navigate", (e, url) => {
    if (!(isDev && url.startsWith(DEV_URL))) e.preventDefault();
  });
  win.webContents.on("will-attach-webview", (e) => e.preventDefault());

  if (isDev) {
    void win.loadURL(DEV_URL);
    win.webContents.openDevTools({ mode: "detach" });
  } else {
    void win.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }
}

app.whenReady().then(() => {
  // Le jeu n'a besoin que du micro (audio, pas de caméra) : on accorde "media" et on refuse le reste.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback, details) => {
    const media = "mediaTypes" in details ? (details.mediaTypes ?? []) : [];
    callback(permission === "media" && !media.includes("video"));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === "media");

  registerIpc();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
