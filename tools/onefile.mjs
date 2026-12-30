// 把第一人稱原型做成「一個 HTML 檔」：雙擊就能玩，不用伺服器、不用裝 Node.js，也不會連網路
// 用法：node tools/onefile.mjs [檔案]（預設 dist/第一人稱原型.html）
// 內容和網頁版（webdemo.mjs）一樣，不帶其他模式的程式和同事的資料。圖、聲音、字型、程式全部寫在 HTML 裡面
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect } from './webdemo.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = 'https://one.invalid/'; // 程式以為自己在這個網址（不存在的），要檔案的時候從 HTML 裡面拿
const TYPES = { '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.json': 'application/json' };
const typeOf = (f) => TYPES[path.extname(f)] ?? 'text/plain';
const inScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

// 在瀏覽器裡跑：把程式接起來
function boot(home, code) {
  const got = (f) => document.querySelector(`script[data-file="${f}"]`)?.textContent;
  const net = window.fetch;
  window.fetch = async (url, o) => {
    const u = String(url?.url ?? url);
    if (!u.startsWith(home)) return net(url, o);
    const s = got(u.slice(home.length));
    if (s === undefined) return new Response(null, { status: 404 });
    const raw = atob(s);
    const b = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i);
    return new Response(b);
  };
  const imports = {};
  for (const f in code) imports[f] = URL.createObjectURL(new Blob([code[f]], { type: 'text/javascript' }));
  const map = document.createElement('script');
  map.type = 'importmap';
  map.textContent = JSON.stringify({ imports });
  document.head.append(map);
  import('app/demo/fps/main.js').catch((e) => {
    const p = document.createElement('p');
    p.style.cssText = 'position:fixed;inset:0 0 auto;z-index:99;margin:0;padding:16px;background:#7a1f16;color:#fff;font:16px sans-serif';
    p.textContent = `打不開：${e.message}。請用最新版的 Chrome 或 Edge 開。`;
    document.body.append(p);
  });
}

export async function oneFile() {
  const { files, copy } = await collect();
  const bytes = new Map(copy.map((f) => [f, fs.readFileSync(path.join(ROOT, f))]));
  const code = {};
  const css = {};
  for (const [f, text] of files) {
    if (f.endsWith('.js')) {
      // 別的檔案用「app/路徑」叫（互相叫來叫去也接得起來）
      code[`app/${f}`] = `${text
        .replace(/((?:from|import)\s*\(?\s*)(['"])(\.[^'"]+)\2/g, (_, a, q, to) => `${a}${q}app/${path.posix.join(path.posix.dirname(f), to)}${q}`)
        .replaceAll('import.meta.url', `'${HOME}${f}'`)}\n//# sourceURL=${f}`;
    } else if (f.endsWith('.css')) css[f] = text;
    else if (f !== 'index.html') bytes.set(f, Buffer.from(text));
  }
  // 樣式裡的字型、圖直接寫進去
  const inCss = new Set();
  const style = Object.entries(css).map(([f, text]) => text.replace(/url\((\.[^)]+)\)/g, (_, to) => {
    const at = path.posix.join(path.posix.dirname(f), to);
    if (!bytes.has(at)) throw new Error(`${f} 要的 ${at} 找不到`);
    inCss.add(at);
    return `url(data:${typeOf(at)};base64,${bytes.get(at).toString('base64')})`;
  })).join('\n');
  const data = [...bytes].filter(([f]) => !inCss.has(f)).map(([f, b]) => (f.endsWith('.txt')
    ? `<script type="text/plain">\n${b.toString('utf8')}\n</script>` // 字型的授權：看得懂的文字
    : `<script type="text/plain" data-file="${f}">${b.toString('base64')}</script>`));
  const html = files.get('index.html');
  const page = html
    .replace(/<link rel="stylesheet"[^>]*>\n?/g, '')
    .replace('</head>', () => `<style>\n${style}\n</style>\n</head>`)
    .replace(/<script type="module"[^>]*><\/script>/, () => `${data.join('\n')}\n<script>\n(${boot})(${inScript(HOME)}, ${inScript(code)});\n</script>`);
  if (page.includes('src="demo/') || page.includes('href="demo/')) throw new Error('還有沒寫進去的檔案');
  return { page, code, data: [...bytes.keys()] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.resolve(process.argv[2] ?? path.join(ROOT, 'dist/第一人稱原型.html'));
  const { page } = await oneFile();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, page);
  console.log(`${out}：${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
}
