export const PRIORITIES = { high: 0, medium: 1, low: 2 };

export function localDateKey(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toDateTime(reminder) {
  return new Date(`${reminder.date}T${reminder.time}:00`);
}

export function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10) === value;
}

export function validateReminder(reminder, now = new Date(), { previous } = {}) {
  if (typeof reminder.title !== 'string' || !reminder.title.trim()) return 'Escribe un título.';
  if (!reminder.date) return 'Selecciona una fecha.';
  if (!isCalendarDate(reminder.date)) return 'La fecha no es válida.';
  if (!reminder.time) return 'Selecciona una hora.';
  if (typeof reminder.time !== 'string' || !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(reminder.time)) return 'La hora no es válida.';
  const due = toDateTime(reminder);
  if (!Number.isFinite(+due) || localDateKey(due) !== reminder.date ||
    due.getHours() !== Number(reminder.time.slice(0,2)) || due.getMinutes() !== Number(reminder.time.slice(3))) {
    return 'Esa hora no existe en la zona horaria de la agenda.';
  }
  if ((!previous || previous.date !== reminder.date || previous.time !== reminder.time) && due <= now) {
    return 'Elige una fecha y hora futuras.';
  }
  return '';
}

export function nextOccurrence(reminder) {
  const date = toDateTime(reminder);
  if (reminder.repeat === 'daily') date.setDate(date.getDate() + 1);
  if (reminder.repeat === 'weekly') date.setDate(date.getDate() + 7);
  if (reminder.repeat === 'monthly') {
    const day = date.getDate(); date.setDate(1); date.setMonth(date.getMonth() + 1);
    date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()));
  }
  if (reminder.repeat === 'custom_days') {
    const days = (reminder.repeatDays || []).map(Number);
    for(let step=0;step<7;step++){date.setDate(date.getDate()+1);if(days.includes(date.getDay()))break;}
  }
  if (reminder.repeat === 'interval') {
    const amount = Math.max(1, Number(reminder.repeatInterval || 1));
    if (reminder.repeatUnit === 'months') { const day=date.getDate();date.setDate(1);date.setMonth(date.getMonth()+amount);date.setDate(Math.min(day,new Date(date.getFullYear(),date.getMonth()+1,0).getDate())) }
    else date.setDate(date.getDate() + amount * (reminder.repeatUnit === 'weeks' ? 7 : 1));
  }
  if (reminder.repeat === 'last_day') date.setTime(new Date(date.getFullYear(),date.getMonth()+2,0,date.getHours(),date.getMinutes()).getTime());
  return { ...reminder, id: crypto.randomUUID(), completed: false, date: localDateKey(date) };
}

export function filterReminders(items, filter, query = '', today = localDateKey()) {
  const needle = query.trim().toLocaleLowerCase('es');
  return items.filter((item) => {
    const textMatches = !needle || `${item.title} ${item.notes || ''}`.toLocaleLowerCase('es').includes(needle);
    const stateMatches = filter === 'all' ||
      (filter === 'pending' && !item.completed) ||
      (filter === 'done' && item.completed) ||
      (filter === 'overdue' && !item.completed && isCalendarDate(item.date) && item.date < today) ||
      (filter === 'today' && !item.completed && item.date === today);
    return textMatches && stateMatches;
  }).sort((a, b) => {
    if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
    const time = toDateTime(a) - toDateTime(b);
    return time || PRIORITIES[a.priority] - PRIORITIES[b.priority];
  });
}

export function searchReminders(items, options = {}) {
  const needle = String(options.query || '').trim().toLocaleLowerCase('es');
  const status = options.status || (options.pendingOnly ? 'pending' : 'all');
  return items.filter(item => {
    const searchable = `${item.title} ${item.notes || ''} ${(item.tags || []).join(' ')}`.toLocaleLowerCase('es');
    const textMatches = !needle || searchable.includes(needle);
    const fromMatches = !options.dateFrom || item.date >= options.dateFrom;
    const toMatches = !options.dateTo || item.date <= options.dateTo;
    const statusMatches = status === 'all' || (status === 'pending' && !item.completed) || (status === 'completed' && item.completed);
    return textMatches && fromMatches && toMatches && statusMatches;
  }).sort((a,b)=>toDateTime(a)-toDateTime(b));
}

export function shouldReopenOnReschedule(reminder, changes = {}) {
  if (!reminder.completed) return false;
  const dateChanged = changes.date !== undefined && changes.date !== reminder.date;
  const timeChanged = changes.time !== undefined && changes.time !== reminder.time;
  return dateChanged || timeChanged;
}

export function weekRange(today = localDateKey()) {
  const date = new Date(`${today}T12:00:00`);
  const mondayOffset = date.getDay() === 0 ? 6 : date.getDay() - 1;
  const start = new Date(date); start.setDate(date.getDate() - mondayOffset);
  const end = new Date(start); end.setDate(start.getDate() + 6);
  return { start: localDateKey(start), end: localDateKey(end) };
}

export function getSummary(items, today = localDateKey()) {
  const week = weekRange(today);
  return {
    pending: items.filter((item) => !item.completed && item.date <= week.end).length,
    today: items.filter((item) => !item.completed && item.date === today).length,
    done: items.filter((item) => item.completed && item.date >= week.start && item.date <= week.end).length,
    overdue: items.filter((item) => !item.completed && item.date < today).length
  };
}
