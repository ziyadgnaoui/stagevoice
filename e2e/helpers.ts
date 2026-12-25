import type { Page } from "@playwright/test";

export interface TestSettings {
  inputMode?: "mic" | "debug";
  autoSing?: boolean;
  autoErrorCents?: number;
  graphics?: "high" | "low";
}

/** Réglages injectés avant le chargement (pas d'écran de première calibration). */
export async function withSettings(page: Page, s: TestSettings): Promise<void> {
  await page.addInitScript((settings) => {
    localStorage.setItem("stagevoice.settings", JSON.stringify({ calibrated: true, graphics: "low", ...settings }));
  }, s);
}

/** Collecte les erreurs JavaScript de la page (hors avertissements du rendu logiciel). */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/GPU stall|WebGL|swiftshader/i.test(m.text())) errors.push(m.text());
  });
  return errors;
}

/** Menu -> artiste -> chanson -> partie. */
export async function startSong(page: Page, artist: RegExp, song: string): Promise<void> {
  await page.getByRole("button", { name: "Jouer", exact: true }).click();
  await page.getByRole("button", { name: artist }).click();
  await page.getByRole("button", { name: /Choisir la chanson/ }).click();
  await page.getByText(song, { exact: true }).first().click();
  await page.getByRole("button", { name: new RegExp(`Chanter « ${song} »`) }).click();
}
