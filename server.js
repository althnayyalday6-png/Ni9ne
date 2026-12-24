'use strict';
/*
 * NI9NE — live server (v6.1)
 * - Discord OAuth2 login, admin role check, settings, orders (see README)
 * - Static files served explicitly, with a startup check and a /api/diag page
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cookieSession = require('cookie-session');

const app = express();
const PORT = process.env.PORT || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const DISCORD_API = 'https://discord.com/api/v10';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

const STATUSES = ['pending', 'paid', 'delivered', 'cancelled'];
const COUPONS = { SALEM10: 10, NI9NE20: 20 };
const MAX_RECEIPT_CHARS = 2000000;
const REQUIRED_FILES = [
  'index.html', 'orders.html', 'my-bots.html', 'checkout.html', 'admin.html', 'status.html',
  'assets/css/style.css', 'assets/js/common.js', 'assets/img/logo-ink.png', 'assets/img/logo-white.png'
];

const DEFAULT_SETTINGS = {
  products: [
    { id: 'bot-store', name: 'بوت المتاجر', desc: 'بوت شراء ذاتي كامل لسيرفرك: منتجات وكوبونات وتسليم تلقائي.', price: 15, unit: 'شهريًا', days: 30,
      features: ['منتجات غير محدودة', 'كوبونات وخصومات', 'فواتير تلقائية', 'تسليم فوري للأكواد', 'لوحة تحكم للتاجر', 'دعم ذكي للتذاكر'] },
    { id: 'bot-annual', name: 'بوت المتاجر — سنوي', desc: '12 شهرًا بخصم 20% مع أولوية في الدعم الفني.', price: 144, unit: 'سنويًا', days: 365,
      features: ['كل مزايا الشهري', 'توفير 36 ريال', 'أولوية الدعم الفني'] },
    { id: 'setup', name: 'تجهيز وإعداد', desc: 'نجهز سيرفرك ونربط البوت لك خلال 24 ساعة.', price: 80, unit: 'مرة واحدة', days: 0,
      features: ['تجهيز السيرفر', 'ربط البوت', 'تدريب على الاستخدام'] }
  ],
  payments: [
    { id: 'bank-1', label: 'تحويل بنكي — الراجحي', bank: 'مصرف الراجحي', holder: 'NI9NE — Salem', iban: 'SA0000000000000000000000', active: true }
  ]
};

app.set('trust proxy', 1);
app.use(express.json({ limit: '3mb' }));
app.use(cookieSession({
  name: 'ni9ne',
  keys: [process.env.SESSION_SECRET || 'dev-only-change-me'],
  maxAge: 7 * 24 * 3600 * 1000,
  httpOnly: true,
  sameSite: 'lax',
  secure: IS_PROD
}));

/* ---------- storage helpers ---------- */
const clone = x => JSON.parse(JSON.stringify(x));
function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}
const readOrders = () => readJSON(ORDERS_FILE, []);
const writeOrders = list => writeJSON(ORDERS_FILE, list);
function getSettings() {
  const s = readJSON(SETTINGS_FILE, null);
  return s && Array.isArray(s.products) && Array.isArray(s.payments) ? s : clone(DEFAULT_SETTINGS);
}
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/* ---------- settings validation ---------- */
function validateSettings(input, current) {
  if (!input || !Array.isArray(input.products) || !Array.isArray(input.payments)) return { error: 'بيانات غير صحيحة' };

  const products = [];
  for (const base of current.products) {
    const p = input.products.find(x => x && x.id === base.id);
    if (!p) return { error: 'لا يمكن حذف منتج من الإعدادات' };
    const price = Number(p.price);
    if (!(price > 0 && price <= 100000)) return { error: `سعر "${base.name}" غير صحيح` };
    const name = str(p.name, 60);
    if (!name) return { error: 'اسم المنتج مطلوب' };
    const features = (Array.isArray(p.features) ? p.features : []).map(f => str(f, 80)).filter(Boolean).slice(0, 12);
    products.push({
      id: base.id, name, desc: str(p.desc, 200), price,
      unit: str(p.unit, 30),
      days: Math.max(0, Math.min(3650, Math.round(Number(p.days) || 0))),
      features
    });
  }

  const payments = [];
  for (const m of input.payments.slice(0, 8)) {
    if (!m) continue;
    const label = str(m.label, 60);
    if (!label) return { error: 'اسم طريقة الدفع مطلوب' };
    const iban = str(m.iban, 40).replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z0-9]{8,34}$/.test(iban)) return { error: `الآيبان غير صحيح في "${label}"` };
    payments.push({
      id: str(m.id, 40) || 'pay-' + crypto.randomBytes(3).toString('hex'),
      label, bank: str(m.bank, 60), holder: str(m.holder, 60), iban,
      active: m.active === true
    });
  }
  if (!payments.some(p => p.active)) return { error: 'فعّل طريقة دفع واحدة على الأقل' };
  return { value: { products, payments } };
}

/* ---------- Discord role check (cached 5 min) ---------- */
const roleCache = new Map();
async function isAdmin(userId) {
  const hit = roleCache.get(userId);
  if (hit && Date.now() - hit.t < 5 * 60 * 1000) return hit.v;
  let v = false;
  try {
    const r = await fetch(`${DISCORD_API}/guilds/${process.env.DISCORD_GUILD_ID}/members/${userId}`, {
      headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` }
    });
    if (r.ok) {
      const m = await r.json();
      v = Array.isArray(m.roles) && m.roles.includes(process.env.DISCORD_ADMIN_ROLE_ID);
    }
  } catch (e) { v = false; }
  roleCache.set(userId, { v, t: Date.now() });
  return v;
}
async function requireAdmin(req, res, next) {
  const u = req.session && req.session.user;
  if (!u) return res.status(401).json({ error: 'سجّل دخولك أولًا' });
  if (!(await isAdmin(u.id))) return res.status(403).json({ error: 'غير مصرح' });
  next();
}
function requireLogin(req, res, next) {
  if (!req.session || !req.session.user) return res.status(401).json({ error: 'سجّل دخولك أولًا' });
  next();
}

/* ---------- diagnostics (no secrets) ---------- */
function assetReport() {
  return REQUIRED_FILES.map(f => {
    const full = path.join(PUBLIC_DIR, f);
    const ok = fs.existsSync(full);
    return { file: f, exists: ok, bytes: ok ? fs.statSync(full).size : 0 };
  });
}
app.get('/api/diag', (req, res) => {
  const report = assetReport();
  res.json({
    ok: report.every(r => r.exists),
    publicDir: PUBLIC_DIR,
    files: report,
    env: {
      discordConfigured: ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_REDIRECT_URI', 'DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'DISCORD_ADMIN_ROLE_ID']
        .every(k => !!process.env[k])
    }
  });
});

/* ---------- health & public data ---------- */
app.get('/api/health', (req, res) => res.json({ ok: true }));

app.get('/api/settings', (req, res) => {
  const s = getSettings();
  res.json({ products: s.products, payments: s.payments.filter(p => p.active) });
});
app.get('/api/products', (req, res) => res.json(getSettings().products));

app.post('/api/coupons/check', (req, res) => {
  const code = str(req.body.code, 20).toUpperCase();
  const pct = COUPONS[code] || 0;
  res.json({ valid: pct > 0, pct });
});

/* ---------- Discord OAuth2 ---------- */
app.get('/auth/discord', (req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  req.session.state = state;
  const params = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    redirect_uri: process.env.DISCORD_REDIRECT_URI,
    response_type: 'code',
    scope: 'identify',
    state
  });
  res.redirect('https://discord.com/oauth2/authorize?' + params.toString());
});

app.get('/auth/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    if (!code || !state || state !== req.session.state) return res.status(400).send('Invalid login state. Try again.');

    const tokenRes = await fetch(`${DISCORD_API}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.DISCORD_CLIENT_ID,
        client_secret: process.env.DISCORD_CLIENT_SECRET,
        grant_type: 'authorization_code',
        code,
        redirect_uri: process.env.DISCORD_REDIRECT_URI
      })
    });
    if (!tokenRes.ok) return res.status(502).send('Discord token exchange failed.');
    const { access_token } = await tokenRes.json();

    const meRes = await fetch(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bearer ${access_token}` } });
    if (!meRes.ok) return res.status(502).send('Could not read Discord profile.');
    const u = await meRes.json();

    req.session.user = {
      id: u.id,
      username: u.global_name || u.username,
      handle: '@' + u.username,
      avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128` : null
    };
    req.session.state = null;
    res.redirect('/');
  } catch (e) {
    console.error(e);
    res.status(500).send('Login failed.');
  }
});

app.post('/auth/logout', (req, res) => {
  req.session = null;
  res.json({ ok: true });
});

app.get('/api/me', async (req, res) => {
  const u = req.session && req.session.user;
  if (!u) return res.json({ loggedIn: false });
  res.json({ loggedIn: true, user: { ...u, isAdmin: await isAdmin(u.id) } });
});

/* ---------- orders (customer) ---------- */
app.post('/api/orders', requireLogin, (req, res) => {
  const st = getSettings();
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (!items.length || items.length > 20) return res.status(400).json({ error: 'السلة فارغة' });

  const priced = [];
  for (const it of items) {
    const p = st.products.find(x => x.id === it.id);
    const qty = Number.parseInt(it.qty, 10);
    if (!p || !Number.isInteger(qty) || qty < 1 || qty > 10) return res.status(400).json({ error: 'عنصر غير صالح في السلة' });
    priced.push({ id: p.id, name: p.name, price: p.price, qty, days: p.days });
  }

  const pay = req.body.payment || {};
  const method = st.payments.find(m => m.id === pay.methodId && m.active);
  if (!method) return res.status(400).json({ error: 'اختر طريقة دفع صحيحة' });
  const senderName = str(pay.senderName, 60);
  if (senderName.length < 2) return res.status(400).json({ error: 'اكتب اسم المحوّل' });
  const receipt = typeof pay.receipt === 'string' ? pay.receipt : '';
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(receipt)) return res.status(400).json({ error: 'أرفق صورة إيصال التحويل' });
  if (receipt.length > MAX_RECEIPT_CHARS) return res.status(400).json({ error: 'حجم صورة الإيصال كبير' });

  let code = null;
  let pct = 0;
  if (req.body.coupon) {
    code = str(String(req.body.coupon), 20).toUpperCase();
    if (!COUPONS[code]) return res.status(400).json({ error: 'كود الخصم غير صحيح' });
    pct = COUPONS[code];
  }

  const subtotal = priced.reduce((s, i) => s + i.price * i.qty, 0);
  const discount = Math.round(subtotal * pct / 100);
  const u = req.session.user;
  const order = {
    id: 'NI' + crypto.randomBytes(3).toString('hex').toUpperCase(),
    userId: u.id,
    username: u.username,
    items: priced,
    subtotal,
    discount,
    coupon: code,
    total: subtotal - discount,
    payment: { methodId: method.id, label: method.label, bank: method.bank, iban: method.iban, senderName, receipt },
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  const all = readOrders();
  all.unshift(order);
  writeOrders(all);
  res.status(201).json(order);
});

app.get('/api/orders/mine', requireLogin, (req, res) => {
  const uid = req.session.user.id;
  res.json(readOrders().filter(o => o.userId === uid));
});

/* ---------- admin ---------- */
app.get('/api/admin/orders', requireAdmin, (req, res) => res.json(readOrders()));

app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
  const { status } = req.body;
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'حالة غير صحيحة' });
  const all = readOrders();
  const o = all.find(x => x.id === req.params.id);
  if (!o) return res.status(404).json({ error: 'الطلب غير موجود' });
  o.status = status;
  o.updatedAt = new Date().toISOString();
  writeOrders(all);
  res.json(o);
});

app.get('/api/admin/settings', requireAdmin, (req, res) => res.json(getSettings()));

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const result = validateSettings(req.body, getSettings());
  if (result.error) return res.status(400).json({ error: result.error });
  writeJSON(SETTINGS_FILE, result.value);
  res.json(result.value);
});

/* ---------- static site ---------- */
// Assets are served explicitly so a missing file is a real 404, never the HTML page.
app.use('/assets', express.static(path.join(PUBLIC_DIR, 'assets'), {
  fallthrough: false,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.css')) res.setHeader('Content-Type', 'text/css; charset=utf-8');
    if (filePath.endsWith('.js')) res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  }
}));
app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));

app.use((err, req, res, next) => {
  if (err && err.statusCode === 404) return res.status(404).send('Not found: ' + req.path);
  next(err);
});

app.use((req, res) => {
  if (path.extname(req.path)) return res.status(404).send('Not found: ' + req.path);
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

/* ---------- startup check ---------- */
const missingFiles = assetReport().filter(r => !r.exists).map(r => r.file);
if (missingFiles.length) console.error('MISSING FILES in public/:', missingFiles.join(', '));
const missingEnv = ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET', 'DISCORD_REDIRECT_URI', 'DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'DISCORD_ADMIN_ROLE_ID']
  .filter(k => !process.env[k]);
if (missingEnv.length) console.warn('Missing env vars (login/admin will not work):', missingEnv.join(', '));

module.exports = { app, validateSettings, DEFAULT_SETTINGS };

if (require.main === module) {
  app.listen(PORT, () => console.log(`NI9NE live server on port ${PORT}`));
}
