// 把第一人稱原型（demo/fps.html）整理成一個可以直接放上網頁的資料夾：不用伺服器的 API，路徑全部是相對的
// 用法：node tools/webdemo.mjs [資料夾]（預設 dist/web-fps）
// 只帶用得到的檔案：其他地圖、其他模式（殭屍、火車、搶劫）的程式換成空的，不會放到網頁上
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunRec, SFX_FILES } from '../src/audio.js';
import { ENEMIES } from '../src/data/enemies.js';
import { LOADOUT, SCAV } from '../demo/fps/fdata.js';
import { files as artFiles } from '../demo/fps/fassets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 霧嵐林場用不到的模組：匯出的東西換成「叫到就報錯」的空函式
export const STUBS = ['mapgen_mine', 'mapgen_city', 'mapgen_asylum', 'mapgen_train', 'mapgen_heist', 'reloader'].map((n) => `src/sim/${n}.js`);
const AUDIO = 'src/audio.js';
const FOES = 'src/data/enemies.js';
const IMPORT = /import\s*(?:\{([^}]*)\}\s*from\s*)?['"](\.[^'"]+)['"]/g;

export function collect() {
  const files = new Map(); // 路徑 → 內容
  const names = new Map(); // 換成空的模組 → 別人要用的名字
  const go = (f) => {
    if (files.has(f)) return;
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    files.set(f, text);
    for (const m of text.matchAll(IMPORT)) {
      const to = path.posix.join(path.posix.dirname(f), m[2]);
      if (STUBS.includes(to)) {
        const set = names.get(to) ?? names.set(to, new Set()).get(to);
        for (const n of (m[1] ?? '').split(',')) if (n.trim()) set.add(n.trim().split(/\s+as\s+/)[0]);
      } else if (to !== AUDIO && to !== FOES) go(to);
    }
  };
  go('demo/fps/main.js');
  for (const [f, set] of names) files.set(f, `// 網頁版用不到，換成空的（tools/webdemo.mjs）\n${[...set].map((n) => `export function ${n}() {\n  throw new Error('網頁版沒有 ${n}');\n}\n`).join('')}`);
  // 聲音：只留第一人稱會用到的槍聲和換彈
  const guns = [...new Set([...LOADOUT, ...SCAV.guns.map((g) => g[0])])];
  const rec = Object.fromEntries(guns.map((g) => [g, gunRec(g)]));
  const want = [...new Set(guns.flatMap((g) => [1, 2].map((k) => `gun_${rec[g].s}_${k}`))), 'reload_pistol', 'reload_rifle', 'rack_shotgun'];
  const sfx = Object.fromEntries(want.map((n) => [n, SFX_FILES[n]]));
  files.set(AUDIO, `// 從遊戲的 src/audio.js 取出來的（tools/webdemo.mjs）\nconst REC = ${JSON.stringify(rec, null, 2)};\nexport const gunRec = (id) => REC[id] ?? null;\nexport const SFX_FILES = ${JSON.stringify(sfx, null, 2)};\n`);
  // 敵人：產生地圖只要知道誰是人（檔案裡有同事的角色，不放上網頁）
  files.set(FOES, `// 從遊戲的 src/data/enemies.js 取出來的（tools/webdemo.mjs）\nexport const ENEMIES = ${JSON.stringify(Object.fromEntries(['scav', 'merc', 'boss', 'sniper'].map((k) => [k, { human: ENEMIES[k].human, sniper: Boolean(ENEMIES[k].sniper) }])))};\n`);
  files.set('demo/fps.css', fs.readFileSync(path.join(ROOT, 'demo/fps.css'), 'utf8'));
  // 首頁放在最上層
  files.set('index.html', fs.readFileSync(path.join(ROOT, 'demo/fps.html'), 'utf8').replace('href="fps.css"', 'href="demo/fps.css"').replace('src="fps/main.js"', 'src="demo/fps/main.js"'));
  return { files, copy: [...Object.values(sfx), ...artFiles().map((f) => `assets/fps/${f}`), 'assets/fonts/Cubic_11.woff2', 'assets/fonts/OFL.txt'] };
}

export function build(out) {
  const { files, copy } = collect();
  for (const [f, text] of files) {
    fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
    fs.writeFileSync(path.join(out, f), text);
  }
  for (const f of copy) {
    fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(out, f));
  }
  return [...files.keys(), ...copy];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.resolve(process.argv[2] ?? path.join(ROOT, 'dist/web-fps'));
  const list = build(out);
  const size = list.reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
  console.log(`${out}：${list.length} 個檔案，${(size / 1e6).toFixed(1)} MB`);
}
