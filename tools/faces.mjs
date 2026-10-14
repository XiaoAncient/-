// 加班回合（殭屍模式的彩蛋）的頭像：把「Boss photo」資料夾裡去背的大頭照縮小，寫成 src/render/faces.js（圖片直接放在程式裡）。
//   遊戲裡畫的是縮小過的像素頭像（小怪 20 格像素、AI wang 34、介面 64），原始照片不用放進遊戲
// 用法：npm run faces（照片換了再跑一次）。縮圖用 Windows 內建的 System.Drawing（PowerShell）
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'Boss photo');
const OUT = path.join(ROOT, 'src', 'render', 'faces.js');
// 檔名 → 遊戲裡的代號
const PEOPLE = { aiwang: 'AI wang.png', ccw: 'CCW.png', cto: 'CTO.png', maran: 'Maran.png', sch: 'SCH.png', zhu: '朱老師.png', boss: '慣老闆.png' };
// 要哪幾種大小：s 小怪的頭（20 像素）、b AI wang 的頭（34）、ui 介面用（64：會議邀請、薪資單、Boss 的名字旁邊）
const SIZES = { s: 20, b: 34, ui: 64 };
const WANT = { aiwang: ['b', 'ui'] }; // 其他人只要 s

// PowerShell：讀一張圖，等比例縮進 size × size 的透明方塊（置中），輸出 PNG 的 base64
const PS = `
param([string]$file, [int]$size)
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Bitmap]::FromFile($file)
$k = [Math]::Min($size / $src.Width, $size / $src.Height)
$w = [Math]::Max(1, [Math]::Round($src.Width * $k)); $h = [Math]::Max(1, [Math]::Round($src.Height * $k))
$dst = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($dst)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
$g.Clear([System.Drawing.Color]::Transparent)
$g.DrawImage($src, [int](($size - $w) / 2), [int](($size - $h) / 2), [int]$w, [int]$h)
$ms = New-Object System.IO.MemoryStream
$dst.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
[Convert]::ToBase64String($ms.ToArray())
`;

if (!fs.existsSync(SRC)) {
  console.error(`找不到 ${path.relative(ROOT, SRC)} 資料夾`);
  process.exit(1);
}
const script = path.join(ROOT, 'dist', 'faces.ps1');
fs.mkdirSync(path.dirname(script), { recursive: true });
fs.writeFileSync(script, `﻿${PS}`, 'utf8');
const faces = {};
try {
  for (const [id, file] of Object.entries(PEOPLE)) {
    faces[id] = {};
    for (const k of WANT[id] ?? ['s']) {
      const size = SIZES[k];
      const b64 = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, path.join(SRC, file), String(size)], { encoding: 'utf8' }).trim();
      if (!/^[A-Za-z0-9+/=]+$/.test(b64)) throw new Error(`${file} 縮圖失敗`);
      faces[id][k] = `data:image/png;base64,${b64}`;
    }
    console.log(`${file} → ${id}`);
  }
} finally {
  fs.rmSync(script, { force: true });
}
const lines = [
  '// 加班回合（殭屍模式的彩蛋）的頭像：tools/faces.mjs 從「Boss photo」資料夾的照片產生（npm run faces），不要手動改。',
  '// s：小怪的頭（20 像素）　b：AI wang 的頭（34）　ui：介面用（64，只有 AI wang）',
  'export const FACES = {',
  ...Object.entries(faces).map(([id, f]) => `  ${id}: { ${Object.entries(f).map(([k, v]) => `${k}: '${v}'`).join(', ')} },`),
  '};',
  '',
];
fs.writeFileSync(OUT, lines.join('\n'), 'utf8');
console.log(`完成：${path.relative(ROOT, OUT)}（${(fs.statSync(OUT).size / 1024).toFixed(0)} KB）`);
