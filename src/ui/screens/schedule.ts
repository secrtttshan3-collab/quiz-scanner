// Syllabus topic scheduler: topics laid onto class days, ticked off as taught.
import { localDate } from '../../attendance';
import { parseDates, parseTopics, progress, schedule, toCsv, type Plan } from '../../schedule';
import { allPlans, deletePlan, savePlan } from '../../store/records';
import type { Screen } from '../app';
import { download, h } from '../dom';

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const scheduleScreen: Screen = (el) => {
  let left = false;
  let message = '';
  let plan: Plan | undefined; // the saved plan on show
  let form = { id: '', start: localDate(), days: [1, 3] as number[], skip: '', topics: '' };

  const open = (p: Plan) => {
    plan = p;
    form = { id: p.id, start: p.start, days: p.days, skip: p.skip.join(', '), topics: p.topics.map((t) => `${t.title} | ${t.meetings}`).join('\n') };
    message = '';
    void redraw();
  };

  const save = async () => {
    const id = form.id.trim();
    const topics = parseTopics(form.topics);
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(form.start);
    const error = !id ? 'Type the class name.' : !valid ? 'Pick the start date.' : !form.days.length ? 'Tick at least one class day.' : !topics.length ? 'Type at least one topic.' : '';
    if (error) return ((message = error), void redraw());
    const taught = new Set(plan?.id === id ? plan.topics.filter((t) => t.done).map((t) => t.title) : []);
    const next: Plan = { id, start: form.start, days: form.days, skip: parseDates(form.skip), topics: topics.map((t) => ({ ...t, done: taught.has(t.title) })) };
    if (plan?.id !== id && (await allPlans()).some((p) => p.id === id) && !confirm(`Replace the saved plan for ${id}?`)) return;
    try {
      await savePlan(next);
      plan = next;
      message = 'Saved.';
    } catch (e) {
      message = `Not saved: ${(e as Error).message}`;
    }
    void redraw();
  };

  const tick = async (i: number, done: boolean) => {
    if (!plan) return;
    const next = { ...plan, topics: plan.topics.map((t, j) => (j === i ? { ...t, done } : t)) };
    try {
      await savePlan(next);
      plan = next;
      message = '';
    } catch (e) {
      message = `Not saved: ${(e as Error).message}`;
    }
    void redraw();
  };

  const field = (name: keyof typeof form, tag: 'input' | 'textarea', props: Record<string, unknown> = {}) => {
    const f = h(tag, { name, ...props });
    f.value = String(form[name]);
    f.addEventListener('input', () => ((form as Record<string, unknown>)[name] = f.value));
    return f;
  };

  const days = () =>
    WEEK.map((d, i) => {
      const box = h('input', { type: 'checkbox', name: `day${i}`, checked: form.days.includes(i) });
      box.addEventListener('change', () => (form.days = box.checked ? [...form.days, i] : form.days.filter((x) => x !== i)));
      return h('label', {}, box, d, ' ');
    });

  const report = () => {
    if (!plan) return [];
    const rows = schedule(plan);
    const p = progress(rows);
    const today = localDate();
    const status = (r: (typeof rows)[number]) => (r.done ? (r.to > today ? 'ahead' : 'taught') : !r.from ? 'beyond the calendar' : r.to < today ? 'behind' : r.from <= today ? 'now' : '');
    return [
      h('h2', {}, `${plan.id}: ${p.done} of ${rows.length} topics taught`),
      h('p', { class: p.behind ? 'warn' : '', role: 'status' }, p.behind ? `${p.behind} topic${p.behind === 1 ? ' is' : 's are'} behind schedule.` : 'On schedule.', p.ahead ? ` ${p.ahead} taught ahead.` : ''),
      h('p', { class: 'no-print' }, h('button', { type: 'button', onclick: () => download(`${plan!.id} schedule.csv`, toCsv(rows), 'text/csv') }, 'Save as spreadsheet (CSV)'), ' ', h('button', { type: 'button', onclick: () => window.print() }, 'Print')),
      h(
        'div',
        { class: 'scroll' },
        h(
          'table',
          {},
          h('thead', {}, h('tr', {}, ...['Taught', 'Topic', 'Meetings', 'From', 'To', ''].map((t) => h('th', {}, t)))),
          h(
            'tbody',
            {},
            ...rows.map((r, i) => {
              const box = h('input', { type: 'checkbox', checked: r.done, 'aria-label': `${r.title} taught` });
              box.addEventListener('change', () => void tick(i, box.checked));
              return h('tr', {}, h('td', {}, box), h('td', {}, r.title), h('td', {}, String(r.meetings)), h('td', {}, r.from), h('td', {}, r.to), h('td', {}, status(r)));
            }),
          ),
        ),
      ),
    ];
  };

  const redraw = async () => {
    const saved = await allPlans();
    if (left) return;
    el.replaceChildren(
      h('h1', {}, 'Schedule'),
      h('p', { role: 'status', class: 'no-print' }, message),
      h(
          'ul',
          { class: 'no-print' },
          ...saved.map((p) =>
            h(
              'li',
              {},
              `${p.id} `,
              h('button', { type: 'button', onclick: () => open(p) }, 'Open'),
              ' ',
              h(
                'button',
                {
                  type: 'button',
                  onclick: async () => {
                    if (!confirm(`Delete the plan for ${p.id}?`)) return;
                    await deletePlan(p.id);
                    if (plan?.id === p.id) plan = undefined;
                    void redraw();
                  },
                },
                'Delete',
              ),
            ),
          ),
        ),
      h(
        'form',
        { class: 'no-print', onsubmit: (e: Event) => (e.preventDefault(), void save()) },
        h('p', {}, h('label', {}, 'Class', field('id', 'input', { maxLength: 60, placeholder: 'e.g. BSIT 1-A' })), ' ', h('label', {}, 'First class', field('start', 'input', { type: 'date' }))),
        h('p', {}, 'Class days: ', ...days()),
        h('p', {}, h('label', {}, 'No-class dates (YYYY-MM-DD, any separator)', field('skip', 'textarea', { rows: 2 }))),
        h('p', {}, h('label', {}, 'Topics, one per line; add " | 3" for 3 meetings', field('topics', 'textarea', { rows: 8 }))),
        h('button', { type: 'submit', class: 'primary' }, 'Save plan'),
      ),
      ...report(),
    );
  };

  redraw().catch((e) => el.replaceChildren(h('p', { class: 'warn' }, `The schedule cannot be opened: ${(e as Error).message}`)));
  return () => {
    left = true;
  };
};
