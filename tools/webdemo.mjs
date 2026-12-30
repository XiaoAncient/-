// 把第一人稱原型（demo/fps.html）整理成一個可以直接放上網頁的資料夾：不用伺服器的 API，路徑全部是相對的
// 用法：node tools/webdemo.mjs [資料夾]（預設 dist/web-fps）
// 只帶搜打撤用得到的：其他地圖、其他模式（殭屍、火車、搶劫）的程式換成空的；同事的角色、台詞、圖不會放到網頁上
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ENEMIES } from '../src/data/enemies.js';
import { BY_TYPE, LINES, lineText, linesOf } from '../src/data/voices.js';
import { sharedFiles, soundFiles } from '../demo/fps/faudio.js';
import { files as artFiles } from '../demo/fps/fassets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 搜打撤（霧嵐林場）用不到的模組：函式換成「叫到就報錯」的空函式（tests/fpsdemo.test.mjs 會玩一局，確定真的沒有叫到），數值照抄
const UNUSED = /^src\/(sim\/(train\w+|zombies|heist|overtime|copspecial|sentry|mapgen_(mine|city|asylum|train|heist))|data\/(train\w*|heist|overtime|asylum|raid_city|raid_mine|specials))\.js$/;
export const isStub = (f) => UNUSED.test(f);
export const FOES = ['scav', 'merc', 'boss', 'sniper', 'dog', 'zombie', 'mistman']; // 霧嵐林場的敵人
const pick = (o) => Object.fromEntries(FOES.filter((k) => Object.hasOwn(o, k)).map((k) => [k, o[k]]));
const IMPORT = /import\s*(?:\{([^}]*)\}\s*from\s*)?['"](\.[^'"]+)['"]/g;
const HEAD = '// 網頁版用的（tools/webdemo.mjs 做的）\n';
// 只留一部分的檔案
const CUT = {
  'src/data/enemies.js': () => `${HEAD}export const ENEMIES = ${JSON.stringify(pick(ENEMIES))};\n`,
  'src/data/voices.js': () => `${HEAD}export const LINES = ${JSON.stringify(LINES)};\nexport const LINE_KEYS = Object.keys(LINES);\nexport const BY_TYPE = ${JSON.stringify(pick(BY_TYPE))};\nexport ${linesOf}\nexport ${lineText}\n`,
  // 背包的圖示只用到槍的圖，人物的圖不用
  'src/render/sprites.js': (text) => text.slice(0, text.indexOf('export const PASS_LOOKS')).replace(/^import .*trainpass.*$/m, ''),
};
// 註解不放上網頁（程式碼照舊）
const plain = (text) => text.replace(/^[ \t]*\/\/.*$/gm, '').replace(/[ \t]\/\/ .*$/gm, '').replace(/\n{2,}/g, '\n');

// 網頁一版最多放 512 個檔案，聲音就有四百多個：照順序（常用的在前面）合成一個個 1 MB 左右的檔，faudio.js 照 fpack.js 的位置切開
const PACK_SIZE = 1e6;
export function packSounds() {
  const packs = [];
  for (const n of soundFiles()) {
    const data = fs.readFileSync(path.join(ROOT, `assets/fps-audio/${n}.mp3`));
    let p = packs.at(-1);
    if (!p || p.size + data.length > PACK_SIZE) packs.push((p = { file: `pack_${packs.length}`, size: 0, items: [], parts: [] }));
    p.items.push([n, p.size, data.length]);
    p.parts.push(data);
    p.size += data.length;
  }
  return packs;
}

export async function collect() {
  const files = new Map(); // 路徑 → 內容
  const names = new Map(); // 換成空的模組 → 別人要用的名字
  const go = (f) => {
    if (files.has(f)) return;
    const raw = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const text = plain(CUT[f] ? CUT[f](raw) : raw);
    files.set(f, text);
    for (const m of text.matchAll(IMPORT)) {
      const to = path.posix.join(path.posix.dirname(f), m[2]);
      if (isStub(to)) {
        const set = names.get(to) ?? names.set(to, new Set()).get(to);
        for (const n of (m[1] ?? '').split(',')) if (n.trim()) set.add(n.trim().split(/\s+as\s+/)[0]);
      } else go(to);
    }
  };
  go('demo/fps/main.js');
  for (const [f, set] of names) {
    const real = await import(pathToFileURL(path.join(ROOT, f)));
    files.set(f, HEAD + [...set].map((n) => {
      const v = real[n];
      if (typeof v === 'function') return `export function ${n}() {\n  throw new Error('網頁版沒有 ${n}');\n}\n`;
      const own = typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, q]) => typeof q !== 'function' && q !== Infinity)) : v; // 裡面的函式、無限大（JSON 寫不出來，別的模式才用）不帶
      const text = JSON.stringify(Array.isArray(v) ? v : own);
      if (!isDeepStrictEqual(JSON.parse(text), Array.isArray(v) ? v : own)) throw new Error(`${f} 的 ${n} 不能直接照抄`);
      return `export const ${n} = ${text};\n`;
    }).join(''));
  }
  for (const f of ['demo/fps.css', 'demo/fps/bag.css']) files.set(f, fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const packs = packSounds();
  files.set('demo/fps/fpack.js', `${HEAD}export const PACK = ${JSON.stringify(packs.map(({ file, items }) => ({ file, items })))};\n`);
  for (const p of packs) files.set(`assets/fps-audio/${p.file}.mp3`, Buffer.concat(p.parts));
  // 首頁放在最上層
  files.set('index.html', fs.readFileSync(path.join(ROOT, 'demo/fps.html'), 'utf8').replace(/(href|src)="fps(\.css|\/)/g, '$1="demo/fps$2'));
  return {
    files,
    copy: [...sharedFiles().map((f) => `assets/sfx/${f}`), ...artFiles().map((f) => `assets/fps/${f}`), 'assets/fonts/Cubic_11.woff2', 'assets/fonts/OFL.txt'],
  };
}

export async function build(out) {
  const { files, copy } = await collect();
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
  const list = await build(out);
  const size = list.reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
  console.log(`${out}：${list.length} 個檔案，${(size / 1e6).toFixed(1)} MB`);
}
