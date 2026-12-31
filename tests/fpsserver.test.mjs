// 第一人稱版的伺服器、出發面板的連線、存檔檔案、自己一包（tools/fpsserver.mjs、fpspack.mjs、demo/fps/fnet.js、fsave.js）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chaseCam, cleanNet, FpsClient, statusOf } from '../demo/fps/fnet.js';
import { helpText } from '../demo/fps/fpals.js';
import { Save, fileUse } from '../demo/fps/fsave.js';
import { depart, insuredOn, settle, settleLate, undepart } from '../demo/fps/fcamp.js';
import { outfitOf } from '../demo/fps/fsoldier.js';
import { emptyCmd } from '../demo/fps/fsim.js';
import { NET, TUNE } from '../demo/fps/fdata.js';
import { queryServer } from '../src/net/client.js';
import { newProfile } from '../src/sim/profile.js';
import { loadConfig, startFpsHost } from '../tools/fpsserver.mjs';
import { BATS, pack } from '../tools/fpspack.mjs';

const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fps-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 8000) {
  for (let t = 0; t < ms; t += 20) {
    const v = await fn();
    if (v) return v;
    await wait(20);
  }
  assert.fail(`等不到：${what}`);
}
// 瀏覽器連線會帶 Origin，Node.js 的不會：補上去
function asBrowser(t) {
  const Real = globalThis.WebSocket;
  globalThis.WebSocket = class extends Real {
    constructor(url) {
      super(url, { headers: { origin: 'http://127.0.0.1:8787' } });
    }
  };
  t.after(() => (globalThis.WebSocket = Real));
}

test('第一人稱伺服器：真的用網路連進去，組隊、一起走、離開；伺服器關掉算撤離', async (t) => {
  asBrowser(t);
  const host = await startFpsHost({ port: 0, bind: '127.0.0.1', code: '246810', name: '測試的' }).ready;
  t.after(() => host.stop());
  const info = await queryServer('127.0.0.1', host.port, '246810');
  assert.equal(info.name, '測試的');
  assert.deepEqual(info.rooms.map((r) => r.id), ['forest', 'mine', 'city']);
  assert.ok(statusOf(info).open && statusOf(info, Date.now(), 'mine').open);
  assert.match(statusOf({ rooms: [info.rooms[0]] }, Date.now(), 'mine').text, /沒有第一人稱的黑石礦場/);
  assert.ok((await queryServer('127.0.0.1', host.port, '111111')).error, '房號不對');

  const { loadout, upgrades } = newProfile();
  const join = (name, more = {}) => {
    const c = new FpsClient({ tune: { ...TUNE }, host: '127.0.0.1', port: host.port, code: '246810', name, loadout, upgrades, ...more });
    c.onWelcome = (w) => (c.in = w);
    c.onLobby = (l) => (c.l = l);
    c.onEnd = (e) => (c.over = e);
    c.connect();
    return c;
  };
  const a = join('甲', { squad: true });
  await until(() => a.l?.isHost, '甲進房間');
  const b = join('乙', { squad: true });
  await until(() => b.l?.players.length === 2, '乙進房間');
  b.setReady(true);
  await until(() => a.l.canStart, '準備好了');
  a.start();
  await until(() => a.in && b.in, '一起進去');
  const loop = setInterval(() => {
    for (const c of [a, b]) c.mirror.step({ ...emptyCmd(), yaw: 0, fwd: c === b ? 1 : 0 });
  }, 1000 / 60);
  t.after(() => clearInterval(loop));
  await until(() => a.mirror.ready && a.in.pals[0]?.name === '乙', '看得到隊友');
  assert.match(a.in.rejoinKey, /^[0-9a-f]{32}$/);
  assert.ok(Math.hypot(a.in.player.x - b.in.player.x, a.in.player.y - b.in.player.y) < 8, '出生在一起');
  assert.notEqual(outfitOf(a.in.pals[0]), outfitOf(b.in.pals[0]), '兩個人的衣服顏色不一樣');
  b.leave();
  await until(() => a.in.pals.length === 0, '隊友離開');
  host.stop();
  await until(() => a.over, '伺服器關了');
  assert.equal(a.over.reason, 'host');
});

test('第一人稱伺服器：版本不同會說清楚；沒開的說連不上', async (t) => {
  asBrowser(t);
  const host = await startFpsHost({ port: 0, bind: '127.0.0.1', code: '246810' }).ready;
  t.after(() => host.stop());
  const { loadout, upgrades } = newProfile();
  const bad = new FpsClient({ tune: { ...TUNE }, host: '127.0.0.1', port: host.port, code: '000000', name: '甲', loadout, upgrades });
  let over = null;
  bad.onEnd = (e) => (over = e);
  bad.connect();
  await until(() => over, '房號不對');
  assert.match(over.rejected, /房號/);
  const { port } = host;
  host.stop();
  await wait(100);
  assert.ok((await queryServer('127.0.0.1', port, '246810')).error);
});

test('第一人稱伺服器：設定檔第一次自動產生，房號之後不變', (t) => {
  const dir = temp(t);
  const one = loadConfig(dir);
  assert.match(one.房號, /^\d{6}$/);
  assert.equal(one.連接埠, NET.port);
  assert.deepEqual(loadConfig(dir), one);
  assert.equal(path.basename(one.file), '第一人稱伺服器設定.json');
});

// 開一個真的本機伺服器
async function serve(t, root, dir, port) {
  const child = spawn(process.execPath, ['tools/serve.mjs'], { cwd: root, env: { ...process.env, PORT: String(port), LAN_BIND: '127.0.0.1', SAVE_DIR: path.join(dir, '存檔'), SERVER_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => {
    if (child.exitCode !== null) return;
    child.kill();
    await once(child, 'exit');
  });
  const url = `http://127.0.0.1:${port}`;
  await until(() => fetch(`${url}/api/version`).then((r) => r.ok, () => false), '本機伺服器');
  const api = async (p, body) => {
    const r = await fetch(url + p, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };
  return { url, api };
}

test('第一人稱自己一包：解開就能玩、能開伺服器，沒有同事的資料、沒有火車和搶劫', async (t) => {
  const dir = temp(t);
  const out = path.join(dir, 'pack');
  const list = await pack(out);
  for (const f of [...BATS, '先看我.txt', 'demo/fps.html', 'demo/fps/main.js', 'demo/fps/fnet.js', 'demo/fps/net.css', 'tools/serve.mjs', 'tools/fpsserver.mjs', 'package.json']) assert.ok(list.includes(f) && fs.existsSync(path.join(out, f)), f);
  for (const f of list) {
    assert.doesNotMatch(f, /Boss photo|overtime\/|\bdist\b/);
    if (/\.(m?js|html|css|txt|bat|json)$/.test(f)) assert.doesNotMatch(fs.readFileSync(path.join(out, f), 'utf8').replace(/[\w+/=]{200,}|'aiwang'/g, ''), /wang|同事|加班|ot_(ccw|cto|maran|sch|zhu|boss)|朱老師|液晶|嘟嘟/i, f);
  }
  // 用包裡的程式跑一次連線的測試：換成空的那些真的沒有用到
  fs.mkdirSync(path.join(out, 'tests'));
  fs.copyFileSync(new URL('./fpsnet.test.mjs', import.meta.url), path.join(out, 'tests/net.test.mjs'));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const run = spawn(process.execPath, ['tests/net.test.mjs'], { cwd: out, env });
  let said = '';
  run.stdout.on('data', (d) => (said += d));
  run.stderr.on('data', (d) => (said += d));
  const [code] = await once(run, 'exit');
  assert.equal(code, 0, said.match(/(?:not ok|error:).*/g)?.join('\n') ?? said.slice(-2000));
  const { url, api } = await serve(t, out, dir, 18791);
  const get = async (p) => (await fetch(url + p)).status;
  for (const p of ['/', '/demo/fps.html', '/demo/fps/main.js', '/demo/fps/fnet.js', '/demo/fps/net.css', '/demo/fps/fmirror.js', '/src/net/client.js']) assert.equal(await get(p), 200, p);

  // 存檔：和原版放在不同的資料夾
  assert.equal((await api('/api/fps/save')).save, null);
  await api('/api/save', { save: { money: 1 } });
  await api('/api/fps/save', { save: { money: 2 } });
  assert.equal((await api('/api/save')).save.money, 1);
  const mine = await api('/api/fps/save');
  assert.equal(mine.save.money, 2);
  assert.equal(path.basename(mine.dir), '第一人稱存檔');
  assert.ok((await api('/api/fps/save/backup', {})).ok);
  // 另外兩格：各自的檔案、各自的備份
  assert.equal((await api('/api/fps/save/2')).save, null);
  await api('/api/fps/save/2', { save: { money: 22 } });
  await api('/api/fps/save/3', { save: { money: 33, big: 'x'.repeat(5000) } });
  assert.ok((await api('/api/fps/save/2/backup', {})).ok);
  assert.deepEqual(await Promise.all(['', '/2', '/3'].map(async (n) => (await api(`/api/fps/save${n}`)).save.money)), [2, 22, 33]);
  assert.equal((await api('/api/save')).save.money, 1);
  for (const n of ['1', '4', '22', 'x']) assert.equal(await get(`/api/fps/save/${n}`), 404, n);
  assert.deepEqual(fs.readdirSync(path.join(mine.dir, 'backups')).map((f) => f.split('-')[0]).sort(), ['save', 'save2']);

  // 在遊戲裡開伺服器、停止
  assert.deepEqual(await api('/api/fps/host'), { running: false });
  const h = await api('/api/fps/host', {}).catch((e) => e);
  if (h instanceof Error) t.diagnostic(`連接埠 ${NET.port} 有別的程式在用，跳過開伺服器這一段`);
  else {
    assert.match(h.code, /^\d{6}$/);
    assert.equal(h.port, NET.port);
    assert.equal((await api('/api/fps/host/stop', {})).running, false);
  }
  await assert.rejects(fetch(`${url}/api/fps/host`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, body: '{}' }).then((r) => assert.equal(r.status, 200)), '別的網站不能開');
});

test('.bat 只能用英文和 CRLF：中文、LF 在 Windows 的命令列會出錯', () => {
  for (const f of BATS) {
    const s = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'latin1');
    assert.doesNotMatch(s, /[^\x00-\x7f]/, f);
    assert.doesNotMatch(s.replaceAll('\r\n', ''), /[\r\n]/, f);
  }
});

test('存檔放在電腦的檔案：讀得到、寫得進去；讀不到的時候不會當成新的存檔蓋掉', async () => {
  const box = new Map();
  const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) };
  const disk = { save: null, calls: [] };
  const api = async (p, body) => {
    disk.calls.push(p);
    if (disk.bad) throw new Error('500');
    if (p === '/api/fps/save/backup') return { ok: true };
    if (body) disk.save = JSON.parse(JSON.stringify(body.save));
    return { save: disk.save, dir: 'D:\\文件' };
  };
  const pr = { ...newProfile(), money: 777 };
  const s = new Save({ storage, use: fileUse(api) });
  await s.open();
  s.put(pr, true);
  await until(() => disk.save?.data?.includes('"money":777'), '寫進檔案');
  assert.match(s.where, /存檔在 D:\\文件/);
  s.backup(pr);
  assert.ok(disk.calls.includes('/api/fps/save/backup'));

  // 換一個瀏覽器：讀得到檔案
  box.clear();
  const two = await new Save({ storage, use: fileUse(api) }).open();
  assert.equal(two.data?.money, 777);

  // 讀不到：說清楚，不會蓋掉
  box.clear();
  disk.bad = true;
  const three = new Save({ storage, use: fileUse(api) });
  const got = await three.open();
  assert.ok(got.unsure);
  assert.match(three.where, /讀不到/);
});

const TOK = 'a1b2c3d4e5f60718';
test('連線的保險：放棄、斷線送得回來；死了要等房主說；沒開始就斷線當作沒出發', () => {
  const start = () => {
    const pr = newProfile();
    pr.loadout.weapons[0].ins = TOK;
    const list = pr.loadout.weapons[0].id;
    const before = JSON.stringify(pr.loadout);
    depart(pr);
    return { pr, list, before };
  };
  const world = (o) => ({ time: 900, since: 600, player: { result: null, weapons: [], inv: [], ...o } });
  const none = start();
  settle(none.pr, world({ dead: true }), null);
  assert.equal((none.pr.insReturn ?? []).length, 0);
  settleLate(none.pr, [TOK]);
  assert.deepEqual(none.pr.insReturn.map((d) => d.id), [none.list]);
  const taken = start();
  settle(taken.pr, world({ dead: true }), null);
  settleLate(taken.pr, []);
  assert.equal((taken.pr.insReturn ?? []).length, 0);
  const quit = start();
  undepart(quit.pr);
  assert.equal(quit.pr.inRaid, false);
  assert.equal(quit.pr.stats.raids, 0);
  assert.equal(JSON.stringify(quit.pr.loadout), quit.before);
  assert.deepEqual(insuredOn({ weapons: [{ ins: 3 }, null], armor: { ins: 4 }, inv: [{ ins: 5 }, { id: 'x' }] }).sort(), [3, 4, 5]);
});

test('連線的設定：壞掉的伺服器不留，重複的只留一個', () => {
  assert.deepEqual(cleanNet(null), { name: '', servers: [] });
  assert.deepEqual(cleanNet({ name: '  阿明 ', servers: [{ host: '192.168.1.2', code: '123456' }, { host: '192.168.1.2', code: '123456' }, { host: '<b>', code: '123456' }, { host: 'a', code: '12' }, 5] }), { name: '阿明', servers: [{ host: '192.168.1.2', code: '123456' }] });
  assert.equal(cleanNet({ servers: Array.from({ length: 50 }, (_, i) => ({ host: `h${i}`, code: '123456' })) }).servers.length, 20);
  const room = { id: 'forest', left: 600, players: 1, lobby: 0, max: 5 };
  assert.equal(statusOf({ rooms: [room], at: 0 }, 0).open, true);
  assert.equal(statusOf({ rooms: [{ ...room, players: 5 }], at: 0 }, 0).open, false);
  assert.equal(statusOf({ rooms: [room], at: 0 }, 590000).open, false, '剩不到一分鐘');
});

test('隊友的字和觀戰的鏡頭', () => {
  const me = { id: 1, kind: 'player', x: 5, y: 5, team: 1 };
  assert.equal(helpText({ player: me, pals: [], players: [me] }), null);
  assert.match(helpText({ player: { ...me, downed: { t: 12.2, revive: 0 } }, pals: [] }).text, /倒地了.*13 秒/);
  assert.equal(helpText({ player: { ...me, downed: { t: 12.2, revive: 0.5 } }, pals: [] }).k, 0.5);
  const e = { x: 10, y: 10, px: 10, py: 10 };
  const cam = chaseCam(e, 1, 0, 0, () => null);
  assert.ok(cam[0] < 7.5 && cam[1] > 1.5, '在後面');
  assert.ok(chaseCam(e, 1, 0, 0, () => 1)[0] > 9, '後面有牆就靠近');
  assert.ok(chaseCam(e, 1, 0, 1.4, () => null)[1] > 0.2, '不會鑽到地底下');
});
