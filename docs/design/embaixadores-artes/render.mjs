// Gera as artes do kit do embaixador em frontend/public/embaixadores.
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '../../..');
// O playwright-core é o do projeto de anúncios (output/, fora do git).
const { chromium } = createRequire(path.join(raiz, 'output/ads/easyagendamais/capture/'))('playwright-core');
const navegadores = path.join(os.homedir(), 'AppData/Local/ms-playwright');
const versao = readdirSync(navegadores).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
const b = await chromium.launch({ executablePath: path.join(navegadores, versao, 'chrome-win64/chrome.exe') });
const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
await p.goto(pathToFileURL(path.join(aqui, 'artes.html')).href);
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(800);
for (const id of await p.$$eval('.arte', (s) => s.map((e) => e.id))) {
  await p.locator(`#${id}`).screenshot({ path: path.join(raiz, 'frontend/public/embaixadores', `${id}.png`) });
}
await b.close();
