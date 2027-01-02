// 把第一人稱原型（demo/fps.html）整理成一個可以直接放上網頁的資料夾：不用伺服器的 API，路徑全部是相對的
// 用法：node tools/webdemo.mjs [資料夾] [--online]（預設 dist/web-fps）
// --online：帶連線（其中一個人的瀏覽器當房主），放在自己的網址用的（GitHub Pages）。Claude 上的網頁不能連到外面，不帶
// --online --test=版本：測試網址用的，存檔、房號和正式的分開（.github/workflows/test-site.yml）
// 只帶搜打撤和殭屍模式用得到的：其他模式（火車、搶劫）的程式換成空的。加班回合（彩蛋）的同事都同意放上網；原始照片（Boss photo）不會帶
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ENEMIES } from '../src/data/enemies.js';
import { BY_TYPE, LINES, lineText, linesOf } from '../src/data/voices.js';
import { BOSSES, FOES, HORDE, OFFICE } from '../demo/fps/fdata.js';
import { sharedFiles, soundFiles } from '../demo/fps/faudio.js';
import { musicFiles } from '../demo/fps/fambience.js';
import { files as artFiles, uiFiles } from '../demo/fps/fassets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 第一人稱用不到的模組：函式換成「叫到就報錯」的空函式（tests/fpsdemo.test.mjs 會玩一局，確定真的沒有叫到），數值照抄
const UNUSED = /^src\/(sim\/(train\w+|heist|copspecial|sentry|mapgen_(train|heist))|data\/(train\w*|heist)|ui\/(reader|heistprep|traindepot))\.js$/;
// 連線的程式會叫這幾個檔案裡「檢查收到的資料」的函式：帶連線的時候要放真的
const NET_NEEDS = /^src\/data\/(heist|train|trainmeta|trainfaction)\.js$/;
export const isStub = (f, net = false) => UNUSED.test(f) && !(net && NET_NEEDS.test(f));
// screamer：還沒開放，但是 zombies.js 一載入就要看他的數值
const pick = (o) => Object.fromEntries([...FOES, ...HORDE, ...BOSSES, ...OFFICE].filter((k) => Object.hasOwn(o, k)).map((k) => [k, o[k]]));
const IMPORT = /import\s*(?:\{([^}]*)\}\s*from\s*)?['"](\.[^'"]+)['"]/g;
const HEAD = '// 網頁版用的（tools/webdemo.mjs 做的）\n';
// 拿掉一段程式。找不到就停下來（原版改過了，要回來看這裡）
const drop = (text, ...parts) => parts.reduce((s, re) => {
  if (!re.test(s)) throw new Error(`網頁版要拿掉的這一段找不到：${re}`);
  return s.replace(re, '');
}, text);
// 只留一部分的檔案
const CUT = {
  'src/data/enemies.js': () => `${HEAD}export const ENEMIES = ${JSON.stringify(pick(ENEMIES))};\n`,
  'src/data/voices.js': () => `${HEAD}export const LINES = ${JSON.stringify(LINES)};\nexport const LINE_KEYS = Object.keys(LINES);\nexport const BY_TYPE = ${JSON.stringify(pick(BY_TYPE))};\nexport ${linesOf}\nexport ${lineText}\n`,
  'src/ui/testpanel.js': () => `${HEAD}export class TestPanel {}\n`,
  // 測試房間：殭屍模式的、原版的密碼不帶
  'src/sim/testroom.js': (raw) => drop(raw, /^import .*data\/asylum\.js';$/m, /^import .*data\/specials\.js';$/m, /^import .*ZOMBIE_MAP.*$/m, /^import .*zombies\.js';$/m,
    /^const PW_SALT[\s\S]*?^}$/m, /^export function createTestZombies[\s\S]*?^}$/m, /^export const TEST_ENEMIES .*$/m, /^export const TEST_ZOMBIES .*$/m, /^export const TEST_BOSSES .*$/m, /^export const TEST_ZGUNS .*$/m,
    /world\.zm \? testZombie\(.*?\) : /, /^\/\/ -+ 殭屍模式 -+$[\s\S]*/m),
  // 存檔：搶劫、火車的不帶
  'src/sim/profile.js': (raw) => drop(raw, /^import .*data\/(heist|trainmeta)\.js';$/m, /^import .*data\/(heist|trainmeta)\.js';$/m, /^ +heist: cleanHeistSave\(null\).*$/m, /^ +train: cleanTrainSave\(null\).*$/m, /^ +heist: cleanHeistSave\(r\.heist\).*$/m, /^ +train: cleanTrainSave\(r\.train\).*$/m, /^export function cleanTrainSave[\s\S]*?^}$/m),
};
// 連線的程式每一步都會問的，不是火車模式就是這個答案（不用帶整個火車模式）
const ANSWER = { trainDay: '() => false', tmDecodeDown: '() => null', unaware: '() => false', tspecOf: '() => null', armMul: '() => 1' };
const EMPTY = new Set(['TRAIN_EVENTS']); // 火車模式的名單：第一人稱用不到，放空的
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

// more：還要帶哪些程式（第一人稱自己一包的時候要帶連線、伺服器的，見 fpspack.mjs）
export async function collect(more = []) {
  const files = new Map(); // 路徑 → 內容
  const names = new Map(); // 換成空的模組 → 別人要用的名字
  const go = (f) => {
    if (files.has(f)) return;
    const raw = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const text = plain(CUT[f] ? CUT[f](raw) : raw);
    files.set(f, text);
    for (const m of text.matchAll(IMPORT)) {
      const to = path.posix.join(path.posix.dirname(f), m[2]);
      if (isStub(to, more.length > 0)) {
        const set = names.get(to) ?? names.set(to, new Set()).get(to);
        for (const n of (m[1] ?? '').split(',')) if (n.trim()) set.add(n.trim().split(/\s+as\s+/)[0]);
      } else go(to);
    }
  };
  ['demo/fps/main.js', ...more].forEach(go);
  for (const [f, set] of names) {
    const real = await import(pathToFileURL(path.join(ROOT, f)));
    files.set(f, HEAD + [...set].map((n) => {
      const v = EMPTY.has(n) ? [] : real[n];
      if (Object.hasOwn(ANSWER, n)) return `export const ${n} = ${ANSWER[n]};\n`;
      if (typeof v === 'function') return `export function ${n}() {\n  throw new Error('網頁版沒有 ${n}');\n}\n`;
      const own = typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, q]) => typeof q !== 'function' && q !== Infinity)) : v; // 裡面的函式、無限大（JSON 寫不出來，別的模式才用）不帶
      const text = JSON.stringify(Array.isArray(v) ? v : own);
      if (!isDeepStrictEqual(JSON.parse(text), Array.isArray(v) ? v : own)) throw new Error(`${f} 的 ${n} 不能直接照抄`);
      return `export const ${n} = ${text};\n`;
    }).join(''));
  }
  for (const f of ['demo/fps.css', 'demo/fps/bag.css', 'demo/fps/shop.css']) files.set(f, fs.readFileSync(path.join(ROOT, f), 'utf8'));
  const packs = packSounds();
  files.set('demo/fps/fpack.js', `${HEAD}export const PACK = ${JSON.stringify(packs.map(({ file, items }) => ({ file, items })))};\n`);
  for (const p of packs) files.set(`assets/fps-audio/${p.file}.mp3`, Buffer.concat(p.parts));
  // 首頁放在最上層
  files.set('index.html', fs.readFileSync(path.join(ROOT, 'demo/fps.html'), 'utf8').replace(/(href|src)="fps(\.css|\/)/g, '$1="demo/fps$2'));
  return {
    files,
    copy: [...[...musicFiles(), ...sharedFiles()].map((f) => `assets/fps-audio/shared/${f}`), ...[...artFiles(), ...uiFiles].map((f) => `assets/fps/${f}`)],
  };
}

export async function build(out, more) {
  const { files, copy } = await collect(more);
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

// 帶連線的網頁版。test：測試網址用的，寫上是哪一版；存檔（fstore.js）和房號都和正式的分開
export async function buildOnline(out, test = '') {
  const list = await build(out, ['demo/fps/fnet.js', 'demo/fps/fworker.js']);
  const page = path.join(out, 'index.html');
  const html = fs.readFileSync(page, 'utf8');
  if (!html.includes('<html lang="zh-Hant">')) throw new Error('首頁的 <html> 改過了，要回來看這裡');
  if (!/^[\w.-]*$/.test(test)) throw new Error('--test= 後面只能是英文、數字');
  fs.writeFileSync(page, html.replace('<html lang="zh-Hant">', `<html lang="zh-Hant" data-online="1"${test && ` data-test="${test}"`}>`));
  if (test) {
    const data = path.join(out, 'demo/fps/fdata.js');
    const text = fs.readFileSync(data, 'utf8');
    if (!text.includes("prefix: 'mistforestfps-'")) throw new Error('fdata.js 的房號前綴改過了，要回來看這裡');
    fs.writeFileSync(data, text.replace("prefix: 'mistforestfps-'", "prefix: 'mistforestfps-test-'"));
  }
  fs.copyFileSync(path.join(ROOT, 'demo/fps/net.css'), path.join(out, 'demo/fps/net.css'));
  return [...list, 'demo/fps/net.css'];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const out = path.resolve(dir ?? path.join(ROOT, 'dist/web-fps'));
  const list = process.argv.includes('--online') ? await buildOnline(out, process.argv.find((a) => a.startsWith('--test='))?.slice(7)) : await build(out);
  const size = list.reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
  console.log(`${out}：${list.length} 個檔案，${(size / 1e6).toFixed(1)} MB`);
}
