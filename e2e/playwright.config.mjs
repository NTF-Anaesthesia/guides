// Browser tests for the guides shell, on a maintainer's machine only (no GitHub job: owner, 7 Dec 2026). Needs the
// dev dependencies (npm run install-deps) and a Chromium (PW_CHROMIUM, else Playwright's own), and the network for core.anawj.com.
//   npm run e2e       (E2E_PORT picks the port, default 4392)
import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT || 4392);
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.mjs',
  timeout: 30_000,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 390, height: 844 },
    ...(process.env.PW_CHROMIUM ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } } : {}),
  },
  webServer: { command: `node e2e/server.mjs ${PORT}`, cwd: '..', port: PORT, reuseExistingServer: false },
});
