// 和吳小刻說話的面板：畫面下面一條，她本人就站在畫面中間。說什麼在 fmaidtalk.js
import { K } from './fkeys.js';
import { MAID } from './fdata.js';
import { MaidTalk } from './fmaidtalk.js';

const make = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const SPEED = 26; // 一秒說幾個字
const calm = (mood, k = 1) => (mood ? { [mood]: { stare: 0.55, wow: 0.7 }[mood] ?? k } : {});

export class MaidChat {
  constructor(root) {
    this.root = root;
    this.talk = new MaidTalk();
    this.name = make('b', 'mt-name', MAID.name);
    this.line = make('p', 'mt-line');
    this.asks = make('div', 'mt-ask');
    this.tip = make('span', 'mt-tip');
    const box = make('div', 'mt-box');
    box.append(this.name, this.line, this.asks, this.tip);
    root.append(box);
    root.hidden = true;
    this.onSay = null;
    this.acting = {}; // 現在的表情、手勢、有沒有在說話（給 fmaid.js）
    root.addEventListener('mousedown', (e) => {
      const b = e.target.closest('button');
      if (b) this.answer(Number(b.dataset.i));
      else this.rush();
    });
  }
  get open() {
    return !this.root.hidden;
  }
  show(profile) {
    this.profile = profile;
    this.root.hidden = false;
    this.tip.textContent = K('數字鍵也可以選　F、Tab 或 Esc 離開');
    this.say(this.talk.hello(profile));
  }
  close() {
    if (!this.open) return;
    this.root.hidden = true;
    this.acting = {};
  }
  // 平常的選項
  menu() {
    return [['聊兩句', () => this.chat()], ['我這樣可以出門嗎？', () => this.say(this.talk.check(this.profile))], ['我出門了', () => this.leave()]];
  }
  chat() {
    const { say, me, back } = this.talk.chat(this.profile);
    this.say(say, me.map((text, i) => [`「${text}」`, () => this.say(back[i])]));
  }
  // 說再見：說完自己關
  leave() {
    this.say(['glad', 'fold', this.talk.bye()], []);
    this.going = 1.1;
  }
  say([mood, pose, text], asks = this.menu()) {
    Object.assign(this, { words: K(text), told: 0, mood, pose, replies: asks, going: 0 });
    this.line.textContent = '';
    this.asks.replaceChildren(...asks.map(([t], i) => {
      const b = make('button', '', t);
      b.dataset.i = i;
      return b;
    }));
  }
  rush() { // 點一下：一次說完
    this.told = this.words.length;
  }
  answer(i) {
    const r = this.replies?.[i];
    if (!this.open || !r) return;
    this.onSay?.(false);
    r[1]();
  }
  update(dt) {
    if (!this.open) return;
    this.told = Math.min(this.words.length, this.told + dt * SPEED);
    const n = Math.floor(this.told);
    if (this.line.textContent.length !== n) this.line.textContent = this.words.slice(0, n);
    const going = n < this.words.length;
    const quiet = /[，。、？！…「」]/.test(this.words[n - 1] ?? '，'); // 標點的地方停一下，嘴巴閉起來
    this.acting = { talk: true, loud: going && !quiet, mood: calm(this.mood), pose: this.pose };
    if (!going && this.going > 0 && (this.going -= dt) <= 0) this.close();
  }
}
