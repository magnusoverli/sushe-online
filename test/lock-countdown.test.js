const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  formatLockCountdown,
  createLockCountdown,
} = require('../src/js/modules/lock-countdown.js');

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

test('countdown adds seconds in the last day and drops hours in the last hour', () => {
  assert.equal(formatLockCountdown(DAY), 'Lockdown in: 01 day, 00:00');
  assert.equal(formatLockCountdown(DAY - SECOND), 'Lockdown in: 23:59:59');
  assert.equal(formatLockCountdown(HOUR), 'Lockdown in: 01:00:00');
  assert.equal(formatLockCountdown(HOUR - SECOND), 'Lockdown in: 59:59');
  assert.equal(formatLockCountdown(MINUTE), 'Lockdown in: 01:00');
  assert.equal(formatLockCountdown(1), 'Lockdown in: 00:01');
  for (const ms of [0, -1, NaN]) assert.equal(formatLockCountdown(ms), '');
});

function setupCountdown(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  const list = { year: 2026, isMain: true };
  const slot = {};
  const countdown = createLockCountdown({
    doc: { querySelectorAll: () => [slot] },
    getActiveList: () => list,
  });
  return { slot, list, countdown };
}

test('the timer switches to second ticks at one day and stops at the deadline', (t) => {
  const { slot, countdown } = setupCountdown(t);
  const schedule = [{ year: 2026, lockAt: '2027-01-01T00:00:00Z' }];
  countdown.setSchedules(schedule, DAY + 500);
  assert.equal(slot.textContent, 'Lockdown in: 01 day, 00:01');
  t.mock.timers.tick(500);
  assert.equal(slot.textContent, 'Lockdown in: 01 day, 00:00');
  t.mock.timers.tick(SECOND);
  assert.equal(slot.textContent, 'Lockdown in: 23:59:59');
  countdown.setSchedules(schedule, HOUR);
  t.mock.timers.tick(SECOND);
  assert.equal(slot.textContent, 'Lockdown in: 59:59');
  countdown.setSchedules(schedule, 1500);
  t.mock.timers.tick(500);
  assert.equal(slot.textContent, 'Lockdown in: 00:01');
  t.mock.timers.tick(SECOND);
  assert.ok(slot.hidden);
});

test('changing or cancelling a schedule updates only the selected main list', (t) => {
  const { slot, list, countdown } = setupCountdown(t);
  const first = { year: 2025, lockAt: '2027-01-01T00:00:00Z' };
  const second = { year: 2026, lockAt: '2027-01-03T02:00:00Z' };
  countdown.setSchedules([second, first], 60000);
  assert.equal(slot.textContent, 'Lockdown in: 02 days, 02:01');
  t.mock.timers.tick(60000);
  assert.equal(slot.textContent, 'Lockdown in: 02 days, 02:00');
  countdown.setSchedules([second], 120000);
  assert.equal(slot.textContent, 'Lockdown in: 02:00');
  list.isMain = false;
  countdown.refresh();
  assert.ok(slot.hidden);
  list.isMain = true;
  countdown.refresh();
  assert.ok(!slot.hidden);
  countdown.setSchedules([]);
  t.mock.timers.tick(60000);
  assert.ok(slot.hidden);
  assert.equal(slot.textContent, '');
});
