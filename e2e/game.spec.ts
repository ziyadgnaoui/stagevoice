import { expect, test } from "@playwright/test";
import { collectErrors, startSong, withSettings } from "./helpers";

test("le menu s'affiche avec la scène 3D", async ({ page }) => {
  const errors = collectErrors(page);
  await withSettings(page, { inputMode: "debug", autoSing: true });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Jouer", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Studio/ })).toBeVisible();
  await expect(page.locator("canvas").first()).toBeVisible();
  await expect(page.getByText(/Défi du jour/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Relever le défi" })).toBeVisible();
  await page.getByRole("button", { name: /Trophées 0\/16/ }).click();
  await expect(page.getByText("0 / 16 débloqués")).toBeVisible();
  await page.getByRole("button", { name: "Fermer" }).click();
  // Le défi du jour mène directement au choix de l'artiste, chanson du jour présélectionnée.
  await page.getByRole("button", { name: "Relever le défi" }).click();
  await expect(page.getByText("Choisissez votre artiste")).toBeVisible();
  expect(errors).toEqual([]);
});

test("une partie sans micro (chant auto) fait monter le score, pause comprise", async ({ page }) => {
  const errors = collectErrors(page);
  await withSettings(page, { inputMode: "debug", autoSing: true, autoErrorCents: 10 });
  await page.goto("/");
  await startSong(page, /Nova/, "Néon Cascade");
  // Paroles et score visibles, le score augmente.
  await expect(page.getByText("Les néons tombent en cascade").first()).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(async () => Number((await page.locator(".font-mono.text-5xl").first().innerText()).replace(/\D/g, "")), { timeout: 30_000 })
    .toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Reprendre" })).toBeVisible();
  await page.getByRole("button", { name: "Quitter la chanson" }).click();
  await expect(page.getByRole("button", { name: /Chanter « / })).toBeVisible();
  expect(errors).toEqual([]);
});

test("échauffement vocal : une minute d'exercices jouable comme une chanson", async ({ page }) => {
  const errors = collectErrors(page);
  await withSettings(page, { inputMode: "debug", autoSing: true, autoErrorCents: 10 });
  await page.addInitScript(() => localStorage.setItem("stagevoice.range", JSON.stringify([55, 72])));
  await page.goto("/");
  await page.getByRole("button", { name: "Jouer", exact: true }).click();
  await page.getByRole("button", { name: /Nova/ }).click();
  await page.getByRole("button", { name: /Choisir la chanson/ }).click();
  // Calé sur la tessiture mémorisée (Sol3 – Do5).
  await expect(page.getByText(/calé sur ta voix \(G3–C5\)/)).toBeVisible();
  await page.getByText("Échauffement vocal", { exact: true }).first().click();
  await page.getByRole("button", { name: /Chanter « Échauffement vocal »/ }).click();
  await expect
    .poll(async () => Number((await page.locator(".font-mono.text-5xl").first().innerText()).replace(/\D/g, "")), { timeout: 40_000 })
    .toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("duel à deux : chacun sa ligne, scores séparés", async ({ page }) => {
  const errors = collectErrors(page);
  await withSettings(page, { inputMode: "debug", autoSing: true, autoErrorCents: 10 });
  await page.goto("/");
  await page.getByRole("button", { name: "Jouer", exact: true }).click();
  await page.getByRole("button", { name: /Nova/ }).click();
  await page.getByRole("button", { name: /Choisir la chanson/ }).click();
  await page.getByText("Néon Cascade", { exact: true }).first().click();
  await page.getByLabel(/Duel à deux/).check();
  await page.getByLabel("Nom du joueur 1").fill("Léa");
  await page.getByLabel("Nom du joueur 2").fill("Max");
  await page.getByRole("button", { name: /Chanter « Néon Cascade »/ }).click();

  const singer = page.getByTestId("duel-singer");
  await expect(singer).toHaveText(/Léa/, { timeout: 30_000 });
  await expect(page.getByTestId("duel-scores")).toContainText("Léa");
  await expect(page.getByTestId("duel-scores")).toContainText("Max");
  // La deuxième ligne revient à Max, et Léa a marqué des points sur la sienne.
  await expect(singer).toHaveText(/Max/, { timeout: 30_000 });
  const lea = page.getByTestId("duel-scores").locator("div").first();
  expect(Number((await lea.innerText()).replace(/\D/g, ""))).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Quitter la chanson" }).click();
  expect(errors).toEqual([]);
});

test("partie complète au micro (simulé) : résultats, profil vocal, réécoute, téléchargement et carte de concert", async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await withSettings(page, { inputMode: "mic" });
  await page.goto("/");
  await startSong(page, /Velvet/, "Néon Cascade");
  await expect(page.getByText(/Résultats · Velvet/)).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText(/Trophée débloqué/)).toBeVisible();
  await expect(page.getByText("Profil vocal")).toBeVisible();
  await expect(page.getByText(/Voix : /)).toBeVisible();
  await expect(page.getByText("Ta prestation")).toBeVisible();

  const replay = page.getByRole("button", { name: /Réécouter ma prestation/ });
  await expect(replay).toBeVisible({ timeout: 15_000 });
  await replay.click();
  await expect(page.getByRole("button", { name: /Pause/ })).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Télécharger/ }).click()]);
  expect(download.suggestedFilename()).toBe("StageVoice - Neon Cascade.webm");
  const file = await download.path();
  const { statSync } = await import("node:fs");
  expect(statSync(file).size).toBeGreaterThan(50_000);

  // Carte de concert : aperçu puis image PNG téléchargée.
  await page.getByRole("button", { name: /Carte de concert/ }).click();
  const dialog = page.getByRole("dialog", { name: "Carte de concert" });
  await expect(dialog.getByRole("img")).toBeVisible({ timeout: 20_000 });
  const [card] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: /Télécharger la carte/ }).click()]);
  expect(card.suggestedFilename()).toBe("StageVoice - Neon Cascade - carte.png");
  const png = (await import("node:fs")).readFileSync(await card.path());
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(png.length).toBeGreaterThan(100_000);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});
