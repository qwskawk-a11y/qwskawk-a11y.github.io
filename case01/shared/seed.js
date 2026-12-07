import { addDays } from './lib.js';

export const DEFAULT_SETTINGS = {
  shop_name: '暖光美发美甲工作室（演示店）',
  shop_intro: '社区小店示例：剪发造型、美甲、头皮护理。本站为演示项目，数据均为虚构。',
  address: '示例市示例区示例路 88 号（虚构）',
  phone: '400-000-0000',
  hours: JSON.stringify({
    0: ['10:00', '19:00'], 1: null, 2: ['10:00', '21:00'], 3: ['10:00', '21:00'],
    4: ['10:00', '21:00'], 5: ['10:00', '21:00'], 6: ['10:00', '21:00'],
  }),
  slot_minutes: '30',
  capacity: '2',
  advance_days: '14',
};

export const SEED_SERVICES = [
  { id: 1, name: '女士剪发造型', description: '洗剪吹一条龙，含造型打理', duration_min: 60, price: 88, active: 1, sort: 1 },
  { id: 2, name: '男士剪发', description: '精致修剪，含洗吹', duration_min: 30, price: 48, active: 1, sort: 2 },
  { id: 3, name: '基础美甲', description: '修形、护理、单色涂色', duration_min: 60, price: 128, active: 1, sort: 3 },
  { id: 4, name: '日式美甲（含简单款式）', description: '单色 + 手绘装饰，约 90 分钟', duration_min: 90, price: 198, active: 1, sort: 4 },
  { id: 5, name: '头皮护理', description: '深层清洁 + 按摩，缓解油脂与压力', duration_min: 60, price: 168, active: 1, sort: 5 },
];

export const SEED_STAFF = [
  { id: 1, name: 'Amy', title: '首席造型师', active: 1 },
  { id: 2, name: 'Lily', title: '美甲师', active: 1 },
  { id: 3, name: 'Tom', title: '发型师', active: 1 },
];

export const SEED_MEMBERS = [
  { id: 1, phone: '13800000001', name: '示例会员·小王', points: 560, balance: 20000 },
  { id: 2, phone: '13800000002', name: '示例会员·小李', points: 2300, balance: 50000 },
  { id: 3, phone: '13800000003', name: '示例会员·小张', points: 40, balance: 0 },
];

export const SEED_LOGS = [
  { id: 1, member_id: 1, kind: 'points', delta: 560, after: 560, reason: '开业赠送 / 历史消费', operator: 'seed' },
  { id: 2, member_id: 1, kind: 'balance', delta: 20000, after: 20000, reason: '到店储值（线下收款，手工记账）', operator: 'seed' },
  { id: 3, member_id: 2, kind: 'points', delta: 2300, after: 2300, reason: '历史消费', operator: 'seed' },
  { id: 4, member_id: 2, kind: 'balance', delta: 50000, after: 50000, reason: '到店储值（线下收款，手工记账）', operator: 'seed' },
  { id: 5, member_id: 3, kind: 'points', delta: 40, after: 40, reason: '新会员礼', operator: 'seed' },
];

/** 相对「今天」的演示预约（与 server/db.js 种子一致） */
export function seedBookings(today) {
  const yesterday = addDays(today, -1);
  const tomorrow = addDays(today, 1);
  return [
    { id: 1, member_id: 1, service_id: 2, staff_id: 3, date: yesterday, start_min: 15 * 60, end_min: 15 * 60 + 30, status: 'confirmed', name: '小王', note: '昨日已到店（演示：可立即标记完成）', price: 48 },
    { id: 2, member_id: 1, service_id: 1, staff_id: 1, date: today, start_min: 15 * 60, end_min: 16 * 60, status: 'confirmed', name: '小王', note: '', price: 88 },
    { id: 3, member_id: 2, service_id: 3, staff_id: 2, date: today, start_min: 16 * 60, end_min: 17 * 60, status: 'pending', name: '小李', note: '想做裸色', price: 128 },
    { id: 4, member_id: 3, service_id: 2, staff_id: 3, date: tomorrow, start_min: 11 * 60, end_min: 11 * 60 + 30, status: 'pending', name: '小张', note: '', price: 48 },
  ];
}

export const DEMO_BANNER = '演示版，数据只存在你的浏览器里，未接微信支付';
export const STORAGE_KEY = 'case01-store-booking-demo-v1';
