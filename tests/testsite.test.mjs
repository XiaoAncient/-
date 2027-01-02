// 測試網址（tools/testsite.mjs、.github/workflows/test-site.yml）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAX, isTest, passed, pick } from '../tools/testsite.mjs';

const sha = (c) => c.repeat(40);
const pr = (number, full_name = 'XiaoAncient/-', o = {}) => ({ number, state: 'open', head: { sha: sha('a'), repo: full_name && { full_name } }, ...o });

test('測試網址：每個開著的 Pull Request 一個資料夾，別人 fork 的、關掉的不做', () => {
  const got = pick([pr(3), pr(4, '別人/-'), pr(5, null), pr(6, undefined, { state: 'closed' }), pr(7, 'xiaoancient/-')], 'XiaoAncient/-');
  assert.deepEqual(got.map((p) => p.dir), ['pr7', 'pr3']);
  assert.equal(got[1].test, 'pr3-aaaaaaa');
  assert.match(got[1].test, /^[\w.-]+$/); // webdemo.mjs 的 --test= 只收這些字
  assert.equal(pick(Array.from({ length: 30 }, (_, i) => pr(i + 1)), 'XiaoAncient/-').length, MAX);
});

test('測試網址：main 用測試全過的最新一版，不會拿到 fork 的 main', () => {
  const run = (o) => ({ event: 'push', head_branch: 'main', conclusion: 'success', head_sha: sha('b'), ...o });
  assert.equal(passed([run({ event: 'pull_request', head_sha: sha('c') }), run({ conclusion: 'failure', head_sha: sha('d') }), run()]).sha, sha('b'));
  assert.throws(() => passed([]), /測試全過/);
});

test('測試網址：沒有標成測試版的不放上去（會用到正式版的存檔）', () => {
  assert.ok(isTest('<html lang="zh-Hant" data-online="1" data-test="pr3-abc1234">', 'pr3-abc1234'));
  assert.ok(!isTest('<html lang="zh-Hant" data-online="1">', 'pr3-abc1234'));
});

test('測試網址：等的工作名字對得上，能改網頁的工作不會跑分支上的程式', () => {
  const y = (f) => fs.readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), 'utf8');
  const site = y('test-site.yml');
  assert.match(y('test.yml'), /^name: 測試$/m);
  assert.match(y('pr-ping.yml'), /^name: 叫醒測試網址$/m);
  assert.match(site, /workflows: \[測試, 叫醒測試網址\]/);
  // 公開的專案用 pull_request_target 會被 GitHub 擋下來（startup_failure）
  for (const f of fs.readdirSync(new URL('../.github/workflows/', import.meta.url))) assert.doesNotMatch(y(f).replace(/#.*$/gm, ''), /pull_request_target/, f);
  const [build, deploy] = site.split('\n  deploy:\n');
  assert.doesNotMatch(build, /: write/);
  assert.doesNotMatch(deploy, /checkout|run:/);
});
