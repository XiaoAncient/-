// 火車模式的近戰武器、材料、工作台（0.89，A 批）
//   近戰武器分兩種：外面搜到的（撿到就能用，詞條 1 格，四分之一自帶一條詞條）、自己在工作台做的（要材料，有特殊效果，詞條 2 格）
//   材料：搜到帶回車上（走進車廂）就放進全隊的材料庫（不佔背包），工作台做東西用
//   詞條：工作台花零件加在手上那把近戰武器上（一把同一種詞條只能一次；格子滿了先拿掉一條，拿掉不用錢）
//   武器的數值在 data/items.js 的 MELEE（train: true 的是火車模式才有的），詞條的效果在 data/affixes.js（t_ 開頭）

// 材料（全隊的材料庫；k 是連線、存檔用的名字，順序不要改，只能加在後面）
export const TMATS = [
  { k: 'nail', item: 'train_nail', name: '釘子' },
  { k: 'tape', item: 'train_tape', name: '膠帶' },
  { k: 'pipe', item: 'train_pipe', name: '鐵管' },
  { k: 'chain', item: 'train_chain', name: '鏈條' },
  { k: 'blade', item: 'train_blade', name: '鋸片' },
  { k: 'battery', item: 'train_battery', name: '電池' },
  { k: 'oil', item: 'train_oil', name: '油' },
  { k: 'spike', item: 'train_spike', name: '道釘' },
];
export const TMAT_KEYS = TMATS.map((m) => m.k);
export const TMAT_OF_ITEM = Object.fromEntries(TMATS.map((m) => [m.item, m.k]));
export const TMAT_NAME = Object.fromEntries(TMATS.map((m) => [m.k, m.name]));
// 箱子裡抽到「材料」的時候是哪一種（比重）。之後的車站（B、C 批）照車站的種類不一樣
export const TMAT_WEIGHT = [['nail', 18], ['tape', 16], ['pipe', 14], ['chain', 8], ['blade', 8], ['battery', 10], ['oil', 12], ['spike', 14]];
// 守住一站（獎勵畫面）全隊多拿幾個材料 [最少, 最多]；商人的「材料包」幾個
export const TMAT_WIN = [1, 2];
export const TMAT_PACK = 3;

// 外面搜得到的近戰武器：每一種搜刮站各自的比重（default：其他地方）
export const FOUND_MELEE = {
  village: [['melee_machete', 30], ['melee_bat', 30], ['melee_shovel', 25], ['melee_axe', 10], ['melee_crowbar', 5]],
  factory: [['melee_crowbar', 30], ['melee_axe', 20], ['melee_shovel', 15], ['melee_wrench', 15], ['melee_pickaxe', 10], ['melee_sledge', 10]],
  coal: [['melee_shovel', 35], ['melee_pickaxe', 35], ['melee_crowbar', 15], ['melee_axe', 10], ['melee_sledge', 5]],
  depot: [['melee_crowbar', 30], ['melee_axe', 25], ['melee_sledge', 15], ['melee_bat', 15], ['melee_machete', 15]],
  default: [['melee_machete', 25], ['melee_bat', 20], ['melee_crowbar', 20], ['melee_shovel', 15], ['melee_axe', 15], ['melee_pickaxe', 5]],
};
// 搜到的武器自帶一條詞條的機率；詞條幾格（搜到的、自己做的）
export const FOUND_AFFIX = 0.25;
export const MELEE_SLOTS = { found: 1, crafted: 2 };

// 工作台的配方（順序就是連線送的編號，只能加在後面）
//   need：cloth 乾淨的布（自己背包的）、wood 全隊木板、parts 全隊零件、mats 全隊材料、item 要拿一把近戰武器來改（手上的或背包裡的）
export const RECIPES = [
  { id: 'med_bandage_rough', need: { cloth: 2 } },
  { id: 'throw_molotov', need: { cloth: 1, mats: { oil: 1 } } },
  { id: 'melee_nailbat', need: { wood: 3, mats: { nail: 2 } } },
  { id: 'melee_spear', need: { item: 'melee_knife', wood: 2, mats: { tape: 1 } } },
  { id: 'melee_pipespear', need: { mats: { pipe: 1, blade: 1, tape: 1 } } },
  { id: 'melee_flail', need: { mats: { pipe: 1, chain: 2 } } },
  { id: 'melee_sawaxe', need: { item: 'melee_axe', parts: 5, mats: { blade: 2 } } },
  { id: 'melee_spikehammer', need: { parts: 10, mats: { pipe: 1, spike: 3 } } },
  { id: 'melee_baton', need: { mats: { pipe: 1, battery: 2, tape: 1 } } },
  { id: 'melee_torch', need: { wood: 1, cloth: 1, mats: { oil: 1 } } },
  // 0.90 安靜的遠程武器（n：一次做幾個）
  { id: 'train_xbow', need: { wood: 3, mats: { pipe: 1, tape: 1 } } },
  { id: 'ammo_bolt', n: 5, need: { wood: 1, mats: { nail: 1 } } },
  { id: 'zw_nail', need: { parts: 10, mats: { pipe: 1, battery: 2 } } },
  { id: 'ammo_nail', n: 10, need: { mats: { nail: 1 } } },
  { id: 'sew_pocket', name: '縫口袋', sew: true, need: { cloth: 2, parts: 10 } }, // 1.9.0 不是東西：自己的背包 +2 格（SEW）
  // 1.32.1 使用者（2026-11-26）：工作台新增的。need.steel 全隊的鐵板；team：不是東西，做完直接加到全隊（燃料、砲塔彈藥箱）
  //   car：要掛著那一種車廂才做得出來（工作車廂 work：第二段的機廠，1.33.0）
  { id: 'train_nailtrap', need: { wood: 2, mats: { nail: 2 } } },
  { id: 'train_brace', need: { steel: 1, mats: { nail: 2 } } },
  { id: 'train_patch', need: { steel: 1, parts: 5 } },
  { id: 'throw_noise', need: { mats: { battery: 1, nail: 1, tape: 1 } } },
  { id: 'coal_brick', name: '煤磚', team: { fuel: 0.5 }, need: { wood: 3, mats: { oil: 1 } } },
  { id: 'throw_pipebomb', car: 'work', need: { mats: { pipe: 1, nail: 3, oil: 1, battery: 1 } } },
  { id: 'train_armguard', car: 'work', need: { steel: 2, cloth: 1, mats: { tape: 2 } } },
  { id: 'tammo_box', name: '砲塔彈藥箱', car: 'work', team: { tammo: 1 }, need: { parts: 10, mats: { nail: 3, oil: 1 } } },
  { id: 'train_passguard', car: 'work', need: { cloth: 2, mats: { tape: 1 } } },
  // 1.48.0 陷阱（sim/traintraps.js）
  { id: 'train_wire', need: { parts: 6, mats: { battery: 1, chain: 1 } } },
  { id: 'train_cheval', need: { wood: 3, mats: { spike: 2 } } },
  { id: 'train_mine', need: { parts: 6, mats: { battery: 1, nail: 2, oil: 1 } } },
  { id: 'train_barrel', need: { mats: { oil: 2, pipe: 1 } } },
  { id: 'melee_sawknife', need: { wood: 1, mats: { blade: 1, tape: 1 } } }, // 1.49.1 鋸片刀
];
// 1.32.1 工具的數字（sim/traintools.js）
//   trap 釘板陷阱：扎一下 dmg（Boss 乘 boss）、變慢 slow 秒（速度 ×slowMul）、踩 uses 次就壞、全隊最多放 max 個、離中心 reach 格內算踩到、同一隻 gap 秒扎一次
//   brace 加固過的窗戶拆木板要幾倍時間　patch 鍋爐 +多少　passguard 穿了護具的乘客被咬扣幾倍　armguard 帶著鐵皮護臂被咬、抓扣幾倍　reach 乘客離幾格內穿得到
export const TTOOL = { trap: { dmg: 35, boss: 0.5, slow: 2, slowMul: 0.5, uses: 8, max: 8, reach: 0.6, gap: 1 }, brace: 2, patch: 60, passguard: 0.5, armguard: 0.8, reach: 1.8 };
// 1.32.1 要掛著那一種車廂才做得出來的配方：還沒有的時候寫哪裡拿得到
export const RECIPE_CAR = { work: { name: '工作車廂', where: '第二段的機廠' } };
// 1.9.0 縫口袋：每縫一次背包多 slots 格，每個人最多 max 次
export const SEW = { slots: 2, max: 2 };
// 0.90 射出去的弩箭：火車模式大約七成撿得回來（掉在箭停下來的地方）
export const BOLT_BACK = 0.7;

// 詞條的價格（工作台）：零件，有的還要木板、材料（順序就是連線送的編號）
export const TAFFIX_COST = {
  t_sharp: { parts: 10 },
  t_long: { parts: 8, wood: 1 },
  t_light: { parts: 12 },
  t_weight: { parts: 10 },
  t_wide: { parts: 15 },
  t_oil: { parts: 6, mats: { oil: 1 } },
  t_hook: { parts: 8 },
  t_assassin: { parts: 12 },
};
export const TAFFIX_KEYS = Object.keys(TAFFIX_COST);

// 近戰打中殭屍的特殊效果（combat.js 的 meleeFx）
//   burn：著火 t 秒，每秒燒「這一回合霧屍的生命」× dps（最少 min；Boss × boss，跟火焰塔一樣不照 Boss 的生命算）　slow：變慢 t 秒（速度 × mul；Boss × boss）
//   knockStun：被打退的殭屍愣住幾秒　weightStun：配重詞條多愣住幾秒　bossKnock：Boss 被打退的倍率（0：打不動）
//   window：火車模式隔著窗戶（木板）砍窗外的殭屍時，窗戶的厚度不算距離（格）
export const TMELEE_FX = { burn: { t: 3, dps: 0.1, min: 3, boss: 0.5 }, slow: { t: 3, mul: 0.6, boss: 0.85 }, knockStun: 0.3, weightStun: 0.5, bossKnock: 0, window: 1.0 };

// ---------- 0.93 近戰手感（demo/ 試過，2026-11-19 使用者說 OK） ----------
//   左鍵點一下：輕擊（按下去就開始揮，左右交替，刀劃到哪才打到哪）。按住超過 tap 秒：蓄力，蓄滿放開是重擊（沒蓄滿放開還是輕擊）
//   F（開車的時候窗邊有殭屍：踹下車）、拿著近戰武器按右鍵：推。體力跟跑步同一條：揮刀、重擊、推都花，用完揮得慢、不能重擊
//   打中停一下（頓幀）、殭屍被打會愣住（打斷咬人）、往後退；重擊把殭屍打倒在地（Boss 不會）
//   heavyCost 重擊花的體力是輕擊的幾倍　heavyWindup 蓄滿放開揮下去的準備時間（輕擊的幾倍）　heavyRecover 重擊收招多久（幾倍）
//   chargeMove 蓄力時走路速度　queue 揮完前幾秒內按的，揮完接著出　tired 體力用完：揮得慢幾倍、傷害、愣住的倍率
//   shove 推：cost 體力、cd 冷卻、arc 範圍（度）、reach 距離（從身體邊緣算）、push 推幾格、stagger 愣住幾秒（big：重屍）
//   hitstopKill 打死的那一下多停一點　lungeTime 往前踏一步要幾秒　killFly 打死的屍體往外滑（格/秒）　getUp 被打倒之後爬起來要幾秒
export const TM_MELEE = {
  tap: 0.18,
  heavyCost: 2.2,
  heavyWindup: 0.6,
  heavyRecover: 1.35,
  chargeMove: 0.5,
  queue: 0.3,
  tired: { slow: 1.5, dmg: 0.75, flinch: 0.5 },
  shove: { cost: 1.0, cd: 0.55, windup: 0.07, strike: 0.05, recover: 0.28, arc: 150, reach: 1.0, push: 1.3, stagger: 0.7, bigPush: 0.5, bigStagger: 0.3 },
  hitstopKill: 0.02,
  lungeTime: 0.1,
  killFly: 2.2,
  getUp: 0.45,
};

// 武器的輕重（四級）：手感照這個分（demo/mdata.js 的 CLASSES 試過的數字）
//   move 揮的時候走路速度　sprint 揮的時候照樣跑　lunge 輕擊往前踏幾格　turn 舉起來、蓄力時每秒最多轉幾弧度（0：隨便轉）
//   strike 刀劃過去幾秒　ez 劃過去的快慢（out 一開始最快、inout 先慢後快再慢、in 越劃越快）　hs、hsHeavy 打中停頓（秒）
//   kick、kickHeavy 鏡頭往打的方向推幾像素　trauma 畫面震　whoosh 揮出去鏡頭推多少　hitRecover 打中的話收招 × 幾　missRecover 揮空的話收招 × 幾
//   aimFree 收招做到幾成可以轉身　pull、over、hold 動作（往後舉、揮過頭、揮完停住）　regenDelay 揮完幾秒體力才開始回
//   trail、trailLife 刀光（內圈越小越粗、留多久）　grunt 重擊用力哼一聲　lightDown 輕擊也把一般殭屍打倒幾秒
export const TM_CLASSES = {
  light: { name: '輕', move: 0.95, sprint: true, lunge: 0, turn: 0, strike: 0.05, ez: 'out', hs: 0.016, hsHeavy: 0.045, kick: 0.6, kickHeavy: 1.8, trauma: 0, whoosh: 0.2, hitRecover: 0.75, missRecover: 1, aimFree: 0.3, pull: 0.12, over: 0.1, hold: 0.05, regenDelay: 0.45, trail: 0.66, trailLife: 0.1, grunt: false },
  medium: { name: '中', move: 0.75, sprint: false, lunge: 0.15, turn: 0, strike: 0.075, ez: 'out', hs: 0.045, hsHeavy: 0.075, kick: 1.6, kickHeavy: 3, trauma: 0, whoosh: 0.6, hitRecover: 1, missRecover: 1, aimFree: 1, pull: 0.22, over: 0.22, hold: 0.18, regenDelay: 0.7, trail: 0.5, trailLife: 0.14, grunt: false },
  heavy: { name: '重', move: 0.55, sprint: false, lunge: 0.25, turn: 7, strike: 0.1, ez: 'inout', hs: 0.08, hsHeavy: 0.11, kick: 3, kickHeavy: 4.5, trauma: 0.1, whoosh: 1, hitRecover: 1, missRecover: 1.35, aimFree: 1, pull: 0.35, over: 0.35, hold: 0.3, regenDelay: 0.9, trail: 0.35, trailLife: 0.2, grunt: true },
  massive: { name: '超重', move: 0.4, sprint: false, lunge: 0.3, turn: 3.5, strike: 0.13, ez: 'in', hs: 0.11, hsHeavy: 0.14, kick: 4, kickHeavy: 6, trauma: 0.22, whoosh: 1.5, hitRecover: 1, missRecover: 1.5, aimFree: 1, pull: 0.45, over: 0.45, hold: 0.35, regenDelay: 1.0, trail: 0.28, trailLife: 0.24, grunt: true, lightDown: 0.8 },
};
export const TM_CLASS_KEYS = ['light', 'medium', 'heavy', 'massive'];
export const TM_KINDS = ['sweep', 'thrust', 'chop', 'slam', 'spin', 'burst']; // 揮的樣子（連線送編號，順序不要改）
export const TM_SOUNDS = ['blade', 'stab', 'chop', 'wood', 'blunt', 'metal', 'zap', 'fire']; // 打中的聲音（順序不要改）

// 每一把近戰武器在火車模式的手感（傷害、距離、角度、一下幾隻照 data/items.js；有寫 windup、recover 的照這裡：輕的比其他模式快一點）
//   light 輕擊的樣子（sweep 橫揮、thrust 戳；戳的 arc 是戳的角度）　weight 多重（1～3：破風聲、屍體飛多遠）　cost 輕擊花多少體力（重擊 ×2.2）
//   charge 蓄滿要幾秒　flinch 輕擊讓殭屍愣住幾秒（打斷咬人）　push 輕擊把殭屍往後推幾格　sound 打中的聲音（TM_SOUNDS）　color 刀光的顏色
//   heavy：kind 重擊的樣子（sweep 全力橫掃、thrust 突刺、chop 往下砍、slam 砸地、spin 轉一圈、burst 放電）　mul 傷害倍率
//     arc、reach 範圍（reach 是加幾格）　cleave 一下幾隻　knock 打退幾格　down 打倒在地幾秒　stagger 愣住幾秒　stun 麻幾秒　lunge 往前踏幾格
//     gib 打死會打爛　fire 全部點著　radius、ahead 砸地、放電的範圍（砸地的圓心在前面 ahead 格）　dur 轉一圈要幾秒
export const TM_FEEL = {
  melee_knife: { cls: 'light', windup: 0.1, recover: 0.28, light: 'sweep', weight: 1, cost: 0.3, charge: 0.35, flinch: 0.2, push: 0.05, sound: 'blade', color: [235, 240, 245], heavy: { kind: 'thrust', mul: 2.4, arc: 30, reach: 0.35, cleave: 1, lunge: 0.45, stagger: 0.6, knock: 0.25 } },
  melee_machete: { cls: 'light', windup: 0.12, recover: 0.32, light: 'sweep', weight: 1.1, cost: 0.35, charge: 0.4, flinch: 0.22, push: 0.08, sound: 'blade', color: [228, 234, 240], heavy: { kind: 'sweep', mul: 2.0, arc: 120, reach: 0.1, cleave: 2, lunge: 0.3, stagger: 0.55, knock: 0.3 } },
  melee_sawknife: { cls: 'light', windup: 0.1, recover: 0.27, light: 'sweep', weight: 1.1, cost: 0.32, charge: 0.4, flinch: 0.22, push: 0.07, sound: 'blade', color: [222, 226, 232], heavy: { kind: 'sweep', mul: 2.1, arc: 120, reach: 0.1, cleave: 2, lunge: 0.35, stagger: 0.6, knock: 0.3 } },
  melee_ritual: { cls: 'light', windup: 0.11, recover: 0.3, light: 'sweep', weight: 1.1, cost: 0.35, charge: 0.4, flinch: 0.22, push: 0.08, sound: 'blade', color: [210, 230, 240], heavy: { kind: 'sweep', mul: 2.1, arc: 130, reach: 0.1, cleave: 2, lunge: 0.3, stagger: 0.55, knock: 0.3 } },
  melee_baton: { cls: 'light', windup: 0.11, recover: 0.3, light: 'sweep', weight: 1.1, cost: 0.35, charge: 0.45, flinch: 0.2, push: 0.05, sound: 'zap', color: [150, 215, 255], heavy: { kind: 'burst', mul: 1.3, radius: 1.8, arc: 220, cleave: 8, stun: 2.5, lunge: 0.15, knock: 0.2 } },
  melee_torch: { cls: 'light', windup: 0.11, recover: 0.3, light: 'sweep', weight: 1.1, cost: 0.35, charge: 0.45, flinch: 0.2, push: 0.06, sound: 'fire', color: [255, 170, 70], heavy: { kind: 'sweep', mul: 1.4, arc: 170, reach: 0.2, cleave: 4, knock: 0.5, stagger: 0.45, fire: true, lunge: 0.25 } },
  melee_crowbar: { cls: 'medium', light: 'sweep', weight: 1.4, cost: 0.55, charge: 0.6, flinch: 0.32, push: 0.25, sound: 'metal', color: [205, 210, 220], heavy: { kind: 'chop', mul: 2.2, arc: 50, reach: 0.1, cleave: 1, lunge: 0.25, down: 1.2, knock: 0.5 } },
  melee_bat: { cls: 'medium', light: 'sweep', weight: 1.6, cost: 0.6, charge: 0.65, flinch: 0.35, push: 0.35, sound: 'wood', color: [225, 212, 185], heavy: { kind: 'sweep', mul: 1.9, arc: 150, reach: 0.15, cleave: 3, knock: 1.4, down: 1.4, lunge: 0.35 } },
  melee_nailbat: { cls: 'medium', light: 'sweep', weight: 1.6, cost: 0.6, charge: 0.65, flinch: 0.35, push: 0.3, sound: 'wood', color: [225, 205, 180], heavy: { kind: 'sweep', mul: 1.9, arc: 150, reach: 0.15, cleave: 3, knock: 1.2, down: 1.3, lunge: 0.35 } },
  melee_spear: { cls: 'medium', light: 'thrust', arc: 24, pierce: 2, weight: 1.3, cost: 0.5, charge: 0.6, flinch: 0.3, push: 0.2, sound: 'stab', color: [230, 232, 236], heavy: { kind: 'thrust', mul: 2.0, arc: 20, reach: 0.6, cleave: 3, lunge: 1.0, knock: 0.9, stagger: 0.7 } },
  melee_pipespear: { cls: 'medium', light: 'thrust', arc: 24, pierce: 2, weight: 1.4, cost: 0.55, charge: 0.65, flinch: 0.32, push: 0.22, sound: 'stab', color: [220, 224, 230], heavy: { kind: 'thrust', mul: 2.0, arc: 20, reach: 0.6, cleave: 3, lunge: 1.0, knock: 0.9, stagger: 0.7 } },
  melee_shovel: { cls: 'medium', light: 'sweep', weight: 1.8, cost: 0.65, charge: 0.7, flinch: 0.35, push: 0.3, sound: 'metal', color: [215, 220, 228], heavy: { kind: 'sweep', mul: 1.6, arc: 200, reach: 0.2, cleave: 5, knock: 1.2, down: 1.0, lunge: 0.25 } },
  melee_axe: { cls: 'heavy', light: 'sweep', weight: 2.2, cost: 0.85, charge: 0.85, flinch: 0.45, push: 0.4, sound: 'chop', color: [235, 225, 220], heavy: { kind: 'chop', mul: 2.6, arc: 60, reach: 0.1, cleave: 1, lunge: 0.3, stagger: 0.9, knock: 0.5, gib: true } },
  melee_sawaxe: { cls: 'heavy', light: 'sweep', weight: 2.2, cost: 0.85, charge: 0.85, flinch: 0.45, push: 0.4, sound: 'chop', color: [232, 228, 222], heavy: { kind: 'chop', mul: 2.3, arc: 70, reach: 0.1, cleave: 2, lunge: 0.3, stagger: 0.9, knock: 0.5, gib: true } },
  melee_pickaxe: { cls: 'heavy', light: 'sweep', weight: 2.3, cost: 0.9, charge: 0.9, flinch: 0.5, push: 0.35, sound: 'chop', color: [220, 222, 226], heavy: { kind: 'chop', mul: 2.8, arc: 40, reach: 0.1, cleave: 1, lunge: 0.3, stagger: 1.0, knock: 0.4, gib: true } },
  melee_wrench: { cls: 'heavy', light: 'sweep', weight: 2.4, cost: 1.0, charge: 0.95, flinch: 0.5, push: 0.6, sound: 'blunt', color: [205, 205, 210], heavy: { kind: 'chop', mul: 2.0, arc: 60, reach: 0.1, cleave: 1, lunge: 0.3, down: 1.6, knock: 0.9 } },
  melee_flail: { cls: 'heavy', light: 'sweep', weight: 2, cost: 0.8, charge: 0.9, flinch: 0.4, push: 0.45, sound: 'metal', color: [210, 214, 222], heavy: { kind: 'spin', mul: 1.7, reach: 0.1, cleave: 10, knock: 1.3, down: 1.0, lunge: 0, dur: 0.38 } },
  melee_sledge: { cls: 'massive', light: 'sweep', weight: 3, cost: 1.15, charge: 1.1, flinch: 0.6, push: 0.8, sound: 'blunt', color: [205, 205, 210], heavy: { kind: 'slam', mul: 1.8, radius: 1.5, ahead: 1.0, cleave: 8, knock: 1.6, down: 2.0, lunge: 0.2, gib: true } },
  melee_spikehammer: { cls: 'massive', light: 'sweep', weight: 3, cost: 1.15, charge: 1.1, flinch: 0.6, push: 0.8, sound: 'blunt', color: [210, 200, 190], heavy: { kind: 'slam', mul: 1.8, radius: 1.5, ahead: 1.0, cleave: 8, knock: 1.6, down: 2.0, stun: 1, lunge: 0.2, gib: true } },
};
const FEEL_DEFAULT = { cls: 'medium', light: 'sweep', weight: 1.5, cost: 0.6, charge: 0.65, flinch: 0.33, push: 0.3, sound: 'metal', color: [220, 220, 225], heavy: { kind: 'sweep', mul: 1.9, arc: 140, reach: 0.1, cleave: 2, knock: 1.0, down: 1.0, lunge: 0.3 } };
// 沒寫到的近戰武器（以後新增的）：當成中的，重擊是全力橫掃
export const feelOf = (id) => (Object.hasOwn(TM_FEEL, id) ? TM_FEEL[id] : FEEL_DEFAULT);
export const tmClassOf = (id) => TM_CLASSES[feelOf(id).cls] ?? TM_CLASSES.medium;

// 介面的說明：每一把的重擊、每一級輕重的手感（背包、工作台的說明文字）
export const TM_HEAVY_TEXT = {
  melee_knife: '往前刺一下（很痛，只刺一隻）',
  melee_machete: '大力斜劈兩隻',
  melee_sawknife: '大力斜劈兩隻',
  melee_ritual: '大力斜劈兩隻',
  melee_baton: '前面一大片放電，全部麻 2.5 秒',
  melee_torch: '一大片火，全部點著',
  melee_crowbar: '往下砸一隻，打倒在地',
  melee_bat: '全力橫掃三隻，打倒在地',
  melee_nailbat: '全力橫掃三隻，打倒在地',
  melee_spear: '往前衝一步，刺穿三隻',
  melee_pipespear: '往前衝一步，刺穿三隻',
  melee_shovel: '一大圈橫掃，打倒五隻',
  melee_axe: '往下劈，一般殭屍一下劈死',
  melee_sawaxe: '往下劈兩隻',
  melee_pickaxe: '鎬尖往下刺，最痛的一下',
  melee_wrench: '往頭上砸，打倒很久',
  melee_flail: '轉一整圈，打倒身邊的',
  melee_sledge: '往地上砸，前面一圈全部打倒',
  melee_spikehammer: '往地上砸，前面一圈全部打倒',
};
export const TM_CLASS_TEXT = {
  light: '快、打中幾乎不停，揮的時候照樣跑，打中可以一直接',
  medium: '平衡，重擊把殭屍打倒在地',
  heavy: '慢、很痛，舉起來轉身慢，揮空會被帶過去',
  massive: '很慢、很累，要先瞄好；輕擊也會把殭屍打倒',
};
// 一行：【中】平衡…　重擊（按住）：全力橫掃三隻…
export function tmFeelText(id) {
  const F = feelOf(id);
  return `【${(TM_CLASSES[F.cls] ?? TM_CLASSES.medium).name}】${TM_CLASS_TEXT[F.cls] ?? ''}　重擊（按住）：${TM_HEAVY_TEXT[id] ?? '全力橫掃'}`;
}
