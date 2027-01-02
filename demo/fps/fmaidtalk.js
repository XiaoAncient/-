// 吳小刻說的話：表面毒舌、愛講幹話，其實很關心你。純資料和挑選，面板在 fmaidui.js
// 一句話：[表情, 手勢, 字]。表情、手勢的名字在 fdata.js 的 MAID
import { AMMO, ITEMS, MEDS } from '../../src/data/items.js';
import { weaponStats } from '../../src/sim/stats.js';
import { BROKE, RICH, Talk } from './ftalk.js';

// 打招呼：從上面往下找第一個符合的
export const HELLO = [
  { when: (c) => c.first, say: [
    ['stare', 'fold', '醒了？我是吳小刻，這裡的女僕。打掃、燒水、順便幫你收屍。最後那項我不想做，所以你給我活著回來。'],
  ] },
  { when: (c) => c.last === 'died' && c.streak >= 3, say: [
    ['mad', 'hip', '第 {streak} 次了。你是去搜東西，還是去幫他們補貨？……今天先坐一下再出門，這不是建議。'],
    ['sad', 'heart', '連續 {streak} 次空手回來。我沒有在算，是剛好記得。下次走慢一點，好不好？'],
    ['stare', 'chin', '{streak} 次。我開始考慮在門口擺一張你的照片了，黑白的那種。快呸呸呸。'],
  ] },
  { when: (c) => c.last === 'died', say: [
    ['stare', 'hip', '回來啦，裝備呢？喔，送人了。你人真好，好到我想打你。'],
    ['sad', 'heart', '……還會走路就好。東西再搜就有，人只有一個，而且我懶得再認識新的。'],
    ['smirk', 'chin', '你這個造型叫什麼，戰損版？去坐好，水我燒好了。才不是特地幫你燒的。'],
    ['mad', 'fold', '我早上才把地拖乾淨，你就流著血走進來。去擦藥。先擦藥，地我自己拖。'],
    ['stare', 'fold', '他們有沒有比你痛？沒有？那下次蹲著走，你的腳步聲我在這裡都快聽到了。'],
  ] },
  { when: (c) => c.last === 'out' && c.kills >= 6, say: [
    ['wow', 'heart', '你打倒 {kills} 個？……手伸出來我看看。沒受傷？那就好，我是說，那就不用我洗繃帶了。'],
    ['smirk', 'hip', '{kills} 個。外面現在是不是比我拖過的地還乾淨。'],
  ] },
  { when: (c) => c.last === 'out', say: [
    ['glad', 'fold', '回來了。嗯，兩隻手兩隻腳，數量正確，准許入內。'],
    ['smirk', 'hip', '活著走回來了？我還以為要改晚餐的人數。'],
    ['smile', 'heart', '歡迎回來。……看什麼看，女僕說這句是工作內容。'],
    ['stare', 'chin', '鞋子上都是泥。你是去撤離，還是去種田。算了，人有回來就好。'],
    ['smirk', 'fold', '背包鼓鼓的嘛。去跟商人算清楚，他數錢的時候喜歡少數一張，你盯著他的手。'],
  ] },
  { when: (c) => c.broke, say: [
    ['sad', 'chin', '你的錢包比我的圍裙口袋還空，而我今天根本沒穿圍裙。去領免費補給，不丟臉。'],
    ['smirk', 'hip', '沒錢了？沒關係，這裡的空氣不用錢。我的白眼也不用錢，你要幾個。'],
  ] },
  { when: (c) => c.rich, say: [
    ['smirk', 'chin', '最近賺不少喔。有錢先買好一點的防彈衣，再買奇怪的箱子。順序很重要，我講三次你也不會聽。'],
    ['stare', 'hip', '你現在是有錢人了。有錢人的特徵是會幫自己保險，你有嗎？'],
  ] },
  { when: () => true, say: [
    ['stare', 'fold', '幹嘛。站這麼近，是要幫我拖地嗎？'],
    ['smirk', 'hip', '又是你。好啦，這裡也只有你會來找我講話，商人不算，他講話要收錢。'],
    ['glad', 'fold', '今天有睡飽嗎？黑眼圈快掉到下巴了。沒有關心你，是有礙觀瞻。'],
    ['stare', 'chin', '你再這樣一直看我，我就要算工時了。'],
    ['smirk', 'fold', '需要什麼？除了錢、愛情和免費的子彈，其他我可以考慮。'],
    ['glad', 'heart', '剛好，我正想找人罵。坐。'],
  ] },
];

// 走進來、她看到你鞠躬的時候說的（字幕，不用開面板）
export const BOW = {
  first: ['醒了？過來一下，我有話跟你說。'],
  died: ['……歡迎回來。先去擦藥。', '歡迎回來。你看起來糟透了。', '回來就好。東西的事等一下再罵你。'],
  out: ['歡迎回來，今天也沒死，值得鼓勵。', '歡迎回來。鞋子，擦乾淨。', '歡迎回來。我沒有在門口等，我是在擦門。'],
  idle: ['要出門嗎？繃帶帶了沒。', '早安。還是晚安，這裡的窗戶看不出來。', '有事就說，沒事也可以說。', '今天的工作：掃地、燒水、擔心……擔心水費。'],
};

// 閒聊。me：你可以回的話，back：她接著說的（同一個順序）
const chat = (say, a, aa, b, bb) => ({ say, me: [a, b], back: [aa, bb] });
export const CHAT = [
  chat(['stare', 'chin', '你知道這間房子一天要掃幾次嗎？'], '一次？', ['mad', 'hip', '三次。你每出去一趟就帶半座林場回來，我都可以在客廳種香菇了。'], '辛苦妳了', ['glad', 'heart', '……哼，知道就好。你今天的房間我多掃了一次，剛好有空而已。']),
  chat(['smirk', 'hip', '商人問我要不要去他那邊上班。'], '妳要去嗎？', ['stare', 'fold', '去那邊天天看他數錢？我寧願在這裡天天看你迷路，比較好笑。'], '他開多少？', ['smirk', 'chin', '免費補給一份。我說我每天幹的活比較像抗戰補給，他就沒有再說話了。']),
  chat(['stare', 'fold', '我做過一個夢，夢到你滿載而歸，一件都沒掉。'], '會成真的', ['smile', 'heart', '那就不要只是說。帶夾板、帶繃帶、聽到腳步聲先停下來。做完這三件再跟我談夢想。'], '然後呢？', ['smirk', 'hip', '然後我就笑醒了。']),
  chat(['smirk', 'chin', '你知道拾荒者和你有什麼差別嗎？'], '我比較帥', ['stare', 'chin', '你們都在翻別人的箱子，都穿得破破爛爛。差別是，他們沒有人等門。'], '我會回家', ['glad', 'heart', '……對。答對了，沒有獎品，但是答對了。']),
  chat(['stare', 'hip', '我幫你把床單換了。上面有彈殼，你是睡在靶場嗎？'], '那是收藏', ['mad', 'hip', '收藏要放在盒子裡，不是放在枕頭底下。我手都被刺到了。沒事，不要看，已經好了。'], '謝謝', ['glad', 'fold', '不客氣。下次再有，我就排成一個「笨」字給你看。']),
  chat(['smirk', 'fold', '有人說女僕應該要溫柔。'], '妳很溫柔啊', ['wow', 'heart', '……你是不是又撞到頭了？過來，我看看有沒有發燒。'], '完全同意', ['smirk', 'hip', '我很溫柔，我罵你的時候都沒有用髒話。這在業界叫頂級服務。']),
  chat(['sad', 'heart', '外面有槍聲的時候，我都會數。'], '數什麼？', ['stare', 'chin', '數你開了幾槍。停下來太久的話，我會把同一塊地擦三遍。所以你開槍不要太省。'], '別擔心', ['mad', 'fold', '誰擔心了。我是在練數學。……早點回來。']),
  chat(['smirk', 'chin', '我煮了一鍋湯。'], '好喝嗎？', ['smirk', 'hip', '喝得到今天，喝不喝得到明天要看運氣，跟你的職業一樣。開玩笑的，我有先試過。'], '我不餓', ['mad', 'hip', '你肚子剛剛叫了，靶場的假人都聽到了。喝完再出門，這是規定，我剛剛訂的。']),
  chat(['stare', 'fold', '你開那種神秘箱子，開到什麼了？'], '不要問', ['smirk', 'chin', '懂。五千塊買一把鑰匙，換一個教訓。教訓是無價的，所以你賺了。'], '下一箱就中', ['stare', 'hip', '上次講這句話的人，現在在外面當拾荒者。']),
  chat(['glad', 'fold', '你有沒有發現，今天的燈比較亮？'], '有，很亮', ['smile', 'heart', '我擦的。這樣你回來的時候，遠遠就看得到家在哪裡。……幹嘛不講話，我是說省得你撞牆。'], '沒有發現', ['stare', 'chin', '我擦了一個小時。你這個觀察力，在外面是怎麼活到今天的？']),
  chat(['smirk', 'hip', '靶場那個假人，我幫他取了名字。'], '叫什麼？', ['smirk', 'chin', '叫「你」。這樣我心情不好的時候，可以過去跟你聊聊。用掃把聊。'], '他會回話嗎？', ['stare', 'fold', '不會，所以他人緣比你好。']),
  chat(['stare', 'chin', '問你一個很認真的問題。'], '妳問', ['smirk', 'hip', '如果你掛了，你的倉庫歸誰？……看你的表情，還沒想過。那就不要掛，省得寫遺囑。'], '先不要', ['smirk', 'fold', '好，那我問地板。地板，你說他是不是很沒禮貌？地板說是。']),
  chat(['sad', 'fold', '你每次出門，都不說「我出門了」。'], '我出門了', ['smile', 'heart', '路上小心。……嗯，這樣就對了，以後都要說。'], '說了有差嗎？', ['stare', 'heart', '有差。說了「我出門了」的人，就欠一句「我回來了」。你要還的。']),
  chat(['smirk', 'chin', '我最近在學射擊。'], '真的嗎？', ['smirk', 'hip', '真的，用水管。門口那排花，十發全中。明天花應該就淹死了。'], '不用，有我在', ['wow', 'fold', '……這種話不要突然說。還有，你上次也是這樣說，然後少了一頂頭盔回來。']),
  chat(['stare', 'hip', '你倉庫裡那堆東西，是打算留給子孫嗎？'], '以後會用到', ['stare', 'chin', '每一個囤積的人都這樣說。那三把生鏽小刀從上上個月就在等你說的「以後」了。'], '幫我整理', ['smirk', 'fold', '可以。整理費一個謝謝，預付。']),
  chat(['glad', 'heart', '今天如果很累，可以不要出去。'], '妳在關心我？', ['mad', 'hip', '我在關心繃帶的庫存。……反正林場又不會跑掉，你會。'], '我沒問題', ['stare', 'fold', '你每次說沒問題，我都要多準備一盆熱水。去吧，水我還是會燒。']),
  chat(['smirk', 'fold', '你猜我衣服上這朵花是什麼花？'], '向日葵？', ['smirk', 'hip', '差一點，是「你先把鞋子擦乾淨再跟我說話」的花。'], '很漂亮', ['wow', 'heart', '……花很漂亮，對，你是說花。我去掃地了。等等，我剛掃過。']),
  chat(['stare', 'chin', '人家說，好的獵人知道什麼時候該扣扳機。'], '我知道啊', ['stare', 'hip', '更好的獵人知道什麼時候該回家。背包滿了就走，不要想再摸一箱，每次出事都是那一箱。'], '我不是獵人', ['smirk', 'chin', '對，你是搬家公司。那更該準時下班。']),
];

// 「我這樣可以出門嗎？」：照你現在身上的東西挑毛病，從最要命的開始
const inBag = (L, ok) => [...(L.inv ?? []), ...(L.secure ?? [])].filter((it) => ok(it.id)).reduce((n, it) => n + (it.n ?? 1), 0);
const guns = (L) => (L.weapons ?? []).filter(Boolean);
const dry = (L) => guns(L).find((g) => inBag(L, (id) => AMMO[id]?.caliber === weaponStats(g).caliber) < weaponStats(g).mag);
export const CHECKS = [
  { bad: (L) => !guns(L).length && !L.melee, say: ['mad', 'hip', '不可以。你連把刀都沒有，是打算出去跟他們講道理嗎？先去找商人領補給，或是去倉庫拿。'] },
  { bad: (L) => !guns(L).length, say: ['stare', 'hip', '你沒帶槍。帶著刀去找有槍的人，這叫外送。外送的是你。'] },
  { bad: (L) => dry(L), say: (L) => ['stare', 'chin', `你的${ITEMS[dry(L).id].name}，背包裡備用的子彈連一個彈匣都湊不滿。打完以後要用槍托聊天嗎？多帶一點。`] },
  { bad: (L) => !inBag(L, (id) => MEDS[id]?.stopBleed), say: ['mad', 'fold', '繃帶呢？沒有能止血的東西，不准出門。血不會因為你很帥就自己停下來，而且你也還好。'] },
  { bad: (L) => !L.armor, say: ['sad', 'heart', '你沒穿防彈衣。……我不是不讓你去，但是你這樣出去，我今天地板要擦很多遍。'] },
  { bad: (L) => L.armor.max && L.armor.dur / L.armor.max < 0.4, say: ['stare', 'chin', '那件防彈衣破成這樣，叫做通風。去工作檯修一下，我等你。'] },
  { bad: (L) => !inBag(L, (id) => MEDS[id]?.fixBone), say: ['stare', 'fold', '大致上可以。沒帶夾板，腳斷了就用跳的回來，我會在門口幫你計時。……帶一個啦，很便宜。'] },
  { bad: (L) => !L.helmet, say: ['smirk', 'hip', '可以，就是頭上空空的。裡面空空的沒關係，外面要有東西擋。'] },
];
export const READY = [
  ['glad', 'fold', '……檢查完了，沒有毛病。真不習慣。去吧，記得回來。'],
  ['smile', 'heart', '可以，很完整。這樣我就只要擔心你的腦袋了。路上小心。'],
  ['smirk', 'hip', '及格。你終於像個會回家的人了。'],
];

export const BYE = ['嗯。早點回來。', '去吧。燈我會開著。', '走了？……東西可以不要，人要回來。', '慢走不送。……好啦，送到門口。'];

// 好感度（以後才做）先留的位置：like 0～100、talks 聊過幾次、met 說過話了。存在存檔的 maid 裡
export const cleanMaid = (m) => ({
  met: m?.met === true,
  talks: Number.isInteger(m?.talks) && m.talks >= 0 ? Math.min(m.talks, 99999) : 0,
  like: Number.isFinite(m?.like) ? Math.max(0, Math.min(100, m.like)) : 0,
});

export class MaidTalk extends Talk {
  // 打招呼：同一局只說一次那一局的事
  hello(profile) {
    const m = (profile.maid = cleanMaid(profile.maid));
    const c = { first: !m.met, last: this.fresh ? this.last : null, streak: this.streak, kills: this.kills, rich: profile.money >= RICH, broke: profile.money < BROKE };
    m.met = true;
    this.fresh = false;
    const i = HELLO.findIndex((h) => h.when(c));
    const [mood, pose, text] = this.pick(`hello${i}`, HELLO[i].say);
    return [mood, pose, text.replace(/\{(\w+)\}/g, (_, k) => c[k])];
  }
  chat(profile) {
    if (profile.maid) profile.maid.talks++;
    return this.pick('chat', CHAT);
  }
  check(profile) {
    const L = profile.loadout;
    const c = CHECKS.find((q) => q.bad(L));
    return !c ? this.pick('ready', READY) : typeof c.say === 'function' ? c.say(L) : c.say;
  }
  bow(profile) {
    const k = !profile.maid?.met ? 'first' : this.fresh ? this.last : 'idle';
    return this.pick(`bow${k}`, BOW[k]);
  }
  bye() {
    return this.pick('bye', BYE);
  }
}
