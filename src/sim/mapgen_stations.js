// 火車模式的車站地圖（0.92，C 批）：戰鬥站（路線圖上的「戰鬥」）。進站先守一波，清完車門打開，下車偷偷搜（sim/trainloot.js）
//   6 種：小站 4 種（84 × 60，120 秒）、大站 2 種（120 × 90，180 秒）。哪一種照這一站的種子抽（大站兩成五）
//   配置固定（玩久了認得出是哪一站），家具、箱子的位置照種子擲（房主、加入的人一樣）；火車、月台、車站的位置跟每一站一樣
//   車站的箱子是另一套（data/train.js 的 STATION_LOOT）：做武器的材料、一點零件、很少子彈；武器櫃（gunbox）有時候有近戰武器，沒有就是材料
//   每一種車站比較多的材料不一樣（STATION_SITES 的 mats）
import { F } from './tiles.js';
import { TOP, STATION_SITES } from '../data/train.js';
import { Rng } from './rng.js';
import { siteMap, addBox, prop, road, building, innerWall, furnish, spot, shop, parkCars, L_YARD, sea, boat, pier } from './mapgen_loot.js';

const S = TOP + 9; // 鐵軌南邊可以蓋房子的第一排

// 這一站是哪一種車站（大站兩成五）；1.30.0 seg：第幾段（每一段有自己的車站）
export function stationSiteOf(seed, seg = 1) {
  const rng = new Rng((seed + 5521) >>> 0);
  const here = STATION_SITES.filter((s) => (s.seg ?? [1, 2, 3]).includes(seg));
  const big = here.filter((s) => s.big);
  const small = here.filter((s) => !s.big);
  return rng.float() < 0.25 ? big[rng.int(0, big.length - 1)] : small[rng.int(0, small.length - 1)];
}

export function generateStationMap(seed, lay = undefined, seg = 1) {
  const site = stationSiteOf(seed, seg);
  return siteMap(seed, site.w, site.h, site.id, (ctx) => LAYOUT[site.id](ctx), { door: false, extra: { station: true, big: Boolean(site.big) }, lay, dress: seg }); // 0.98 lay：加掛的車廂；1.40.0 照第幾段佈置
}

// ---------- 小工具 ----------

// 房間裡照順序擺東西（擺不下的跳過）。item：{ kind, w, h, center } 家具、{ box } 箱子；chance 有幾成機率
function fill(ctx, room, from, items) {
  for (const it of items) {
    if (it.chance !== undefined && ctx.rng.float() >= it.chance) continue;
    furnish(ctx, room, from, it);
  }
}

// 一間房子（一個門）：回傳裡面的範圍、門口裡面那一格
function house(ctx, x0, y0, x1, y1, mat, door) {
  building(ctx, x0, y0, x1, y1, mat, door);
  const [dx, dy] = door[0];
  const from = [dx === x0 ? dx + 1 : dx === x1 ? dx - 1 : dx, dy === y0 ? dy + 1 : dy === y1 ? dy - 1 : dy];
  return { room: { x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: y1 - 1 }, from };
}

// 民房（小）：前面客廳（桌子、櫃子、木箱）、後面臥室（床、衣櫃、櫃子或木箱）；門朝北（朝路）
function home(ctx, x0, y0, w, h) {
  const x1 = x0 + w - 1;
  const y1 = y0 + h - 1;
  const cx = x0 + Math.floor(w / 2);
  building(ctx, x0, y0, x1, y1, ctx.rng.float() < 0.5 ? 'wood' : 'brick', [[cx, y0]]);
  const wy = y0 + Math.round(h * 0.55);
  const gx = ctx.rng.float() < 0.5 ? x0 + 2 : x1 - 2;
  innerWall(ctx, x0 + 1, wy, x1 - 1, wy, [[gx, wy]]);
  fill(ctx, { x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: wy - 1 }, [cx, y0 + 1], [{ kind: 'table', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'crate', chance: 0.55 }]);
  fill(ctx, { x0: x0 + 1, y0: wy + 1, x1: x1 - 1, y1: y1 - 1 }, [gx, wy + 1], [{ kind: 'bed', w: 2, h: 1 }, { kind: 'wardrobe', w: 2, h: 1 }, { box: ctx.rng.float() < 0.5 ? 'cabinet' : 'crate' }]);
}

// 地上一個箱子（找空地）
function looseBox(ctx, x, y, kind) {
  const at = spot(ctx, x, y, 1, 1, 1);
  if (!at) return;
  addBox(ctx, at[0], at[1], kind);
  ctx.take(at[0] - 1, at[1] - 1, at[0] + 1, at[1] + 1);
}

// 側線鐵軌（y），從 x0 到 x1
function siding(ctx, x0, x1, y) {
  ctx.L.rails.push({ x0, x1, y });
  for (let x = x0; x <= x1; x++) for (const yy of [y, y + 1]) ctx.map.setFloor(x, yy, F.RAIL);
}

// ---------- 六種車站 ----------
const LAYOUT = {
  // 鄉間小站：泥土路從車門往南、一條東西向的路；站長室（辦公桌、櫃子、武器櫃）、公廁、雜貨亭（貨架、櫃台）、路南邊三間民房
  halt(ctx) {
    const { W, H } = ctx;
    road(ctx, 19, TOP + 8, 23, H - 3, 'dirt');
    road(ctx, 2, S + 12, W - 3, S + 14, 'dirt');
    ctx.take(19, TOP + 8, 23, H - 3);
    ctx.take(2, S + 12, W - 3, S + 14);
    const office = house(ctx, 26, S, 37, S + 8, 'brick', [[26, S + 4], [26, S + 5]]);
    fill(ctx, office.room, office.from, [{ kind: 'desk', w: 2, h: 1 }, { kind: 'rack', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'gunbox' }, { box: 'crate' }, { box: 'cabinet', chance: 0.5 }]);
    const wc = house(ctx, 40, S, 45, S + 5, 'brick', [[42, S + 5]]);
    fill(ctx, wc.room, wc.from, [{ box: 'crate' }]);
    const kiosk = house(ctx, 5, S, 16, S + 8, 'wood', [[16, S + 4], [16, S + 5]]);
    fill(ctx, kiosk.room, kiosk.from, [{ kind: 'counter', w: 3, h: 1 }, { kind: 'shelf', w: 3, h: 1 }, { kind: 'shelf', w: 3, h: 1 }, { box: 'cabinet' }, { box: 'crate' }, { box: 'crate', chance: 0.6 }]);
    for (const x of [4, 28, 52]) home(ctx, x, S + 17, 12, 10);
    prop(ctx, 'bench', 48, S + 9, 3, 1);
    looseBox(ctx, 66, S + 5, 'crate');
  },
  // 號誌站：兩層的號誌樓（桌子、儀器架、工具箱、武器櫃）、道班工寮（床、置物櫃、廚房）、工具間（工作台、工具箱）、一堆枕木和廢鐵、一條側線
  signal(ctx) {
    const { W, H } = ctx;
    road(ctx, 19, TOP + 8, 23, S + 8, 'dirt');
    ctx.take(19, TOP + 8, 23, S + 8);
    const tower = house(ctx, 30, S, 38, S + 7, 'brick', [[30, S + 3]]);
    fill(ctx, tower.room, tower.from, [{ kind: 'desk', w: 3, h: 1 }, { kind: 'rack', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'toolbox' }, { box: 'gunbox' }]);
    building(ctx, 4, S + 10, 24, S + 20, 'wood', [[14, S + 10], [15, S + 10]]);
    innerWall(ctx, 16, S + 11, 16, S + 19, [[16, S + 17]]);
    fill(ctx, { x0: 5, y0: S + 11, x1: 15, y1: S + 19 }, [14, S + 11], [{ kind: 'bed', w: 2, h: 1 }, { kind: 'bed', w: 2, h: 1 }, { kind: 'bed', w: 2, h: 1 }, { kind: 'locker', w: 1, h: 1 }, { kind: 'locker', w: 1, h: 1 }, { box: 'cabinet' }, { box: 'crate' }]);
    fill(ctx, { x0: 17, y0: S + 11, x1: 23, y1: S + 19 }, [17, S + 17], [{ kind: 'counter', w: 3, h: 1 }, { kind: 'table', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'crate', chance: 0.5 }]);
    const shed = house(ctx, 40, S + 10, 52, S + 18, 'wood', [[46, S + 10]]);
    fill(ctx, shed.room, shed.from, [{ kind: 'workbench', w: 3, h: 1 }, { kind: 'rack', w: 2, h: 1 }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'crate' }]);
    for (const [x, y] of [[56, S + 2], [59, S + 2], [56, S + 5]]) prop(ctx, 'pallet', x, y, 2, 2);
    prop(ctx, 'scrap', 64, S + 6, 3, 3);
    prop(ctx, 'drum', 62, S + 1, 1, 1);
    siding(ctx, 30, W - 3, S + 24);
    ctx.take(30, S + 23, W - 3, S + 26);
    looseBox(ctx, 58, S + 12, 'crate');
    looseBox(ctx, 70, S + 14, 'toolbox');
    road(ctx, 2, H - 4, 3, H - 3, 'dirt');
  },
  // 貯木站：一大片原木堆（擋視線、好躲；旁邊偶爾有木箱）、鋸木間（鋸台、工作台、工具箱）、林班辦公室（辦公桌、櫃子、武器櫃）、運木頭的卡車
  lumber(ctx) {
    const { H } = ctx;
    ctx.L.yards.push({ x0: 2, y0: TOP + 8, x1: 42, y1: H - 3, mat: 'dirt' });
    for (let row = 0; row < 3; row++) {
      for (let x = 4; x < 38; x += 9) {
        const y = S + 1 + row * 6;
        if (!ctx.free(x - 1, y - 1, x + 6, y + 3)) continue;
        prop(ctx, 'logs', x, y, 6, 2, (x + row) % 2);
        if (ctx.rng.float() < 0.4) addBox(ctx, x + ctx.rng.int(0, 5), y + 2, 'crate');
      }
    }
    const saw = house(ctx, 44, S, 62, S + 10, 'wood', [[44, S + 5], [44, S + 6]]);
    fill(ctx, saw.room, saw.from, [{ kind: 'machine', w: 3, h: 2, center: true }, { kind: 'workbench', w: 3, h: 1 }, { kind: 'rack', w: 2, h: 1 }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'crate' }, { box: 'crate', chance: 0.5 }]);
    const office = house(ctx, 46, S + 15, 58, S + 23, 'wood', [[52, S + 15]]);
    fill(ctx, office.room, office.from, [{ kind: 'desk', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'cabinet' }, { box: 'gunbox' }, { box: 'crate', chance: 0.5 }]);
    prop(ctx, 'truck', 66, S + 3, 5, 3, 1);
    looseBox(ctx, 70, S + 10, 'crate');
    looseBox(ctx, 12, S + 22, 'toolbox');
  },
  // 礦工村站：礦場辦公室（辦公桌、櫃子、武器櫃）、礦燈房（架子、電池）、一排工寮（四間小房間）、礦車的側線
  mining(ctx) {
    const { W } = ctx;
    const office = house(ctx, 30, S, 41, S + 8, 'brick', [[35, S], [36, S]]);
    fill(ctx, office.room, office.from, [{ kind: 'desk', w: 2, h: 1 }, { kind: 'rack', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'cabinet' }, { box: 'gunbox' }]);
    const lamp = house(ctx, 44, S, 53, S + 6, 'brick', [[48, S]]);
    fill(ctx, lamp.room, lamp.from, [{ kind: 'rack', w: 3, h: 1 }, { kind: 'rack', w: 3, h: 1 }, { box: 'toolbox' }, { box: 'cabinet' }]);
    building(ctx, 4, S + 13, 44, S + 20, 'wood', [[8, S + 13], [18, S + 13], [28, S + 13], [38, S + 13]]);
    for (const x of [14, 24, 34]) innerWall(ctx, x, S + 14, x, S + 19, []);
    for (const [x0, dx] of [[5, 8], [15, 18], [25, 28], [35, 38]]) {
      fill(ctx, { x0, y0: S + 14, x1: x0 + 8, y1: S + 19 }, [dx, S + 14], [{ kind: 'bed', w: 2, h: 1 }, { box: ctx.rng.float() < 0.5 ? 'crate' : 'cabinet' }, { kind: 'table', w: 2, h: 1, chance: 0.5 }]);
    }
    siding(ctx, 4, W - 3, S + 24);
    ctx.take(4, S + 23, W - 3, S + 26);
    prop(ctx, 'hopper', 50, S + 23, 7, 3);
    prop(ctx, 'scrap', 58, S + 10, 3, 3);
    prop(ctx, 'drum', 56, S + 2, 1, 1);
    looseBox(ctx, 66, S + 4, 'toolbox');
    looseBox(ctx, 22, S + 9, 'crate');
  },
  // 縣城車站（大站）：售票大廳（售票櫃台、長椅、站務室）、行李房、站前廣場、五金行（材料很多）、便利商店、公車站、幾間民房
  town(ctx) {
    const { W, H } = ctx;
    road(ctx, 20, S + 14, W - 8, S + 18, 'asphalt');
    road(ctx, 40, S + 18, 43, H - 3, 'asphalt');
    ctx.take(20, S + 14, W - 8, S + 18);
    ctx.take(40, S + 18, 43, H - 3);
    building(ctx, 26, S, 60, S + 12, 'brick', [[40, S], [41, S], [40, S + 12], [41, S + 12]]);
    innerWall(ctx, 50, S + 1, 50, S + 11, [[50, S + 6]]);
    fill(ctx, { x0: 27, y0: S + 1, x1: 49, y1: S + 11 }, [40, S + 1], [{ kind: 'counter', w: 4, h: 1 }, { kind: 'bench', w: 3, h: 1, center: true }, { kind: 'bench', w: 3, h: 1, center: true }, { kind: 'bench', w: 3, h: 1, center: true }, { kind: 'bench', w: 3, h: 1, center: true }, { box: 'cabinet' }, { box: 'crate' }, { box: 'crate' }]);
    fill(ctx, { x0: 51, y0: S + 1, x1: 59, y1: S + 11 }, [51, S + 6], [{ kind: 'desk', w: 2, h: 1 }, { kind: 'rack', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'cabinet' }, { box: 'gunbox' }]);
    const bag = house(ctx, 64, S, 78, S + 10, 'wood', [[64, S + 5], [64, S + 6]]);
    fill(ctx, bag.room, bag.from, [{ kind: 'rack', w: 3, h: 1 }, { kind: 'rack', w: 3, h: 1 }, { kind: 'cart', w: 2, h: 1 }, { box: 'crate' }, { box: 'crate' }, { box: 'crate' }, { box: 'toolbox' }]);
    const hw = house(ctx, 10, S + 22, 30, S + 34, 'brick', [[20, S + 22], [21, S + 22]]);
    fill(ctx, hw.room, hw.from, [{ kind: 'shelf', w: 4, h: 1, center: true }, { kind: 'shelf', w: 4, h: 1, center: true }, { kind: 'counter', w: 3, h: 1 }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'crate' }, { box: 'crate' }, { box: 'cabinet' }]);
    const shop = house(ctx, 48, S + 22, 64, S + 32, 'brick', [[56, S + 22]]);
    fill(ctx, shop.room, shop.from, [{ kind: 'shelf', w: 4, h: 1, center: true }, { kind: 'shelf', w: 4, h: 1, center: true }, { kind: 'counter', w: 3, h: 1 }, { box: 'cabinet' }, { box: 'cabinet' }, { box: 'crate' }]);
    prop(ctx, 'booth', 70, S + 19, 4, 2);
    prop(ctx, 'bench', 75, S + 19, 3, 1);
    for (const [x, y] of [[70, S + 24], [86, S + 24], [102, S + 24], [10, S + 42], [50, S + 42], [70, S + 44], [90, S + 44]]) if (ctx.free(x - 1, y - 1, x + 12, y + 10)) home(ctx, x, y, 12, 10);
    looseBox(ctx, 32, S + 40, 'crate');
    looseBox(ctx, 96, S + 8, 'crate');
  },
  // 1.30.0 街角小站（市區線）：柏油路、騎樓下一排店面（便利商店、藥局、機車行、小吃店、五金行），路邊停的車、公車站
  street(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'asphalt');
    road(ctx, 19, TOP + 8, 23, H - 3, 'asphalt');
    road(ctx, 2, S + 12, W - 3, S + 16, 'asphalt');
    ctx.take(19, TOP + 8, 23, H - 3);
    ctx.take(2, S + 12, W - 3, S + 16);
    const north = ['conv', 'pharm', 'bike', 'eat'];
    for (let i = north.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [north[i], north[j]] = [north[j], north[i]];
    }
    for (const [k, x] of [[0, 4], [1, 26], [2, 40], [3, 54]]) shop(ctx, x, S, 12, 10, 's', north[k]);
    for (const [x, kind] of [[4, 'hardware'], [26, 'cloth'], [40, 'home'], [54, 'eat']]) shop(ctx, x, S + 19, 12, 10, 'n', kind);
    parkCars(ctx, 2, S + 12, W - 3, 4);
    prop(ctx, 'booth', 68, S + 2, 4, 2);
    prop(ctx, 'bench', 69, S + 5, 3, 1);
    looseBox(ctx, 72, S + 22, 'crate');
  },
  // 1.30.0 市場站（市區線）：一座有屋頂的大市場（一排一排的攤位、木箱）、旁邊的停車場、管理室
  market(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'concrete');
    road(ctx, 19, TOP + 8, 23, S + 2, 'asphalt');
    ctx.take(19, TOP + 8, 23, S + 2);
    building(ctx, 10, S + 3, 62, S + 24, 'concrete', [[21, S + 3], [22, S + 3], [62, S + 13], [62, S + 14]]);
    for (let row = 0; row < 3; row++) {
      for (let x = 13; x < 58; x += 7) {
        const y = S + 6 + row * 6;
        if (rng.float() < 0.15) continue;
        prop(ctx, 'stall', x, y, 3, 2, rng.int(0, 3));
        if (rng.float() < 0.55) addBox(ctx, x + 3, y + rng.int(0, 1), rng.float() < 0.8 ? 'crate' : 'cabinet');
      }
    }
    fill(ctx, { x0: 11, y0: S + 4, x1: 61, y1: S + 23 }, [21, S + 4], [{ box: 'cabinet' }, { box: 'medbox', chance: 0.6 }, { box: 'toolbox' }]);
    const office = house(ctx, 66, S + 4, 78, S + 12, 'brick', [[66, S + 8]]);
    fill(ctx, office.room, office.from, [{ kind: 'desk', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'gunbox' }, { box: 'crate', chance: 0.5 }]);
    parkCars(ctx, 4, S + 27, W - 4, 3);
    looseBox(ctx, 70, S + 18, 'crate');
  },
  // 1.30.0 中央車站（市區線的大站）：挑高的大廳（售票口、一排一排的長椅、服務台）、旁邊的便利商店、站務室、行李房、
  //   站前廣場（計程車排班、公車總站）、對面一排店面
  central(ctx) {
    const { W, H } = ctx;
    L_YARD(ctx, 'concrete');
    road(ctx, 19, TOP + 8, 23, S + 1, 'asphalt');
    ctx.take(19, TOP + 8, 23, S + 1);
    building(ctx, 14, S + 2, 100, S + 24, 'concrete', [[21, S + 2], [22, S + 2], [55, S + 24], [56, S + 24], [57, S + 24]]);
    innerWall(ctx, 30, S + 3, 30, S + 23, [[30, S + 12]]);
    innerWall(ctx, 82, S + 3, 82, S + 23, [[82, S + 12]]);
    innerWall(ctx, 83, S + 13, 99, S + 13, [[90, S + 13]]);
    const hall = { x0: 31, y0: S + 3, x1: 81, y1: S + 23 };
    fill(ctx, hall, [56, S + 23], [{ kind: 'counter', w: 4, h: 1 }, { kind: 'counter', w: 4, h: 1 }, { kind: 'booth', w: 3, h: 2, center: true }, ...Array.from({ length: 8 }, () => ({ kind: 'bench', w: 4, h: 1, center: true })), { box: 'cabinet' }, { box: 'crate' }, { box: 'crate' }]);
    fill(ctx, { x0: 15, y0: S + 3, x1: 29, y1: S + 23 }, [29, S + 12], [{ kind: 'shelf', w: 4, h: 1, center: true }, { kind: 'shelf', w: 4, h: 1, center: true }, { kind: 'counter', w: 3, h: 1 }, { box: 'cabinet' }, { box: 'cabinet' }, { box: 'medbox' }, { box: 'crate' }]);
    fill(ctx, { x0: 83, y0: S + 3, x1: 99, y1: S + 12 }, [83, S + 12], [{ kind: 'desk', w: 2, h: 1 }, { kind: 'desk', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'gunbox' }, { box: 'gunbox' }]);
    fill(ctx, { x0: 83, y0: S + 14, x1: 99, y1: S + 23 }, [90, S + 14], [{ kind: 'rack', w: 3, h: 1 }, { kind: 'rack', w: 3, h: 1 }, { kind: 'cart', w: 2, h: 1 }, { box: 'crate' }, { box: 'crate' }, { box: 'toolbox' }]);
    road(ctx, 2, S + 30, W - 3, S + 36, 'asphalt');
    ctx.take(2, S + 30, W - 3, S + 36);
    for (let x = 20; x < 50; x += 5) if (ctx.free(x - 1, S + 26, x + 3, S + 28)) prop(ctx, 'car', x, S + 26, 3, 2, 3); // 計程車排班（黃色）
    for (const x of [64, 78, 92]) if (ctx.free(x - 1, S + 25, x + 9, S + 29)) prop(ctx, 'bus', x, S + 26, 9, 3, 0);
    parkCars(ctx, 2, S + 30, W - 3, 6);
    for (const [x, kind] of [[6, 'conv'], [20, 'pharm'], [34, 'eat'], [48, 'cloth'], [62, 'hardware'], [76, 'eat'], [90, 'home']]) shop(ctx, x, S + 39, 12, 10, 'n', kind);
    looseBox(ctx, 108, S + 20, 'crate');
    looseBox(ctx, 110, S + 44, 'toolbox');
  },
  // 1.31.0 漁港站（海港線）：魚市場（一排一排的攤位、木箱當冰箱）、漁具間（工具箱）、漁民的房子；南邊是海，碼頭邊停著漁船
  fishery(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'concrete');
    sea(ctx, H - 12);
    road(ctx, 19, TOP + 8, 23, H - 13, 'asphalt');
    ctx.take(19, TOP + 8, 23, H - 13);
    building(ctx, 26, S, 64, S + 13, 'concrete', [[44, S + 13], [45, S + 13], [26, S + 6]]);
    for (let x = 29; x < 60; x += 7) {
      for (const y of [S + 3, S + 8]) {
        if (rng.float() < 0.2) continue;
        prop(ctx, 'stall', x, y, 3, 2, 1);
        if (rng.float() < 0.5) addBox(ctx, x + 3, y, 'crate');
      }
    }
    fill(ctx, { x0: 27, y0: S + 1, x1: 63, y1: S + 12 }, [44, S + 12], [{ box: 'cabinet' }, { box: 'gunbox' }]);
    const net = house(ctx, 66, S, 78, S + 9, 'wood', [[66, S + 5]]);
    fill(ctx, net.room, net.from, [{ kind: 'rack', w: 3, h: 1 }, { kind: 'drum', w: 1, h: 1 }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'crate' }]);
    for (const [x, y, h, side] of [[4, S, 10, 's'], [4, S + 11, 8, 'n'], [66, S + 11, 8, 'n']]) shop(ctx, x, y, 12, h, side, 'home'); // 漁民的房子（南邊就是海：放在東、西兩邊）
    for (const x of [8, 34, 60]) boat(ctx, 'boat', x + rng.int(0, 4), H - 10, 9, 4, rng.int(0, 2));
    pier(ctx, 30, H - 12, 32, H - 6);
    looseBox(ctx, 70, S + 13, 'crate');
  },
  // 1.31.0 渡輪站（海港線）：候船大廳（售票口、長椅、小賣部、站長室）、伸進海裡的碼頭、停著的渡輪、停車場
  ferry(ctx) {
    const { W, H } = ctx;
    L_YARD(ctx, 'concrete');
    sea(ctx, H - 14);
    road(ctx, 19, TOP + 8, 23, S + 2, 'asphalt');
    ctx.take(19, TOP + 8, 23, S + 2);
    building(ctx, 14, S + 3, 66, S + 17, 'concrete', [[21, S + 3], [22, S + 3], [44, S + 17], [45, S + 17]]);
    innerWall(ctx, 54, S + 4, 54, S + 16, [[54, S + 10]]);
    fill(ctx, { x0: 15, y0: S + 4, x1: 53, y1: S + 16 }, [21, S + 4], [{ kind: 'counter', w: 4, h: 1 }, ...Array.from({ length: 6 }, () => ({ kind: 'bench', w: 4, h: 1, center: true })), { kind: 'shelf', w: 3, h: 1 }, { box: 'cabinet' }, { box: 'cabinet' }, { box: 'crate' }, { box: 'medbox' }]);
    fill(ctx, { x0: 55, y0: S + 4, x1: 65, y1: S + 16 }, [55, S + 10], [{ kind: 'desk', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'gunbox' }, { box: 'crate' }]);
    pier(ctx, 43, H - 14, 46, H - 8);
    boat(ctx, 'ferry', 30, H - 7, 30, 5);
    parkCars(ctx, 66, S, W - 3, 2); // 南邊是海：停車場在東邊
    const store = house(ctx, 2, S + 3, 12, S + 13, 'wood', [[12, S + 8]]); // 貨物倉庫
    fill(ctx, store.room, store.from, [{ kind: 'rack', w: 2, h: 1 }, { box: 'crate' }, { box: 'crate' }, { box: 'toolbox' }, { box: 'cabinet', chance: 0.6 }]);
    looseBox(ctx, 72, S + 8, 'crate');
  },
  // 1.31.0 貨櫃碼頭（海港線的大站）：一區一區疊著的貨櫃（門式吊車跨過第一區）、碼頭倉庫（貨架、堆高機、工具箱、武器箱）、
  //   港務辦公室、警衛亭；南邊是海，岸邊停著一艘貨輪
  docks(ctx) {
    const { W, H, rng } = ctx;
    L_YARD(ctx, 'asphalt');
    sea(ctx, H - 16);
    road(ctx, 19, TOP + 8, 23, H - 18, 'asphalt');
    ctx.take(19, TOP + 8, 23, H - 18);
    const blocks = [];
    for (const y of [S + 2, S + 14]) {
      for (let x = 28; x + 16 < W - 4; x += 20) {
        if (!ctx.free(x - 1, y - 1, x + 17, y + 8)) continue;
        for (const [dx, dy] of [[0, 0], [8, 0], [0, 4], [8, 4]]) if (rng.float() < 0.85) prop(ctx, 'ship', x + dx, y + dy, 8, 3, rng.int(0, 3));
        if (rng.float() < 0.5) looseBox(ctx, x + rng.int(0, 15), y + 8, 'crate');
        blocks.push([x, y]);
      }
    }
    if (blocks.length) ctx.L.crane = { x: blocks[0][0] + 7, x0: blocks[0][0] - 1, x1: blocks[0][0] + 17, y0: blocks[0][1] - 2, y1: blocks[0][1] + 8 };
    const wh = house(ctx, 28, S + 28, 66, S + 44, 'steel', [[47, S + 28], [48, S + 28]]);
    fill(ctx, wh.room, wh.from, [{ kind: 'rack', w: 5, h: 1, center: true }, { kind: 'rack', w: 5, h: 1, center: true }, { kind: 'pallet', w: 2, h: 2 }, { kind: 'forklift', w: 2, h: 2 }, { box: 'crate' }, { box: 'crate' }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'gunbox' }]);
    const office = house(ctx, 72, S + 30, 90, S + 40, 'concrete', [[81, S + 30]]);
    fill(ctx, office.room, office.from, [{ kind: 'desk', w: 2, h: 1 }, { kind: 'desk', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'cabinet' }, { box: 'medbox' }, { box: 'gunbox' }]);
    prop(ctx, 'booth', 6, S + 4, 4, 2);
    boat(ctx, 'freighter', 34, H - 13, 46, 9);
    looseBox(ctx, 100, S + 34, 'toolbox');
    looseBox(ctx, 8, S + 8, 'gunbox'); // 警衛亭旁邊
    looseBox(ctx, 104, S + 12, 'crate');
    looseBox(ctx, 10, S + 40, 'crate');
  },
  // 調車場（大站）：三條側線停滿貨車廂（可以鑽、可以躲；旁邊有木箱）、機車庫（機車頭、工作台、工具箱）、修車工廠、員工宿舍、辦公室
  yard(ctx) {
    const { W, rng } = ctx;
    ctx.L.yards.push({ x0: 2, y0: TOP + 8, x1: W - 3, y1: S + 18, mat: 'coal' });
    for (const [i, y] of [S + 2, S + 8, S + 14].entries()) {
      siding(ctx, 4, W - 4, y);
      for (let x = 8 + rng.int(0, 5) + i * 3; x < W - 14; x += rng.int(12, 17)) {
        if (!ctx.free(x - 1, y - 2, x + 8, y + 2)) continue;
        prop(ctx, 'ship', x, y - 1, 8, 3, rng.int(0, 3));
        if (rng.float() < 0.45) looseBox(ctx, x + rng.int(0, 7), y + 2, 'crate');
      }
      ctx.take(4, y - 1, W - 4, y + 2);
    }
    const shed = house(ctx, 62, S + 22, 98, S + 36, 'brick', [[62, S + 28], [62, S + 29], [62, S + 30]]);
    prop(ctx, 'ship', 70, S + 27, 16, 4, 4);
    fill(ctx, shed.room, shed.from, [{ kind: 'workbench', w: 3, h: 1 }, { kind: 'rack', w: 3, h: 1 }, { kind: 'drum', w: 1, h: 1 }, { kind: 'drum', w: 1, h: 1 }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'crate' }]);
    const shop = house(ctx, 22, S + 22, 56, S + 36, 'brick', [[38, S + 22], [39, S + 22]]);
    fill(ctx, shop.room, shop.from, [{ kind: 'machine', w: 3, h: 2, center: true }, { kind: 'machine', w: 3, h: 2, center: true }, { kind: 'workbench', w: 3, h: 1 }, { kind: 'workbench', w: 3, h: 1 }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'toolbox' }, { box: 'crate' }, { box: 'crate' }]);
    building(ctx, 6, S + 42, 30, S + 54, 'wood', [[18, S + 42]]);
    innerWall(ctx, 7, S + 48, 29, S + 48, [[10, S + 48], [26, S + 48]]);
    fill(ctx, { x0: 7, y0: S + 43, x1: 29, y1: S + 47 }, [18, S + 43], [{ kind: 'table', w: 2, h: 2, center: true }, { kind: 'locker', w: 1, h: 1 }, { kind: 'locker', w: 1, h: 1 }, { box: 'cabinet' }, { box: 'gunbox' }]);
    fill(ctx, { x0: 7, y0: S + 49, x1: 29, y1: S + 53 }, [10, S + 49], [{ kind: 'bed', w: 2, h: 1 }, { kind: 'bed', w: 2, h: 1 }, { kind: 'bed', w: 2, h: 1 }, { kind: 'bed', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'crate' }]);
    const office = house(ctx, 40, S + 44, 56, S + 54, 'brick', [[48, S + 44]]);
    fill(ctx, office.room, office.from, [{ kind: 'desk', w: 2, h: 1 }, { kind: 'desk', w: 2, h: 1 }, { box: 'cabinet' }, { box: 'cabinet' }, { box: 'gunbox' }]);
    prop(ctx, 'scrap', 104, S + 24, 4, 3);
    prop(ctx, 'forklift', 102, S + 40, 2, 2);
    looseBox(ctx, 80, S + 46, 'crate');
    looseBox(ctx, 110, S + 50, 'toolbox');
  },
};
