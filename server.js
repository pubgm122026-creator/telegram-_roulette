const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = Number(process.env.PORT || 3000);
const BOT_TOKEN = process.env.BOT_TOKEN || "";
const ADMIN_TELEGRAM_ID = String(process.env.ADMIN_TELEGRAM_ID || "");
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "database.json");

const defaultPrizes = [
  { id: "full6", name: "FULL 6", icon: "🦾", enabled: true, weight: 5, stock: 10, exchangeCost: 1200 },
  { id: "weapon", name: "Оружие", icon: "🔫", enabled: true, weight: 10, stock: 20, exchangeCost: 700 },
  { id: "uc60", name: "60 UC", icon: "🪙", enabled: true, weight: 12, stock: 30, exchangeCost: 600 },
  { id: "butterfly", name: "Нож-бабочка", icon: "🔪", enabled: true, weight: 3, stock: 5, exchangeCost: 2000 },
  { id: "helmet", name: "Шлем", icon: "🪖", enabled: true, weight: 15, stock: 30, exchangeCost: 350 },
  { id: "armor", name: "Броня", icon: "🛡️", enabled: true, weight: 15, stock: 30, exchangeCost: 350 },
  { id: "backpack", name: "Рюкзак", icon: "🎒", enabled: true, weight: 15, stock: 30, exchangeCost: 300 },
  { id: "coins", name: "100 монет", icon: "🪙", enabled: true, weight: 25, stock: -1, exchangeCost: 0 }
];

function freshDb() {
  return { users: {}, prizes: defaultPrizes, wins: [], settings: { dailyLimit: 10, freeSpins: 2, paidSpinCost: 100 } };
}
function loadDb() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
      const db = freshDb(); fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2)); return db;
    }
    const db = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return { ...freshDb(), ...db, users: db.users || {}, prizes: Array.isArray(db.prizes) ? db.prizes : defaultPrizes };
  } catch (e) {
    console.error("Database read error:", e.message);
    return freshDb();
  }
}
let db = loadDb();
function saveDb() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const temp = DATA_FILE + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(db, null, 2));
  fs.renameSync(temp, DATA_FILE);
}
function bishkekDay() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bishkek", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function validateInitData(initData) {
  if (!BOT_TOKEN) return { ok: false, reason: "BOT_TOKEN is not configured" };
  if (!initData) return { ok: false, reason: "Telegram initData is missing" };
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return { ok: false, reason: "Telegram hash is missing" };
  params.delete("hash");
  const dataCheck = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k,v]) => `${k}=${v}`).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const calculated = crypto.createHmac("sha256", secret).update(dataCheck).digest("hex");
  const a = Buffer.from(calculated, "hex"), b = Buffer.from(hash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, reason: "Telegram signature is invalid" };
  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Date.now()/1000 - authDate > 86400) return { ok: false, reason: "Telegram session expired" };
  let user;
  try { user = JSON.parse(params.get("user") || "{}"); } catch { return { ok: false, reason: "Invalid Telegram user" }; }
  if (!user.id) return { ok: false, reason: "Telegram user ID is missing" };
  return { ok: true, user };
}
function getIdentity(req) {
  const initData = req.get("x-telegram-init-data") || "";
  const verified = validateInitData(initData);
  if (verified.ok) return { id: String(verified.user.id), firstName: verified.user.first_name || "Игрок", username: verified.user.username || "" };
  if (!BOT_TOKEN && process.env.NODE_ENV !== "production") {
    const id = String(req.get("x-demo-user") || "demo-10001");
    return { id, firstName: "Тестовый игрок", username: "demo" };
  }
  return null;
}
function ensureUser(identity) {
  if (!db.users[identity.id]) db.users[identity.id] = { id: identity.id, firstName: identity.firstName, username: identity.username, coins: 2850, day: bishkekDay(), spins: 0, inventory: [], history: [] };
  const user = db.users[identity.id];
  if (user.day !== bishkekDay()) { user.day = bishkekDay(); user.spins = 0; }
  user.firstName = identity.firstName || user.firstName;
  user.username = identity.username || user.username;
  return user;
}
function auth(req, res, next) {
  const identity = getIdentity(req);
  if (!identity) return res.status(401).json({ error: "Откройте приложение через Telegram-бота. Проверьте BOT_TOKEN и Mini App URL." });
  req.identity = identity; req.user = ensureUser(identity); next();
}
function isAdmin(req) { return ADMIN_TELEGRAM_ID && req.identity.id === ADMIN_TELEGRAM_ID; }
function weightedPrize() {
  const available = db.prizes.filter(p => p.enabled && (p.stock === -1 || p.stock > 0) && p.weight > 0);
  const total = available.reduce((s,p) => s + p.weight, 0);
  if (!total) return null;
  let n = Math.random() * total;
  for (const p of available) { n -= p.weight; if (n <= 0) return p; }
  return available[available.length - 1];
}
app.get("/health", (_req,res) => res.json({ ok: true, service: "elite-force-roulette", time: new Date().toISOString() }));
app.get("/api/me", auth, (req,res) => {
  saveDb();
  res.json({ user: { id: req.user.id, firstName: req.user.firstName, username: req.user.username, coins: req.user.coins, spins: req.user.spins, dailyLimit: db.settings.dailyLimit, freeSpins: db.settings.freeSpins, paidSpinCost: db.settings.paidSpinCost }, prizes: db.prizes.filter(p => p.enabled).map(({id,name,icon,stock,exchangeCost}) => ({id,name,icon,stock,exchangeCost})), wins: db.wins.slice(0,12).map(w => ({...w, player: w.userId === req.user.id ? "Вы" : "Игрок***"})) });
});
app.post("/api/spin", auth, (req,res) => {
  const user = req.user, settings = db.settings;
  if (user.spins >= settings.dailyLimit) return res.status(400).json({ error: "Дневной лимит прокруток исчерпан." });
  const cost = user.spins < settings.freeSpins ? 0 : settings.paidSpinCost;
  if (user.coins < cost) return res.status(400).json({ error: "Недостаточно монет." });
  const prize = weightedPrize();
  if (!prize) return res.status(503).json({ error: "Сейчас нет доступных призов." });
  user.coins -= cost; user.spins += 1;
  if (prize.stock > 0) prize.stock -= 1;
  const win = { id: crypto.randomUUID(), userId: user.id, prizeId: prize.id, prizeName: prize.name, icon: prize.icon, createdAt: new Date().toISOString() };
  user.inventory.unshift({ ...win, status: "Ожидает выдачи" });
  user.history.unshift(win); db.wins.unshift(win); db.wins = db.wins.slice(0,100);
  if (prize.id === "coins") user.coins += 100;
  saveDb();
  res.json({ win: { name: prize.name, icon: prize.icon }, coins: user.coins, spins: user.spins, dailyLimit: settings.dailyLimit, cost });
});
app.get("/api/inventory", auth, (req,res) => res.json({ inventory: req.user.inventory || [] }));
app.get("/api/admin", auth, (req,res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "Доступ запрещён." });
  res.json({ prizes: db.prizes, settings: db.settings, usersCount: Object.keys(db.users).length, recentWins: db.wins.slice(0,50) });
});
app.patch("/api/admin/prizes/:id", auth, (req,res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "Доступ запрещён." });
  const p = db.prizes.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: "Приз не найден." });
  for (const key of ["enabled","weight","stock","exchangeCost","name","icon"]) if (req.body[key] !== undefined) p[key] = req.body[key];
  saveDb(); res.json({ ok: true, prize: p });
});
app.patch("/api/admin/settings", auth, (req,res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "Доступ запрещён." });
  for (const key of ["dailyLimit","freeSpins","paidSpinCost"]) if (Number.isFinite(Number(req.body[key]))) db.settings[key] = Number(req.body[key]);
  saveDb(); res.json({ ok: true, settings: db.settings });
});
app.get("*", (_req,res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, () => console.log(`Elite Force Roulette listening on ${PORT}`));
