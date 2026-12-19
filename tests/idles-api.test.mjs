// 掛機揪團 API 測試：用 Node 內建的 node:sqlite 執行 schema.sql，包成 D1 介面後直接呼叫 functions/api/idles.js
// 執行：node tests/idles-api.test.mjs   （需 Node 22 以上）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL, fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sqlite = new DatabaseSync(":memory:");
sqlite.exec(fs.readFileSync(path.join(root, "schema.sql"), "utf8"));
const SRV = "測試服", SRV2 = "另一服";
sqlite.exec(`INSERT INTO broadcasts (id, ts, type, message, server) VALUES ('b1', 1, '喇叭', 'x', '${SRV}'), ('b2', 1, '喇叭', 'y', '${SRV2}')`);
const DB = { prepare(sql) { let args = []; const st = () => sqlite.prepare(sql); return {
  bind(...a) { args = a.map(v => v === undefined ? null : (typeof v === "boolean" ? (v ? 1 : 0) : v)); return this; },
  async all() { return { results: st().all(...args) }; },
  async first() { return st().get(...args) ?? null; },
  async run() { st().run(...args); return { success: true }; },
}; } };
const env = { DB };
const { createSession } = await import(pathToFileURL(path.join(root, "functions/api/_auth.js")).href);
const { onRequestPost, onRequestGet, onRequestDelete, MAX_IDLES, IDLE_TTL_HOURS } = await import(pathToFileURL(path.join(root, "functions/api/idles.js")).href);
const cookieOf = async (id, member = true) => "ro_sess=" + await createSession(env, { id, name: "測試" + id, member });
const hdr = c => c ? { Cookie: c } : {};
const post = async (cookie, body) => {
  const r = await onRequestPost({ env, request: new Request("https://x/api/idles", { method: "POST", headers: hdr(cookie), body: JSON.stringify({ server: SRV, charId: "掛機俠", level: 99, job: "獵人", place: "鐘塔 3F", leader: false, ...body }) }) });
  return { status: r.status, ...(await r.json()) };
};
const get = async (cookie, server = SRV) => (await onRequestGet({ env, request: new Request("https://x/api/idles?server=" + encodeURIComponent(server), { headers: hdr(cookie) }) })).json();
const del = async (cookie, id) => (await onRequestDelete({ env, request: new Request("https://x/api/idles?id=" + id, { method: "DELETE", headers: hdr(cookie) }) })).status;

const A = await cookieOf("userA"), B = await cookieOf("userB"), N = await cookieOf("userN", false);
// 未登入／非成員
assert.equal((await post(null, {})).status, 401);
assert.equal((await post(N, {})).status, 403);
// 欄位驗證
assert.match((await post(A, { place: "  " })).error, /地點/);
assert.match((await post(A, { place: "x".repeat(31) })).error, /地點/);
assert.match((await post(A, { level: 0 })).error, /等級/);
assert.match((await post(A, { job: "超級初心者" })).error, /職業/);
assert.match((await post(A, { charId: "" })).error, /角色 ID/);
assert.match((await post(A, { server: "" })).error, /伺服器/);
assert.match((await post(A, { server: "不存在的服" })).error, /找不到/);
// 新增 → 清單看得到；只有本人的標記 mine；不回傳 discordId
const ok = await post(A, { leader: true });
assert.equal(ok.status, 200);
let list = await get(B);
assert.equal(list.items.length, 1); assert.equal(list.items[0].place, "鐘塔 3F"); assert.equal(list.items[0].leader, true);
assert.equal(list.items[0].mine, false); assert.equal((await get(A)).items[0].mine, true);
assert.ok(!("discordId" in list.items[0]), "不回傳 discordId");
assert.equal(list.ttlHours, IDLE_TTL_HOURS);
// 同帳號同伺服器同角色再登記 → 更新，不重複
const upd = await post(A, { place: "時計塔 4F", level: 100 });
assert.equal(upd.updated, true); list = await get(A);
assert.equal(list.items.length, 1); assert.equal(list.items[0].place, "時計塔 4F"); assert.equal(list.items[0].level, 100); assert.equal(list.items[0].leader, false);
// 伺服器分開
assert.equal((await post(B, { charId: "別服的人", server: SRV2 })).status, 200);
assert.equal((await get(A)).items.length, 1); assert.equal((await get(A, SRV2)).items.length, 1);
// 每帳號上限
for (let i = 1; i < MAX_IDLES; i++) assert.equal((await post(A, { charId: "分身" + i })).status, 200);
assert.match((await post(A, { charId: "爆量" })).error, /最多/);
if (IDLE_TTL_HOURS > 0) {
  // 有設保留時間：過期的不列出，新增時順手刪除
  sqlite.prepare("UPDATE idles SET ts = ? WHERE charId = ?").run(Date.now() - IDLE_TTL_HOURS * 3600e3 - 1000, "分身1");
  assert.ok(!(await get(A)).items.some(x => x.charId === "分身1"), "過期的不列出");
  assert.equal((await post(A, { charId: "補位" })).status, 200, "過期的不佔名額");
} else {
  // 不自動下架（IDLE_TTL_HOURS = 0）：再舊的登記都還在、仍佔名額，本人關閉後才空出來
  sqlite.prepare("UPDATE idles SET ts = ? WHERE charId = ?").run(Date.now() - 30 * 86400e3, "分身1");
  assert.ok((await get(A)).items.some(x => x.charId === "分身1"), "不自動下架：30 天前的登記仍列出");
  assert.match((await post(A, { charId: "補位" })).error, /最多/, "舊登記仍佔名額");
  assert.ok(sqlite.prepare("SELECT 1 FROM idles WHERE charId = ?").get("分身1"), "新增時不會刪掉舊登記");
  assert.equal(await del(A, (await get(A)).items.find(x => x.charId === "分身1").id), 200);
  assert.equal((await post(A, { charId: "補位" })).status, 200, "關閉一筆後可再登記");
}
// 關閉：只能關自己的
const mineId = (await get(A)).items.find(x => x.charId === "補位").id;
assert.equal(await del(B, mineId), 200); assert.ok((await get(A)).items.some(x => x.id === mineId), "別人關不掉");
assert.equal(await del(A, mineId), 200); assert.ok(!(await get(A)).items.some(x => x.id === mineId), "本人可關閉");
assert.equal(await del(null, mineId), 401);
// 沒帶伺服器 → 空清單
assert.equal((await get(null, "")).items.length, 0);
console.log("idles-api.test: 全部通過");
