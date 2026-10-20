// 角色（玩家、敵人）共用的欄位和加入世界的方式（world.js、殭屍模式都用）

export function combatant(fields) {
  return {
    vx: 0,
    vy: 0,
    dead: false,
    slot: 0,
    fireCd: 0,
    reloadT: 0,
    bloom: 0,
    aimError: 0,
    armor: null,
    helmet: null,
    melee: null, // 近戰武器（slot 2）
    swing: null, // 揮砍中：{ weapon, t, struck }
    lastHitBy: -1,
    lastHitTime: -1,
    lastHitFrom: null,
    recentDmg: 0,
    recentT: -1,
    deathAngle: 0,
    gibbed: false,
    stepAcc: 0,
    blindT: 0, // 敵人被閃光彈閃到：還剩幾秒看不到
    ...fields,
  };
}

// 兩個玩家是不是隊友：合作模式（world.coop：殭屍模式、合作的房間）整間都是；
// 伺服器的組隊（0.52）：同一隊（p.team 一樣）的才是，單人進來的、別的隊伍都是敵人
export function sameTeam(world, a, b) {
  if (!a || !b || a.kind !== 'player' || b.kind !== 'player') return false;
  if (a === b || world.coop) return true;
  return a.team !== null && a.team !== undefined && a.team === b.team;
}

// 這個人有沒有隊友可以靠（倒地、扶人、隊友欄、小地圖的隊友）
export function hasTeam(world, p) {
  return Boolean(world.coop) || (p && p.team !== null && p.team !== undefined);
}

export function addEntity(world, e) {
  e.id = world.nextId++;
  e.px = e.x;
  e.py = e.y;
  e.pangle = e.angle;
  world.entities.push(e);
  world.byId.set(e.id, e);
  return e;
}
