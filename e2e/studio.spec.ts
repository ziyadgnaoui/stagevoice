import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { renderVoice, toWav } from "./audio";
import { collectErrors, withSettings } from "./helpers";

test("Studio : audio -> partition -> export UltraStar -> partie", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await withSettings(page, { inputMode: "debug", autoSing: true });
  await page.goto("/");
  await page.getByRole("button", { name: /Studio/ }).click();

  // Gamme de Do majeur chantée (a cappella), une note par syllabe.
  const scale = [60, 62, 64, 65, 67, 69, 71, 72];
  const notes = scale.map((midi, i) => ({ midi, start: 1 + i * 0.75, dur: 0.6 }));
  const wav = toWav(renderVoice(notes, 8, 44100), 44100);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "Testeur - Gamme.wav", mimeType: "audio/wav", buffer: wav });
  await page.getByLabel(/déjà une voix seule/).check();
  await page.locator("textarea").fill("Do ré mi fa sol la si do");
  await page.getByRole("button", { name: "Analyser le morceau" }).click();

  // L'éditeur s'ouvre avec la partition détectée.
  await expect(page.getByRole("button", { name: /Lecture/ })).toBeVisible({ timeout: 60_000 });
  const count = Number((await page.getByText(/^\d+ notes$/).first().innerText()).split(" ")[0]);
  expect(count).toBeGreaterThanOrEqual(7);
  expect(count).toBeLessThanOrEqual(9);

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exporter UltraStar" }).click()]);
  expect(download.suggestedFilename()).toBe("Testeur - Gamme.txt");
  const txt = readFileSync(await download.path(), "utf8");
  expect(txt).toContain("#TITLE:Gamme");
  expect(txt).toContain("#ARTIST:Testeur");
  expect(txt).toMatch(/#BPM:\d+(\.\d+)?/);
  const lines = txt.split("\n").filter((l) => /^[:*F] /.test(l));
  expect(lines.length).toBe(count);
  // Hauteurs : la gamme montante doit se retrouver dans l'ordre.
  const pitches = lines.map((l) => Number(l.split(" ")[3]));
  for (let i = 1; i < pitches.length; i++) expect(pitches[i]).toBeGreaterThanOrEqual(pitches[i - 1]);
  expect(txt).toMatch(/^: \d+ \d+ 2  ré$/m);

  await page.getByRole("button", { name: /Chanter maintenant/ }).click();
  await expect(page.getByText(/Do ré mi/).first()).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});

test("Studio : mode rap, syllabes jugées sur le rythme", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await withSettings(page, { inputMode: "debug", autoSing: true });
  await page.goto("/");
  await page.getByRole("button", { name: /Studio/ }).click();

  const notes = [57, 57, 55, 57, 59, 57].map((midi, i) => ({ midi, start: 1 + i * 0.5, dur: 0.35 }));
  const wav = toWav(renderVoice(notes, 5, 44100), 44100);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "MC Test - Flow.wav", mimeType: "audio/wav", buffer: wav });
  await page.getByLabel(/déjà une voix seule/).check();
  await page.getByRole("radio", { name: /Rap/ }).click();
  await expect(page.getByRole("radio", { name: /Rap/ })).toHaveAttribute("aria-checked", "true");
  await page.locator("textarea").fill("yo ça va on fait tout");
  await page.getByRole("button", { name: "Analyser le morceau" }).click();
  await expect(page.getByRole("button", { name: /Lecture/ })).toBeVisible({ timeout: 60_000 });

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exporter UltraStar" }).click()]);
  const txt = readFileSync(await download.path(), "utf8");
  const lines = txt.split("\n").filter((l) => /^[:*F] /.test(l));
  expect(lines.length).toBe(6);
  expect(lines.every((l) => l.startsWith("F "))).toBe(true);
  expect(txt).toMatch(/^F \d+ \d+ -?\d+  ça$/m);
  expect(errors).toEqual([]);
});

test("Studio : dictée vocale au micro (simulé)", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);
  await withSettings(page, { inputMode: "mic" });
  await page.goto("/");
  await page.getByRole("button", { name: /Studio/ }).click();
  const scale = [60, 62, 64, 65, 67, 69, 71, 72];
  const wav = toWav(renderVoice(scale.map((midi, i) => ({ midi, start: 1 + i * 0.75, dur: 0.6 })), 8, 44100), 44100);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "Gamme.wav", mimeType: "audio/wav", buffer: wav });
  await page.getByRole("button", { name: "Analyser le morceau" }).click();
  await expect(page.getByRole("button", { name: /Lecture/ })).toBeVisible({ timeout: 60_000 });

  await page.getByRole("button", { name: /Dictée/ }).click();
  await expect(page.getByText(/ta voix s'affiche en rose/)).toBeVisible();
  // La lecture du morceau doit tourner pendant la dictée.
  await expect(page.getByRole("button", { name: /Pause/ })).toBeVisible({ timeout: 5_000 });
  await page.waitForTimeout(6500);
  await page.getByRole("button", { name: /Terminer la dictée/ }).click();
  // Le micro simulé chante un arpège : la dictée doit en écrire les notes.
  const anyNotice = page.getByText(/notes dictées|Aucune voix|trop instable|Micro indisponible/).first();
  await expect(anyNotice).toBeVisible();
  const text = await anyNotice.innerText();
  expect(text, "message affiché après la dictée").toMatch(/notes dictées/);
  const dictated = Number(text.match(/(\d+) notes dictées/)![1]);
  expect(dictated).toBeGreaterThanOrEqual(4);
  expect(errors).toEqual([]);
});

test("Studio : paroles synchronisées (.lrc), chaque ligne calée sur son horodatage", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await withSettings(page, { inputMode: "debug", autoSing: true });
  await page.goto("/");
  await page.getByRole("button", { name: /Studio/ }).click();

  // Fichier de paroles LRC chargé d'abord : il donne le titre et l'artiste.
  const lrc = "[ti:Gamme LRC]\n[ar:Testeur]\n[00:00.90]Do ré mi fa\n[00:03.90]sol la si do\n";
  await page.getByLabel("Fichier de paroles").setInputFiles({ name: "gamme.lrc", mimeType: "text/plain", buffer: Buffer.from(lrc, "utf8") });
  await expect(page.getByText(/Paroles synchronisées \(LRC\) : 2 lignes/)).toBeVisible();

  const scale = [60, 62, 64, 65, 67, 69, 71, 72];
  const notes = scale.map((midi, i) => ({ midi, start: 1 + i * 0.75, dur: 0.6 }));
  const wav = toWav(renderVoice(notes, 8, 44100), 44100);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "Testeur - Gamme.wav", mimeType: "audio/wav", buffer: wav });
  await page.getByLabel(/déjà une voix seule/).check();
  await page.getByRole("button", { name: "Analyser le morceau" }).click();
  await expect(page.getByRole("button", { name: /Lecture/ })).toBeVisible({ timeout: 60_000 });

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exporter UltraStar" }).click()]);
  const txt = readFileSync(await download.path(), "utf8");
  expect(txt).toContain("#TITLE:Gamme LRC");
  // Une seule coupure de ligne, juste avant « sol ».
  expect(txt.match(/^- \d+/gm)?.length).toBe(1);
  expect(txt).toMatch(/^- \d+[^\n]*\n[:*F] \d+ \d+ -?\d+ +sol\r?$/m);
  expect(errors).toEqual([]);
});

test("Studio : un .lrc d'une autre version du morceau est recalé automatiquement", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await withSettings(page, { inputMode: "debug", autoSing: true });
  await page.goto("/");
  await page.getByRole("button", { name: /Studio/ }).click();

  // Quatre phrases de trois notes (1 s, 4 s, 7 s, 10 s) ; l'LRC les annonce 2 s trop tard.
  const notes = [0, 1, 2, 3].flatMap((p) => [60, 64, 67].map((midi, k) => ({ midi: midi + p, start: 1 + p * 3 + k * 0.55, dur: 0.5 })));
  const wav = toWav(renderVoice(notes, 13, 44100), 44100);
  await page.locator('input[type="file"]').first().setInputFiles({ name: "Testeur - Phrases.wav", mimeType: "audio/wav", buffer: wav });
  await page.getByLabel(/déjà une voix seule/).check();
  await page.locator("textarea").fill("[00:03.00]un deux trois\n[00:06.00]quatre cinq six\n[00:09.00]sept huit neuf\n[00:12.00]dix onze douze");
  await page.getByRole("button", { name: "Analyser le morceau" }).click();
  await expect(page.getByRole("button", { name: /Lecture/ })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Paroles \.lrc recalées de -(1,9\d*|2(,0\d*)?) s/)).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Exporter UltraStar" }).click()]);
  const txt = readFileSync(await download.path(), "utf8");
  expect(txt.match(/^- \d+/gm)?.length).toBe(3);
  expect(txt).toMatch(/^[:*F] \d+ \d+ -?\d+ +un\r?$/m);
  expect(txt).toMatch(/^- \d+[^\n]*\n[:*F] \d+ \d+ -?\d+ +dix\r?$/m);
  expect(errors).toEqual([]);
});
