// 与服务端共用的预约/会员规则（纯函数，可在浏览器与 Node 中运行）
import { HttpError, bad, toMin, fromMin, weekdayOf, addDays, weekOf, str, int } from './lib.js';

export const LEVELS = [
  { name: '普通会员', min: 0 },
  { name: '银卡会员', min: 500 },
  { name: '金卡会员', min: 2000 },
];
export const levelOf = (points) => {
  let cur = LEVELS[0], next = null;
  for (let i = 0; i < LEVELS.length; i++) if (points >= LEVELS[i].min) { cur = LEVELS[i]; next = LEVELS[i + 1] || null; }
  return { level: cur.name, next_level: next && next.name, points_to_next: next ? next.min - points : 0 };
};

export const TRANSITIONS = { pending: ['confirmed', 'cancelled'], confirmed: ['completed', 'cancelled'] };
export const ACTIVE_STATUSES = ['pending', 'confirmed', 'completed'];
export const REGISTER_GIFT_POINTS = 20;
export const pointsForPrice = (price) => Math.floor(price);

export const hasStarted = (b, today, nowMin) => b.date < today || (b.date === today && b.start_min <= nowMin);

export function computeSlots({ date, service, staffId, settings, today, nowMin, bookings }) {
  const st = settings;
  const maxDate = addDays(today, st.advance_days - 1);
  if (date < today || date > maxDate) return { closed: true, reason: date < today ? '不能预约过去的日期' : `仅可预约未来 ${st.advance_days} 天内`, slots: [] };
  const h = st.hours[weekdayOf(date)];
  if (!h) return { closed: true, reason: '当天休息', slots: [] };
  const open = toMin(h[0]), close = toMin(h[1]);
  const dur = service.duration_min;
  const rows = bookings
    .filter((r) => (r.date == null || r.date === date) && ACTIVE_STATUSES.includes(r.status ?? 'pending'))
    .map((r) => ({ staff_id: r.staff_id, start_min: r.start_min, end_min: r.end_min }));
  const slots = [];
  for (let s = open; s + dur <= close; s += st.slot_minutes) {
    const e = s + dur;
    let reason = null, remaining = 0;
    if (date === today && s <= nowMin) reason = 'past';
    else {
      const overlap = rows.filter((r) => r.start_min < e && r.end_min > s);
      const pts = [s, ...overlap.map((r) => r.start_min).filter((p) => p >= s && p < e)];
      let peak = 0;
      for (const p of pts) peak = Math.max(peak, rows.filter((r) => r.start_min <= p && r.end_min > p).length);
      remaining = Math.max(0, st.capacity - peak);
      if (staffId && overlap.some((r) => r.staff_id === staffId)) { reason = 'staff_busy'; remaining = 0; }
      else if (remaining <= 0) reason = 'full';
    }
    slots.push({ time: fromMin(s), end: fromMin(e), available: !reason, remaining: reason ? 0 : remaining, reason });
  }
  return { closed: false, slots };
}

export function throwIfSlotUnavailable(closed, reason, slot) {
  if (closed) throw new HttpError(409, 'closed', reason);
  if (!slot) throw new HttpError(409, 'invalid_slot', '该时间不在可预约时段内');
  if (!slot.available) {
    const msg = slot.reason === 'past' ? '该时段已过' : slot.reason === 'staff_busy' ? '该技师此时段已被预约' : '该时段已约满';
    throw new HttpError(409, 'slot_' + slot.reason, msg);
  }
}

export function hasMemberOverlap(bookings, memberId, date, start, end) {
  return bookings.some((b) => b.member_id === memberId && b.date === date && ACTIVE_STATUSES.includes(b.status) && b.status !== 'completed' && b.start_min < end && b.end_min > start);
}

export function assertTransition(from, to) {
  if (!(TRANSITIONS[from] || []).includes(to)) throw new HttpError(409, 'bad_transition', `不能从「${from}」变更为「${to}」`);
}

export function assertCanComplete(b, today, nowMin) {
  if (!hasStarted(b, today, nowMin)) throw new HttpError(409, 'not_started', '预约尚未开始，不能标记为完成');
}

export function assertCanCancel(b, today, nowMin) {
  if (!['pending', 'confirmed'].includes(b.status)) throw new HttpError(409, 'bad_status', '该预约当前状态不可取消');
  if (hasStarted(b, today, nowMin)) throw new HttpError(409, 'started', '预约时间已过，无法取消，请联系门店');
}

export function weekStats(bookings, week_start, week_end, today) {
  const completed = bookings.filter((b) => b.status === 'completed');
  const inWeek = completed.filter((b) => b.date >= week_start && b.date <= week_end);
  const todayDone = completed.filter((b) => b.date === today);
  return {
    week_revenue_yuan: inWeek.reduce((s, b) => s + b.price, 0),
    week_completed: inWeek.length,
    today_revenue_yuan: todayDone.reduce((s, b) => s + b.price, 0),
  };
}

export function memberView(m) {
  return {
    id: m.id, phone: m.phone, name: m.name, points: m.points, balance: m.balance, balance_yuan: (m.balance / 100).toFixed(2),
    created_at: m.created_at, ...levelOf(m.points),
  };
}

export function bookingView(b) {
  return {
    id: b.id, member_id: b.member_id, service_id: b.service_id, service_name: b.service_name, staff_id: b.staff_id,
    staff_name: b.staff_name || null, date: b.date, start: fromMin(b.start_min), end: fromMin(b.end_min), status: b.status,
    name: b.name, phone: b.phone, note: b.note, price: b.price, created_at: b.created_at,
  };
}

export const svcInput = (body) => ({
  name: str(body.name, { max: 30, min: 1, field: '服务名称' }),
  description: str(body.description, { max: 100, field: '描述' }),
  duration_min: int(body.duration_min, { min: 10, max: 480, field: '时长(分钟)' }),
  price: int(body.price, { min: 0, max: 100000, field: '价格(元)' }),
  sort: body.sort == null ? 0 : int(body.sort, { min: 0, max: 9999, field: '排序' }),
  active: body.active === false || body.active === 0 ? 0 : 1,
});

export function settingsInput(body, cur) {
  const next = {
    shop_name: str(body.shop_name ?? cur.shop_name, { max: 40, min: 1, field: '店名' }),
    shop_intro: str(body.shop_intro ?? cur.shop_intro, { max: 200, field: '简介' }),
    address: str(body.address ?? cur.address, { max: 100, field: '地址' }),
    phone: str(body.phone ?? cur.phone, { max: 20, field: '电话' }),
    slot_minutes: int(body.slot_minutes ?? cur.slot_minutes, { min: 10, max: 120, field: '时段粒度' }),
    capacity: int(body.capacity ?? cur.capacity, { min: 1, max: 50, field: '同时服务数' }),
    advance_days: int(body.advance_days ?? cur.advance_days, { min: 1, max: 90, field: '可提前预约天数' }),
  };
  const hours = body.hours ?? cur.hours;
  if (typeof hours !== 'object' || hours === null) throw bad('invalid_hours', '营业时间格式错误');
  const hv = {};
  for (let d = 0; d < 7; d++) {
    const x = hours[d];
    if (x == null) { hv[d] = null; continue; }
    if (!Array.isArray(x) || x.length !== 2 || Number.isNaN(toMin(x[0])) || Number.isNaN(toMin(x[1])) || toMin(x[0]) >= toMin(x[1])) {
      throw bad('invalid_hours', `周${'日一二三四五六'[d]}营业时间不合法（应为 ["HH:MM","HH:MM"]，开门早于关门；休息填 null）`);
    }
    hv[d] = x;
  }
  return { ...next, hours: hv };
}

/** 把「现在」换算成 Asia/Shanghai 墙钟对应的 Date（用于演示版在任意时区下与服务器一致） */
export function nowInShanghai(d = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const parts = Object.fromEntries(fmt.formatToParts(d).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  return new Date(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
}
