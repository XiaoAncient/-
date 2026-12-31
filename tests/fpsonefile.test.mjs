// 第一人稱原型做成一個 HTML 檔（tools/onefile.mjs）：什麼都寫在裡面，不用伺服器、不連網路
import test from 'node:test';
import assert from 'node:assert/strict';
import { oneFile } from '../tools/onefile.mjs';
import { packSounds } from '../tools/webdemo.mjs';

test('第一人稱的單一檔案：程式、圖、聲音、字型都在裡面，沒有要去別的地方拿的', async () => {
  const { page, code, data } = await oneFile();
  assert.match(code['app/demo/fps/main.js'], /from 'app\/demo\/fps\/fsim\.js'/);
  for (const [f, text] of Object.entries(code)) {
    assert.doesNotMatch(text, /import\.meta/, f);
    assert.doesNotMatch(text, /(?:from|import)\s*\(?\s*['"]\.\.?\//, f); // 沒有留下「旁邊的檔案」
    for (const [, to] of text.matchAll(/^(?:import|export)\b(?:[^;'"=]*?\bfrom)?\s*['"]([^'"\n]+)['"]/gm)) assert.ok(code[to], `${f} 要的 ${to} 沒有放進去`);
  }
  const bare = page.replace(/<script type="text\/plain"[\s\S]*?<\/script>/g, '');
  assert.doesNotMatch(bare, /<link rel="stylesheet"|<script[^>]* src=|url\(\.|<img[^>]* src=/);
  const has = new Set([...page.matchAll(/data-file="([^"]+)"/g)].map((m) => m[1]));
  for (const f of data) if (!/\.(txt|woff2)$|\/(items|guns)\.webp$/.test(f)) assert.ok(has.has(f), f); // 字型、背包的圖寫在樣式裡
  for (const f of ['title', 'safehouse', 'forest', 'combat', 'zombie']) assert.ok(has.has(`assets/fps-audio/shared/${f}.mp3`), f);
  for (const p of packSounds()) assert.ok(page.includes(`data-file="assets/fps-audio/${p.file}.mp3">${Buffer.concat(p.parts).toString('base64').slice(0, 200)}`), p.file);
  assert.equal(page.match(/data:font\/woff2/g).length, 2);
  assert.match(page, /SIL OPEN FONT LICENSE/i);
  // 同事的資料不能放進去（圖和字型的亂碼不看）
  const words = Object.values(code).join('\n').replaceAll("'aiwang'", '') + bare.replace(/<script>[\s\S]*<\/script>/, '').replace(/base64,[\w+/=]+/g, '');
  assert.doesNotMatch(words, /wang|同事|加班|ot_(ccw|cto|maran|sch|zhu|boss)|朱老師|液晶|嘟嘟/i);
  // 程式裡有 </script> 會把網頁切斷
  assert.equal(page.match(/<script/g).length, page.match(/<\/script>/g).length);
});
