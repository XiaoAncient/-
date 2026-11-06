import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newProfile, sanitizeProfile, SAVE_VERSION, MIGRATIONS, STASH_SLOTS, START_MONEY, ensureBasics, loadoutValue, emptyLoadout } from '../src/sim/profile.js';
import { REMOVED_ITEMS } from '../src/data/items.js';
import { FREE_STACKS } from '../src/sim/stash.js';

test('新存檔：有錢、有起始裝備和一點倉庫的東西', () => {
  const p = newProfile();
  assert.equal(p.version, SAVE_VERSION);
  assert.equal(p.money, START_MONEY);
  assert.equal(p.loadout.melee.id, 'melee_knife');
  assert.ok(p.stash.length > 0);
  const once = sanitizeProfile(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(sanitizeProfile(JSON.parse(JSON.stringify(once))), once, '存起來再讀回來一模一樣');
  assert.equal(once.loadout.weapons[0].id, p.loadout.weapons[0].id);
});

test('壞掉、亂改的存檔：不會出錯，只留下合理的部分', () => {
  for (const junk of [null, 42, 'x', [], { version: 'x' }, { money: -5, stash: 'x', loadout: 5, stats: [], trader: 1 }]) {
    const p = sanitizeProfile(junk);
    assert.ok(p.money >= 0);
    assert.ok(Array.isArray(p.stash));
  }
  const p = sanitizeProfile({
    version: SAVE_VERSION,
    money: 1e20,
    stash: [{ id: '__proto__' }, { id: 'ammo_9mm', n: 1e9 }, { id: 'nope' }, ...Array(500).fill({ id: 'loot_tape' }), ...Array(500).fill({ id: 'loot_can' })],
    loadout: { weapons: [{ id: 'armor_cloth' }], inv: 'x' },
    inRaid: 'yes',
  });
  assert.ok(p.money <= 1e9);
  assert.equal(p.stash[0].id, 'ammo_9mm');
  assert.ok(p.stash[0].n <= 60);
  // 佔格的照倉庫格數；子彈、貴重品、醫療品不佔格，但最多 FREE_STACKS 疊（0.60 起再多倉庫格數那麼多：舊存檔原本佔格的醫療品不會不見）
  assert.equal(p.stash.filter((s) => s.id === 'loot_tape').length, STASH_SLOTS, '倉庫格數有上限');
  assert.equal(p.stash.filter((s) => s.id === 'loot_can' || s.id === 'ammo_9mm').length, FREE_STACKS + STASH_SLOTS, '不佔格的也有上限');
  assert.equal(p.loadout.weapons[0], null, '放錯欄位的丟掉');
  assert.equal(p.inRaid, false);
});

test('每個舊版本的存檔都轉得過來', () => {
  for (let v = 0; v < SAVE_VERSION; v++) {
    assert.equal(typeof MIGRATIONS[v], 'function', `缺少第 ${v} 版的轉換`);
    const p = sanitizeProfile({ version: v });
    assert.equal(p.version, SAVE_VERSION);
  }
});

test('刪掉的物品換成等值的錢', () => {
  REMOVED_ITEMS.test_removed = 300;
  try {
    const p = sanitizeProfile({ version: SAVE_VERSION, money: 100, stash: [{ id: 'test_removed', n: 2 }], loadout: { inv: [{ id: 'test_removed', n: 1 }] } });
    assert.equal(p.money, 100 + 900);
    assert.equal(p.stash.length, 0);
  } finally {
    delete REMOVED_ITEMS.test_removed;
  }
});

test('身上什麼都沒有時，一定有最爛的近戰武器', () => {
  const p = sanitizeProfile({ version: SAVE_VERSION, loadout: {} });
  ensureBasics(p);
  assert.equal(p.loadout.melee.id, 'melee_knife');
  assert.equal(emptyLoadout().melee.id, 'melee_knife');
  assert.ok(loadoutValue(newProfile().loadout) > 0);
});

test('存檔檔案：寫入、讀出、壞掉的檔案、備份只留 5 份', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mist-save-'));
  process.env.SAVE_DIR = dir;
  const { readSave, writeSave, backupSave } = await import('../tools/saves.mjs');
  assert.equal(await readSave(), null, '一開始沒有存檔');
  await writeSave({ a: 1 });
  assert.deepEqual(await readSave(), { a: 1 });
  for (let i = 0; i < 8; i++) {
    await writeSave({ a: i });
    await backupSave();
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 5);
  assert.ok(!fs.existsSync(path.join(dir, 'save.json.tmp')), '暫存檔要換成正式的檔名');
  fs.writeFileSync(path.join(dir, 'save.json'), '{壞掉');
  assert.equal(await readSave(), null);
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('壞掉')), '壞掉的檔案留著備查');
  await assert.rejects(writeSave({ big: 'x'.repeat(2 << 20) }), /太大/);
  delete process.env.SAVE_DIR;
  fs.rmSync(dir, { recursive: true, force: true });
});
