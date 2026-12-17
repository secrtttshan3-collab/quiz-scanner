import type { Roster } from '../../attendance';
import { TERMS, normalizeName, type Term } from '../../excel/classRecord';
import { layout } from '../../geometry';
import type { Gray } from '../../omr/read';
import type { Mark } from '../../scoring';
import { printedAt } from '../../sets';
import { scoped } from '../../store/profile';
import { allRosters, importRoster } from '../../store/records';
import type { Screen } from '../app';
import { h } from '../dom';
import { chooseSet, needsSet, openFlags, readConfig, resolveItem, state, type SessionSheet, connectedRecords } from '../state';
import { examPicker } from '../workbook';

const SUGGESTIONS = 8;

export function filterRoster(names: string[], query: string): string[] {
  const words = normalizeName(query).split(' ').filter(Boolean);
  return words.length ? names.filter((n) => words.every((w) => normalizeName(n).includes(w))) : [];
}

/** Draws part of a grey image (pixel rectangle) at a given on-screen width. */
function crop(img: Gray, x: number, y: number, w: number, ht: number, shown: number, alt: string): HTMLCanvasElement {
  const [cx, cy, cw, ch] = [x, y, w, ht].map(Math.round);
  const canvas = h('canvas', { width: cw, height: ch, role: 'img', 'aria-label': alt, style: `width:${shown}px` });
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const out = ctx.createImageData(cw, ch);
    const d = out.data;
    for (let j = 0; j < ch; j++)
      for (let i = 0; i < cw; i++) {
        const v = img.data[(cy + j) * img.w + cx + i] ?? 255;
        const p = (j * cw + i) * 4;
        d[p] = d[p + 1] = d[p + 2] = v;
        d[p + 3] = 255;
      }
    ctx.putImageData(out, 0, 0);
  }
  return canvas;
}

const whole = (img: Gray, shown: number, alt: string) => crop(img, 0, 0, img.w, img.h, shown, alt);

export const reviewScreen: Screen = (el) => {
  // Saved class lists give the names while no class record is open.
  let saved: Roster[] = [];
  let [classId, term]: [string, Term] = JSON.parse(localStorage.getItem(scoped('grade-roster')) ?? '["","prelim"]');
  let message = '';

  const savedNames = (id: string, t: Term) => saved.find((r) => r.classId === id && r.term === t)?.names ?? [];
  const firstTerm = (id: string) => TERMS.find((t) => savedNames(id, t).length) ?? 'prelim';

  const choose = (id: string, t: Term) => {
    [classId, term, message] = [id, t, ''];
    localStorage.setItem(scoped('grade-roster'), JSON.stringify([id, t]));
    redraw();
  };

  const upload = async (file: File) => {
    try {
      const added = await importRoster(file);
      if (added.found) {
        saved = await allRosters();
        choose(added.classId, firstTerm(added.classId));
        return;
      }
      message = `No student names found in column B of ${added.classId}.`;
    } catch (e) {
      message = `Not saved: ${(e as Error).message}`;
    }
    redraw();
  };

  const rosterPicker = () => {
    const file = h('input', { type: 'file', accept: '.xlsx', name: 'class-list' });
    file.addEventListener('change', () => file.files?.[0] && upload(file.files[0]));
    const classes = [...new Set(saved.map((r) => r.classId))];
    const classSelect = h('select', { name: 'roster-class' }, ...classes.map((c) => h('option', { value: c, selected: c === classId }, c)));
    classSelect.addEventListener('change', () => choose(classSelect.value, term));
    const termSelect = h('select', { name: 'roster-term' }, ...TERMS.map((t) => h('option', { value: t, selected: t === term }, t)));
    termSelect.addEventListener('change', () => choose(classId, termSelect.value as Term));
    return h(
      'div',
      {},
      h('p', {}, h('label', {}, 'Add or refresh a class list', file)),
      message && h('p', { class: 'warn', role: 'alert' }, message),
      classes.length > 0 && h('div', {}, h('label', {}, 'Class', classSelect), h('label', {}, 'Term', termSelect)),
      classes.length > 0 && !savedNames(classId, term).length && h('p', { class: 'warn' }, `No names on the “${term}” sheet of this class.`),
    );
  };

  const redraw = () => {
    el.replaceChildren(h('h1', {}, 'Review'));
    const quiz = state.quiz;
    if (!quiz || !state.sheets.length) {
      el.append(h('p', { class: 'empty' }, 'Nothing scanned yet. ', h('a', { href: '#/capture' }, 'Go to Scan')));
      return;
    }
    el.append(
      h('p', {}, `Quiz: ${quiz.id}. ${state.sheets.length} sheets.`),
      examPicker(redraw),
      ...(connectedRecords().length ? [] : [rosterPicker()]),
      ...state.sheets.flatMap((s, i) => [
        s.source && s.source !== state.sheets[i - 1]?.source && batchHead(s.source),
        card(s, i, quiz.key.length),
      ]).filter((n) => !!n),
      h('p', {}, h('a', { href: '#/write' }, 'Continue to Class record')),
    );
  };

  /** One uploaded file's sheets, with a button to drop them all once they are recorded. */
  const batchHead = (source: string) => {
    const batch = state.sheets.filter((s) => s.source === source);
    const recorded = batch.filter((s) => s.written).length;
    const left = batch.length - recorded;
    return h(
      'div',
      { class: 'batch' },
      h('strong', {}, source),
      ` · ${batch.length} sheet${batch.length === 1 ? '' : 's'} · ${recorded} recorded`,
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            if (left && !confirm(`${left} of ${batch.length} sheets are not recorded yet. You would need to scan them again. Clear anyway?`)) return;
            state.sheets = state.sheets.filter((s) => s.source !== source);
            redraw();
          },
        },
        'Clear this batch',
      ),
    );
  };

  const remove = (sheet: SessionSheet) =>
    h(
      'button',
      {
        type: 'button',
        onclick: () => {
          // An unreadable photo is meant to be retaken; anything that was read gets a second chance.
          if (!('error' in sheet.result) && !confirm(`Remove ${sheet.label}? You would need to scan it again.`)) return;
          state.sheets = state.sheets.filter((s) => s !== sheet);
          redraw();
        },
      },
      'Remove sheet',
    );

  const card = (sheet: SessionSheet, index: number, questions: number): HTMLElement => {
    const title = `${index + 1}. ${sheet.label}`;
    const { result } = sheet;
    if ('error' in result)
      return h(
        'article',
        { class: 'sheet-card' },
        h('h2', {}, title),
        h('p', { class: 'warn' }, 'Sheet not found in this image. Remove it and scan again.'),
        sheet.thumb && whole(sheet.thumb, 240, 'Photo that could not be read'),
        h('p', {}, remove(sheet)),
      );

    const L = layout(readConfig(questions));
    const sx = result.image.w / L.widthMm, sy = result.image.h / L.heightMm;
    const name = L.nameLine;
    const centers = result.centers;
    const full = h('details', {}, h('summary', {}, 'Whole sheet'));
    full.addEventListener('toggle', () => {
      if (full.open && full.childElementCount === 1) full.append(whole(result.image, 432, 'Scanned sheet'));
    });

    // Items are held in Set A order but named and cropped by the number printed on this sheet.
    const order = state.quiz?.orderB;
    const printed = (i: number) => printedAt(i, result.set, order);
    const unread = needsSet(sheet);
    const flagged = unread
      ? []
      : result.grade.perItem
          .flatMap((p, i) => (p === 'flagged' || sheet.resolved.has(i) ? [i] : []))
          .sort((a, b) => printed(a) - printed(b));
    const flags = flagged.map((i) => {
      const no = printed(i) + 1;
      const first = centers[(no - 1) * 4], last = centers[(no - 1) * 4 + 3];
      const settled = sheet.resolved.has(i);
      const mark = result.answers[i];
      const choose = (value: Mark, label: string) =>
        h(
          'button',
          {
            type: 'button',
            'aria-pressed': String(settled && mark === value),
            class: settled && mark === value ? 'primary' : '',
            onclick: () => {
              resolveItem(sheet, i, value);
              state.unsaved = true;
              redraw();
            },
          },
          label,
        );
      // Extra room above and to the left: students put an X there.
      const left = (first.x - 11) * sx;
      const picture = crop(result.image, left, (first.y - 4.5) * sy, (last.x - first.x + 15) * sx, 7.5 * sy, 310, `Bubbles of item ${no}. Click the correct answer.`);
      picture.title = 'Click the bubble that is the answer';
      picture.style.cursor = 'pointer';
      // A click on the picture picks the nearest of the item's four bubbles.
      picture.addEventListener('click', (e) => {
        const at = left + ((e.clientX - picture.getBoundingClientRect().left) / picture.getBoundingClientRect().width) * picture.width;
        const nearest = [0, 1, 2, 3].reduce((best, k) =>
          Math.abs(centers[(no - 1) * 4 + k].x * sx - at) < Math.abs(centers[(no - 1) * 4 + best].x * sx - at) ? k : best, 0);
        resolveItem(sheet, i, 'ABCD'[nearest] as Mark);
        state.unsaved = true;
        redraw();
      });
      return h(
        'div',
        { class: 'flag' },
        h('strong', {}, `Item ${no}`),
        picture,
        ...[...'ABCD'].map((letter) => choose(letter as Mark, letter)),
        choose('blank', 'No answer'),
      );
    });

    const open = unread ? [] : openFlags(sheet);
    const setButton = (set: 'A' | 'B') =>
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': String(result.set === set),
          class: result.set === set ? 'primary' : '',
          onclick: () => {
            chooseSet(sheet, set);
            state.unsaved = true;
            redraw();
          },
        },
        `Set ${set}`,
      );
    const blanks = open.filter((i) => result.answers[i] === 'blank');
    const twice = sheet.student && state.sheets.some((s) => s !== sheet && s.student === sheet.student);
    const alreadyScored = sheet.student && state.scored.has(normalizeName(sheet.student));

    return h(
      'article',
      { class: 'sheet-card' },
      h('h2', {}, title, sheet.written && ' ', sheet.written && h('span', { class: 'badge' }, 'Recorded')),
      unread
        ? h('p', { class: 'warn' }, 'The set could not be read. Choose it to see the score.')
        : h('p', {}, h('strong', {}, `${result.grade.score} / ${questions}`), open.length ? ` · ${open.length} to check` : ''),
      order && h('p', {}, setButton('A'), ' ', setButton('B')),
      crop(result.image, 10 * sx, (name.from.y - 5) * sy, (L.widthMm - 20) * sx, 6.5 * sy, 440, 'Handwritten name'),
      assign(sheet),
      twice && h('p', { class: 'warn' }, 'This student is also on another sheet.'),
      alreadyScored && h('p', { class: 'warn' }, 'Already scored this session — writing again overwrites the first score.'),
      ...flags,
      blanks.length > 1 &&
        h(
          'button',
          {
            type: 'button',
            onclick: () => {
              blanks.forEach((i) => resolveItem(sheet, i, 'blank'));
              redraw();
            },
          },
          `Mark all ${blanks.length} empty items as no answer`,
        ),
      full,
      remove(sheet),
    );
  };

  // After a name is picked, jump to the next sheet below that still needs one, so you needn't scroll.
  const focusNextName = (after: number) => {
    const next = state.sheets.findIndex((s, i) => i > after && !s.student && !('error' in s.result));
    if (next < 0) return;
    const box = el.querySelector<HTMLInputElement>(`input[data-sheet="${next}"]`);
    box?.focus({ preventScroll: true });
    box?.scrollIntoView({ block: 'center' });
  };

  const assign = (sheet: SessionSheet): HTMLElement => {
    const set = (student: string | undefined) => {
      const from = state.sheets.indexOf(sheet);
      sheet.student = student;
      state.unsaved = true;
      redraw();
      if (student) focusNextName(from);
    };
    if (sheet.student)
      return h('p', {}, `Student: ${sheet.student} `, h('button', { type: 'button', onclick: () => set(undefined) }, 'Change name'));

    // An open record wins even when its term sheet is blank: never suggest another class's names over it.
    const books = connectedRecords();
    const names = books.length ? books.flatMap((w) => w.roster.map((r) => r.name)) : savedNames(classId, term);
    const list = h('div', { class: 'suggestions' });
    const input = h('input', {
      type: 'search',
      autocomplete: 'off',
      'data-sheet': String(state.sheets.indexOf(sheet)),
      placeholder: names.length ? 'Type a name' : 'Open or upload a class record first',
      disabled: !names.length,
    });
    input.addEventListener('input', () => {
      const matches = filterRoster(names, input.value);
      list.replaceChildren(
        ...matches.slice(0, SUGGESTIONS).map((n) => h('button', { type: 'button', onclick: () => set(n) }, n)),
      );
      if (input.value && !matches.length) list.append('No student matches.');
    });
    input.addEventListener('keydown', (e) => {
      const matches = filterRoster(names, input.value);
      if (e.key === 'Enter' && matches.length === 1) set(matches[0]);
    });
    return h('div', {}, h('label', {}, 'Student', input), list);
  };

  redraw();
  allRosters()
    .then((rosters) => {
      saved = rosters;
      // A remembered class or term that is gone falls back to the first list that has names.
      if (!saved.some((r) => r.classId === classId && r.term === term)) {
        classId = saved.find((r) => r.names.length)?.classId ?? '';
        term = firstTerm(classId);
      }
      if (!connectedRecords().length) redraw(); // with a record open nothing on screen changes
    })
    .catch((e) => {
      message = `Saved class lists cannot be opened: ${(e as Error).message}`;
      redraw();
    });
};
