import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SFX_FILES, MUSIC_FILES } from '../src/audio.js';

// 0.49：外部素材（字型、配樂、音效）：檔案都在、都寫了出處、伺服器認得、打包會帶上

const ROOT = new URL('..', import.meta.url);
const file = (rel) => new URL(rel, ROOT);
const read = (rel) => fs.readFileSync(file(rel), 'utf8');

test('外部素材：每一個檔案都在 assets 裡、出處清單（assets/CREDITS.md）都有寫、遊戲裡的操作說明也有列作者', () => {
  const credits = read('assets/CREDITS.md');
  const all = [...Object.values(SFX_FILES), ...Object.values(MUSIC_FILES), 'assets/fonts/Cubic_11.woff2'];
  for (const rel of all) {
    assert.ok(rel.startsWith('assets/'), rel);
    assert.ok(fs.existsSync(file(rel)), `${rel} 存在`);
    assert.ok(fs.statSync(file(rel)).size > 1000, `${rel} 不是空的`);
    const base = path.basename(rel);
    const guns = rel.startsWith('assets/sfx/guns/') && credits.includes(`\`${base.replace(/_\d\.wav$/, '')}_*.wav\``); // 槍聲：一種槍兩個檔案寫成 ak_*.wav
    assert.ok(credits.includes(base) || guns, `${base} 寫在 CREDITS.md`);
  }
  assert.ok(fs.existsSync(file('assets/fonts/OFL.txt')), '字型的授權');
  assert.ok(read('style.css').includes("url('assets/fonts/Cubic_11.woff2')"));
  const help = read('index.html');
  for (const who of ['ACh-K', 'Free Firearm Sound Library', 'Kenney', 'SpringySpringo']) assert.ok(help.includes(who), `操作說明列了 ${who}`);
});

test('外部素材：伺服器認得這些副檔名、打包會帶上 assets', () => {
  const serve = read('tools/serve.mjs');
  const exts = new Set([...Object.values(SFX_FILES), ...Object.values(MUSIC_FILES), 'x.woff2'].map((rel) => path.extname(rel)));
  for (const ext of exts) assert.ok(serve.includes(`'${ext}':`), `serve.mjs 認得 ${ext}`);
  assert.match(serve, /PUBLIC = new Set\(\[[^\]]*'assets'/);
  assert.match(read('tools/pack.mjs'), /DIRS = \[[^\]]*'assets'/);
  assert.match(read('tools/pack.mjs'), /PROTO = \[path\.join\('assets', 'fps'\), path\.join\('assets', 'fps-audio'\)\][\s\S]*filter: .*!PROTO\.includes/, '第一人稱原型的素材不打包給朋友');
});
