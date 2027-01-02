import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSafe, createWorld } from '../demo/fps/fsim.js';
import { TIPS, Tips, partsOf, tipFor } from '../demo/fps/ftips.js';
import { STEPS } from '../demo/fps/fspot.js';
import { FpsGuide, TEXT } from '../demo/fps/fguide.js';
import { AWARE, TIP } from '../demo/fps/fdata.js';
import { load } from '../demo/fps/fcamp.js';
import { claimAid, aidReady } from '../src/sim/trader.js';
import { makeItem } from '../src/sim/inventory.js';

// 第一人稱新手指引：領補給、第一次遇到狀況才跳的提示（demo/fps/ftips.js）

// 測試用的假網頁：只記得裝了什麼
class El {
  constructor() {
    Object.assign(this, { children: [], hidden: false, style: {}, set: new Set() });
    this.classList = { add: (c) => this.set.add(c), remove: (c) => this.set.delete(c), toggle: (c, on) => (on ? this.set.add(c) : this.set.delete(c)) };
  }
  append(...q) { this.children.push(...q); }
  replaceChildren(...q) { this.children = q; }
  remove() {}
  get text() { return (this.textContent ?? '') + this.children.map((c) => (typeof c === 'string' ? c : c.text)).join(''); }
}
function page() {
  const ids = { life: new El(), ammo: new El() };
  globalThis.document = { createElement: () => new El(), getElementById: (id) => ids[id] };
  return ids;
}
function field() {
  const w = createWorld(7331);
  const p = w.player;
  for (const e of w.enemies) Object.assign(e, { x: p.x + 200, y: p.y });
  p.slot = p.weapons.findIndex(Boolean);
  return { w, p, yaw: 0, fov: 90, top: 0, red: 0 };
}
const idOf = (s, seen) => { const t = tipFor(s, seen); return t && TIPS[t.i].id; };

test('遇到狀況的提示：流血、沒子彈、被發現、起疑、看到敵人各有一句，平常不會跳', () => {
  const s = field();
  const { w, p } = s;
  assert.equal(tipFor(s), null);
  assert.equal(idOf({ ...s, top: AWARE.look }), 'heed');
  assert.equal(idOf({ ...s, top: AWARE.look - 0.05 }), null, '只是瞄到一眼不吵');
  assert.equal(idOf({ ...s, top: 1, red: 1 }), 'spotted');
  p.bleeding = true;
  assert.equal(idOf({ ...s, red: 1 }), 'bleed', '流血最急');
  assert.match(tipFor(s).say[1], /\[H\]/);
  p.inv = p.inv.filter((it) => !it.id.startsWith('med_'));
  assert.doesNotMatch(tipFor(s).say[1], /\[H\]/, '沒有繃帶就不要叫他按 H');
  assert.equal(idOf({ ...s, red: 1 }, '1'), 'spotted', '教過的不再教');
  p.bleeding = false;
  // 看得到的才算：走到前面空地上
  const e = w.enemies[0];
  let seen = false;
  for (let a = 0; a < 8 && !seen; a++) {
    const yaw = (a * Math.PI) / 4;
    Object.assign(e, { x: p.x + Math.cos(yaw) * 2, y: p.y + Math.sin(yaw) * 2 });
    seen = idOf({ ...s, yaw }) === 'enemy';
    if (seen) assert.equal(tipFor({ ...s, yaw: yaw + Math.PI }), null, '在背後不能說');
  }
  assert.ok(seen);
  e.dead = true;
  for (let a = 0; a < 8; a++) assert.equal(tipFor({ ...s, yaw: (a * Math.PI) / 4 }), null, '屍體不算');
});

test('遇到狀況的提示：沒子彈的時候照身上有的教，沒有槍就不教開槍', () => {
  const s = field();
  const { w, p } = s;
  const gun = p.weapons[p.slot];
  gun.mag = 0;
  p.inv = [makeItem(w, gun.ammoId, 10)];
  assert.match(tipFor(s).say[1], /\[R\]/);
  p.reloadT = 1;
  assert.equal(tipFor(s), null, '已經在換彈了');
  p.reloadT = 0;
  p.inv = [makeItem(w, gun.ammoId === 'ammo_9mm' ? 'ammo_9mm_ap' : 'ammo_9mm', 10)];
  assert.match(tipFor(s).say[1], /\[T\]/);
  p.inv = [];
  assert.match(tipFor(s).say[1], /\[1\]/);
  // 敵人在前面
  gun.mag = 5;
  const e = w.enemies[0];
  const near = () => {
    for (let a = 0; a < 8; a++) {
      const yaw = (a * Math.PI) / 4;
      Object.assign(e, { x: p.x + Math.cos(yaw) * 2, y: p.y + Math.sin(yaw) * 2 });
      const t = tipFor({ ...s, yaw });
      if (t) return t.say[1];
    }
    return '';
  };
  assert.match(near(), /\{fire\}/);
  const [slot] = [p.slot];
  p.slot = 2;
  assert.match(near(), new RegExp(`\\[${slot + 1}\\] 把槍拿出來`));
  p.weapons = [null, null];
  p.inv = [gun];
  assert.match(near(), /\[Tab\]/, '槍在背包裡');
  p.inv = [];
  assert.match(near(), /沒有槍/);
});

test('遇到狀況的提示：看夠久才算教過、會記住；急的可以蓋過不急的；關掉就不見', () => {
  const ids = page();
  const set = { guideTips: '' };
  let saved = 0;
  const root = new El();
  const tips = new Tips(root, set, () => saved++);
  const s = field();
  const run = (sec, more = {}, on = true) => { for (let t = 0; t < sec; t += 0.1) tips.update(0.1, { ...s, ...more }, on); };
  run(1, { top: 0.5 });
  assert.ok(!root.hidden && root.text.includes('有人起疑了'));
  run(0.2, {}, false);
  assert.ok(root.hidden);
  assert.equal(set.guideTips, '', '一閃就關掉的不算教過');
  run(1, { top: 0.5 });
  run(0.2, { red: 1 });
  assert.ok(root.text.includes('有人起疑了'), '還沒看完，先不換');
  run(2.5, { top: 0 });
  assert.ok(root.text.includes('被發現了'), '紅色的弧線已經沒了也要教到');
  assert.equal(set.guideTips, '00010');
  s.p.bleeding = true;
  run(3);
  assert.ok(root.text.includes('流血了') && ids.life.set.has('lit'));
  run(TIP.show + 1);
  assert.ok(root.hidden && !ids.life.set.has('lit'));
  assert.equal(set.guideTips, '10110');
  const n = saved;
  run(10, { top: 1, red: 1 });
  assert.ok(root.hidden, '每一種只教一次');
  assert.equal(saved, n);
  assert.match(set.guideTips, /^[01]{0,12}$/, '設定讀得回來');
});

test('遇到狀況的提示：按鍵拆得開，畫面上的格子都在', () => {
  assert.deepEqual(partsOf('按 [R] 換彈'), [['', '按 '], ['kbd', 'R'], ['', ' 換彈']]);
  const html = fs.readFileSync(new URL('../demo/fps.html', import.meta.url), 'utf8');
  for (const id of ['tip', 'noaid', ...TIPS.map((t) => t.lit).filter(Boolean)]) assert.ok(html.includes(`id="${id}"`), id);
});

test('新手指引：商人那一步要領了補給才算；重新顯示會連提示一起重來', () => {
  page();
  const set = { guide: true, guideSafe: false, guideRaid: false, guideSafeSteps: '110000', guideRaidSteps: '', guideTips: '11111' };
  const g = Object.create(FpsGuide.prototype);
  Object.assign(g, { settings: set, save() {}, root: new El(), context: null, done: [], current: -1, shownFor: 0, finishT: 0, hiddenByUser: false, sig: '' });
  const c = { context: 'safe', visible: false, shop: null, aid: false };
  g.update(0, c);
  assert.ok(g.wantAid);
  g.update(0, { ...c, shop: 'trade' });
  assert.equal(g.done[2], false, '只打開不算');
  g.update(0, { ...c, shop: 'bench' });
  assert.equal(g.done[3], true, '工作檯照舊');
  g.update(0, { ...c, shop: 'trade', aid: true });
  assert.ok(g.done[2] && !g.wantAid);
  assert.match(TEXT.safe.steps[2], /領取/);
  g.reset();
  assert.equal(set.guideTips, '');
  assert.equal(set.guideSafeSteps, '');
});

test('聚光燈：沒有槍的時候，靶場那一步先叫你買槍、把槍裝上', () => {
  const profile = load(null);
  profile.loadout.weapons = [null, null];
  profile.loadout.inv = [];
  const w = createSafe(profile, 7);
  const step = STEPS.safe[4];
  assert.equal(step.at(w).id, w.merchant.id);
  assert.match(step.say(w), /沒有槍/);
  assert.ok(aidReady(profile));
  assert.equal(claimAid(w, profile), null);
  assert.equal(step.at(w).id, w.targets[0].id);
  assert.match(step.say(w), /Tab/);
  w.player.weapons[0] = w.player.inv.find((it) => it.id === 'pistol_old');
  assert.match(step.say(w), /開一槍/);
});
