/**
 * Nom de fichier sûr partout (Windows, macOS, Linux, Chromium) : sans caractères
 * interdits ni accents (certains navigateurs ignorent un nom non ASCII et
 * enregistrent alors un fichier « download » sans extension).
 */
export function safeFileName(s: string, fallback = "fichier"): string {
  return (
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\x20-\x7e]+/g, "")
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80) || fallback
  );
}

/** Déclenche le téléchargement d'un Blob (ou d'une URL blob: existante). */
export function downloadBlob(name: string, data: Blob | string): void {
  const url = typeof data === "string" ? data : URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (typeof data !== "string") window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
