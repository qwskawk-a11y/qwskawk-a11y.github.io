// 小工具：时间、校验、错误
export class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}
export const bad = (code, message) => new HttpError(400, code, message);

const pad = (n) => String(n).padStart(2, '0');
export const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toMin = (hhmm) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return NaN;
  const h = +m[1], mi = +m[2];
  if (h > 24 || mi > 59 || (h === 24 && mi > 0)) return NaN;
  return h * 60 + mi;
};
export const fromMin = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
export const isDate = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const d = new Date(s + 'T00:00:00');
  return !Number.isNaN(d.getTime()) && fmtDate(d) === s;
};
export const weekdayOf = (dateStr) => new Date(dateStr + 'T00:00:00').getDay();
export const addDays = (dateStr, n) => {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return fmtDate(d);
};
// 本周：周一 00:00 至周日（按传入日期所在本地时区的日历周，默认 Asia/Shanghai）
export const weekOf = (d) => {
  const x = typeof d === 'string' ? new Date(d + 'T00:00:00') : new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const mon = new Date(x);
  mon.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  return { week_start: fmtDate(mon), week_end: fmtDate(sun) };
};
export const isPhone = (s) => /^1[3-9]\d{9}$/.test(s || '');
export const str = (v, { max = 200, min = 0, field = '字段' } = {}) => {
  if (typeof v !== 'string') v = v == null ? '' : String(v);
  v = v.trim();
  if (v.length < min) throw bad('invalid_' + field, `${field}不能为空`);
  if (v.length > max) throw bad('invalid_' + field, `${field}过长（最多 ${max} 字）`);
  return v;
};
export const int = (v, { min = -Infinity, max = Infinity, field = '数值' } = {}) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (!Number.isInteger(n) || n < min || n > max) throw bad('invalid_' + field, `${field}必须是 ${min === -Infinity ? '' : min} ~ ${max === Infinity ? '' : max} 的整数`);
  return n;
};
