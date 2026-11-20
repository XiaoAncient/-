import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createWorld } from '../src/sim/world.js';
import { TRAIN_MAP } from '../src/data/maps.js';
import { TRAIN_DESC } from '../src/data/train.js';
import { newRun, stationSeed } from '../src/sim/trainrun.js';
import { applyAction } from '../src/sim/player.js';
import { makeItem, secureSlots } from '../src/sim/inventory.js';
import { describe } from '../src/ui/inventory.js';

// 1.1.1 火車模式的畫面、背包拿掉這個模式沒有的東西：防彈衣、頭盔、安全包、快捷欄、價值、配件格、搜打撤的數字

const trainWorld = () => createWorld(stationSeed(newRun(5)), null, { map: TRAIN_MAP, players: 1, run: newRun(5) });

test('物品說明：火車模式不寫價值、配件格、穿甲、砍死一個人、流血（搜打撤照舊）', () => {
  const w = trainWorld();
  const knife = makeItem(w, 'melee_knife');
  const t = describe(knife, true).join('\n');
  assert.doesNotMatch(t, /價值|砍死一個人|流血|每 [\d.]+ 秒一下|無視護甲/);
  assert.match(t, /傷害 .*攻擊距離/);
  assert.match(t, /重擊/, '火車近戰的輕重、重擊');
  const old = describe(knife, false).join('\n');
  assert.match(old, /價值/);
  assert.match(old, /砍死一個人/);
  const gun = makeItem(w, 'pistol_old');
  assert.doesNotMatch(describe(gun, true).join('\n'), /價值|配件/);
  assert.match(describe(gun, false).join('\n'), /配件/);
  assert.doesNotMatch(describe(makeItem(w, 'ammo_9mm', 10), true).join('\n'), /穿甲|價值/);
  assert.doesNotMatch(describe(makeItem(w, 'throw_frag', 1), true).join('\n'), /穿甲|價值/);
  for (const [id, text] of Object.entries(TRAIN_DESC)) assert.doesNotMatch(text, /藏匿點|安全屋|一定有賣/, id);
});

test('火車模式沒有安全包：0 格，送了「放進安全包」也放不進去（搜打撤照舊）', () => {
  const w = trainWorld();
  const p = w.player;
  assert.equal(secureSlots(p), 0);
  const it = makeItem(w, 'med_bandage', 1);
  p.inv.push(it);
  applyAction(w, p, { op: 'secure', uid: it.uid });
  assert.ok(p.inv.includes(it), '還在背包裡');
  assert.equal((p.secure ?? []).length, 0);
  const forest = createWorld(5, null, {});
  assert.ok(secureSlots(forest.player) >= 1);
});

test('遊玩畫面：火車模式的操作說明沒有快捷欄；頭盔、防彈衣的框在火車模式藏起來', () => {
  const src = fs.readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  const hint = src.match(/const TRAIN_HINT = '([^']*)'/)[1];
  assert.doesNotMatch(hint, /快捷欄|4～8/);
  assert.match(hint, /Tab 背包/);
  assert.match(src, /querySelector\('\.gear'\)\.hidden = Boolean\(world\.hs \|\| world\.zm\?\.train\)/);
});
