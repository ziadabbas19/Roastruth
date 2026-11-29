import { defineConfig, devices } from '@playwright/test';
import { resolve } from 'node:path';

process.env.PLAYWRIGHT_BROWSERS_PATH ||= resolve('.cache/playwright');
const origin = 'http://127.0.0.1:4317';

export default defineConfig({
    testDir: './tests',
    outputDir: './build/playwright/results',
    workers: 1,
    retries: 0,
    use: { baseURL: origin, trace: 'retain-on-failure' },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
    webServer: {
        command: 'node tests/stack.mjs',
        url: origin + '/en',
        timeout: 300000,
        stdout: 'pipe',
        reuseExistingServer: false,
        gracefulShutdown: { signal: 'SIGTERM', timeout: 45000 }
    }
});
