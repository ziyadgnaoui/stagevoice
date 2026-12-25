import { expect, test } from "@playwright/test";
import { collectErrors, withSettings } from "./helpers";

test("Calibration : niveau du micro et test de latence", async ({ page }) => {
  const errors = collectErrors(page);
  await withSettings(page, { inputMode: "mic" });
  await page.goto("/");
  await page.getByRole("button", { name: "Calibrer le micro" }).click();
  await expect(page.getByText("Voix détectée")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Mesurer la latence" }).click();
  // Le micro simulé n'entend pas les clics : le test doit conclure proprement (mesure ou explication).
  await expect(page.getByText(/Retard mesuré|Clics non captés|Mesures incohérentes/)).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});
