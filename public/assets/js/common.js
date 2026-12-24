/*
 * NI9NE — shared client (v6)
 * LIVE: /api/me answers with JSON (Render server). Real Discord login, orders and settings on the server.
 * DEMO: no server (static hosting or a local file). Login, orders and settings are kept in this browser.
 */
(function () {
  'use strict';

  /* ---------- default settings (same as server.js) ---------- */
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
  const DEMO_COUPONS = { SALEM10: 10, NI9NE20: 20 };
  const DEMO_USER = { id: 'demo-9i', username: 'SALEM', handle: '@9i.o1', avatar: null };
  const STATUS_AR = { pending: 'قيد المراجعة', paid: 'تم الدفع', delivered: 'تم التسليم', cancelled: 'ملغي' };
  const STEP_AR = ['قيد المراجعة', 'تم الدفع', 'تم التسليم'];

  // Live state shared with every page. Arrays are mutated in place so references stay valid.
  const PRODUCTS = [];
  const PAYMENTS = [];
  function applySettings(s) {
    PRODUCTS.splice(0, PRODUCTS.length, ...s.products);
    PAYMENTS.splice(0, PAYMENTS.length, ...s.payments.filter(p => p.active));
  }
  applySettings(DEFAULT_SETTINGS);

  const S = { mode: 'demo', user: null, active: '' };

  /* ---------- storage with an in-memory fallback (works even when localStorage is blocked) ---------- */
  const mem = {};
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return k in mem ? mem[k] : null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { mem[k] = v; } }
  };
  const load = (k, d) => { try { const v = store.get('ni9ne_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
  const save = (k, v) => {
    const text = JSON.stringify(v);
    try { localStorage.setItem('ni9ne_' + k, text); }
    catch (e) {
      mem['ni9ne_' + k] = text;
      if (String(k).startsWith('orders')) throw new Error('مساحة المتصفح ممتلئة، جرّب صورة إيصال أصغر');
    }
  };

  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sar = n => Number(n).toLocaleString('en') + ' ر.س';

  const P = {
    cart:   '<path d="M6 7h12l-1 13H7L6 7z"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/>',
    moon:   '<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>',
    sun:    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    chev:   '<path d="M6 9l6 6 6-6"/>',
    out:    '<path d="M9 21H5V3h4M16 17l5-5-5-5M21 12H9"/>',
    close:  '<path d="M6 6l12 12M18 6L6 18"/>',
    plus:   '<path d="M12 5v14M5 12h14"/>',
    minus:  '<path d="M5 12h14"/>',
    trash:  '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    grid:   '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
    server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    rcpt:   '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    renew:  '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2"/><path d="M20 4v5h-5M4 20v-5h5"/>',
    tag:    '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
    check:  '<path d="M5 12l5 5 9-10"/>',
    dc:     '<path d="M20.3 4.4A18 18 0 0 0 15.8 3l-.6 1.2a16 16 0 0 0-6.4 0L8.2 3a18 18 0 0 0-4.5 1.4C.9 8.6.2 12.7.5 16.7a18 18 0 0 0 5.5 2.8l1.2-1.9a11 11 0 0 1-1.8-.9l.4-.3a12.8 12.8 0 0 0 10.9 0l.4.3c-.6.3-1.2.6-1.8.9l1.2 1.9a18 18 0 0 0 5.5-2.8c.5-4.6-.8-8.6-3.1-12.3z"/>'
  };
  const svg = (p, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const LOGO = '<span class="lg"><img class="lg-i" src="assets/img/logo-ink.png" alt="NI9NE"><img class="lg-w" src="assets/img/logo-white.png" alt=""></span>';

  function validateSettings(s) {
    if (!s || !Array.isArray(s.products) || !Array.isArray(s.payments)) return 'بيانات غير صحيحة';
    for (const p of s.products) {
      if (!(Number(p.price) > 0)) return 'أدخل سعرًا صحيحًا لكل منتج';
      if (!String(p.name || '').trim()) return 'اسم المنتج مطلوب';
    }
    for (const m of s.payments) {
      if (!String(m.label || '').trim()) return 'اسم طريقة الدفع مطلوب';
      if (!/^[A-Z0-9]{8,34}$/.test(String(m.iban || '').replace(/\s+/g, '').toUpperCase())) return 'الآيبان غير صحيح في ' + (m.label || 'طريقة دفع');
    }
    if (!s.payments.some(m => m.active)) return 'فعّل طريقة دفع واحدة على الأقل';
    return null;
  }

  /* ---------- API (live or demo) ---------- */
  const api = {
    async detect() {
      try {
        const r = await fetch('/api/me', { credentials: 'same-origin' });
        const type = r.headers.get('content-type') || '';
        if (r.ok && type.includes('application/json')) {
          const d = await r.json();
          S.mode = 'live';
          S.user = d.loggedIn ? d.user : null;
          return;
        }
      } catch (e) { /* no server */ }
      S.mode = 'demo';
      S.user = load('demo_user', DEMO_USER);
      if (S.user) S.user.isAdmin = true;
    },
    async request(method, url, body) {
      const r = await fetch(url, {
        method, credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || 'حدث خطأ');
      return data;
    },
    async loadSettings() {
      if (S.mode === 'live') {
        try { applySettings(await this.request('GET', '/api/settings')); return; } catch (e) { /* fall back */ }
      }
      applySettings(load('settings', DEFAULT_SETTINGS));
    },
    async adminGetSettings() {
      if (S.mode === 'live') return this.request('GET', '/api/admin/settings');
      return load('settings', DEFAULT_SETTINGS);
    },
    async adminSaveSettings(next) {
      const err = validateSettings(next);
      if (err) throw new Error(err);
      if (S.mode === 'live') {
        const saved = await this.request('PUT', '/api/admin/settings', next);
        applySettings(saved);
        return saved;
      }
      const clean = {
        products: next.products.map(p => ({ ...p, price: Number(p.price), days: Math.max(0, Math.round(Number(p.days) || 0)) })),
        payments: next.payments.map(m => ({
          ...m,
          id: m.id || 'pay-' + Date.now().toString(36),
          iban: String(m.iban).replace(/\s+/g, '').toUpperCase()
        }))
      };
      save('settings', clean);
      applySettings(clean);
      return clean;
    },
    async checkCoupon(code) {
      if (S.mode === 'live') return this.request('POST', '/api/coupons/check', { code });
      const pct = DEMO_COUPONS[code] || 0;
      return { valid: pct > 0, pct };
    },
    async createOrder(items, coupon, payment) {
      if (S.mode === 'live') {
        return this.request('POST', '/api/orders', { items, coupon: coupon ? coupon.code : null, payment });
      }
      if (!S.user) throw new Error('سجّل دخولك أولًا');
      const method = PAYMENTS.find(m => m.id === payment.methodId);
      if (!method) throw new Error('اختر طريقة دفع صحيحة');
      const sender = String(payment.senderName || '').trim();
      if (sender.length < 2) throw new Error('اكتب اسم المحوّل');
      if (!/^data:image\/(png|jpeg|webp);base64,/.test(payment.receipt || '')) throw new Error('أرفق صورة إيصال التحويل');
      const lines = items.map(i => {
        const p = PRODUCTS.find(x => x.id === i.id);
        if (!p) throw new Error('عنصر غير صالح في السلة');
        return { id: p.id, name: p.name, price: p.price, qty: i.qty, days: p.days };
      });
      const subtotal = lines.reduce((s, i) => s + i.price * i.qty, 0);
      const pct = coupon && DEMO_COUPONS[coupon.code] ? DEMO_COUPONS[coupon.code] : 0;
      const discount = Math.round(subtotal * pct / 100);
      const o = {
        id: 'NI' + Date.now().toString(36).toUpperCase().slice(-6),
        userId: S.user.id, username: S.user.username, items: lines,
        subtotal, discount, coupon: pct ? coupon.code : null, total: subtotal - discount,
        payment: { methodId: method.id, label: method.label, bank: method.bank, iban: method.iban, senderName: sender, receipt: payment.receipt },
        status: 'pending', createdAt: new Date().toISOString()
      };
      const orders = load('orders', []);
      orders.unshift(o);
      save('orders', orders);
      return o;
    },
    async myOrders() {
      if (S.mode === 'live') return this.request('GET', '/api/orders/mine');
      return load('orders', []).filter(o => S.user && o.userId === S.user.id);
    },
    async allOrders() {
      if (S.mode === 'live') return this.request('GET', '/api/admin/orders');
      return load('orders', []);
    },
    async updateOrder(id, status) {
      if (S.mode === 'live') return this.request('PATCH', '/api/admin/orders/' + id, { status });
      const orders = load('orders', []);
      const o = orders.find(x => x.id === id);
      if (o) { o.status = status; o.updatedAt = new Date().toISOString(); save('orders', orders); }
      return o;
    }
  };

  /* ---------- cart & coupon ---------- */
  const cart = {
    items() { return load('cart', []); },
    coupon() { return load('coupon', null); },          // { code, pct } or null
    setCoupon(c) { save('coupon', c); renderCart(); },
    save(list) { save('cart', list); renderCart(); },
    add(id) {
      const list = this.items();
      const f = list.find(i => i.id === id);
      if (f) f.qty = Math.min(f.qty + 1, 10); else list.push({ id, qty: 1 });
      this.save(list);
      // The drawer opens right away so the user sees the item was added,
      // and "متابعة للدفع" leads to the payment page.
      openCart(true);
      toast('تمت الإضافة إلى السلة');
    },
    qty(id, d) {
      const list = this.items();
      const f = list.find(i => i.id === id);
      if (!f) return;
      f.qty = Math.min(Math.max(f.qty + d, 0), 10);
      this.save(list.filter(i => i.qty > 0));
    },
    remove(id) { this.save(this.items().filter(i => i.id !== id)); },
    clear() { save('coupon', null); this.save([]); },
    count() { return this.items().reduce((s, i) => s + i.qty, 0); },
    subtotal() {
      return this.items().reduce((s, i) => {
        const p = PRODUCTS.find(x => x.id === i.id);
        return s + (p ? p.price * i.qty : 0);
      }, 0);
    },
    discount() {
      const c = this.coupon();
      return c ? Math.round(this.subtotal() * c.pct / 100) : 0;
    },
    total() { return this.subtotal() - this.discount(); }
  };

  /* ---------- subscriptions derived from paid/delivered bot orders ---------- */
  function subscriptionsOf(orders) {
    const now = Date.now();
    const out = [];
    orders.forEach(o => {
      if (!['paid', 'delivered'].includes(o.status)) return;
      const start = new Date(o.updatedAt || o.createdAt).getTime();
      o.items.forEach(it => {
        if (!String(it.id).startsWith('bot-')) return;
        const p = PRODUCTS.find(x => x.id === it.id);
        const days = (p && p.days) || (it.id === 'bot-annual' ? 365 : 30);
        for (let k = 0; k < it.qty; k++) {
          const expires = start + days * 864e5;
          const left = Math.ceil((expires - now) / 864e5);
          out.push({
            orderId: o.id, id: it.id, name: it.name,
            plan: days >= 365 ? 'سنوي' : 'شهري',
            days, expires: new Date(expires), left,
            pct: Math.max(0, Math.min(100, Math.round(left / days * 100))),
            status: left <= 0 ? 'expired' : left <= 5 ? 'soon' : 'active'
          });
        }
      });
    });
    return out;
  }

  /* ---------- UI pieces ---------- */
  function avatarHTML(u, cls) {
    const inner = u.avatar ? `<img src="${esc(u.avatar)}" alt="">` : esc((u.username || '?').charAt(0).toUpperCase());
    return `<i class="${cls}">${inner}</i>`;
  }
  function tile(href, icon, title, sub) {
    return `<a class="tile" href="${href}">${svg(icon)}<b>${title}</b><small>${sub}</small></a>`;
  }

  function headerHTML() {
    const u = S.user;
    const links = [
      ['index.html', 'الرئيسية', 'home'],
      ['index.html#features', 'المميزات', 'features'],
      ['index.html#bot', 'بوت المتاجر', 'bot'],
      ['status.html', 'الحالة', 'status']
    ];
    const nav = links.map(([h, t, k]) => `<a href="${h}" class="${k === S.active ? 'on' : ''}">${t}</a>`).join('');
    const isDark = document.documentElement.classList.contains('dark');

    let auth;
    if (!u) {
      auth = `<button class="gbtn dc" data-action="login">${svg(P.dc, 'dc-ico')}<span>ربط ديسكورد</span></button>`;
    } else {
      auth = `
        <div class="profile" id="profile">
          <button class="gbtn pill" data-action="menu">${avatarHTML(u, 'av')}<b>${esc(u.username)}</b>${svg(P.chev, 'chev')}</button>
          <div class="menu">
            <div class="mhead">${avatarHTML(u, 'av big')}<div><b>${esc(u.username)}</b><small>${esc(u.handle || '')}</small></div></div>
            <div class="tiles">
              ${u.isAdmin ? tile('admin.html', P.grid, 'لوحة الإدارة', 'الأسعار والدفع والطلبات') : ''}
              ${tile('orders.html', P.rcpt, 'طلباتي', 'الفواتير والحالة')}
              ${tile('my-bots.html', P.server, 'بوتاتي', 'اشتراكاتك النشطة')}
              ${tile('my-bots.html#renew', P.renew, 'التجديد', 'مدد اشتراكك')}
            </div>
            <button class="mrow out" data-action="logout" style="width:100%">${svg(P.out)}<span>تسجيل خروج</span></button>
          </div>
        </div>`;
    }

    return `
      <header class="top"><div class="bar">
        <a class="logo" href="index.html">${LOGO}<span class="lt">NI9NE<small>PLATFORM</small></span></a>
        <nav>${nav}</nav>
        <div class="acts">
          <button class="gbtn ico" data-action="cart" aria-label="السلة">${svg(P.cart)}<span class="cnt" id="cnt"></span></button>
          <button class="tsw" data-action="theme" aria-label="تبديل الوضع" title="تبديل الوضع"><span class="knob">${svg(P.sun)}${svg(P.moon)}</span></button>
          ${auth}
        </div>
      </div></header>`;
  }

  function footerHTML() {
    return `
      <footer>
        <div class="wrap">
          <div class="fg">
            <div class="fbrand">
              <a class="logo" href="index.html">${LOGO}<span class="lt">NI9NE</span></a>
              <p>منصة عربية لإدارة بوتات ديسكورد للمتاجر الرقمية.</p>
            </div>
            <div><h4>المنتج</h4><ul><li><a href="index.html#bot">بوت المتاجر</a></li><li><a href="index.html#features">المميزات</a></li></ul></div>
            <div><h4>المنصة</h4><ul><li><a href="status.html">حالة الخدمات</a></li><li><a href="orders.html">طلباتي</a></li><li><a href="my-bots.html">بوتاتي</a></li></ul></div>
            <div><h4>قانوني</h4><ul><li><a href="terms.html">الشروط والأحكام</a></li><li><a href="privacy.html">سياسة الخصوصية</a></li></ul></div>
          </div>
          <div class="fbot"><span>© ${new Date().getFullYear()} NI9NE</span><span>Created by <b>Salem</b></span></div>
        </div>
      </footer>`;
  }

  function drawerHTML() {
    return `
      <div class="scrim cart" data-action="cart-close"></div>
      <aside class="drawer" aria-label="سلة المشتريات">
        <div class="dh">
          <div><b>سلة المشتريات</b><small id="dcount"></small></div>
          <button class="gbtn ico" data-action="cart-close" aria-label="إغلاق">${svg(P.close)}</button>
        </div>
        <div class="dl" id="dlist"></div>
        <div class="df">
          <div id="dCpn"></div>
          <div class="sumbox">
            <div class="trow"><span>المجموع الفرعي</span><b id="dsub">0 ر.س</b></div>
            <div class="trow disc" id="drow" style="display:none"><span>الخصم</span><b id="ddisc">0 ر.س</b></div>
            <div class="tot"><span>الإجمالي</span><b id="dtot">0 ر.س</b></div>
          </div>
          <button class="gbtn solid big" id="dcheckout" data-action="checkout" style="width:100%">متابعة للدفع</button>
          <p class="fine">بعد الدفع بالتحويل البنكي يراجع فريقنا الإيصال ويتم تفعيل بوتك.</p>
        </div>
      </aside>`;
  }

  function couponBoxHTML() {
    const c = cart.coupon();
    if (c) {
      return `<div class="cchip">
        <div><small>كود الخصم مُفعّل</small><b>${esc(c.code)}</b> <span class="pct">خصم ${c.pct}%</span></div>
        <button class="gbtn sm" data-action="remove-coupon">إزالة</button>
      </div>`;
    }
    return `<div class="cpnbox">
      <label>هل عندك كود خصم؟</label>
      <div class="cpn"><input placeholder="اكتب الكود هنا" maxlength="20" autocomplete="off"><button class="gbtn p" data-action="apply-coupon">تطبيق</button></div>
    </div>`;
  }

  function openCart(open) {
    document.body.classList.toggle('cart-open', open);
    if (open) renderCart();
  }

  function renderCart() {
    const items = cart.items();
    const list = $('#dlist');
    if (list) {
      list.innerHTML = items.length
        ? items.map(i => {
            const p = PRODUCTS.find(x => x.id === i.id);
            if (!p) return '';
            return `
              <div class="ci">
                <div><b>${esc(p.name)}</b><small>${sar(p.price)} × ${i.qty}</small></div>
                <div class="qc">
                  <button class="gbtn ico" data-action="qty" data-id="${p.id}" data-d="-1" aria-label="إنقاص">${svg(P.minus)}</button>
                  <span>${i.qty}</span>
                  <button class="gbtn ico" data-action="qty" data-id="${p.id}" data-d="1" aria-label="زيادة">${svg(P.plus)}</button>
                  <button class="gbtn ico" data-action="rm" data-id="${p.id}" aria-label="حذف">${svg(P.trash)}</button>
                </div>
              </div>`;
          }).join('')
        : '<div class="empty"><div class="em-ico">' + svg(P.cart) + '</div><b>السلة فارغة</b><small>أضف بوتك من الصفحة الرئيسية</small></div>';
    }
    const cb = $('#dCpn');
    if (cb) cb.innerHTML = items.length ? couponBoxHTML() : '';
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set('#dsub', sar(cart.subtotal()));
    set('#ddisc', '− ' + sar(cart.discount()));
    set('#dtot', sar(cart.total()));
    set('#dcount', items.length ? cart.count() + ' عنصر' : '');
    const drow = $('#drow');
    if (drow) drow.style.display = cart.discount() > 0 ? 'flex' : 'none';
    const co = $('#dcheckout');
    if (co) co.disabled = !items.length;
    updateCount();
    document.dispatchEvent(new Event('cart:change'));
  }

  function updateCount() {
    const c = $('#cnt');
    if (c) { const n = cart.count(); c.textContent = n ? n : ''; }
  }

  let toastTimer;
  function toast(msg) {
    let t = $('#toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function openImage(src) {
    const ov = document.createElement('div');
    ov.className = 'imgov';
    ov.innerHTML = `<button class="gbtn ico imgx" aria-label="إغلاق">${svg(P.close)}</button><img src="${src}" alt="">`;
    ov.addEventListener('click', () => ov.remove());
    document.body.appendChild(ov);
  }

  function rerenderHeader() {
    const h = $('#site-header');
    if (h) h.innerHTML = headerHTML();
    updateCount();
  }

  /* ---------- actions ---------- */
  async function login() {
    if (S.mode === 'live') { location.href = '/auth/discord'; return; }
    S.user = { ...DEMO_USER, isAdmin: true };
    save('demo_user', S.user);
    rerenderHeader();
    toast('تم ربط حسابك بديسكورد (نسخة تجريبية)');
  }

  async function logout() {
    if (S.mode === 'live') {
      await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } else {
      save('demo_user', null);
    }
    S.user = null;
    rerenderHeader();
    toast('تم تسجيل الخروج');
  }

  function toggleTheme() {
    const dark = document.documentElement.classList.toggle('dark');
    save('theme', dark);
    rerenderHeader();
  }

  /* ---------- global click handling ---------- */
  document.addEventListener('click', async e => {
    const prof = $('#profile');
    const el = e.target.closest('[data-action]');
    if (prof && !prof.contains(e.target)) prof.classList.remove('open');
    if (!el) return;
    if (el.tagName === 'A') e.preventDefault();
    switch (el.dataset.action) {
      case 'menu':          $('#profile').classList.toggle('open'); break;
      case 'login':         login(); break;
      case 'logout':        logout(); break;
      case 'theme':         toggleTheme(); break;
      case 'cart':          openCart(true); break;
      case 'cart-close':    openCart(false); break;
      case 'add':           cart.add(el.dataset.id); break;
      case 'qty':           cart.qty(el.dataset.id, Number(el.dataset.d)); break;
      case 'rm':            cart.remove(el.dataset.id); break;
      case 'checkout':      location.href = 'checkout.html'; break;
      case 'remove-coupon': cart.setCoupon(null); toast('تمت إزالة الخصم'); break;
      case 'apply-coupon': {
        const input = el.closest('.cpnbox').querySelector('input');
        const code = (input.value || '').trim().toUpperCase();
        if (!code) { toast('اكتب كود الخصم أولًا'); break; }
        try {
          const r = await api.checkCoupon(code);
          if (r.valid) { cart.setCoupon({ code, pct: r.pct }); toast('تم تطبيق خصم ' + r.pct + '%'); }
          else toast('كود الخصم غير صحيح');
        } catch (err) { toast(err.message); }
        break;
      }
    }
  });

  /* ---------- reveal on scroll ---------- */
  function observeReveal() {
    if (typeof IntersectionObserver === 'undefined') {
      document.querySelectorAll('.reveal').forEach(el => el.classList.add('in'));
      return;
    }
    const io = new IntersectionObserver(entries => entries.forEach(en => {
      if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
    }), { threshold: 0.12 });
    document.querySelectorAll('.reveal:not(.in)').forEach(el => io.observe(el));
  }

  /* ---------- init ---------- */
  async function init(active) {
    S.active = active;
    document.documentElement.classList.toggle('dark', load('theme', false) === true);

    await api.detect();
    await api.loadSettings();

    if (!$('.topo')) {
      document.body.insertAdjacentHTML('afterbegin', `
        <svg class="topo" viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <path d="M-20 120 C200 40 320 220 520 160 S820 40 1000 130 S1240 200 1260 110"/>
          <path d="M-20 260 C160 180 340 340 540 290 S860 180 1040 270 S1240 340 1260 250"/>
          <path d="M-20 400 C140 330 330 470 560 420 S880 330 1060 410 S1250 470 1260 390"/>
          <path d="M-20 560 C180 500 360 620 580 570 S900 480 1080 560 S1250 620 1260 540"/>
          <path d="M-20 720 C200 660 380 780 600 730 S920 650 1100 720 S1250 770 1260 700"/>
        </svg>`);
    }
    let h = $('#site-header');
    if (!h) { h = document.createElement('div'); h.id = 'site-header'; document.body.prepend(h); }
    h.innerHTML = headerHTML();

    let f = $('#site-footer');
    if (!f) { f = document.createElement('div'); f.id = 'site-footer'; document.body.appendChild(f); }
    f.innerHTML = footerHTML();

    if (!$('.drawer')) document.body.insertAdjacentHTML('beforeend', drawerHTML());
    if (S.mode === 'demo') document.body.insertAdjacentHTML('beforeend', '<div class="demo-tag">نسخة تجريبية</div>');

    renderCart();
    observeReveal();
    document.dispatchEvent(new Event('settings:ready'));
  }

  window.NI9NE = {
    init, api, cart, toast, observeReveal, subscriptionsOf, couponBoxHTML, openImage,
    validateSettings, openCart,
    state: S, products: PRODUCTS, payments: PAYMENTS,
    STATUS_AR, STEP_AR, sar, usd: sar, esc, svg, P, LOGO
  };
})();
