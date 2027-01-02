import { Pix, hex, WEAPON_ART } from './sprites.js';
import { ITEMS, AMMO, GEAR } from '../data/items.js';

// 物品圖示：每件 16×16，全部用程式畫。回傳 { 物品 id: 圖片網址 }，介面直接放進 <img>。

const OUT = hex('#0c0c0e');

function draw(fn) {
  const p = new Pix(16, 16);
  fn(p);
  p.outline(OUT);
  return p;
}

// 小工具：用顏色字串畫
const R = (p, x, y, w, h, c) => p.rect(x, y, w, h, hex(c));
const E = (p, cx, cy, rx, ry, c) => p.ellipse(cx, cy, rx, ry, hex(c));
const P = (p, x, y, c) => p.set(x, y, hex(c));
const clear = (p, x, y, w, h) => p.rect(x, y, w, h, 0);

function weaponIcon(id) {
  const art = WEAPON_ART[ITEMS[id].art ?? ITEMS[id].type];
  const minX = Math.min(...art.px.map(([x]) => x));
  const maxX = Math.max(...art.px.map(([x]) => x));
  const dx = Math.round((16 - (maxX - minX + 1)) / 2) - minX;
  return draw((p) => {
    for (const [x, y, c] of art.px) p.set(x + dx, y - 2, hex(c));
  });
}

// 近戰武器：斜著畫，比握在手上的樣子大
function meleeIcon(id) {
  // 從 (x, y) 往右上畫一條斜線
  const diag = (p, x, y, len, c) => {
    for (let i = 0; i < len; i++) P(p, x + i, y - i, c);
  };
  return draw((p) => {
    switch (ITEMS[id].type) {
      case 'knife':
        diag(p, 3, 13, 3, '#3a2a1e');
        diag(p, 4, 13, 2, '#4a3626');
        diag(p, 6, 10, 5, '#8e9296');
        diag(p, 6, 9, 4, '#b4b8bc');
        break;
      case 'machete':
        diag(p, 2, 14, 3, '#3a2a1e');
        diag(p, 3, 14, 2, '#4a3626');
        diag(p, 5, 11, 8, '#83878b');
        diag(p, 5, 10, 8, '#adb1b5');
        diag(p, 6, 11, 6, '#6f7377');
        break;
      case 'hunting': // 1.49.1 獵刀：一圈一圈的皮柄、黃銅護手、短短寬寬的刀身，刀背有個鉤
        diag(p, 2, 14, 4, '#7a4a2a');
        diag(p, 3, 14, 3, '#5a3420');
        P(p, 5, 9, '#c8a040');
        P(p, 6, 10, '#c8a040');
        P(p, 7, 11, '#c8a040');
        diag(p, 7, 9, 6, '#8e9296');
        diag(p, 7, 8, 5, '#6f7377');
        diag(p, 8, 9, 5, '#d4d8dc');
        P(p, 10, 4, '#6f7377');
        break;
      case 'katana': // 1.49.1 武士刀：黑色纏柄、圓護手、細長的刀身
        diag(p, 1, 15, 4, '#26262e');
        P(p, 2, 14, '#8a2a2a');
        P(p, 4, 12, '#8a2a2a');
        P(p, 4, 10, '#c8a040');
        P(p, 5, 11, '#c8a040');
        P(p, 6, 12, '#c8a040');
        diag(p, 6, 10, 9, '#9aa4ae');
        diag(p, 7, 10, 8, '#e8eef2');
        break;
      case 'sawknife': // 1.49.1 鋸片刀：木柄纏灰膠帶、刀刃一排鋸齒
        diag(p, 2, 14, 4, '#7d5a3a');
        P(p, 4, 12, '#a8a8a0');
        P(p, 5, 11, '#a8a8a0');
        P(p, 5, 12, '#8a8a84');
        diag(p, 6, 10, 7, '#9a9ea2');
        diag(p, 6, 9, 7, '#6e7276');
        for (const [x, y] of [[8, 10], [10, 8], [12, 6]]) P(p, x, y, '#d0d4d8');
        break;
      case 'axe':
        diag(p, 2, 14, 9, '#6a4a2e');
        diag(p, 3, 14, 8, '#7d5a3a');
        R(p, 9, 3, 4, 4, '#a8322a');
        diag(p, 10, 6, 1, '#6e211b');
        R(p, 12, 2, 2, 5, '#c8cacc');
        break;
      case 'wrench':
        // 巨型管鉗：紅色握柄、鉗頭（上下兩片鉗口、黃銅調整環）
        diag(p, 2, 14, 8, '#a3392b');
        diag(p, 3, 14, 7, '#7a2a20');
        R(p, 9, 4, 2, 4, '#6e7276');
        R(p, 11, 2, 3, 2, '#9aa0a6');
        P(p, 13, 4, '#55595e');
        R(p, 11, 6, 2, 2, '#9aa0a6');
        P(p, 10, 5, '#c8a040');
        break;
      // 0.89 火車模式的近戰武器
      case 'bat':
        diag(p, 2, 14, 4, '#8a6a42');
        diag(p, 5, 11, 8, '#a8814f');
        diag(p, 6, 11, 7, '#a8814f');
        break;
      case 'nailbat':
        diag(p, 2, 14, 4, '#8a6a42');
        diag(p, 5, 11, 8, '#b08a5a');
        diag(p, 6, 11, 7, '#b08a5a');
        for (const [x, y] of [[8, 7], [10, 5], [9, 10], [12, 7]]) P(p, x, y, '#d0d2d4');
        break;
      case 'shovel':
        diag(p, 2, 14, 8, '#7d5a3a');
        R(p, 10, 2, 4, 4, '#7a7e82');
        R(p, 11, 3, 2, 1, '#9aa0a4');
        break;
      case 'crowbar':
        diag(p, 3, 13, 10, '#4a4e56');
        P(p, 2, 13, '#4a4e56');
        P(p, 13, 4, '#5a5e66');
        P(p, 13, 5, '#6a6e76');
        break;
      case 'pickaxe':
        diag(p, 2, 14, 9, '#7d5a3a');
        for (let i = 0; i < 7; i++) P(p, 8 + i, 2 + i, i === 0 || i === 6 ? '#9aa0a4' : '#6e7276');
        break;
      case 'sledge':
        diag(p, 2, 14, 8, '#7d5a3a');
        R(p, 9, 2, 5, 5, '#55595e');
        R(p, 10, 2, 3, 1, '#7a7e84');
        break;
      case 'spikehammer':
        diag(p, 2, 14, 8, '#5a5e66');
        R(p, 9, 2, 5, 5, '#4a3e36');
        for (const [x, y] of [[8, 1], [14, 1], [14, 7], [8, 7]]) P(p, x, y, '#8a6a4a');
        break;
      case 'spear':
        diag(p, 1, 15, 11, '#8a6a42');
        P(p, 10, 6, '#c8c0a0');
        diag(p, 12, 4, 3, '#a6aaae');
        P(p, 13, 2, '#c8cacc');
        break;
      case 'pipespear':
        diag(p, 1, 15, 11, '#6a6e76');
        diag(p, 12, 4, 3, '#b4b8bc');
        P(p, 14, 1, '#d0d4d8');
        P(p, 12, 3, '#8e9296');
        break;
      case 'flail':
        diag(p, 2, 14, 5, '#5a5e66');
        for (const [x, y] of [[7, 9], [8, 8], [9, 8], [10, 7]]) P(p, x, y, '#8a8e96');
        R(p, 10, 3, 4, 4, '#55595e');
        for (const [x, y] of [[12, 2], [14, 4], [9, 5]]) P(p, x, y, '#8a8e96');
        break;
      case 'sawaxe':
        diag(p, 2, 14, 9, '#6a4a2e');
        E(p, 11, 4, 2.6, 2.6, '#b0b4b8');
        for (const [x, y] of [[8, 3], [11, 1], [14, 4], [13, 7]]) P(p, x, y, '#d0d4d8');
        P(p, 11, 4, '#55595e');
        break;
      case 'baton':
        diag(p, 3, 13, 4, '#2a2a30');
        diag(p, 7, 9, 5, '#3a3a44');
        P(p, 12, 4, '#7ad0ff');
        P(p, 13, 3, '#bfe8ff');
        P(p, 13, 5, '#7ad0ff');
        break;
      case 'torch':
        diag(p, 3, 14, 7, '#7d5a3a');
        R(p, 9, 5, 2, 2, '#6a5a48');
        E(p, 12, 4, 2, 2.5, '#ff7a30');
        P(p, 12, 4, '#ffd060');
        P(p, 12, 3, '#ffb040');
        P(p, 13, 2, '#ff9a40');
        break;
      default:
        diag(p, 2, 14, 3, '#2a1a14');
        P(p, 4, 10, '#c8a24a');
        P(p, 5, 11, '#c8a24a');
        P(p, 6, 12, '#c8a24a');
        P(p, 5, 10, '#c8a24a');
        diag(p, 6, 10, 8, '#aebcc6');
        diag(p, 6, 9, 7, '#e2ecf0');
        break;
    }
  });
}

// 修理工具：防彈衣用補片（布），頭盔用小罐樹脂；軍用的是綠色工具盒
function repairIcon(id) {
  const r = ITEMS[id];
  const mil = r.rarity !== 'uncommon';
  return draw((p) => {
    if (mil) {
      R(p, 2, 5, 12, 8, '#4b5a34');
      R(p, 2, 5, 12, 2, '#5d6e42');
      R(p, 6, 3, 4, 2, '#2e302e');
      R(p, 7, 8, 2, 3, '#c8c070');
    } else if (r.target === 'armor') {
      R(p, 3, 3, 10, 10, '#5a6a8a');
      for (let i = 3; i < 13; i += 2) P(p, i, 3, '#e8dcb4');
      for (let i = 3; i < 13; i += 2) P(p, i, 12, '#e8dcb4');
      R(p, 6, 6, 4, 4, '#7a8aaa');
    } else {
      R(p, 5, 5, 6, 8, '#b09050');
      R(p, 5, 3, 6, 2, '#6a6a6a');
      R(p, 6, 8, 4, 2, '#e8dcb4');
    }
    if (r.target === 'helmet') {
      // 右上角一個小頭盔，分得出是修哪一種
      E(p, 12, 3, 2.2, 1.6, '#8a8a8a');
    } else {
      R(p, 11, 1, 4, 4, '#8a8a8a');
    }
  });
}

// 子彈顏色分階：普通銅色彈頭、穿甲黑色、高穿甲紅色、0.60 金色（特種）；霰彈用殼的顏色分（紅、綠、藍、金）
const TIP = { 1: '#c07a4a', 2: '#2a2a2a', 3: '#c8363a', 4: '#f0c43a' };
const SHELL = { 1: '#a83a2e', 2: '#4a7a3a', 3: '#3a5a8a', 4: '#d8a82a' };

function ammoIcon(id) {
  const a = AMMO[id];
  return draw((p) => {
    // 弩箭：兩支斜放的箭
    if (a.caliber === 'bolt') {
      for (let i = 0; i < 2; i++) {
        for (let k = 0; k < 9; k++) P(p, 3 + k + i * 3, 12 - k, '#8a6a3e');
        P(p, 12 + i * 3, 3, a.tier === 1 ? '#9a9ca0' : a.tier === 4 ? '#f0c43a' : '#3a3a40');
        P(p, 3 + i * 3, 12, '#c8c0a0');
      }
      return;
    }
    // 40mm 榴彈：兩顆粗短的榴彈（黃銅彈殼、橄欖色彈頭）
    if (a.caliber === '40mm') {
      for (let i = 0; i < 2; i++) {
        const x = 2 + i * 7;
        R(p, x, 8, 5, 5, '#b89a4a');
        R(p, x, 4, 5, 4, '#5a6a3a');
        R(p, x + 1, 3, 3, 1, '#5a6a3a');
        R(p, x, 7, 5, 1, '#c8a24a');
        P(p, x + 1, 9, '#d8bc6a');
      }
      return;
    }
    // 殭屍模式：霧光電池（綠）、雷電電池（藍）、壓縮氣罐、釘條
    if (a.caliber === 'cell' || a.caliber === 'tesla') {
      for (let i = 0; i < 2; i++) {
        const x = 3 + i * 6;
        R(p, x, 4, 4, 9, '#5a6066');
        R(p, x + 1, 3, 2, 1, '#8a9096');
        R(p, x + 1, 6, 2, 5, a.caliber === 'cell' ? '#7af068' : '#a8d8ff');
      }
      return;
    }
    if (a.caliber === 'gas') {
      R(p, 5, 4, 6, 9, '#a8783a');
      R(p, 6, 2, 4, 2, '#5a4a3a');
      R(p, 6, 5, 1, 7, '#c8984a');
      return;
    }
    if (a.caliber === 'nail') {
      for (let i = 0; i < 6; i++) {
        R(p, 3 + i * 2, 4, 1, 8, '#b4b8bc');
        P(p, 3 + i * 2, 3, '#8a8e92');
      }
      R(p, 3, 8, 11, 1, '#d8a020');
      return;
    }
    for (let i = 0; i < 3; i++) {
      const x = 2 + i * 4;
      if (a.caliber === '12g') {
        R(p, x, 4, 3, 7, SHELL[a.tier]);
        R(p, x, 11, 3, 2, '#c8a24a');
        continue;
      }
      const tall = a.caliber === '308' ? 9 : a.caliber === '762' || a.caliber === '556' ? 7 : a.caliber === '45' ? 6 : 5;
      const top = 13 - tall;
      R(p, x, top + 3, 3, tall - 3, '#b89a4a');
      R(p, x, top, 3, 3, TIP[a.tier]);
      P(p, x, top + 3, '#d8bc6a');
    }
  });
}

const VEST = { vest_work: '#8a7448', vest_tactical: '#4a5838', armor_cloth: '#6a6a60', armor_police: '#2e3a52', armor_military: '#4b5a34', armor_heavy: '#2e302e', armor_assault: '#5a5040', armor_juggernaut: '#1e2024' };
const HELMET = { helmet_hard: '#c9a23a', helmet_police: '#2e3a52', helmet_military: '#4b5a34', helmet_visor: '#2a2c30' };
const BAG = { bag_small: '#6a4a2e', bag_hiking: '#a8452e', bag_military: '#4b5a34', bag_gold: '#c89a2a' };

function gearIcon(id) {
  const g = GEAR[id];
  return draw((p) => {
    if (g.cat === 'armor') {
      R(p, 3, 3, 10, 11, VEST[id]);
      clear(p, 6, 3, 4, 2);
      R(p, 4, 9, 8, 1, id === 'armor_police' ? '#c8c8c8' : '#1f231c');
      if (g.cls === 0) { // 1.9.0 背心：口袋
        R(p, 4, 6, 3, 2, '#2a2418');
        R(p, 9, 6, 3, 2, '#2a2418');
        R(p, 4, 11, 3, 2, '#2a2418');
        R(p, 9, 11, 3, 2, '#2a2418');
      }
      if (g.cls >= 3) {
        R(p, 4, 11, 3, 2, '#1f231c');
        R(p, 9, 11, 3, 2, '#1f231c');
      }
    } else if (g.cat === 'helmet') {
      const c = HELMET[id];
      E(p, 8, 10, 6, 6, c);
      clear(p, 0, 10, 16, 6);
      R(p, 1, 10, 14, 2, c);
      P(p, 6, 6, '#8a8a7a');
      if (id === 'helmet_visor') R(p, 4, 9, 8, 2, '#6a8a9a');
    } else {
      R(p, 4, 4, 8, 10, BAG[id]);
      R(p, 4, 4, 8, 3, '#2a2016');
      R(p, 7, 7, 2, 1, '#b8b8b8');
      R(p, 3, 8, 1, 5, BAG[id]);
      R(p, 12, 8, 1, 5, BAG[id]);
    }
  });
}

// 針劑裡的藥的顏色
const NEEDLE_COLOR = { med_regen: '#4ac86a', med_morphine: '#5a9ae8', med_adrenaline: '#d84a3a', med_guard: '#d8b030', med_focus: '#a86ae0', med_undying: '#e8702a' };

function medIcon(id) {
  return draw((p) => {
    const cross = (cx, cy, c) => {
      R(p, cx - 1, cy - 3, 2, 6, c);
      R(p, cx - 3, cy - 1, 6, 2, c);
    };
    switch (id) {
      case 'med_bandage':
        E(p, 8, 8, 5, 5, '#e8e4d8');
        E(p, 8, 8, 2, 2, '#b8b4a8');
        R(p, 10, 11, 4, 2, '#e8e4d8');
        break;
      case 'med_bandage_rough': // 0.79 簡易繃帶：灰灰的、一條一條
        for (const y of [4, 7, 10]) R(p, 3, y, 10, 2, '#c8c0a8');
        R(p, 3, 6, 10, 1, '#8a8270');
        R(p, 3, 9, 10, 1, '#8a8270');
        R(p, 11, 12, 3, 2, '#c8c0a8');
        break;
      case 'med_firstaid':
        R(p, 2, 4, 12, 9, '#c8453a');
        cross(8, 8, '#f0ece0');
        break;
      case 'med_military':
        R(p, 2, 4, 12, 9, '#4b5a34');
        R(p, 5, 5, 6, 6, '#f0ece0');
        cross(8, 8, '#c8453a');
        break;
      case 'med_energy':
        // 能量飲料：黃綠色的鋁罐
        R(p, 5, 3, 6, 11, '#8ab83a');
        R(p, 5, 3, 6, 1, '#c8c8c8');
        R(p, 5, 7, 6, 3, '#1a1a1c');
        P(p, 7, 8, '#e8d040');
        P(p, 8, 8, '#e8d040');
        break;
      case 'med_regen':
      case 'med_adrenaline':
      case 'med_focus': {
        // 針筒（再生針、腎上腺素、專注針）：斜放的透明針筒，裡面的藥一種一個顏色，右下角一個記號
        for (let i = 0; i < 9; i++) R(p, 3 + i, 11 - i, 2, 2, '#e8e4d8');
        for (let i = 2; i < 7; i++) R(p, 3 + i, 11 - i, 2, 2, NEEDLE_COLOR[id]);
        P(p, 13, 2, '#c8c8c8');
        P(p, 14, 1, '#c8c8c8');
        R(p, 2, 12, 2, 2, '#6a6a6a');
        if (id === 'med_regen') {
          R(p, 1, 3, 3, 1, '#f0f0e8'); // 白色的十字（回血）
          R(p, 2, 2, 1, 3, '#f0f0e8');
        } else if (id === 'med_focus') {
          R(p, 1, 3, 3, 1, '#e8d8f8'); // 眼睛（專注）
          P(p, 2, 3, '#2a1a3a');
        } else {
          R(p, 3, 1, 1, 3, '#ffd24a'); // 閃電（腎上腺素）
          P(p, 2, 3, '#ffd24a');
          P(p, 2, 4, '#ffd24a');
        }
        break;
      }
      case 'med_morphine':
      case 'med_guard':
      case 'med_undying': {
        // 自動注射筆（鎮痛針、護體針、續命針）：粗的筆身、灰色的蓋子、橘色的針頭，筆身上一圈顏色
        for (let i = 0; i < 8; i++) R(p, 3 + i, 10 - i, 3, 3, '#4a4e52');
        for (let i = 2; i < 6; i++) R(p, 3 + i, 10 - i, 3, 3, NEEDLE_COLOR[id]);
        R(p, 2, 11, 3, 3, '#8a8e92');
        P(p, 12, 2, '#ff9a30');
        P(p, 13, 2, '#ff9a30');
        if (id === 'med_guard') {
          R(p, 1, 1, 3, 3, '#d8b030'); // 盾牌（護體）
          P(p, 2, 4, '#d8b030');
          P(p, 2, 2, '#fff0b0');
        } else if (id === 'med_undying') {
          R(p, 9, 4, 2, 2, '#f0c040'); // 金色的環、愛心（續命）
          R(p, 4, 9, 2, 2, '#f0c040');
          R(p, 1, 2, 1, 2, '#e84040');
          R(p, 3, 2, 1, 2, '#e84040');
          R(p, 2, 3, 1, 2, '#e84040');
        } else {
          R(p, 1, 3, 3, 1, '#c8e0f8'); // 白色的橫線（鎮痛）
        }
        break;
      }
      case 'med_splint':
        // 夾板：兩片木條，中間綁著白色繃帶
        R(p, 4, 2, 3, 12, '#b89a6a');
        R(p, 9, 2, 3, 12, '#b89a6a');
        R(p, 3, 5, 10, 2, '#e8e4d8');
        R(p, 3, 10, 10, 2, '#e8e4d8');
        break;
      default:
        R(p, 1, 5, 14, 9, '#d8d4c8');
        R(p, 6, 3, 4, 2, '#8a8a8a');
        cross(8, 9, '#c8453a');
    }
  });
}

function lootIcon(id) {
  return draw((p) => {
    switch (ITEMS[id].icon) {
      case 'coal': // 0.79 火車模式：煤袋
        E(p, 8, 9, 6, 5, '#6a5a40');
        R(p, 6, 3, 4, 3, '#8a7450');
        R(p, 7, 5, 2, 1, '#3a2e20');
        for (const [x, y] of [[6, 8], [9, 9], [7, 11], [10, 11]]) R(p, x, y, 2, 2, '#1a1a1c');
        break;
      case 'parts': // 0.80 火車模式：一袋零件
        E(p, 8, 9, 6, 5, '#5a5248');
        R(p, 6, 3, 4, 3, '#7a7268');
        E(p, 6, 9, 2, 2, '#a8a8a2');
        E(p, 10, 10, 2, 2, '#c8a050');
        R(p, 8, 12, 3, 1, '#d8d8d0');
        break;
      case 'tammo': // 0.80 火車模式：砲塔彈藥箱
        R(p, 2, 5, 12, 8, '#4b5a34');
        R(p, 2, 5, 12, 2, '#5e6e44');
        R(p, 6, 7, 4, 2, '#2a3020');
        for (const x of [4, 7, 10]) R(p, x, 2, 2, 3, '#c8a050');
        break;
      case 'tshell': // 1.44.0 火車模式：砲彈箱（木箱，裡面兩顆砲彈）
        R(p, 2, 5, 12, 8, '#6a4a2a');
        R(p, 2, 5, 12, 2, '#86603a');
        R(p, 2, 9, 12, 1, '#4a3420');
        for (const x of [4, 9]) {
          R(p, x, 1, 3, 5, '#5a6048');
          R(p, x, 1, 3, 1, '#c84a2a');
        }
        break;
      case 'steel': // 1.25.0 火車模式：鐵板（兩片疊著，有鉚釘）
        R(p, 2, 5, 12, 7, '#6a7078');
        R(p, 2, 5, 12, 1, '#9aa2aa');
        R(p, 3, 3, 11, 2, '#7e868e');
        R(p, 2, 12, 12, 1, '#3a3e44');
        for (const [x, y] of [[3, 6], [12, 6], [3, 10], [12, 10]]) P(p, x, y, '#c8ccd0');
        break;
      // 1.32.1 火車模式工作台做的工具
      case 'wire': // 1.48.0 通電鐵網：一捲鐵絲網、一顆電池
        for (let i = 0; i < 5; i++) {
          R(p, 2 + i * 2, 3, 1, 9, '#9aa0a8');
          R(p, 2, 4 + i * 2, 10, 1, '#7a8088');
        }
        R(p, 11, 8, 4, 6, '#2a2c30');
        R(p, 11, 8, 4, 1, '#e8c84a');
        P(p, 13, 7, '#ffd860');
        break;
      case 'cheval': // 1.48.0 拒馬：兩根交叉的木頭、道釘的尖
        for (let i = 0; i < 10; i++) {
          P(p, 3 + i, 3 + i, '#6a4c2c');
          P(p, 4 + i, 3 + i, '#86603a');
          P(p, 12 - i, 3 + i, '#6a4c2c');
          P(p, 13 - i, 3 + i, '#86603a');
        }
        R(p, 2, 8, 12, 1, '#4a3420');
        for (const x of [2, 13]) R(p, x, 2, 1, 2, '#c8ccd0');
        break;
      case 'mine': // 1.48.0 詭雷：綠色的罐子、紅色的燈、絆線
        R(p, 5, 6, 6, 7, '#4b5a34');
        R(p, 5, 6, 6, 1, '#5e6e44');
        P(p, 8, 5, '#e84a3a');
        R(p, 1, 11, 4, 1, '#c8c0a0');
        R(p, 11, 11, 4, 1, '#c8c0a0');
        break;
      case 'barrel': // 1.48.0 油桶：紅色的鐵桶、黃色的條紋
        R(p, 4, 2, 8, 12, '#a83a2a');
        R(p, 4, 2, 8, 1, '#c85a3a');
        R(p, 4, 5, 8, 1, '#e8c84a');
        R(p, 4, 10, 8, 1, '#e8c84a');
        R(p, 5, 3, 1, 10, '#c85a3a');
        break;
      case 'nailtrap': // 釘板陷阱：木板上一排排長釘
        R(p, 2, 6, 12, 7, '#6a4a2e');
        R(p, 2, 6, 12, 1, '#8a6440');
        R(p, 2, 12, 12, 1, '#3a2a1a');
        for (const x of [3, 6, 9, 12]) for (const y of [4, 8]) {
          R(p, x, y, 1, 3, '#c8ccd0');
          P(p, x, y, '#f0f2f4');
        }
        break;
      case 'brace': // 臨時加固板：一片鐵板、四角的長釘
        R(p, 2, 3, 12, 10, '#5e646c');
        R(p, 2, 3, 12, 1, '#8a9098');
        R(p, 2, 12, 12, 1, '#2e3236');
        for (const [x, y] of [[3, 4], [12, 4], [3, 11], [12, 11]]) P(p, x, y, '#e0e4e8');
        R(p, 6, 7, 4, 2, '#4a4e54');
        break;
      case 'patch': // 鍋爐修補片：一片彎鐵、一圈鐵絲
        E(p, 8, 8, 6, 5, '#6a7078');
        E(p, 7, 7, 4, 3, '#8a9098');
        for (let i = 0; i < 12; i++) P(p, 2 + i, 13 - (i % 3), '#b0886a');
        P(p, 8, 8, '#3a3e44');
        break;
      case 'passguard': // 乘客的防咬護具：纏了膠帶的厚布護臂
        R(p, 4, 3, 8, 11, '#8a7a5a');
        R(p, 4, 3, 1, 11, '#a8987a');
        for (const y of [5, 9, 12]) R(p, 4, y, 8, 1, '#c8c8c0');
        break;
      case 'armguard': // 鐵皮護臂：彎成弧形的鐵皮、兩條綁帶
        R(p, 4, 2, 8, 12, '#6a7078');
        R(p, 4, 2, 2, 12, '#9aa2aa');
        R(p, 11, 2, 1, 12, '#3a3e44');
        for (const y of [5, 10]) R(p, 3, y, 10, 2, '#5a3e28');
        break;
      case 'planks': // 0.79 火車模式：一捆木板
        for (const y of [4, 7, 10]) {
          R(p, 2, y, 12, 2, '#a07a4a');
          R(p, 2, y + 2, 12, 1, '#5e4430');
        }
        R(p, 5, 3, 1, 10, '#3a3020');
        R(p, 10, 3, 1, 10, '#3a3020');
        break;
      // 0.89 火車模式的材料：鐵管、鏈條、鋸片、一罐油、道釘
      case 'pipe':
        for (let i = 0; i < 11; i++) {
          R(p, 2 + i, 12 - i, 2, 2, '#6a6e76');
          P(p, 2 + i, 12 - i, '#8a8e96');
        }
        break;
      case 'chain':
        for (let i = 0; i < 4; i++) {
          E(p, 4 + i * 3, 12 - i * 3, 1.8, 1.8, '#8a8e96');
          clear(p, 4 + i * 3, 12 - i * 3, 1, 1);
        }
        break;
      case 'blade':
        E(p, 8, 8, 6, 6, '#b0b4b8');
        for (const [x, y] of [[8, 1], [14, 8], [8, 14], [1, 8], [3, 3], [12, 3], [12, 12], [3, 12]]) P(p, x, y, '#d8dce0');
        E(p, 8, 8, 1.5, 1.5, '#55595e');
        break;
      case 'oil':
        R(p, 4, 4, 8, 10, '#4a6a3a');
        R(p, 4, 7, 8, 3, '#c8a23a');
        R(p, 9, 2, 2, 2, '#2a2a2a');
        break;
      case 'spike':
        R(p, 7, 4, 2, 10, '#6a5e56');
        R(p, 5, 2, 6, 2, '#7a6e64');
        P(p, 7, 14, '#4a4038');
        break;
      case 'can':
        R(p, 4, 3, 8, 11, '#8a8a8a');
        R(p, 4, 6, 8, 4, '#b8453a');
        R(p, 4, 3, 8, 1, '#b8b8b8');
        break;
      case 'battery':
        R(p, 5, 3, 6, 11, '#2a2a2a');
        R(p, 7, 2, 2, 1, '#b8b8b8');
        R(p, 5, 3, 6, 3, '#c8a23a');
        break;
      case 'screws':
        for (const [x, y] of [[3, 4], [9, 3], [5, 10], [11, 9], [7, 7]]) {
          R(p, x, y, 3, 1, '#9a9a9a');
          R(p, x + 1, y + 1, 1, 3, '#7a7a7a');
        }
        break;
      case 'tape':
        E(p, 8, 8, 6, 6, '#8a8a8a');
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (Math.hypot(x + 0.5 - 8, y + 0.5 - 8) < 3) p.set(x, y, 0);
        P(p, 5, 4, '#b8b8b8');
        break;
      case 'lighter':
        R(p, 6, 5, 4, 9, '#b8453a');
        R(p, 6, 3, 4, 2, '#b8b8b8');
        P(p, 9, 2, '#e8a040');
        break;
      case 'bottle':
        R(p, 7, 1, 2, 5, '#6a8a7a');
        R(p, 5, 6, 6, 8, '#7a9a8a');
        R(p, 5, 8, 6, 3, '#d8c89a');
        break;
      case 'radio':
        R(p, 2, 6, 12, 8, '#5a4a3a');
        for (let x = 4; x < 9; x += 2) for (let y = 8; y < 13; y += 2) P(p, x, y, '#2a2016');
        E(p, 11.5, 10, 1.5, 1.5, '#c8a23a');
        R(p, 12, 1, 1, 5, '#8a8a8a');
        break;
      case 'watch':
        R(p, 7, 1, 2, 3, '#c9a23a');
        E(p, 8, 9, 5, 5, '#c9a23a');
        E(p, 8, 9, 3.5, 3.5, '#e8e4d8');
        P(p, 8, 7, '#2a2a2a');
        P(p, 9, 9, '#2a2a2a');
        break;
      case 'camera':
        R(p, 2, 5, 12, 8, '#2a2a2a');
        R(p, 3, 4, 3, 1, '#2a2a2a');
        E(p, 8, 9, 3, 3, '#5a6a7a');
        E(p, 8, 9, 1.5, 1.5, '#8aa0b0');
        R(p, 11, 6, 2, 1, '#c8c8c8');
        break;
      case 'ring':
        E(p, 8, 9, 4.5, 4.5, '#e0b040');
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (Math.hypot(x + 0.5 - 8, y + 0.5 - 9) < 2.6) p.set(x, y, 0);
        E(p, 8, 4, 1.8, 1.8, '#c83a4a');
        break;
      case 'drive':
        R(p, 3, 4, 10, 9, '#3a3a44');
        R(p, 5, 6, 6, 3, '#c8c8c8');
        P(p, 11, 11, '#3ac85a');
        break;
      case 'goldbar':
        for (let y = 6; y <= 11; y++) R(p, 5 - (y - 6), y, 6 + (y - 6) * 2, 1, '#e0b040');
        R(p, 5, 6, 6, 1, '#f8d870');
        break;
      case 'jade':
        R(p, 8, 1, 1, 4, '#a8453a');
        E(p, 8, 9, 5, 5, '#4a9a6a');
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (Math.hypot(x + 0.5 - 8, y + 0.5 - 9) < 1.5) p.set(x, y, 0);
        P(p, 6, 7, '#8ad0a0');
        break;
      case 'coins':
        for (const [x, y] of [[4, 9], [8, 10], [6, 6], [10, 6]]) {
          E(p, x + 1.5, y + 1.5, 2.5, 2, '#b8a060');
          P(p, x + 1, y + 1, '#e0c880');
        }
        break;
      case 'cigs':
        R(p, 4, 3, 8, 11, '#e8e4d8');
        R(p, 4, 3, 8, 4, '#b8453a');
        R(p, 6, 1, 1, 2, '#e8e4d8');
        R(p, 8, 1, 1, 2, '#d8a060');
        break;
      case 'spoon':
        E(p, 10, 5, 2.5, 3, '#c8c8d0');
        for (let i = 0; i < 7; i++) P(p, 8 - i, 8 + i, '#b8b8c0');
        P(p, 10, 4, '#e8e8f0');
        break;
      case 'record':
        E(p, 8, 8, 6, 6, '#1a1a1c');
        E(p, 8, 8, 2.2, 2.2, '#c8453a');
        P(p, 8, 8, '#0c0c0e');
        P(p, 5, 5, '#3a3a40');
        break;
      case 'stamps':
        R(p, 3, 3, 10, 11, '#5a3a2a');
        R(p, 5, 5, 3, 3, '#c8453a');
        R(p, 9, 5, 3, 3, '#4a7aa8');
        R(p, 5, 9, 3, 3, '#5fae4f');
        R(p, 9, 9, 3, 3, '#e0b040');
        break;
      case 'medal':
        R(p, 6, 1, 2, 6, '#c8453a');
        R(p, 8, 1, 2, 6, '#4a6aa8');
        E(p, 8, 10, 3.5, 3.5, '#c8c8d0');
        P(p, 8, 10, '#8a8a90');
        break;
      case 'bracelet':
        E(p, 8, 8, 5.5, 4.5, '#3a9a6a');
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (((x + 0.5 - 8) / 3.5) ** 2 + ((y + 0.5 - 8) / 2.5) ** 2 < 1) p.set(x, y, 0);
        P(p, 5, 5, '#8ad0a0');
        break;
      case 'diamond':
        E(p, 8, 10, 4, 4, '#c9a23a');
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (Math.hypot(x + 0.5 - 8, y + 0.5 - 10) < 2.2) p.set(x, y, 0);
        R(p, 6, 3, 4, 3, '#dff4ff');
        P(p, 7, 3, '#ffffff');
        break;
      // ---------- 0.25 的新貴重品 ----------
      case 'phone':
        R(p, 5, 2, 6, 12, '#1e1e24');
        R(p, 6, 3, 4, 9, '#3a5a7a');
        P(p, 7, 5, '#c8e0f0');
        P(p, 8, 6, '#8ab0d0');
        P(p, 9, 8, '#8ab0d0');
        P(p, 8, 13, '#5a5a62');
        break;
      case 'laptop':
        R(p, 3, 3, 10, 7, '#3a3a44');
        R(p, 4, 4, 8, 5, '#2a4a6a');
        P(p, 5, 5, '#8ab0d0');
        R(p, 1, 10, 14, 3, '#5a5a66');
        R(p, 3, 11, 10, 1, '#3a3a44');
        break;
      case 'luxwatch':
        R(p, 6, 1, 4, 3, '#c0c4cc');
        R(p, 6, 12, 4, 3, '#c0c4cc');
        E(p, 8, 8, 4.5, 4.5, '#e0b040');
        E(p, 8, 8, 3.2, 3.2, '#1e2a4a');
        P(p, 8, 6, '#f0f0f0');
        P(p, 9, 8, '#f0f0f0');
        break;
      case 'jewelry':
        R(p, 2, 7, 12, 7, '#7a2a3a');
        R(p, 2, 6, 12, 1, '#9a3a4a');
        E(p, 8, 7, 4, 3, '#e0b040');
        E(p, 8, 7, 3, 2, '#7a2a3a');
        P(p, 8, 10, '#dff4ff');
        P(p, 5, 9, '#c83a4a');
        P(p, 11, 9, '#3ac85a');
        break;
      case 'painting':
        R(p, 2, 3, 12, 10, '#8a6a2e');
        R(p, 3, 4, 10, 8, '#c8d8e0');
        R(p, 3, 9, 10, 3, '#4a6a4a');
        E(p, 6, 9, 2.5, 2, '#3a5a3a');
        E(p, 10, 6, 1.5, 1.5, '#e8e4d0');
        break;
      case 'vase':
        R(p, 7, 1, 2, 2, '#e8e8f0');
        R(p, 6, 3, 4, 2, '#e8e8f0');
        E(p, 8, 9.5, 4.5, 4.5, '#e8e8f0');
        R(p, 5, 8, 6, 1, '#3a5aa8');
        P(p, 7, 11, '#3a5aa8');
        P(p, 9, 10, '#3a5aa8');
        break;
      case 'lamp':
        // 礦工頭燈：帶子 + 燈
        R(p, 2, 8, 12, 2, '#3a3a3a');
        E(p, 8, 8, 3.5, 3, '#c8a23a');
        E(p, 8, 8, 2, 1.6, '#fff4c0');
        break;
      case 'ore':
        // 金礦石：灰色石頭裡有金色的線
        E(p, 8, 9, 5.5, 4.5, '#5a5a5e');
        for (const [x, y] of [[5, 8], [6, 9], [7, 9], [9, 7], [10, 8], [8, 11], [11, 10]]) P(p, x, y, '#e0b040');
        P(p, 6, 6, '#7a7a7e');
        break;
      case 'bile':
        // 熊膽：深綠色的囊
        E(p, 8, 9, 4, 5, '#2e4a2a');
        R(p, 7, 2, 2, 3, '#5a3a2a');
        P(p, 6, 7, '#4e7a44');
        break;
      case 'ingot':
        E(p, 8, 10, 6, 3, '#e0b040');
        E(p, 8, 7, 3, 2.5, '#f0c850');
        P(p, 7, 6, '#fff0a0');
        break;
      case 'hide':
        // 攤開的毛皮
        E(p, 8, 8, 5.5, 4.5, '#6a5238');
        R(p, 2, 4, 2, 2, '#6a5238');
        R(p, 12, 4, 2, 2, '#6a5238');
        R(p, 2, 11, 2, 2, '#6a5238');
        R(p, 12, 11, 2, 2, '#6a5238');
        for (const [x, y] of [[6, 6], [9, 8], [7, 10], [10, 5]]) P(p, x, y, '#8a6c4a');
        break;
      case 'key':
        // 鑰匙：圓環 + 齒
        E(p, 5, 6, 3.5, 3.5, '#c8a24a');
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (Math.hypot(x + 0.5 - 5, y + 0.5 - 6) < 1.6) p.set(x, y, 0);
        R(p, 8, 5, 7, 2, '#c8a24a');
        R(p, 12, 7, 1, 2, '#c8a24a');
        R(p, 14, 7, 1, 3, '#c8a24a');
        P(p, 4, 4, '#f0d880');
        break;
      case 'powder':
        // 火藥：橄欖綠鐵罐、灰色蓋子、黃色標籤
        R(p, 4, 4, 8, 10, '#4a5a34');
        R(p, 4, 3, 8, 2, '#8a8a8a');
        R(p, 4, 8, 8, 3, '#c8a23a');
        P(p, 7, 9, '#2a2a2a');
        P(p, 8, 9, '#2a2a2a');
        break;
      case 'core':
        // 碳化鎢彈芯：三支深灰色尖頭彈芯插在棕色小盒上
        for (let i = 0; i < 3; i++) {
          const x = 4 + i * 3;
          R(p, x, 5, 2, 8, '#4a4c54');
          P(p, x, 4, '#9a9ca4');
          P(p, x + 1, 4, '#6a6c74');
        }
        R(p, 3, 12, 10, 2, '#6a5238');
        break;
      case 'cloth':
        // 乾淨的布：折好的一疊白布，中間綁一條帶子
        R(p, 2, 6, 12, 7, '#e8e4d8');
        R(p, 2, 6, 12, 1, '#f8f6f0');
        R(p, 2, 9, 12, 1, '#c8c2b2');
        R(p, 7, 5, 2, 9, '#b8a07a');
        break;
      case 'alcohol':
        // 醫用酒精：白色塑膠瓶、藍色蓋子、紅十字標籤
        R(p, 7, 1, 2, 2, '#3a6ab8');
        R(p, 6, 3, 4, 2, '#d8dce0');
        R(p, 4, 5, 8, 10, '#e8ecf0');
        R(p, 4, 8, 8, 4, '#f8f8f8');
        R(p, 7, 8, 2, 4, '#c8382a');
        R(p, 6, 9, 4, 2, '#c8382a');
        break;
      case 'herb':
        // 草藥：一束綠色的葉子，下面用繩子綁著
        for (const [x, y] of [[4, 3], [8, 2], [11, 4], [6, 6], [10, 7]]) E(p, x, y, 2, 1, '#5a8a3a');
        for (const [x, y] of [[5, 4], [9, 3], [7, 7]]) P(p, x, y, '#8ab85a');
        for (let i = 0; i < 6; i++) P(p, 7 + (i % 2), 8 + i, '#6a5a2a');
        R(p, 6, 11, 4, 1, '#c8a86a');
        break;
      case 'chem':
        // 藥品原料：棕色玻璃罐、白色標籤、白色的藥粉
        R(p, 5, 2, 6, 2, '#e8e8e8');
        R(p, 4, 4, 8, 10, '#7a4a22');
        R(p, 4, 7, 8, 4, '#f0ece0');
        R(p, 6, 8, 4, 1, '#5a5a5a');
        R(p, 6, 9, 3, 1, '#9a9a9a');
        P(p, 5, 5, '#a86a3a');
        break;
      case 'mistheart':
        // 半透明、發著冷光的心臟
        E(p, 6, 7, 3, 3, '#9ab8c0');
        E(p, 10, 7, 3, 3, '#9ab8c0');
        for (let y = 8; y <= 13; y++) R(p, 3 + (y - 8), y, 10 - (y - 8) * 2, 1, '#9ab8c0');
        E(p, 8, 8, 2, 2, '#d8f0f8');
        P(p, 5, 6, '#f0ffff');
        break;
      default:
        R(p, 4, 4, 8, 8, '#8a8a8a');
    }
  });
}

// 投擲物：手榴彈（深綠色、有拉環）、煙霧彈（灰色罐子）
function throwIcon(id) {
  return draw((p) => {
    if (id === 'throw_flash') {
      // 閃光彈：淺色的圓筒，上面一排洞
      R(p, 5, 4, 6, 10, '#9a9c8a');
      for (const y of [6, 9, 12]) for (const x of [6, 9]) P(p, x, y, '#3a3c34');
      R(p, 6, 2, 4, 2, '#5a5c58');
      E(p, 11, 3, 1.5, 1.5, '#9a9ca0');
    } else if (id === 'throw_molotov') {
      // 汽油彈：綠色的瓶子，瓶口塞著布、布在燒
      E(p, 8, 10, 4, 4.5, '#4a6a3a');
      R(p, 7, 3, 2, 4, '#4a6a3a');
      R(p, 6, 1, 4, 3, '#d8c8a0');
      P(p, 8, 0, '#f08030');
      P(p, 7, 9, '#7a9a5a');
    } else if (id === 'throw_noise') {
      // 1.32.1 噪音罐：鐵罐、上面一個鬧鐘的鈴
      R(p, 4, 6, 8, 8, '#7a7e84');
      R(p, 4, 6, 8, 1, '#9aa0a6');
      R(p, 4, 9, 8, 2, '#c8a050');
      E(p, 6, 4, 1.8, 1.8, '#d8d0b0');
      E(p, 10, 4, 1.8, 1.8, '#d8d0b0');
      P(p, 8, 3, '#3a3e44');
    } else if (id === 'throw_pipebomb') {
      // 1.32.1 土製炸彈：鐵管、兩頭的蓋子、一條引線
      for (let i = 0; i < 8; i++) R(p, 3 + i, 11 - i, 3, 3, '#5a5e64');
      R(p, 2, 11, 3, 3, '#3a3e44');
      R(p, 10, 3, 3, 3, '#3a3e44');
      P(p, 13, 2, '#d8c8a0');
      P(p, 14, 1, '#f08030');
    } else if (id === 'throw_frag') {
      E(p, 8, 9.5, 4.5, 5, '#3e4a2e');
      R(p, 6, 3, 4, 3, '#5a5e58');
      E(p, 11, 3, 1.8, 1.8, '#9a9ca0');
      for (const [x, y] of [[6, 8], [9, 10], [7, 12], [10, 7]]) P(p, x, y, '#2e3822');
      P(p, 6, 7, '#5a6a44');
    } else {
      R(p, 5, 4, 6, 10, '#8a8c88');
      R(p, 5, 4, 6, 2, '#5a5c58');
      R(p, 7, 2, 2, 2, '#5a5c58');
      R(p, 5, 8, 6, 2, '#c8c8c0');
      P(p, 6, 11, '#a8aaa6');
    }
  });
}

// 武器配件：照 icon 畫（金屬灰、黑色，紅點、紅外線有一點紅色）
function attachmentIcon(id) {
  return draw((p) => {
    switch (ITEMS[id].icon) {
      case 'reddot':
        R(p, 4, 7, 8, 4, '#2c2e30');
        R(p, 6, 4, 5, 4, '#3a3c3e');
        R(p, 7, 5, 3, 2, '#7ab8d0');
        P(p, 8, 5, '#ff3a30');
        R(p, 4, 11, 8, 1, '#4a4c4e');
        break;
      case 'scope':
        R(p, 2, 6, 12, 3, '#2a2c2e');
        R(p, 1, 5, 3, 5, '#3a3c3e');
        R(p, 12, 5, 3, 5, '#3a3c3e');
        P(p, 1, 7, '#7ab8d0');
        R(p, 6, 9, 1, 3, '#4a4c4e');
        R(p, 10, 9, 1, 3, '#4a4c4e');
        R(p, 5, 12, 7, 1, '#4a4c4e');
        break;
      case 'headlamp': // 頭燈（0.60）：一圈帶子＋前面的燈
        R(p, 2, 7, 12, 2, '#3a3c3e');
        R(p, 2, 6, 1, 4, '#2a2c2e');
        R(p, 13, 6, 1, 4, '#2a2c2e');
        R(p, 6, 4, 4, 5, '#5a5c5e');
        R(p, 7, 5, 2, 3, '#f8f0b0');
        P(p, 8, 5, '#ffffff');
        break;
      case 'nvg': // 夜視儀（0.60）：雙筒、綠色的鏡片
        R(p, 3, 5, 10, 4, '#2a2c2e');
        R(p, 2, 6, 4, 5, '#3a3c3e');
        R(p, 10, 6, 4, 5, '#3a3c3e');
        R(p, 3, 8, 2, 2, '#5af07a');
        R(p, 11, 8, 2, 2, '#5af07a');
        R(p, 7, 3, 2, 3, '#4a4c4e');
        break;
      case 'laser':
        R(p, 3, 6, 8, 4, '#3a3c3e');
        R(p, 4, 7, 3, 2, '#5a5c5e');
        R(p, 11, 7, 1, 2, '#ff3a30');
        R(p, 12, 7, 3, 1, '#c03028');
        R(p, 5, 10, 4, 1, '#2a2c2e');
        break;
      case 'suppressor':
        R(p, 1, 6, 14, 4, '#2c2e30');
        R(p, 1, 6, 14, 1, '#4a4c4e');
        R(p, 4, 6, 1, 4, '#1c1e20');
        R(p, 8, 6, 1, 4, '#1c1e20');
        R(p, 12, 6, 1, 4, '#1c1e20');
        P(p, 14, 8, '#0c0c0e');
        break;
      case 'brake':
        R(p, 4, 6, 8, 4, '#4a4c4e');
        R(p, 5, 6, 1, 1, '#1c1e20');
        R(p, 7, 6, 1, 1, '#1c1e20');
        R(p, 9, 6, 1, 1, '#1c1e20');
        R(p, 5, 9, 1, 1, '#1c1e20');
        R(p, 7, 9, 1, 1, '#1c1e20');
        R(p, 9, 9, 1, 1, '#1c1e20');
        R(p, 12, 7, 2, 2, '#2c2e30');
        break;
      case 'grip':
        R(p, 4, 3, 8, 3, '#3a3c3e');
        R(p, 6, 6, 4, 8, '#2c2e30');
        R(p, 6, 8, 4, 1, '#1c1e20');
        R(p, 6, 10, 4, 1, '#1c1e20');
        break;
      case 'magext':
        R(p, 5, 2, 5, 3, '#4a4c4e');
        R(p, 5, 5, 6, 9, '#2c2e30');
        R(p, 6, 2, 3, 1, '#c8a040');
        R(p, 6, 13, 5, 1, '#4a4c4e');
        break;
      default:
        // 戰術燈：手電筒，前面一圈亮的
        R(p, 3, 6, 8, 4, '#2c2e30');
        R(p, 11, 5, 3, 6, '#3a3c3e');
        R(p, 12, 6, 2, 4, '#f0e6b0');
        R(p, 5, 10, 3, 2, '#2c2e30');
    }
  });
}

// 一件物品的圖示（像素，還沒變成圖片；測試也用）
export function iconPix(d) {
  if (d.cat === 'weapon') return weaponIcon(d.id);
  if (d.cat === 'melee') return meleeIcon(d.id);
  if (d.cat === 'ammo') return ammoIcon(d.id);
  if (d.cat === 'med') return medIcon(d.id);
  if (d.cat === 'repair') return repairIcon(d.id);
  if (d.cat === 'throw') return throwIcon(d.id);
  if (d.cat === 'valuable' || d.cat === 'material' || d.cat === 'key' || d.cat === 'ttool') return lootIcon(d.id); // 1.32.1 ttool：火車模式的工具
  if (d.cat === 'attachment') return attachmentIcon(d.id);
  return gearIcon(d.id);
}

export function buildIcons() {
  const out = {};
  for (const d of Object.values(ITEMS)) out[d.id] = iconPix(d).toCanvas().toDataURL();
  return out;
}
