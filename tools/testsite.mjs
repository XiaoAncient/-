// 做測試網址的整個資料夾：main 放最上層，每個開著的 Pull Request 放 pr編號/（.github/workflows/test-site.yml）
// 用法：node tools/testsite.mjs <資料夾>（要有環境變數 GITHUB_REPOSITORY；GH_TOKEN 有就用）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const MAX = 10; // 最多做幾個 Pull Request：一個約 35 MB，GitHub Pages 整個網站最多 1 GB
const SHA = /^[0-9a-f]{40}$/;

// 要做哪些 Pull Request：只有這個專案自己的分支（協作者推的），別人 fork 的不做；新的優先
export const pick = (list, repo) =>
  list
    .filter((p) => p.state === 'open' && p.head?.repo?.full_name?.toLowerCase() === repo.toLowerCase() && SHA.test(p.head.sha) && Number.isInteger(p.number))
    .sort((a, b) => b.number - a.number)
    .slice(0, MAX)
    .map((p) => ({ dir: `pr${p.number}`, sha: p.head.sha, test: `pr${p.number}-${p.head.sha.slice(0, 7)}` }));

// main 用測試全過的最新一版
export function passed(runs) {
  const r = runs.find((x) => x.event === 'push' && x.head_branch === 'main' && x.conclusion === 'success' && SHA.test(x.head_sha));
  if (!r) throw new Error('main 還沒有測試全過的版本');
  return { dir: '', sha: r.head_sha, test: r.head_sha.slice(0, 7) };
}

// 做出來的是不是測試版：舊的分支沒有 --test，做出來會用到正式版的存檔，不能放上去
export const isTest = (html, test) => html.includes(` data-test="${test}"`);

async function api(what) {
  const r = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/${what}`, {
    headers: { accept: 'application/vnd.github+json', ...(process.env.GH_TOKEN && { authorization: `Bearer ${process.env.GH_TOKEN}` }) },
  });
  if (!r.ok) throw new Error(`${what}：${r.status}`);
  return r.json();
}

// 把那一版抓到另外的資料夾，用它自己的程式打包
export function make(one, out) {
  const env = { ...process.env };
  delete env.GH_TOKEN; // 分支上的程式用不到
  const run = (cmd, ...a) => execFileSync(cmd, a, { stdio: 'inherit', env });
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'));
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'out-'));
  run('git', 'fetch', '--depth=1', 'origin', one.sha);
  run('git', 'worktree', 'add', '--detach', src, one.sha);
  run(process.execPath, path.join(src, 'tools/webdemo.mjs'), to, '--online', `--test=${one.test}`);
  if (!isTest(fs.readFileSync(path.join(to, 'index.html'), 'utf8'), one.test)) throw new Error('這個分支太舊，要先合併最新的 main');
  fs.cpSync(to, path.join(out, one.dir), { recursive: true });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = path.resolve(process.argv[2]);
  make(passed((await api('actions/workflows/test.yml/runs?branch=main&event=push&status=success&per_page=10')).workflow_runs), out);
  for (const p of pick(await api('pulls?state=open&per_page=100'), process.env.GITHUB_REPOSITORY)) {
    try {
      make(p, out);
      console.log(`${p.dir}：${p.sha.slice(0, 7)}`);
    } catch (e) {
      console.log(`::warning::${p.dir} 沒有做出來：${e.message}`); // 一個壞掉，別的照樣放上去
    }
  }
}
