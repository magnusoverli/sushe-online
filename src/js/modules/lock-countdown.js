const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const twoDigits = (value) => String(value).padStart(2, '0');

// At exactly one day, the next change is one second away.
const tickSize = (remainingMs) => (remainingMs > DAY ? MINUTE : SECOND);

export function formatLockCountdown(remainingMs) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '';
  const tick = tickSize(remainingMs);
  const remaining = Math.ceil(remainingMs / tick) * tick;
  const days = Math.floor(remaining / DAY);
  const hours = Math.floor((remaining % DAY) / HOUR);
  const minutes = Math.floor((remaining % HOUR) / MINUTE);
  const seconds = (remaining % MINUTE) / SECOND;
  const prefix = days
    ? `${twoDigits(days)} ${days === 1 ? 'day' : 'days'}, `
    : '';
  const clock = [minutes];
  if (days || hours) clock.unshift(hours);
  if (!days) clock.push(seconds);
  return `Lockdown in: ${prefix}${clock.map(twoDigits).join(':')}`;
}

export function createLockCountdown({ doc, getActiveList }) {
  let deadlines = new Map();
  let serverOffset = 0;
  let timer;

  function refresh() {
    clearTimeout(timer);
    const list = getActiveList();
    const deadline = list?.isMain ? deadlines.get(Number(list.year)) : null;
    const remaining = deadline ? deadline - (Date.now() + serverOffset) : 0;
    const text = formatLockCountdown(remaining);
    for (const slot of doc.querySelectorAll('[data-lock-countdown]')) {
      slot.hidden = !text;
      if (slot.textContent !== text) slot.textContent = text;
    }
    if (text) {
      const tick = tickSize(remaining);
      timer = setTimeout(refresh, remaining % tick || tick);
    }
  }

  function setSchedules(schedules = [], nextLockInMs) {
    deadlines = new Map(
      schedules.map(({ year, lockAt }) => [Number(year), Date.parse(lockAt)])
    );
    // The server reports the time to the earliest lock using its own clock.
    serverOffset =
      deadlines.size && Number.isFinite(nextLockInMs)
        ? Math.min(...deadlines.values()) - nextLockInMs - Date.now()
        : 0;
    refresh();
  }

  return { refresh, setSchedules };
}
