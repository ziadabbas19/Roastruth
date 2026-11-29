import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';

test('the production rasterizer paints English and shaped Arabic with only bundled fonts', async ({}, info) => {
    await mkdir(info.outputDir, { recursive: true });
    const empty = info.outputPath('fontconfig-empty.xml');
    await writeFile(empty, '<?xml version="1.0"?><fontconfig></fontconfig>');
    const run = promisify(execFile);
    const code = `
        const sharp = require('sharp');
        const svg = \`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="260">
          <rect width="640" height="260" fill="white"/>
          <g font-family="Geist, Noto Sans Arabic" font-size="68" fill="black">
            <text x="75" y="90">Roastruth</text>
            <text x="560" y="212" direction="rtl">إزيّك النهارده؟</text>
          </g>
        </svg>\`;
        sharp(Buffer.from(svg)).png().toFile(process.argv[1]).then(({size})=>process.stdout.write(String(size)));
    `;
    const runWith = async (config: string, name: string) => {
        const result = await run(process.execPath, ['-e', code, info.outputPath(name)], {
            env: { ...process.env, FONTCONFIG_FILE: config }
        });
        return Number(result.stdout);
    };
    const missing = await runWith(empty, 'font-free-baseline.png');
    const bundled = await runWith(resolve('public/card-fonts/fonts.conf'), 'bundled-font-render.png');
    expect(bundled).toBeGreaterThan(missing * 2);
});
