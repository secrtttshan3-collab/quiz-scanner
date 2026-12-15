import { MAX_QUESTIONS, pageForms, type SheetConfig } from '../../geometry';
import { renderSheetSvg } from '../../sheet/generator';
import type { Screen } from '../app';
import { h } from '../dom';
import { state } from '../state';
import { examPicker } from '../workbook';

export const sheetScreen: Screen = (el) => {
  const count = h('input', { type: 'number', min: 1, max: MAX_QUESTIONS, value: state.quiz?.key.length ?? MAX_QUESTIONS });
  const title = h('input', { name: 'title', maxLength: 40, value: state.quiz?.id ?? '', autocomplete: 'off', placeholder: 'e.g. Prelim Examination' });
  const paper = h(
    'select',
    {},
    h('option', { value: 'long' }, 'Long bond (8.5 × 13 in)'),
    h('option', { value: 'short' }, 'Short bond (8.5 × 11 in)'),
  );
  const print = h('button', { class: 'primary', type: 'button', onclick: () => window.print() }, 'Print or save as PDF');
  const pageStyle = h('style');
  const preview = h('div', { class: 'preview' });

  const render = () => {
    const cfg: SheetConfig = { questions: Number(count.value), choices: 4, paper: paper.value as SheetConfig['paper'], perPage: 4 };
    const valid = Number.isInteger(cfg.questions) && cfg.questions >= 1 && cfg.questions <= MAX_QUESTIONS;
    print.disabled = !valid;
    if (!valid) {
      preview.replaceChildren(h('p', { class: 'warn' }, `Enter 1 to ${MAX_QUESTIONS} items.`));
      return;
    }
    const { pageWmm: w, pageHmm: hmm } = pageForms(cfg);
    // The half millimetre stops a blank second page from rounding.
    pageStyle.textContent = `@page { size: ${w}mm ${hmm}mm; margin: 0 } :root { --page-w: ${w}mm; --page-h: ${hmm - 0.5}mm }`;
    const quiz = state.quiz;
    const sets = quiz?.orderB && cfg.questions === quiz.key.length ? (['A', 'B'] as const) : [undefined];
    preview.innerHTML = sets.map((s) => renderSheetSvg(cfg, title.value, s)).join(''); // the generator escapes the title
    if (quiz?.orderB && !sets[0])
      preview.prepend(h('p', { class: 'warn no-print' }, `No Set A or Set B mark: ${quiz.id} has ${quiz.key.length} items.`));
  };
  title.addEventListener('input', render);
  count.addEventListener('input', render);
  paper.addEventListener('input', render);

  const onSwitch = () => {
    title.value = state.quiz?.id ?? '';
    count.value = String(state.quiz?.key.length ?? Number(count.value));
    render();
  };

  el.append(
    pageStyle,
    h(
      'div',
      { class: 'no-print panel' },
      h('h1', {}, 'Answer sheet'),
      examPicker(onSwitch),
      h('label', {}, 'Exam title', title),
      h('label', {}, 'Number of items', count),
      h('label', {}, 'Paper', paper),
      print,
      h('p', {}, 'Print at 100% (“Actual size”). Four sheets per page: cut along the dashed lines and scan one sheet per photo.'),
    ),
    preview,
  );
  render();
};
