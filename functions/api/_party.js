// functions/api/_party.js — 伺服器端組團演算法（留言板權限驗證用）
// 與前端 public/index.html 及 cron-worker.js 的演算法「完全一致」。
// ⚠ 若修改組團規則，三處必須同步修改。

// 副本團：59~90級、115級驚駭森靈、110級古城副本 → 不分團、不控制職能，全員一團、滿 3 人成團；105級奧丁 → 依職能名額分團
const DUNGEONS = ["副本團：59~90級", "副本團：105級奧丁", "副本團：115級驚駭森靈", "副本團：110級古城副本"];
const SQUAD_SIZE = 12, MIN_PARTY = 3;   // 每日團預期分團 12 人一團、滿 3 人成團（報名不設上限）
export const isDungeon = act => DUNGEONS.includes(act);
const maxOf = act => SQUAD_SIZE;   // 每個預期分團的人數上限（保留函式形式，日後若要分目標設定只改這裡）
export const ODIN = "副本團：105級奧丁";
export const isOdin = act => act === ODIN;
// 各職業可勾選的職能（登記副本團時至少勾一項，可多選；前端表單、regs.js 驗證、明細顯示、機器人私訊共用）
// 每日團「想打的細項」（可多選、可不選）：登記時勾選，顯示在卡片、明細與機器人私訊名單；存在 regs.skills（與副本職能共用欄位）
// 新制每日團（activity＝"每日團"）：登記＝開一張單，可跨大項多選細項；開單者勾的細項＝這張單的可選項目（p.opts），
// 加入者只能從中勾選。大項的等級＝該細項的最低角色等級。同一張單的登記共用 regs.party（單號），不同單不會合併。
export const DAILY = "每日團";
export const isDaily = act => act === DAILY;
export const DAILY_GROUPS = [
  { lv: 90,  name: "90級",  items: ["崑崙", "天津", "洛陽", "泰國", "龜島"] },
  { lv: 100, name: "100級", items: ["朱諾", "龍洞", "鋼都", "礦3"] },
  { lv: 105, name: "105級", items: ["毀葛", "企北", "研1", "研2"] },
  { lv: 110, name: "110級", items: ["研3", "小蟲", "死塔"] },
  { lv: 115, name: "115級", items: ["大蟲"] }
];
export const dailyLevelOf = item => { const g = DAILY_GROUPS.find(x => x.items.includes(item)); return g ? g.lv : 0; };
// 舊制（"每日團：100級" 等，同目標同時間自動併團）的鍵保留，讓上線前已存在的登記照舊顯示到過期
export const DAILY_TAGS = {
  "每日團：90級": ["崑崙", "天津", "洛陽", "泰國", "龜島"],
  "每日團：100級": ["朱諾", "龍洞", "鋼都", "礦3"],
  "每日團：105級": ["毀葛", "企北", "研1", "研2"],
  "每日團：110級": ["研3"],
  [DAILY]: DAILY_GROUPS.flatMap(g => g.items)
};
export const dailyTagsOf = act => DAILY_TAGS[act] || null;
// 揪團的細項總覽：每日團所有成員勾選細項的聯集（依清單順序）；副本團為空陣列。顯示在卡片、明細與機器人訊息，不影響分堆
export const tagsOfParty = (act, members) => { const list = dailyTagsOf(act); return list ? list.filter(t => members.some(m => skillsOf(m).includes(t))) : []; };
export const SKILLS = {
  "騎士": ["物理近傷"], "十字軍": ["犧牲坦", "加農砲", "聖十字審判"], "巫師": ["暴風雪", "怒雷強擊", "隕石術"],
  "賢者": ["地領", "魔力拳"], "鐵匠": ["物理近傷"], "鍊金": ["護貝", "強酸火煙瓶投擲"], "刺客": ["音速投擲", "心靈震波"],
  "流氓": ["背刺", "魅影唸咒(弓)"], "祭司": ["純讚美", "二道聖光", "十字驅魔"], "武僧": ["阿修羅霸皇拳", "金剛不壞"],
  "獵人": ["銳利射擊", "鳥獵普攻"], "詩人": ["奧義箭亂舞", "不萊奇"], "舞孃": ["奧義箭亂舞", "女神之吻", "為你服務"], "忍者": ["法忍", "投擲風魔飛鏢"], "槍手": ["打手"]
};
export const skillsOf = m => Array.isArray(m.skills) ? m.skills : String(m.skills || "").split(",").filter(Boolean);
// 105 級奧丁名額（每團相同，一團 12 人＝必要名額 6 ＋ 其他最多 6）：
//   犧牲坦 1、地領 1、護貝 1、祭司（任一職能）1、打手 2（下列打手職能任一，不限阿修羅）
//   打手戰力：阿修羅霸皇拳 3 ＞ 心靈震波 2 ＞ 其餘打手職能 1；團數 ≥ 2 時把所有團的打手（含報了打手職能、佔「其他」名額的人）
//   重新分配，先讓每團湊滿 2 名打手（第 1 團優先），再讓各團總戰力平均（不偏袒第 1 團）
const ODIN_DPS = ["阿修羅霸皇拳", "銳利射擊", "奧義箭亂舞", "投擲風魔飛鏢", "心靈震波", "強酸火煙瓶投擲", "打手"];
const ODIN_POWER = { "阿修羅霸皇拳": 3, "心靈震波": 2 };
const dpsPower = m => skillsOf(m).reduce((p, s) => Math.max(p, ODIN_DPS.includes(s) ? (ODIN_POWER[s] || 1) : 0), 0);
const isDps = m => dpsPower(m) > 0;
const ODIN_SLOTS = [   // 依序嘗試填入：先必要職能、再打手、最後「其他」
  { key: "tank",   label: "犧牲坦", n: 1, fits: m => m.job === "十字軍" && skillsOf(m).includes("犧牲坦") },
  { key: "land",   label: "地領",   n: 1, fits: m => m.job === "賢者" && skillsOf(m).includes("地領") },
  { key: "coat",   label: "護貝",   n: 1, fits: m => m.job === "鍊金" && skillsOf(m).includes("護貝") },
  { key: "priest", label: "祭司",   n: 1, fits: m => m.job === "祭司" },
  { key: "dps",    label: "打手",   n: 2, fits: isDps },
  { key: "other",  label: "其他",   n: 6, fits: () => true }
];
const ODIN_NEED_DPS = 2, ODIN_OTHER_MAX = 6;
// 奧丁分團 odinTeams(members, readyMs)：
//   1. 依登記順序把「請準備」前登記（ts < readyMs；readyMs 未給則全部）的成員填入各團名額
//      （先找已有的團，都放不下時：能填新團必要名額的人另開新團、其他人進候補；第一位登記者一律開第 1 團）
//   2. 團數 ≥ 2 時做「打手重新分配」：把各團佔打手／其他名額的打手全部集中，
//      (a) 依第 1 團→第 2 團… 的順序先補滿每團 2 名打手（原則上以第 1 團能成團為主），
//      (b) 剩下的依戰力高→低發給目前總戰力最低的團（受每團 12 人／其他 ≤ 6 名額限制），
//      (c) 再做兩兩交換，只要能讓各團戰力更平均就換 → 各團戰力平均，不偏袒第 1 團
//   3. 「請準備」後才登記的人（ts ≥ readyMs）在分配之後才填入，不會動到已通知的名單
//   結果只跟登記資料有關，各端一致。每團：members / slot（uid → 名額標籤）/ complete / missing / power
export function odinTeams(members, readyMs) {
  const byTs = arr => arr.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0) || cmpStr(a.charId, b.charId));
  const keyOf = m => m.uid || m.charId;
  const teams = [], waitlist = [];
  // 依名額順序為一團的成員貼標籤，並更新 used / missing / complete / power
  const fill = t => {
    t.used = {}; t.slot = {}; ODIN_SLOTS.forEach(s => { t.used[s.key] = 0; });
    for (const m of byTs(t.members)) {
      const s = ODIN_SLOTS.find(x => t.used[x.key] < x.n && x.fits(m));
      if (s) { t.used[s.key]++; t.slot[keyOf(m)] = s.label; } else { t.used.other++; t.slot[keyOf(m)] = "其他"; }
    }
    t.missing = ODIN_SLOTS.filter(s => s.key !== "other" && t.used[s.key] < s.n).map(s => s.label + (s.n - t.used[s.key] > 1 ? "×" + (s.n - t.used[s.key]) : ""));
    t.complete = t.missing.length === 0;
    t.power = t.members.reduce((p, m) => p + dpsPower(m), 0);
    return t;
  };
  const canTake = (t, m, essentialOnly) => ODIN_SLOTS.some(s => (!essentialOnly || s.key !== "other") && t.used[s.key] < s.n && s.fits(m));
  const place = m => {
    const t = teams.find(x => canTake(x, m, false));
    if (t) { t.members.push(m); fill(t); return; }
    const first = !teams.length, nt = { index: teams.length + 1, members: [] };
    fill(nt);
    if (first || canTake(nt, m, true)) { teams.push(nt); nt.members.push(m); fill(nt); }
    else waitlist.push(m);
  };
  const late = [];
  for (const m of byTs(members)) { if (readyMs && (m.ts || 0) >= readyMs) late.push(m); else place(m); }
  // ── 打手重新分配（團數 ≥ 2）──
  if (teams.length >= 2) {
    const pool = [];
    for (const t of teams) {
      const mv = t.members.filter(m => isDps(m) && (t.slot[keyOf(m)] === "打手" || t.slot[keyOf(m)] === "其他"));
      pool.push(...mv);
      t.members = t.members.filter(m => !mv.includes(m));
      fill(t);
      t.got = [];                                                                  // 本輪分配到的打手
      t.cap = ODIN_NEED_DPS + (ODIN_OTHER_MAX - t.used.other);                     // 還能收的打手數（打手 2 ＋ 剩餘其他名額）
    }
    pool.sort((a, b) => dpsPower(b) - dpsPower(a) || (a.ts || 0) - (b.ts || 0) || cmpStr(a.charId, b.charId));
    const powerOf = t => t.power + t.got.reduce((p, m) => p + dpsPower(m), 0);
    const give = (t, m) => { t.got.push(m); t.cap--; };
    // (a) 依戰力高→低、第 1 團→第 2 團… 先補滿每團 2 名打手（原則上以第 1 團能成團為主；之後 (c) 的交換會再拉平戰力）
    for (const t of teams) { while (t.got.length < ODIN_NEED_DPS && pool.length && t.cap > 0) give(t, pool.shift()); }
    // (b) 其餘依戰力高→低發給總戰力最低、還有名額的團（同戰力 → 名額多者 → 序號大者，避免固定偏向第 1 團）
    for (const m of pool) {
      const cand = teams.filter(t => t.cap > 0).sort((x, y) => powerOf(x) - powerOf(y) || y.cap - x.cap || y.index - x.index);
      if (cand.length) give(cand[0], m); else waitlist.push(m);
    }
    // (c) 兩兩交換直到各團戰力離平均的平方和不再下降
    const score = () => { const ps = teams.map(powerOf), avg = ps.reduce((a, b) => a + b, 0) / ps.length; return ps.reduce((s, p) => s + (p - avg) * (p - avg), 0); };
    let improved = true, guard = 0;
    while (improved && guard++ < 200) {
      improved = false;
      for (let i = 0; i < teams.length && !improved; i++) for (let j = i + 1; j < teams.length && !improved; j++) {
        const A = teams[i].got, B = teams[j].got;
        for (let x = 0; x < A.length && !improved; x++) for (let y = 0; y < B.length && !improved; y++) {
          if (dpsPower(A[x]) === dpsPower(B[y])) continue;
          const before = score(); [A[x], B[y]] = [B[y], A[x]];
          if (score() < before - 1e-9) improved = true; else [A[x], B[y]] = [B[y], A[x]];
        }
      }
    }
    teams.forEach(t => { t.members.push(...t.got); delete t.got; delete t.cap; fill(t); });
  }
  late.forEach(place);   // 「請準備」後才登記的人：不參與重新分配，直接填入還有名額的團
  teams.forEach(t => { t.members = byTs(t.members); fill(t); });
  return { teams: teams.map(t => ({ members: t.members, slot: t.slot, complete: t.complete, missing: t.missing, power: t.power })), waitlist };
}
// 成團條件：奧丁→第 1 團必要名額全滿；每日團、其他副本（59~90 級、驚駭森靈、古城副本）→滿 3 人
const canForm = (act, ms) => {
  if (isOdin(act)) { const t = odinTeams(ms).teams; return t.length > 0 && t[0].complete; }
  return ms.length >= MIN_PARTY;
};
// 「請準備」提醒＝出發前 10 分鐘：機器人私訊成員並開語音房；之後才加入的人不再重排既有分團（直接補進），與已發出的通知一致
const READY_BEFORE_MIN = 10;
// 台北時區某日某分鐘 → 絕對時間戳(ms)（台北固定 UTC+8）
function taipeiMs(dateStr, min) {
  const [y, mo, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, mo - 1, d, 0, 0) + min * 60000 - 8 * 3600000;
}
// 字串比較一律用 UTF-16 code unit 順序（cmpStr），不用 localeCompare：
// localeCompare 依執行環境的預設語系排序（玩家瀏覽器 zh-TW、Cloudflare Worker en-US、伺服器可能不同），
// 中文職業名／角色 ID 的排序結果會不一樣，導致網頁與機器人算出不同的分團。
const cmpStr = (a, b) => { a = String(a); b = String(b); return a < b ? -1 : a > b ? 1 : 0; };
const pad = n => String(n).padStart(2, "0");
const toMin = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const toHM = m => pad(Math.floor(m / 60)) + ":" + pad(m % 60);
const hashStr = s => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };

// yyyy-mm-dd 加減天數（台北日期字串運算，不受時區影響）
export function addDays(dateStr, n) {
  const [y, mo, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10);
}

export function taipeiNow() {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const g = t => p.find(x => x.type === t).value;
  return { date: `${g("year")}-${g("month")}-${g("day")}`, min: (Number(g("hour")) % 24) * 60 + Number(g("minute")) };
}

// ── 一個「揪團」＝同目標、同房間、同出發時間的整群人：共用一個編號、一個留言板 ──
// 群內另外算出「預期分團」squads，只用於明細顯示，加人時可動態變動，不影響揪團本身：
//   每日團 → 12 人一團，同一 Discord 帳號的角色優先同團，再依職業平均
//   副本團：59~90級 → 不分團、不控制職能，全員一團
//   副本團：105級奧丁 → 依職能名額分團（見 odinTeams），未成團的團標示缺少的名額
// 每團另有 complete（是否成團）與 missing（奧丁缺少的必要名額）；waitlist＝奧丁名額不足而候補的人（伺服器登記時即擋下，正常不會出現）
// ── 隊長與鎖定（三處一致）──
//   隊長規則見 buildSquads 內的 pickLeader（開單者 → 最早願意者 → 系統隨機指派 acting=true）
//   鎖定：隊長鎖定後，該團所有成員的 lockKey 相同（含建立時間、依鎖定先後排序）；分團時先把鎖定團固定下來
//   （不加人、不重排、有人退出不補），其餘「未鎖定」成員再照原規則分團，鎖定團排在前面並依序編號
const willingLeader = m => m.leader === true || m.leader === 1 || m.leader === "1";   // 預設不願意；必須明確勾選
const lockKeyOf = m => (m.lockKey ? String(m.lockKey) : "");
function buildSquads(act, members, t, dateStr, removedRegs, anchor) {
  const byTs = arr => arr.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0) || cmpStr(a.charId, b.charId));
  // 隊長：① 開單者（整張單最早登記的人）還在團內 → 他所在的那一團由他當隊長（不論有沒有勾願意）
  //       ② 其他團：該團最早登記且勾「願意當隊長」的人
  //       ③ 整團沒人願意 → 系統隨機指派（acting=true）。「隨機」以單號為種子取雜湊最小者，三端算出同一人；
  //          只從「請準備」提醒前登記的人裡抽，提醒後補進來的人不會讓已通知的隊長換人
  const idOf = m => m.uid || m.charId;
  if (!anchor) anchor = byTs(members.concat(removedRegs || []))[0];
  const openerId = anchor && !anchor.removed ? idOf(anchor) : null;
  const seed = anchor ? idOf(anchor) + "|" + (anchor.ts || 0) : "";
  const readyAt = taipeiMs(dateStr, Math.max(0, t - READY_BEFORE_MIN));
  const pickLeader = sorted => {
    const own = openerId && sorted.find(m => idOf(m) === openerId);
    if (own) return { leader: own, acting: false };
    const w = sorted.find(willingLeader);
    if (w) return { leader: w, acting: false };
    const early = sorted.filter(m => (m.ts || 0) < readyAt), pool = early.length ? early : sorted;
    let best = pool[0], bh = -1;
    for (const m of pool) { const h = hashStr(seed + "|" + idOf(m)); if (bh < 0 || h < bh || (h === bh && cmpStr(m.charId, best.charId) < 0)) { best = m; bh = h; } }
    return { leader: best, acting: true };
  };
  const lockedMap = {};
  members.forEach(m => { const k = lockKeyOf(m); if (k) (lockedMap[k] ||= []).push(m); });
  const free = members.filter(m => !lockKeyOf(m));
  const lockedSquads = Object.keys(lockedMap).sort().map(k => {
    const g = byTs(lockedMap[k]);
    const s = { members: g, complete: true, missing: [], slot: {}, locked: true, lockKey: k };
    if (isOdin(act)) {
      const r = odinTeams(g);
      s.slot = Object.assign({}, ...r.teams.map(x => x.slot)); s.complete = r.teams.length === 1 && r.teams[0].complete;
      s.missing = r.teams.length ? r.teams[0].missing : []; s.power = r.teams.reduce((p, x) => p + x.power, 0);
    } else if (isDungeon(act)) s.complete = g.length >= MIN_PARTY;
    return s;
  });
  const built = free.length ? buildSquadsFree(act, free, t, dateStr, (removedRegs || []).filter(r => !lockKeyOf(r))) : { squads: [], waitlist: [] };
  const squads = lockedSquads.concat(built.squads.filter(s => s.members.length)).map((s, i) => {
    const { leader, acting } = pickLeader(byTs(s.members));
    return Object.assign(s, { index: i + 1, leader, acting, locked: !!s.locked, lockKey: s.lockKey || "" });
  });
  return { squads, waitlist: built.waitlist };
}
function buildSquadsFree(act, members, t, dateStr, removedRegs) {
  const byTs = arr => arr.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0) || cmpStr(a.charId, b.charId));
  const leaderOf = g => byTs(g)[0];   // 每個預期分團的隊長＝該團最早登記者（補人只會往後加，隊長不會因此變動）
  const readyMs = taipeiMs(dateStr, Math.max(0, t - READY_BEFORE_MIN));   // 「請準備」提醒時刻（出發前 10 分）
  if (isOdin(act)) {
    const { teams, waitlist } = odinTeams(members, readyMs);
    return { squads: teams.map((t, i) => ({ index: i + 1, members: t.members, leader: leaderOf(t.members), complete: t.complete, missing: t.missing, slot: t.slot, power: t.power })), waitlist };
  }
  if (isDungeon(act)) {
    return { squads: [{ index: 1, members: byTs(members), leader: leaderOf(members), complete: members.length >= MIN_PARTY, missing: [], slot: {} }], waitlist: [] };
  }
  // 帳號鍵：前端拿到的是伺服器給的匿名 acct、後端／Worker 是 discordId；只要「同帳號 → 同鍵」分團結果就一致
  const acctOf = m => m.acct || m.discordId || m.uid || m.charId;
  // 「請準備」提醒（readyMs）之後名單就凍結：
  //   ・之後才加入的人＝補人：不重新分團、不重新平均職業，直接補進「已有同帳號成員的團」，否則補進人數最少的團（滿 12 就另開一團）
  //   ・之後才退出的人＝幽靈：仍以原本的位置參與分團計算、算完再拿掉，其他人不會因為有人退出而被重新洗牌
  //   → 分團結果只由「提醒時刻的名單」決定，與機器人已私訊的名單一致；提醒前則隨時依全員重新平均
  const ghosts = (removedRegs || []).filter(r => (r.ts || 0) < readyMs && (r.removedTs || 0) >= readyMs);
  const early = members.filter(m => (m.ts || 0) < readyMs);
  const lateAll = byTs(members.filter(m => (m.ts || 0) >= readyMs));
  let core = members, late = [];
  if ((lateAll.length || ghosts.length) && canForm(act, early.concat(ghosts))) { core = early.concat(ghosts); late = lateAll; }
  let groups = [];
  const jobCount = (g, j) => g.filter(x => x.job === j).length;
  const hasMate = (g, unit) => g.some(x => unit.some(y => acctOf(x) === acctOf(y)));
  // 同一 Discord 帳號登記的多個角色綁成一個「單位」，一起放進同一團
  const unitsOf = arr => { const map = {}; byTs(arr).forEach(m => { (map[acctOf(m)] ||= []).push(m); }); return Object.values(map); };
  // 放置單位：在還放得下的團中挑分數最低者；全都放不下 → 另開候補團
  const place = (unit, max, score) => {
    let best = -1, bestScore = null;
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].length + unit.length > max) continue;
      const sc = score(groups[i], unit, i);
      if (best < 0 || sc < bestScore) { best = i; bestScore = sc; }
    }
    if (best < 0) { groups.push([]); best = groups.length - 1; }
    groups[best].push(...unit);
  };
  if (canForm(act, core)) {
    const max = maxOf(act);
    // 單位順序：角色多的帳號先放；接著職業人數多→少、職業名、登記順序
    const jobFreq = {};
    core.forEach(m => { jobFreq[m.job] = (jobFreq[m.job] || 0) + 1; });
    const unitSort = (a, b) =>
      b.length - a.length ||
      (jobFreq[b[0].job] || 0) - (jobFreq[a[0].job] || 0) || cmpStr(a[0].job, b[0].job) ||
      (a[0].ts || 0) - (b[0].ts || 0) || cmpStr(a[0].charId, b[0].charId);
    // 分數：同帳號成員所在的團最優先 → 同職業少（職業平均）→ 人數少 → 組序
    const score = (g, unit, i) =>
      (hasMate(g, unit) ? 0 : 1) * 1e6 +
      unit.reduce((s, m) => s + jobCount(g, m.job), 0) * 1000 +
      g.length * 10 + i;
    // 每日團：團數＝⌈人數／12⌉、各團人數平均（相差最多 1 人），每一種「想打的細項組合」都平均分散到所有團：
    //   1. 同帳號單位的組合＝旗下角色細項的聯集（依 DAILY_TAGS 順序；無細項＝空字串）
    //   2. 組合依人數多→少處理；每個組合內的人依「同帳號 → 職業平均 → 人數少的團優先」平均放到各團
    //      → 多數目標的人先平均鋪滿各團，少數目標的人也平均分到各團（不會集中在某一團造成戰力不足）
    //   例：24 人打 A+B+C、5 人只打 C → 3 團 10／10／9：每團 8 位 A+B+C，5 位 C 分成 2／2／1
    //       20 人＋4 人 → 2 團 12／12：每團 10 位 A+B+C＋2 位 C
    const tagList = dailyTagsOf(act) || [];
    const comboOf = unit => tagList.filter(tg => unit.some(m => skillsOf(m).includes(tg))).join(",");
    const combos = {};
    unitsOf(core).forEach(u => { const k = comboOf(u); const c = (combos[k] ||= { key: k, units: [], n: 0 }); c.units.push(u); c.n += u.length; });
    const tagCount = k => k ? k.split(",").length : 0;
    const order = Object.values(combos).sort((a, b) => b.n - a.n || tagCount(b.key) - tagCount(a.key) || cmpStr(a.key, b.key));
    const count = Math.ceil(core.length / max);
    const base = Math.floor(core.length / count), extra = core.length % count;
    const sizes = []; for (let i = 0; i < count; i++) { sizes.push(base + (i < extra ? 1 : 0)); groups.push([]); }
    // 在人數上限 sizes 內挑分數最低的團；都放不下（多角色帳號塞不進剩餘空位）就放人數最少的團
    const placeBalanced = unit => {
      let best = -1, bs = null;
      for (let i = 0; i < groups.length; i++) { if (groups[i].length + unit.length > sizes[i]) continue; const sc = score(groups[i], unit, i); if (best < 0 || sc < bs) { best = i; bs = sc; } }
      if (best < 0) best = groups.reduce((b, g, i) => (b < 0 || g.length < groups[b].length ? i : b), -1);
      groups[best].push(...unit);
    };
    order.forEach(c => c.units.sort(unitSort).forEach(placeBalanced));
  } else groups.push(byTs(core));
  groups = groups.map(g => g.filter(m => !m.removed));   // 拿掉幽靈（提醒後退出的人），團序不變
  const maxLate = maxOf(act);
  late.forEach(m => {
    const cand = groups.map((g, i) => i).filter(i => groups[i].length < maxLate);   // 還有空位的團
    let bi = cand.find(i => hasMate(groups[i], [m]));
    if (bi === undefined) bi = cand.reduce((b, i) => (b < 0 || groups[i].length < groups[b].length ? i : b), -1);
    if (bi < 0) { groups.push([]); bi = groups.length - 1; }
    groups[bi].push(m);
  });
  return { squads: groups.map((g, i) => [g, i]).filter(([g]) => g.length).map(([g, i]) => ({ index: i + 1, members: g, leader: leaderOf(g), complete: true, missing: [], slot: {} })), waitlist: [] };
}

// 出發時間 t（分鐘）的一群人 → 揪團物件
function splitCluster(act, members, t, dateStr, removedRegs, room, party, server) {
  const byTs = arr => arr.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0) || cmpStr(a.charId, b.charId));
  const sorted = byTs(members);
  room = room || ""; server = server || "";
  // 私人房間／單號／伺服器鍵（公開登記、舊登記沒有伺服器時為空字串 → 分伺服器前的編號與留言板不變）
  const rk = (room ? "|room:" + room : "") + (party ? "|p:" + party : "") + (server ? "|srv:" + server : "");
  const id = act + rk + "|" + toHM(t) + "|" + sorted.map(m => m.charId).sort().join(",");
  // 錨點：整群最早登記者（退出採軟刪除，退出者仍是錨點候選）→ 編號、留言板 key 創團後永不變動
  let anchor = sorted[0];
  for (const c of (removedRegs || [])) {
    if ((c.ts || 0) < (anchor.ts || 0) || ((c.ts || 0) === (anchor.ts || 0) && cmpStr(c.charId, anchor.charId) < 0)) anchor = c;
  }
  const tags = tagsOfParty(act, members);   // 本團所有成員想打的細項（聯集）
  const stable = act + rk + "|" + anchor.charId + "|" + (anchor.ts || 0);
  const { squads, waitlist } = buildSquads(act, members, t, dateStr, removedRegs, anchor);
  return {
    id, activity: act, server, room, priv: !!room, open: !!room && members.some(m => m.roomOpen), host: anchor, members: sorted, time: t, timeEnd: t, tags, party: party || "",
    opts: act === DAILY ? DAILY_TAGS[DAILY].filter(x => skillsOf(anchor).includes(x)) : [],   // 開單者勾的細項＝可選項目
    ok: canForm(act, members),
    readyMin: Math.max(0, t - READY_BEFORE_MIN), departMin: t,   // 出發前 10 分「請準備」提醒／出發時刻
    squads, waitlist, leader: squads[0].leader,
    num: String(hashStr(stable + "|" + dateStr + "|num") % 10000).padStart(4, "0"),
    chatKey: "c" + hashStr(stable + "|" + dateStr).toString(36) + hashStr(stable + "|chat").toString(36)
  };
}
export function buildParties(regs, dateStr) {
  const todays = regs.filter(r => r.date === dateStr);
  // 分堆鍵＝伺服器＋目標＋房間＋出發時間：同伺服器、同目標、同房間、同出發時間的人就是同一個揪團；私人房間（room 非空）自成一堆
  const keyOf = r => r.activity + "\u0001" + (r.room || "") + "\u0001" + r.start + "\u0001" + (r.party || "") + "\u0001" + (r.server || "");   // party＝新制每日團的單號
  const byKey = {};
  todays.filter(r => !r.removed).forEach(r => { (byKey[keyOf(r)] ||= []).push(r); });
  const removedByKey = {};
  todays.filter(r => r.removed).forEach(r => { (removedByKey[keyOf(r)] ||= []).push(r); });
  const parties = [];
  for (const key in byKey) {
    const first = byKey[key][0];
    parties.push(splitCluster(first.activity, byKey[key], toMin(first.start), dateStr, removedByKey[key] || [], first.room || "", first.party || "", first.server || ""));
  }
  return parties;
}
