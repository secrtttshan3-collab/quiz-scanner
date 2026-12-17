// Item analysis of the scanned quiz, and of results saved earlier.
import { RETEACH_BELOW, analyze, toCsv, verdict } from '../../analysis';
import { localDate } from '../../attendance';
import { allAnalyses, deleteAnalysis, saveAnalysis, type Analysis } from '../../store/records';
import type { Screen } from '../app';
import { download, h } from '../dom';
import { currentRecord, needsSet, openFlags, state } from '../state';

const HEADINGS = ['Item', 'Key', 'Correct', 'A', 'B', 'C', 'D', 'E', 'blank', 'Discrim.', ''];

export const analysisScreen: Screen = (el) => {
  let opened: Analysis | undefined; // a saved one, chosen from the list
  let section = currentRecord()?.name.replace(/\.xlsx$/i, '') ?? '';
  let typed = false; // until the teacher types, the name these scans were saved under wins
  let hardest = false;
  let message = '';
  let left = false;

  const report = (a: Analysis) => {
    const stats = analyze(a.answers, a.key);
    const shown = hardest ? [...stats].sort((x, y) => x.correct - y.correct) : stats;
    const rows = shown.map(({ item, key, correct, counts: c, discrimination: d }) =>
      h(
        'tr',
        {},
        ...[item, key, `${Math.round(correct * 100)}%`, c.A, c.B, c.C, c.D, c.E, c.blank].map((v) => h('td', {}, String(v))),
        h('td', {}, d === null ? '-' : `${d.toFixed(2)} ${verdict(d)}`),
        h('td', {}, correct < RETEACH_BELOW ? h('strong', {}, 'reteach') : ''),
      ),
    );
    const name = [a.title, a.section].filter(Boolean).join(' - ');
    const reteach = stats.filter((s) => s.correct < RETEACH_BELOW).length;
    const avg = Math.round((stats.reduce((n, s) => n + s.correct, 0) / stats.length) * 100);
    const hardestItem = [...stats].sort((x, y) => x.correct - y.correct)[0];
    const tile = (big: string, label: string, alert = false) =>
      h('div', { class: alert ? 'stat alert' : 'stat' }, h('b', {}, big), h('span', {}, label));
    return [
      h('h2', {}, `${name || 'This quiz'} - ${a.answers.length} sheet${a.answers.length === 1 ? '' : 's'}`),
      a.answers.length < 10 && h('p', {}, 'The discrimination index needs at least 10 sheets.'),
      h(
        'div',
        { class: 'stats no-print' },
        tile(String(a.answers.length), a.answers.length === 1 ? 'Sheet' : 'Sheets'),
        tile(`${avg}%`, 'Average correct'),
        tile(`Item ${hardestItem.item}`, `Hardest · ${Math.round(hardestItem.correct * 100)}% right`),
        tile(String(reteach), reteach === 1 ? 'Item to reteach' : 'Items to reteach', reteach > 0),
      ),
      h(
        'p',
        { class: 'no-print toolbar' },
        h('button', { type: 'button', 'aria-pressed': String(hardest), onclick: () => ((hardest = !hardest), void redraw()) }, 'Hardest first'),
        ' ',
        h('button', { type: 'button', onclick: () => window.print() }, 'Print'),
        ' ',
        h(
          'button',
          { type: 'button', onclick: () => download(`${name} item analysis.csv`, toCsv(stats), 'text/csv') },
          'Save as spreadsheet (CSV)',
        ),
      ),
      h(
        'div',
        { class: 'scroll' },
        h('table', {}, h('thead', {}, h('tr', {}, ...HEADINGS.map((t) => h('th', {}, t)))), h('tbody', {}, ...rows)),
      ),
    ];
  };

  /** The quiz in memory: its results once every flag is settled, with the means to keep them. */
  const current = (saved: Analysis[]) => {
    const quiz = state.quiz;
    const read = state.sheets.flatMap((s) => ('error' in s.result ? [] : [s.result.answers]));
    if (!quiz || !read.length) return [h('p', { class: 'empty' }, 'No scanned quiz right now. ', h('a', { href: '#/capture' }, 'Go to Scan'))];
    const unread = state.sheets.filter(needsSet).length;
    if (unread)
      return [h('p', { class: 'warn' }, `Sheets that need a set chosen: ${unread}. `, h('a', { href: '#/review' }, 'Go to Review'))];
    const flags = state.sheets.reduce((sum, s) => sum + openFlags(s).length, 0);
    if (flags)
      return [h('p', { class: 'warn' }, `${flags} flagged item${flags === 1 ? '' : 's'} to check first. `, h('a', { href: '#/review' }, 'Go to Review'))];

    const now = (): Analysis => ({ title: quiz.id, section: section.trim(), date: localDate(), key: quiz.key, answers: read });
    const same = (a: Analysis) => a.title === quiz.id && JSON.stringify([a.key, a.answers]) === JSON.stringify([quiz.key, read]);
    const kept = saved.find((a) => same(a) && a.section === section.trim()) ?? (typed ? undefined : saved.find(same));
    if (kept && !typed) section = kept.section;

    const input = h('input', { name: 'section', value: section, maxLength: 60, placeholder: 'e.g. BSIT 1-A' });
    input.addEventListener('input', () => ((section = input.value), (typed = true)));
    const save = async () => {
      const a = now();
      if (!a.section) {
        message = 'Type the section first.';
        return redraw();
      }
      const old = saved.find((s) => s.title === a.title && s.section === a.section);
      if (old && !same(old) && !confirm(`Replace the results saved for ${a.title} - ${a.section} on ${old.date}?`)) return;
      try {
        await saveAnalysis(a);
        message = 'Saved.';
      } catch (e) {
        message = `Not saved: ${(e as Error).message}`;
      }
      redraw();
    };

    return [
      h('p', { class: 'no-print' }, h('label', {}, 'Section', input), h('button', { type: 'button', class: 'primary', onclick: save }, 'Save results')),
      !kept && h('p', { class: 'warn no-print' }, 'Not saved yet: scans are lost when the app is closed.'),
      ...report(now()),
    ];
  };

  const redraw = async () => {
    const saved = await allAnalyses();
    if (left) return;
    const list = saved
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((a) =>
        h(
          'li',
          { class: 'card' },
          h('h3', { class: 'card-title' }, a.title),
          h('p', { class: 'card-meta' }, `${a.section} (${a.date})`),
          h(
            'div',
            { class: 'card-actions' },
            h('button', { type: 'button', onclick: () => ((opened = a), (message = ''), void redraw()) }, 'Open'),
            h(
              'button',
              {
                type: 'button',
                onclick: async () => {
                  if (!confirm(`Delete the saved results of ${a.title} - ${a.section}?`)) return;
                  await deleteAnalysis(a);
                  opened = undefined;
                  redraw();
                },
              },
              'Delete',
            ),
          ),
        ),
      );

    el.replaceChildren(
      ...([
        h('h1', {}, 'Item analysis'),
        h('p', { role: 'status', class: 'no-print' }, message),
        opened && h('p', { class: 'no-print' }, h('button', { type: 'button', onclick: () => ((opened = undefined), void redraw()) }, 'Back to the scanned quiz')),
        ...(opened ? report(opened) : current(saved)),
        list.length > 0 && h('div', { class: 'no-print' }, h('h2', {}, 'Saved results'), h('ul', {}, ...list)),
      ].filter(Boolean) as HTMLElement[]),
    );
  };

  redraw().catch((e) => el.replaceChildren(h('p', { class: 'warn' }, `Item analysis cannot be opened: ${(e as Error).message}`)));
  return () => {
    left = true;
  };
};
