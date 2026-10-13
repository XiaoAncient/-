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

export function addEntity(world, e) {
  e.id = world.nextId++;
  e.px = e.x;
  e.py = e.y;
  e.pangle = e.angle;
  world.entities.push(e);
  world.byId.set(e.id, e);
  return e;
}
