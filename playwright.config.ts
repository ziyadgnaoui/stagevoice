import { defineConfig } from "@playwright/test";
import { FAKE_MIC_WAV } from "./e2e/audio";

/**
 * Tests de bout en bout : le jeu (version web compilée) piloté dans Chrome,
 * avec un micro simulé (fichier WAV) et le rendu 3D logiciel (SwiftShader).
 * Lancer : npm run test:e2e   (navigateur : PW_CHANNEL=chrome | msedge)
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: "http://localhost:4173",
    channel: process.env.PW_CHANNEL ?? "chrome",
    viewport: { width: 1280, height: 800 },
    permissions: ["microphone"],
    acceptDownloads: true,
    trace: "off",
    launchOptions: {
      args: [
        "--autoplay-policy=no-user-gesture-required",
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${FAKE_MIC_WAV}`,
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
      ],
    },
  },
  webServer: {
    command: "npx vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
