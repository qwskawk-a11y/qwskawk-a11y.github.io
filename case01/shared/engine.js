// 浏览器内（及 Node 测试）用的演示引擎：规则来自 rules.js，数据在传入的 storage（默认 localStorage）里。
import { HttpError, bad, fmtDate, toMin, fromMin, isDate, isPhone, str, int, weekOf } from './lib.js';
import {
  LEVELS, computeSlots, throwIfSlotUnavailable, hasMemberOverlap,
  assertTransition, assertCanComplete, assertCanCancel, weekStats,
  memberView, bookingView, svcInput, settingsInput, pointsForPrice,
  REGISTER_GIFT_POINTS, nowInShanghai,
} from './rules.js';
import { DEFAULT_SETTINGS, SEED_SERVICES, SEED_STAFF, SEED_MEMBERS, SEED_LOGS, seedBookings, DEMO_BANNER, STORAGE_KEY } from './seed.js';

export { DEMO_BANNER, STORAGE_KEY, LEVELS };

const MEMBER_TTL = 30 * 24 * 3600 * 1000;
const CODE_TTL = 5 * 60 * 1000;

export function defaultSettingsObject() {
  return {
    shop_name: DEFAULT_SETTINGS.shop_name,
    shop_intro: DEFAULT_SETTINGS.shop_intro,
    address: DEFAULT_SETTINGS.address,
    phone: DEFAULT_SETTINGS.phone,
    hours: JSON.parse(DEFAULT_SETTINGS.hours),
    slot_minutes: +DEFAULT_SETTINGS.slot_minutes,
    capacity: +DEFAULT_SETTINGS.capacity,
    advance_days: +DEFAULT_SETTINGS.advance_days,
  };
}

export function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

function randomBytesHex(n = 24) {
  const a = new Uint8Array(n);
  if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
  else for (let i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomCode() {
  if (globalThis.crypto && crypto.getRandomValues) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return String(100000 + (a[0] % 900000));
  }
  return String(100000 + Math.floor(Math.random() * 900000));
}

export function seedState(today, nowIso) {
  const iso = nowIso || new Date().toISOString();
  return {
    settings: defaultSettingsObject(),
    services: SEED_SERVICES.map((s) => ({ ...s })),
    staff: SEED_STAFF.map((s) => ({ ...s })),
    members: SEED_MEMBERS.map((m) => ({ ...m, created_at: iso })),
    logs: SEED_LOGS.map((l) => ({ ...l, created_at: iso })),
    bookings: seedBookings(today).map((b) => ({ ...b, created_at: iso, updated_at: iso })),
    codes: {},
    sessions: {},
    seq: { service: 5, staff: 3, member: 3, log: 5, booking: 4 },
  };
}

function enrich(state, b) {
  if (!b) return null;
  const s = state.services.find((x) => x.id === b.service_id);
  const st = state.staff.find((x) => x.id === b.staff_id);
  const m = state.members.find((x) => x.id === b.member_id);
  return { ...b, service_name: s && s.name, staff_name: st && st.name, phone: m && m.phone };
}

export function createEngine(opts = {}) {
  const storage = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : memoryStorage());
  const key = opts.key || STORAGE_KEY;
  const now = opts.now || (() => nowInShanghai());
  const demoCode = opts.demoCode !== false;

  const load = () => {
    try {
      const raw = storage.getItem(key);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || !s.services || !s.bookings) return null;
      s.codes = s.codes || {};
      s.sessions = s.sessions || {};
      return s;
    } catch { return null; }
  };
  let state = load() || seedState(fmtDate(now()), now().toISOString());
  const save = () => { try { storage.setItem(key, JSON.stringify({ ...state, codes: state.codes })); } catch {} };
  const persist = () => { save(); };

  const nowIso = () => now().toISOString();
  const nowMin = () => now().getHours() * 60 + now().getMinutes();
  const today = () => fmtDate(now());

  const reset = () => {
    state = seedState(fmtDate(now()), nowIso());
    persist();
    return { ok: true };
  };

  const getSettings = () => ({ ...state.settings, hours: { ...state.settings.hours } });

  const adjust = (memberId, kind, delta, reason, operator) => {
    const m = state.members.find((x) => x.id === memberId);
    if (!m) throw new HttpError(404, 'not_found', '会员不存在');
    const col = kind === 'points' ? 'points' : 'balance';
    const after = m[col] + delta;
    if (after < 0) throw bad('insufficient', kind === 'points' ? '积分不足，扣减后不能为负' : '余额不足，扣减后不能为负');
    m[col] = after;
    state.logs.unshift({ id: ++state.seq.log, member_id: memberId, kind, delta, after, reason, operator, created_at: nowIso() });
    persist();
    return after;
  };

  const slotsOf = (date, service, staffId) => computeSlots({
    date, service, staffId, settings: getSettings(), today: today(), nowMin: nowMin(),
    bookings: state.bookings.filter((b) => b.date === date),
  });

  const memberAuth = (token) => {
    if (!token) throw new HttpError(401, 'unauthorized', '请先登录');
    const s = state.sessions[token];
    if (!s || s.kind !== 'member' || s.expires_at < now().getTime()) throw new HttpError(401, 'unauthorized', '登录已失效，请重新登录');
    const m = state.members.find((x) => x.id === +s.subject);
    if (!m) throw new HttpError(401, 'unauthorized', '会员不存在');
    return m;
  };
  const requireAdmin = (isAdmin) => {
    if (!isAdmin) throw new HttpError(401, 'unauthorized', '请先登录');
  };

  const newMemberSession = (id) => {
    const token = randomBytesHex(24);
    state.sessions[token] = { kind: 'member', subject: String(id), expires_at: now().getTime() + MEMBER_TTL };
    persist();
    return token;
  };

  function handle(method, path, { body = {}, query = {}, token, isAdmin = false } = {}) {
    const p = path;
    const q = { ...query };
    // ---------- 公开 / 顾客 ----------
    if (method === 'GET' && p === '/api/health') return { ok: true, time: nowIso(), tz: 'Asia/Shanghai', demo: true };
    if (method === 'GET' && p === '/api/shop') {
      const st = getSettings();
      return {
        ...st, demo: true, levels: LEVELS,
        services: state.services.filter((s) => s.active).sort((a, b) => a.sort - b.sort || a.id - b.id).map(({ id, name, description, duration_min, price }) => ({ id, name, description, duration_min, price })),
        staff: state.staff.filter((s) => s.active).map(({ id, name, title }) => ({ id, name, title })),
      };
    }
    if (method === 'GET' && p === '/api/slots') {
      const service = state.services.find((s) => s.id === +q.serviceId && s.active);
      if (!service) throw bad('invalid_service', '服务不存在或已下架');
      if (!isDate(q.date)) throw bad('invalid_date', '日期格式应为 YYYY-MM-DD');
      let staffId = null;
      if (q.staffId) {
        staffId = +q.staffId;
        if (!state.staff.some((s) => s.id === staffId && s.active)) throw bad('invalid_staff', '技师不存在');
      }
      return { date: q.date, service_id: service.id, duration_min: service.duration_min, ...slotsOf(q.date, service, staffId) };
    }
    if (method === 'POST' && p === '/api/auth/code') {
      const phone = str(body.phone, { max: 11, field: '手机号' });
      if (!isPhone(phone)) throw bad('invalid_phone', '请输入正确的 11 位手机号');
      const prev = state.codes[phone];
      if (prev && prev.sentAt > now().getTime() - 1000) throw new HttpError(429, 'too_fast', '发送过于频繁');
      const code = randomCode();
      state.codes[phone] = { code, exp: now().getTime() + CODE_TTL, tries: 0, sentAt: now().getTime() };
      persist();
      return demoCode ? { demo: true, code, tip: '演示模式：未接入短信，验证码直接显示在屏幕上' } : { demo: false };
    }
    if (method === 'POST' && p === '/api/auth/login') {
      const phone = str(body.phone, { max: 11, field: '手机号' });
      if (!isPhone(phone)) throw bad('invalid_phone', '请输入正确的 11 位手机号');
      const c = state.codes[phone];
      if (!c || c.exp < now().getTime()) throw bad('code_expired', '验证码已过期，请重新获取');
      if (c.tries >= 5) { delete state.codes[phone]; throw bad('code_expired', '尝试次数过多，请重新获取验证码'); }
      if (String(c.code) !== str(body.code, { max: 6, field: '验证码' })) { c.tries++; persist(); throw bad('code_wrong', '验证码不正确'); }
      delete state.codes[phone];
      let m = state.members.find((x) => x.phone === phone);
      let created = false;
      if (!m) {
        m = { id: ++state.seq.member, phone, name: '', points: 0, balance: 0, created_at: nowIso() };
        state.members.push(m);
        adjust(m.id, 'points', REGISTER_GIFT_POINTS, '新会员注册礼', 'system');
        m = state.members.find((x) => x.id === m.id);
        created = true;
      }
      persist();
      return { token: newMemberSession(m.id), member: memberView(m), created };
    }
    if (method === 'GET' && p === '/api/me') return { member: memberView(memberAuth(token)) };
    if (method === 'PUT' && p === '/api/me') {
      const m = memberAuth(token);
      m.name = str(body.name, { max: 20, field: '昵称' });
      persist();
      return { member: memberView(m) };
    }
    if (method === 'GET' && p === '/api/me/logs') {
      const m = memberAuth(token);
      return { logs: state.logs.filter((l) => l.member_id === m.id).slice(0, 100).map(({ kind, delta, after, reason, created_at }) => ({ kind, delta, after, reason, created_at })) };
    }
    if (method === 'POST' && p === '/api/bookings') {
      const m = memberAuth(token);
      const service = state.services.find((s) => s.id === int(body.serviceId, { field: '服务' }) && s.active);
      if (!service) throw bad('invalid_service', '服务不存在或已下架');
      let staffId = null;
      if (body.staffId != null && body.staffId !== '') {
        staffId = int(body.staffId, { field: '技师' });
        if (!state.staff.some((s) => s.id === staffId && s.active)) throw bad('invalid_staff', '技师不存在');
      }
      const date = body.date;
      if (!isDate(date)) throw bad('invalid_date', '日期格式应为 YYYY-MM-DD');
      const start = toMin(body.time);
      if (Number.isNaN(start)) throw bad('invalid_time', '时间格式应为 HH:MM');
      const name = str(body.name || m.name, { max: 20, min: 1, field: '姓名' });
      const note = str(body.note, { max: 100, field: '备注' });
      const r = slotsOf(date, service, staffId);
      const slot = r.slots.find((s) => toMin(s.time) === start);
      throwIfSlotUnavailable(r.closed, r.reason, slot);
      const end = start + service.duration_min;
      if (hasMemberOverlap(state.bookings, m.id, date, start, end)) throw new HttpError(409, 'member_overlap', '你在该时间段已有预约');
      const id = ++state.seq.booking;
      state.bookings.push({ id, member_id: m.id, service_id: service.id, staff_id: staffId, date, start_min: start, end_min: end, status: 'pending', name, note, price: service.price, created_at: nowIso(), updated_at: nowIso() });
      if (!m.name) m.name = name;
      persist();
      return { booking: bookingView(enrich(state, state.bookings.find((b) => b.id === id))) };
    }
    if (method === 'GET' && p === '/api/bookings/mine') {
      const m = memberAuth(token);
      return { bookings: state.bookings.filter((b) => b.member_id === m.id).sort((a, b) => b.date.localeCompare(a.date) || b.start_min - a.start_min).map((b) => bookingView(enrich(state, b))) };
    }
    let cm = /^\/api\/bookings\/(\d+)\/cancel$/.exec(p);
    if (method === 'POST' && cm) {
      const m = memberAuth(token);
      const b = state.bookings.find((x) => x.id === +cm[1]);
      if (!b || b.member_id !== m.id) throw new HttpError(404, 'not_found', '预约不存在');
      assertCanCancel(b, today(), nowMin());
      b.status = 'cancelled';
      b.updated_at = nowIso();
      persist();
      return { booking: bookingView(enrich(state, b)) };
    }

    if (method === 'POST' && p === '/api/demo/reset') return reset();

    // ---------- 管理端（静态演示：调用方传入 isAdmin，无真实口令） ----------
    if (method === 'POST' && p === '/api/admin/login') {
      // 静态演示不校验口令；仍返回一个占位 token，方便沿用后台脚本
      if (!isAdmin) throw new HttpError(401, 'unauthorized', '静态演示请从演示页进入后台');
      return { token: 'demo-admin', username: 'demo' };
    }

    if (p.startsWith('/api/admin/')) requireAdmin(isAdmin);

    if (method === 'GET' && p === '/api/admin/dashboard') {
      const t = today();
      const { week_start, week_end } = weekOf(now());
      const todayRows = state.bookings.filter((b) => b.date === t && b.status !== 'cancelled').sort((a, b) => a.start_min - b.start_min);
      const stats = weekStats(state.bookings, week_start, week_end, t);
      return {
        today: t, week_start, week_end, now: fromMin(nowMin()),
        today_bookings: todayRows.map((b) => bookingView(enrich(state, b))),
        counts: {
          today_total: todayRows.length,
          pending: state.bookings.filter((b) => b.status === 'pending' && b.date >= t).length,
          confirmed_upcoming: state.bookings.filter((b) => b.status === 'confirmed' && b.date >= t).length,
          completed_total: state.bookings.filter((b) => b.status === 'completed').length,
          members: state.members.length,
          today_revenue_yuan: stats.today_revenue_yuan,
          week_revenue_yuan: stats.week_revenue_yuan,
          week_completed: stats.week_completed,
        },
      };
    }
    if (method === 'GET' && p === '/api/admin/bookings') {
      let rows = state.bookings.slice();
      if (q.date) { if (!isDate(q.date)) throw bad('invalid_date', '日期格式错误'); rows = rows.filter((b) => b.date === q.date); }
      if (q.status) {
        if (!['pending', 'confirmed', 'completed', 'cancelled'].includes(q.status)) throw bad('invalid_status', '状态不合法');
        rows = rows.filter((b) => b.status === q.status);
      }
      rows.sort((a, b) => b.date.localeCompare(a.date) || b.start_min - a.start_min);
      return { bookings: rows.slice(0, 500).map((b) => bookingView(enrich(state, b))), today: today(), now: fromMin(nowMin()) };
    }
    let sm = /^\/api\/admin\/bookings\/(\d+)\/status$/.exec(p);
    if (method === 'POST' && sm) {
      const b = state.bookings.find((x) => x.id === +sm[1]);
      if (!b) throw new HttpError(404, 'not_found', '预约不存在');
      const to = body.status;
      assertTransition(b.status, to);
      if (to === 'completed') assertCanComplete(b, today(), nowMin());
      b.status = to;
      b.updated_at = nowIso();
      let earned = 0;
      if (to === 'completed') {
        const full = enrich(state, b);
        earned = pointsForPrice(b.price);
        if (earned > 0) adjust(b.member_id, 'points', earned, `完成预约 #${b.id}（${full.service_name}）消费积分`, 'system');
      }
      persist();
      return { booking: bookingView(enrich(state, b)), points_earned: earned };
    }
    if (method === 'GET' && p === '/api/admin/services') return { services: state.services.slice().sort((a, b) => a.sort - b.sort || a.id - b.id) };
    if (method === 'POST' && p === '/api/admin/services') {
      const v = svcInput(body);
      const service = { id: ++state.seq.service, ...v };
      state.services.push(service);
      persist();
      return { service, _status: 201 };
    }
    let us = /^\/api\/admin\/services\/(\d+)$/.exec(p);
    if (method === 'PUT' && us) {
      const s = state.services.find((x) => x.id === +us[1]);
      if (!s) throw new HttpError(404, 'not_found', '服务不存在');
      Object.assign(s, svcInput(body));
      persist();
      return { service: s };
    }
    if (method === 'DELETE' && us) {
      const id = +us[1];
      const i = state.services.findIndex((x) => x.id === id);
      if (i < 0) throw new HttpError(404, 'not_found', '服务不存在');
      const used = state.bookings.some((b) => b.service_id === id);
      if (used) { state.services[i].active = 0; persist(); return { deleted: false, deactivated: true, message: '已有预约记录，改为下架' }; }
      state.services.splice(i, 1);
      persist();
      return { deleted: true };
    }
    if (method === 'GET' && p === '/api/admin/staff') return { staff: state.staff.slice() };
    if (method === 'POST' && p === '/api/admin/staff') {
      const staff = { id: ++state.seq.staff, name: str(body.name, { max: 20, min: 1, field: '姓名' }), title: str(body.title, { max: 20, field: '职称' }), active: 1 };
      state.staff.push(staff);
      persist();
      return { staff, _status: 201 };
    }
    let ust = /^\/api\/admin\/staff\/(\d+)$/.exec(p);
    if (method === 'PUT' && ust) {
      const s = state.staff.find((x) => x.id === +ust[1]);
      if (!s) throw new HttpError(404, 'not_found', '技师不存在');
      s.name = str(body.name, { max: 20, min: 1, field: '姓名' });
      s.title = str(body.title, { max: 20, field: '职称' });
      s.active = body.active === false || body.active === 0 ? 0 : 1;
      persist();
      return { staff: s };
    }
    if (method === 'GET' && p === '/api/admin/settings') return { settings: getSettings() };
    if (method === 'PUT' && p === '/api/admin/settings') {
      const next = settingsInput(body, getSettings());
      state.settings = next;
      persist();
      return { settings: getSettings() };
    }
    if (method === 'GET' && p === '/api/admin/members') {
      const qq = (q.q || '').trim();
      let rows = state.members.slice().sort((a, b) => b.id - a.id);
      if (qq) rows = rows.filter((m) => m.phone.includes(qq) || (m.name || '').includes(qq));
      return { members: rows.slice(0, 200).map(memberView) };
    }
    let am = /^\/api\/admin\/members\/(\d+)\/adjust$/.exec(p);
    if (method === 'POST' && am) {
      if (!['points', 'balance'].includes(body.type)) throw bad('invalid_type', '类型应为 points 或 balance');
      let delta;
      if (body.type === 'balance') {
        const y = Number(body.delta);
        if (!Number.isFinite(y) || y === 0 || Math.abs(y) > 100000 || Math.abs(Math.round(y * 100) - y * 100) > 1e-6) throw bad('invalid_delta', '金额必须是非 0 的数字，最多两位小数');
        delta = Math.round(y * 100);
      } else delta = int(body.delta, { min: -1000000, max: 1000000, field: '积分变动' });
      if (delta === 0) throw bad('invalid_delta', '变动值不能为 0');
      const reason = str(body.reason, { max: 100, min: 1, field: '原因' });
      adjust(+am[1], body.type, delta, reason, 'admin');
      const m = state.members.find((x) => x.id === +am[1]);
      return { member: memberView(m) };
    }
    let lm = /^\/api\/admin\/members\/(\d+)\/logs$/.exec(p);
    if (method === 'GET' && lm) {
      if (!state.members.some((x) => x.id === +lm[1])) throw new HttpError(404, 'not_found', '会员不存在');
      return { logs: state.logs.filter((l) => l.member_id === +lm[1]).slice(0, 200).map(({ kind, delta, after, reason, operator, created_at }) => ({ kind, delta, after, reason, operator, created_at })) };
    }

    if (p.startsWith('/api/')) throw new HttpError(404, 'not_found', '接口不存在');
    throw new HttpError(404, 'not_found', '接口不存在');
  }

  function call(method, path, opts = {}) {
    const u = new URL(path, 'http://demo.local');
    const query = { ...Object.fromEntries(u.searchParams), ...(opts.query || {}) };
    try {
      const out = handle(method.toUpperCase(), u.pathname, { ...opts, query, body: opts.body || {} });
      const status = out && out._status ? out._status : 200;
      if (out && Object.prototype.hasOwnProperty.call(out, '_status')) delete out._status;
      return { status, ok: status >= 200 && status < 300, body: out };
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, ok: false, body: { error: e.code, message: e.message } };
      throw e;
    }
  }

  return { call, reset, handle, getState: () => state, persist };
}

let singleton = null;
export function getEngine(opts) {
  if (!singleton) singleton = createEngine(opts);
  return singleton;
}
export function resetSingleton() { singleton = null; }
