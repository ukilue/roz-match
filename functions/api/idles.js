// /api/idles — 掛機揪團（佈告性質：不分團、不通知，只列出誰想去哪裡掛機）
//   GET    ?server= → { items:[{ id, charId, level, job, place, leader, ts, mine }], ttlHours }   不需登入；有登入時標記本人的登記
//   POST   body { server, charId, level, job, place, leader } → 新增（需登入＋公會伺服器成員）；
//          同帳號、同伺服器、同角色 ID 已有登記時改為更新（不會重複出現）
//   DELETE ?id= → 關閉本人的登記
// 自動下架（2026-12-19 起暫停）：IDLE_TTL_HOURS = 0 表示登記不會過期，只有本人按關閉才會消失。
// 改成大於 0 的小時數即恢復：查詢時過濾，新增時順手刪除過期資料。查詢絕不回傳 discordId。
import { getSession, json, needLogin, needMember } from "./_auth.js";

export const IDLE_TTL_HOURS = 0;      // 登記保留小時數；0＝不自動下架（要恢復或改長短只改這裡）
export const MAX_IDLES = 5;           // 每個帳號同時最多幾筆登記
const JOBS = ["騎士","十字軍","巫師","賢者","鐵匠","鍊金","刺客","流氓","祭司","武僧","獵人","詩人","舞孃","忍者","槍手"];
const NAME_MAX = 24, PLACE_MAX = 30;
const cutoff = (now) => IDLE_TTL_HOURS > 0 ? now - IDLE_TTL_HOURS * 3600e3 : 0;   // 早於這個時間的登記視為過期；0＝全部有效
const bad = (msg, status = 400) => json({ error: msg }, status);

const listOf = async (env, server, userId) => {
  const { results } = await env.DB
    .prepare("SELECT id, discordId, charId, level, job, place, leader, ts FROM idles WHERE server = ? AND ts > ? ORDER BY ts DESC LIMIT 500")
    .bind(server, cutoff(Date.now())).all();
  return results.map(({ discordId, ...r }) => ({ ...r, leader: !!r.leader, mine: !!(userId && discordId === userId) }));
};

export async function onRequestGet({ request, env }) {
  const server = String(new URL(request.url).searchParams.get("server") || "").trim().slice(0, 40);
  if (!server) return json({ items: [], ttlHours: IDLE_TTL_HOURS });
  const user = await getSession(request, env);
  try { return json({ items: await listOf(env, server, user && user.id), ttlHours: IDLE_TTL_HOURS }); }
  catch (e) { console.log("idles list failed:", e && e.message); return json({ items: [], ttlHours: IDLE_TTL_HOURS }); }   // 資料表尚未建立 → 空清單
}

export async function onRequestPost({ request, env }) {
  const user = await getSession(request, env);
  if (!user) return needLogin();
  if (!user.member) return needMember();
  let b; try { b = await request.json(); } catch { return bad("JSON 格式錯誤"); }
  const server = String(b.server || "").trim().slice(0, 40);
  const charId = String(b.charId || "").trim();
  const level = Number(b.level);
  const job = String(b.job || "");
  const place = String(b.place || "").trim().replace(/\s+/g, " ");
  const leader = b.leader ? 1 : 0;
  if (!server) return bad("請選擇伺服器");
  if (!charId || [...charId].length > NAME_MAX) return bad(`角色 ID 需為 1～${NAME_MAX} 字`);
  if (!Number.isInteger(level) || level < 1 || level > 120) return bad("角色等級須為 1～120");
  if (!JOBS.includes(job)) return bad("職業不正確");
  if (!place || [...place].length > PLACE_MAX) return bad(`掛機地點需為 1～${PLACE_MAX} 字`);
  const exists = await env.DB.prepare("SELECT 1 AS ok FROM broadcasts WHERE server = ? LIMIT 1").bind(server).first();
  if (!exists) return bad("找不到這個伺服器");
  const now = Date.now();
  if (IDLE_TTL_HOURS > 0) await env.DB.prepare("DELETE FROM idles WHERE ts <= ?").bind(cutoff(now)).run();   // 順手清除過期登記
  const same = await env.DB.prepare("SELECT id FROM idles WHERE discordId = ? AND server = ? AND charId = ?").bind(user.id, server, charId).first();
  if (same) {
    await env.DB.prepare("UPDATE idles SET level = ?, job = ?, place = ?, leader = ?, ts = ? WHERE id = ?").bind(level, job, place, leader, now, same.id).run();
    return json({ ok: true, updated: true, items: await listOf(env, server, user.id), ttlHours: IDLE_TTL_HOURS });
  }
  const cnt = await env.DB.prepare("SELECT COUNT(*) AS n FROM idles WHERE discordId = ?").bind(user.id).first();
  if (cnt && cnt.n >= MAX_IDLES) return bad(`每個帳號最多同時登記 ${MAX_IDLES} 個角色，請先關閉其他登記`);
  await env.DB.prepare("INSERT INTO idles (discordId, server, charId, level, job, place, leader, ts) VALUES (?,?,?,?,?,?,?,?)")
    .bind(user.id, server, charId, level, job, place, leader, now).run();
  return json({ ok: true, items: await listOf(env, server, user.id), ttlHours: IDLE_TTL_HOURS });
}

export async function onRequestDelete({ request, env }) {
  const user = await getSession(request, env);
  if (!user) return needLogin();
  const id = Number(new URL(request.url).searchParams.get("id")) || 0;
  if (!id) return bad("缺少參數");
  await env.DB.prepare("DELETE FROM idles WHERE id = ? AND discordId = ?").bind(id, user.id).run();
  return json({ ok: true });
}
