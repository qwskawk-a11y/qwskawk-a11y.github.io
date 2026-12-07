'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATUS = { pending: '待确认', confirmed: '已确认', completed: '已完成', cancelled: '已取消' };
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const toMin = (hhmm) => { const m = /^(\d{2}):(\d{2})$/.exec(hhmm || ''); return m ? +m[1] * 60 + +m[2] : NaN; };
function bookingStarted(b, clock) {
  if (!clock || !clock.today) return false;
  if (b.date < clock.today) return true;
  if (b.date > clock.today) return false;
  return toMin(b.start) <= toMin(clock.now);
}
let token = sessionStorage.getItem('admin_token') || '';
let tab = 'dashboard';

async function api(method, path, body) {
  if (window.__demoEngine) {
    const r = window.__demoEngine.call(method, '/api/admin' + path, { body, isAdmin: true });
    if (r.status === 401 && path !== '/login') { logout(); }
    if (!r.ok) throw new Error((r.body && r.body.message) || '请求失败 ' + r.status);
    return r.body;
  }
  const res = await fetch('/api/admin' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') { logout(); }
  if (!res.ok) throw new Error(data.message || '请求失败 ' + res.status);
  return data;
}
function toast(msg, bad) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 2500);
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const yuan = (cents) => (cents / 100).toFixed(2);

function logout() {
  if (window.__demoEngine) { toast('演示模式：后台无需登录，没有可退出的账号'); return; }
  token = ''; sessionStorage.removeItem('admin_token');
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
}
function mountStaticDemoChrome() {
  if (!window.__demoEngine || document.getElementById('static-demo-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'static-demo-bar';
  bar.setAttribute('data-testid', 'static-demo-banner');
  bar.innerHTML = '<span>' + esc(window.__DEMO_BANNER || '演示版，数据只存在你的浏览器里，未接微信支付') +
    '</span><button type="button" class="primary" data-testid="reset-demo">重置演示数据</button>';
  document.body.prepend(bar);
  bar.querySelector('[data-testid=reset-demo]').addEventListener('click', () => {
    if (!confirm('将清除本浏览器里的演示改动，恢复为初始示例数据。确定？')) return;
    window.__demoEngine.reset();
    location.reload();
  });
  const lo = document.getElementById('logout');
  if (lo) lo.classList.add('hidden');
}
$('#login-form').addEventListener('submit', guard(async (e) => {
  e.preventDefault();
  $('#login-err').textContent = '';
  try {
    const r = await api('POST', '/login', { username: $('#username').value, password: $('#password').value });
    token = r.token; sessionStorage.setItem('admin_token', token);
    start();
  } catch (err) { $('#login-err').textContent = err.message; }
}));
$('#logout').addEventListener('click', logout);
$('#nav').addEventListener('click', (e) => {
  const a = e.target.closest('a'); if (!a) return;
  tab = a.dataset.tab;
  document.querySelectorAll('#nav a').forEach((x) => x.classList.toggle('on', x === a));
  render();
});

function start() {
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  api('GET', '/settings').then((r) => { $('#shop-title').textContent = r.settings.shop_name + ' · 管理后台'; }).catch(() => {});
  render();
}
const render = guard(async () => {
  const m = $('#main');
  m.innerHTML = '<div class="muted">加载中…</div>';
  await ({ dashboard, bookings, services, hours, members }[tab])(m);
});

// ---------- 仪表盘 ----------
async function dashboard(m) {
  const d = await api('GET', '/dashboard');
  const c = d.counts;
  m.innerHTML = `<div class="stats">
    <div class="stat"><span class="muted">今日预约</span><b data-testid="stat-today">${c.today_total}</b></div>
    <div class="stat"><span class="muted">待确认</span><b data-testid="stat-pending">${c.pending}</b></div>
    <div class="stat"><span class="muted">已确认(未来)</span><b>${c.confirmed_upcoming}</b></div>
    <div class="stat"><span class="muted">累计完成</span><b>${c.completed_total}</b></div>
    <div class="stat"><span class="muted">会员数</span><b>${c.members}</b></div>
    <div class="stat"><span class="muted">今日完成服务金额(元)</span><b data-testid="stat-today-revenue">${c.today_revenue_yuan}</b></div>
    <div class="stat"><span class="muted">本周营收(元) ${esc(d.week_start)}～${esc(d.week_end)}</span><b data-testid="stat-week-revenue">${c.week_revenue_yuan}</b></div>
    <div class="stat"><span class="muted">本周完成单数</span><b data-testid="stat-week-completed">${c.week_completed}</b></div></div>
    <div class="card"><h2>今日预约（${esc(d.today)}）</h2>${bookingTable(d.today_bookings, true, { today: d.today, now: d.now })}</div>`;
  bindBookingActions(m);
}
function bookingTable(list, noDate, clock) {
  if (!list.length) return '<div class="muted">暂无预约</div>';
  return `<table><thead><tr><th>#</th>${noDate ? '' : '<th>日期</th>'}<th>时间</th><th>服务</th><th>技师</th><th>顾客</th><th>手机</th><th>状态</th><th>操作</th></tr></thead><tbody>` +
    list.map((b) => {
      const started = bookingStarted(b, clock);
      const completeBtn = b.status === 'confirmed' && started ? '<button class="primary" data-act="completed">完成</button>' : (b.status === 'confirmed' ? '<span class="muted" data-testid="not-started">未开始</span> ' : '');
      return `<tr data-id="${b.id}"><td>${b.id}</td>${noDate ? '' : `<td>${esc(b.date)}</td>`}<td>${b.start}-${b.end}</td><td>${esc(b.service_name)}<div class="muted">¥${b.price}</div></td>
      <td>${esc(b.staff_name || '不限')}</td><td>${esc(b.name)}${b.note ? `<div class="muted">${esc(b.note)}</div>` : ''}</td><td>${esc(b.phone)}</td>
      <td><span class="tag ${b.status}">${STATUS[b.status]}</span></td>
      <td>${b.status === 'pending' ? '<button class="primary" data-act="confirmed">确认</button>' : ''}${completeBtn}${['pending', 'confirmed'].includes(b.status) ? '<button class="danger" data-act="cancelled">取消</button>' : ''}</td></tr>`;
    }).join('') + '</tbody></table>';
}
function bindBookingActions(root) {
  root.querySelectorAll('button[data-act]').forEach((btn) => btn.addEventListener('click', guard(async () => {
    const id = btn.closest('tr').dataset.id, st = btn.dataset.act;
    if (st === 'cancelled' && !confirm('确定取消该预约？')) return;
    const r = await api('POST', `/bookings/${id}/status`, { status: st });
    toast(st === 'completed' ? `已完成，顾客获得 ${r.points_earned} 积分` : '已更新');
    render();
  })));
}

// ---------- 预约管理 ----------
async function bookings(m) {
  const f = bookings.f || (bookings.f = { date: '', status: '' });
  const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const d = await api('GET', '/bookings' + (q ? '?' + q : ''));
  m.innerHTML = `<div class="card"><div class="row">
    <label>日期<input type="date" id="f-date" value="${f.date}" /></label>
    <label>状态<select id="f-status"><option value="">全部</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <button id="f-today">只看今天</button><button id="f-clear">清除筛选</button></div>
    <div id="blist">${bookingTable(d.bookings, false, { today: d.today, now: d.now })}</div></div>`;
  $('#f-date').onchange = (e) => { f.date = e.target.value; render(); };
  $('#f-status').onchange = (e) => { f.status = e.target.value; render(); };
  $('#f-today').onclick = () => { f.date = today(); render(); };
  $('#f-clear').onclick = () => { f.date = ''; f.status = ''; render(); };
  bindBookingActions(m);
}

// ---------- 服务项目 ----------
async function services(m) {
  const [s, p] = await Promise.all([api('GET', '/services'), api('GET', '/staff')]);
  m.innerHTML = `<div class="card"><h2>服务项目 <button class="primary" id="add-svc">+ 新增服务</button></h2>
    <table><thead><tr><th>排序</th><th>名称</th><th>描述</th><th>时长(分)</th><th>价格(元)</th><th>状态</th><th>操作</th></tr></thead><tbody>
    ${s.services.map((x) => `<tr data-id="${x.id}"><td>${x.sort}</td><td>${esc(x.name)}</td><td class="muted">${esc(x.description)}</td><td>${x.duration_min}</td><td>${x.price}</td><td>${x.active ? '上架' : '<span class="muted">已下架</span>'}</td>
    <td><button data-edit>编辑</button><button class="danger" data-del>删除</button></td></tr>`).join('')}</tbody></table></div>
    <div class="card"><h2>技师 <button class="primary" id="add-staff">+ 新增技师</button></h2>
    <table><thead><tr><th>姓名</th><th>职称</th><th>状态</th><th>操作</th></tr></thead><tbody>
    ${p.staff.map((x) => `<tr data-sid="${x.id}"><td>${esc(x.name)}</td><td>${esc(x.title)}</td><td>${x.active ? '在岗' : '<span class="muted">停用</span>'}</td><td><button data-sedit>编辑</button><button data-stoggle>${x.active ? '停用' : '启用'}</button></td></tr>`).join('')}</tbody></table></div>`;
  const byId = Object.fromEntries(s.services.map((x) => [x.id, x]));
  const staffById = Object.fromEntries(p.staff.map((x) => [x.id, x]));
  $('#add-svc').onclick = () => svcForm({ name: '', description: '', duration_min: 60, price: 100, sort: 0, active: 1 });
  m.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => svcForm(byId[b.closest('tr').dataset.id]));
  m.querySelectorAll('[data-del]').forEach((b) => b.onclick = guard(async () => {
    const x = byId[b.closest('tr').dataset.id];
    if (!confirm(`删除「${x.name}」？（已有预约记录的服务只会下架）`)) return;
    const r = await api('DELETE', '/services/' + x.id);
    toast(r.deleted ? '已删除' : r.message); render();
  }));
  $('#add-staff').onclick = () => staffForm({ name: '', title: '', active: 1 });
  m.querySelectorAll('[data-sedit]').forEach((b) => b.onclick = () => staffForm(staffById[b.closest('tr').dataset.sid]));
  m.querySelectorAll('[data-stoggle]').forEach((b) => b.onclick = guard(async () => {
    const x = staffById[b.closest('tr').dataset.sid];
    await api('PUT', '/staff/' + x.id, { ...x, active: !x.active }); render();
  }));
}
function modal(title, html, onSubmit) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<form class="modal"><h2>${esc(title)}</h2>${html}<div style="margin-top:12px"><button type="submit" class="primary">保存</button><button type="button" id="m-cancel">取消</button></div></form>`;
  document.body.appendChild(bg);
  bg.querySelector('#m-cancel').onclick = () => bg.remove();
  bg.querySelector('form').onsubmit = guard(async (e) => { e.preventDefault(); await onSubmit(new FormData(e.target)); bg.remove(); render(); });
}
function svcForm(x) {
  modal(x.id ? '编辑服务' : '新增服务', `
    <label>名称<input name="name" value="${esc(x.name)}" required maxlength="30" /></label>
    <label>描述<input name="description" value="${esc(x.description)}" maxlength="100" /></label>
    <label>时长（分钟）<input name="duration_min" type="number" min="10" max="480" value="${x.duration_min}" required /></label>
    <label>价格（元）<input name="price" type="number" min="0" value="${x.price}" required /></label>
    <label>排序（小的在前）<input name="sort" type="number" min="0" value="${x.sort}" /></label>
    <label><input name="active" type="checkbox" style="display:inline;width:auto" ${x.active ? 'checked' : ''} /> 上架</label>`,
    async (fd) => {
      const body = { name: fd.get('name'), description: fd.get('description'), duration_min: +fd.get('duration_min'), price: +fd.get('price'), sort: +fd.get('sort') || 0, active: fd.get('active') === 'on' };
      await api(x.id ? 'PUT' : 'POST', '/services' + (x.id ? '/' + x.id : ''), body); toast('已保存');
    });
}
function staffForm(x) {
  modal(x.id ? '编辑技师' : '新增技师', `<label>姓名<input name="name" value="${esc(x.name)}" required maxlength="20" /></label><label>职称<input name="title" value="${esc(x.title)}" maxlength="20" /></label>`,
    async (fd) => { await api(x.id ? 'PUT' : 'POST', '/staff' + (x.id ? '/' + x.id : ''), { name: fd.get('name'), title: fd.get('title'), active: x.id ? !!x.active : true }); toast('已保存'); });
}

// ---------- 营业设置 ----------
async function hours(m) {
  const { settings: s } = await api('GET', '/settings');
  m.innerHTML = `<div class="card"><h2>每周营业时间</h2><form id="hours-form"><div class="hours-grid">
    <b>星期</b><b>营业</b><b>开门</b><b>打烊</b>
    ${[1, 2, 3, 4, 5, 6, 0].map((d) => { const h = s.hours[d]; return `<span>周${WEEK[d]}</span><input type="checkbox" id="open-${d}" ${h ? 'checked' : ''} /><input type="time" id="from-${d}" value="${h ? h[0] : '10:00'}" /><input type="time" id="to-${d}" value="${h ? h[1] : '21:00'}" />`; }).join('')}
    </div>
    <h2 style="margin-top:20px">预约规则</h2><div class="row">
    <label>时段粒度（分钟）<input type="number" id="slot_minutes" min="10" max="120" value="${s.slot_minutes}" /></label>
    <label>同一时间最多接待（工位数/容量）<input type="number" id="capacity" min="1" max="50" value="${s.capacity}" /></label>
    <label>可提前预约天数<input type="number" id="advance_days" min="1" max="90" value="${s.advance_days}" /></label></div>
    <h2>店铺信息</h2><div class="row"><label>店名<input id="shop_name" value="${esc(s.shop_name)}" size="30" /></label><label>电话<input id="phone" value="${esc(s.phone)}" /></label></div>
    <label>地址<input id="address" value="${esc(s.address)}" /></label><label>简介<input id="shop_intro" value="${esc(s.shop_intro)}" /></label>
    <button type="submit" class="primary" id="save-settings">保存设置</button></form></div>`;
  $('#hours-form').onsubmit = guard(async (e) => {
    e.preventDefault();
    const hrs = {};
    for (let d = 0; d < 7; d++) hrs[d] = $('#open-' + d).checked ? [$('#from-' + d).value, $('#to-' + d).value] : null;
    await api('PUT', '/settings', { hours: hrs, slot_minutes: +$('#slot_minutes').value, capacity: +$('#capacity').value, advance_days: +$('#advance_days').value,
      shop_name: $('#shop_name').value, phone: $('#phone').value, address: $('#address').value, shop_intro: $('#shop_intro').value });
    toast('设置已保存'); $('#shop-title').textContent = $('#shop_name').value + ' · 管理后台';
  });
}

// ---------- 会员 ----------
async function members(m) {
  const q = members.q || '';
  const d = await api('GET', '/members' + (q ? '?q=' + encodeURIComponent(q) : ''));
  m.innerHTML = `<div class="card"><div class="row"><label>搜索（手机号/昵称）<input id="mq" value="${esc(q)}" /></label><button id="msearch">搜索</button></div>
    <div class="muted" style="margin-bottom:8px">积分/储值余额均为门店手工记账（演示），不接入线上支付；每次调整必须填写原因并留痕。</div>
    <table><thead><tr><th>#</th><th>手机</th><th>昵称</th><th>等级</th><th>积分</th><th>储值余额(元)</th><th>操作</th></tr></thead><tbody>
    ${d.members.map((x) => `<tr data-id="${x.id}"><td>${x.id}</td><td>${esc(x.phone)}</td><td>${esc(x.name)}</td><td>${esc(x.level)}</td><td data-testid="pts-${x.id}">${x.points}</td><td data-testid="bal-${x.id}">${x.balance_yuan}</td>
    <td><button data-adj="points">调整积分</button><button data-adj="balance">调整余额</button><button data-logs>记录</button></td></tr>`).join('')}</tbody></table></div>`;
  const doSearch = () => { members.q = $('#mq').value.trim(); render(); };
  $('#msearch').onclick = doSearch; $('#mq').onkeydown = (e) => { if (e.key === 'Enter') doSearch(); };
  const byId = Object.fromEntries(d.members.map((x) => [x.id, x]));
  m.querySelectorAll('[data-adj]').forEach((b) => b.onclick = () => {
    const x = byId[b.closest('tr').dataset.id], type = b.dataset.adj, isP = type === 'points';
    modal(`${isP ? '调整积分' : '调整储值余额'} · ${x.phone}`, `<p class="muted">当前：${isP ? x.points + ' 分' : '¥' + x.balance_yuan}。正数增加，负数扣减。</p>
      <label>${isP ? '变动积分（整数）' : '变动金额（元，最多两位小数）'}<input name="delta" type="number" ${isP ? 'step="1"' : 'step="0.01"'} required /></label>
      <label>原因（必填，会记录在日志里）<input name="reason" required maxlength="100" /></label>`,
      async (fd) => { await api('POST', `/members/${x.id}/adjust`, { type, delta: fd.get('delta'), reason: fd.get('reason') }); toast('已调整'); });
  });
  m.querySelectorAll('[data-logs]').forEach((b) => b.onclick = guard(async () => {
    const x = byId[b.closest('tr').dataset.id];
    const r = await api('GET', `/members/${x.id}/logs`);
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = `<div class="modal"><h2>${esc(x.phone)} 的变动记录</h2><table><thead><tr><th>时间</th><th>类型</th><th>变动</th><th>变动后</th><th>原因</th><th>操作人</th></tr></thead><tbody>
      ${r.logs.map((l) => `<tr><td>${new Date(l.created_at).toLocaleString('zh-CN')}</td><td>${l.kind === 'points' ? '积分' : '余额'}</td><td>${l.kind === 'points' ? l.delta : yuan(l.delta)}</td><td>${l.kind === 'points' ? l.after : yuan(l.after)}</td><td>${esc(l.reason)}</td><td>${esc(l.operator)}</td></tr>`).join('')}</tbody></table>
      <div style="margin-top:12px"><button id="lg-close">关闭</button></div></div>`;
    document.body.appendChild(bg); bg.querySelector('#lg-close').onclick = () => bg.remove();
  }));
}

if (window.__demoEngine) {
  token = 'demo-admin';
  mountStaticDemoChrome();
  start();
} else if (token) start();
else $('#login').classList.remove('hidden');
