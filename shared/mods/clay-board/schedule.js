// Shared by native Clay and the browser. A history entry proves only that a
// ticket appeared on that day. Its phase dates below are a planning estimate.
const day = 86400000;

/** @param {number} value */
export function dateLabel(value) {
  const d = new Date(value * day);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return month[d.getUTCMonth()] + " " + d.getUTCDate();
}

/** @typedef {{id:string, title:string, emoji?:string, codename?:string, kind?:string}} Project */
/** @typedef {{id:string, title:string, effort:string, status:string, next:string, doneWhen:string,
 * phases?:string[], completedPhases?:number}} Work */
/** @typedef {{start:number, end:number}} Span */

/** @param {Span[]} children */
function span(children) {
  const dated = children.filter(row => Number.isFinite(row.start));
  return dated.length ? { start: Math.min(...dated.map(r => r.start)), end: Math.max(...dated.map(r => r.end)) }
    : { start: NaN, end: NaN };
}

/** @param {{goals:Project[],efforts:{id:string,title:string,goal:string}[],tickets:Work[],
 * history?:{at:string,added:string[]}[]}} data
 * @param {string} [filter] */
export function schedule(data, filter = "all") {
  /** @type {Map<string,number>} */
  const created = new Map();
  for (const event of data.history ?? []) {
    const at = Date.parse(event.at + "T00:00:00Z");
    if (!Number.isFinite(at) || !Array.isArray(event.added)) continue;
    for (const id of event.added) created.set(id, at / day);
  }
  const projects = data.goals.map(goal => {
    const efforts = data.efforts.filter(e => e.goal === goal.id).map(effort => {
      const tickets = data.tickets.filter(t => t.effort === effort.id &&
        (filter === "all" || (filter === "remaining" ? t.status !== "done" : t.status === filter)))
        .map(ticket => {
          const names = Array.isArray(ticket.phases) ? ticket.phases : [];
          const start = names.length ? created.get(ticket.id) ?? NaN : NaN;
          const done = ticket.status === "done" ? names.length : ticket.completedPhases ?? 0;
          const phases = names.map((name, index) => ({
            name, at: start + index,
            status: index < done ? "done" : index === done ? ticket.status : "open"
          }));
          return { ...ticket, phases, done, start, end: start + phases.length };
        });
      return { ...effort, tickets, ...span(tickets) };
    }).filter(e => e.tickets.length || filter === "all");
    return { ...goal, efforts, ...span(efforts) };
  }).filter(p => p.efforts.length || filter === "all");
  const { start, end } = span(projects);
  const count = Number.isFinite(start) ? end - start : 0;
  // Bound the number of displayed columns on long-lived projects.
  const stride = Math.max(1, Math.ceil(count / 84));
  const columns = Array.from({length: Math.ceil(count / stride)}, (_, i) => start + i * stride);
  return { projects, start, end, count, stride, columns };
}

// Native Herdr can only load JS inside this mod. Keep ISO boundaries in sync
// with packages/epic-timeline/src/weeks.ts via the cross-renderer tests.
/** @param {number} at */
function monday(at) { return at - ((at + 3) % 7 + 7) % 7; }

/** @param {number} at @param {number} start @param {number} end */
export function isoWeek(at, start, end) {
  if (![at, start, end].every(Number.isFinite) || at < start || at >= end) return null;
  const first = monday(at);
  const year = new Date((first + 3) * day).getUTCFullYear();
  const jan4 = new Date(0);
  jan4.setUTCFullYear(year, 0, 4);
  const number = 1 + (first - monday(jan4.getTime() / day)) / 7;
  return { start: Math.max(first, start), end: Math.min(first + 7, end), year, label: "W" + String(number).padStart(2, "0") };
}

// Treat the operator's local date as a date-only value, just like a ticket.
// All subsequent arithmetic is in integer days, including through DST changes.
/** @param {Date} now */
export function calendarDay(now = new Date()) {
  const date = new Date(0);
  return date.setUTCFullYear(now.getFullYear(), now.getMonth(), now.getDate()) / day;
}

/** @param {ReturnType<typeof isoWeek>} week @param {number} offset */
export function jumpYear(week, offset) {
  const jan4 = new Date(0);
  const year = week.year + offset;
  const first = monday(jan4.setUTCFullYear(year, 0, 4) / day);
  const last = monday(jan4.setUTCFullYear(year + 1, 0, 4) / day) - 7;
  return Math.min(last, first + 7 * (Number(week.label.slice(1)) - 1));
}

// The viewport never changes recorded dates. In browse mode it always has
// five weeks, even with an empty filter or a focus far outside scheduled work.
// Fit groups long spans into at most seven equal-scale, Monday-aligned bands.
/** @param {Span} plan @param {{focus?:number,fit?:boolean}} ui @param {number} today */
export function weekWindow(plan, ui, today = calendarDay()) {
  const dated = Number.isFinite(plan.start) && Number.isFinite(plan.end) && plan.end > plan.start;
  const fit = !!ui.fit && dated;
  const selected = monday(fit ? plan.start : Number.isFinite(ui.focus) ? ui.focus : today);
  const start = fit ? selected : selected - 14;
  const end = fit ? monday(plan.end - 1) + 7 : selected + 21;
  const current = isoWeek(selected, start, end);
  const total = end - start;
  const hop = 7 * Math.ceil(total / 49);
  const bands = [];
  for (let at = start; at < end; at += hop) {
    const week = isoWeek(at, start, end);
    const until = Math.min(end, at + hop);
    bands.push({ ...week, end: until, grouped: until - at > 7 });
  }
  return { start, end, total, current, bands, dated, fit };
}
