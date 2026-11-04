'use strict';
function date(value = new Date()) {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const parsed = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(parsed.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Bangkok',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(parsed);
    const get = (key) => parts.find((p) => p.type === key).value;
    return get('year') + '-' + get('month') + '-' + get('day');
}
const month = (value = new Date()) => date(value).slice(0, 7);
const money = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
module.exports = { date, month, money };
