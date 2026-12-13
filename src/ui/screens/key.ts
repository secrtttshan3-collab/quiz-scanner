import { MAX_QUESTIONS } from '../../geometry';
import type { Mark } from '../../scoring';
import { readKeyFile } from '../../keyImport';
import { parseOrder } from '../../sets';
import { deleteKey, listKeys, loadKey, saveKey, type SavedKey } from '../../store/mapping';
import type { Screen } from '../app';
import { h } from '../dom';
import { clearQuiz, setQuiz, state } from '../state';

export const keyScreen: Screen = (el) => {
  const name = h('input', { name: 'quiz', value: state.quiz?.id ?? '', autocomplete: 'off', placeholder: 'e.g. Prelim Quiz 1' });
  const count = h('input', { name: 'count', type: 'number', min: 1, max: MAX_QUESTIONS, value: state.quiz?.key.length ?? MAX_QUESTIONS });
  const grid = h('div', { class: 'key-grid' });
  const status = h('p', { role: 'status' });
  // A key saved when the sheet had five choices may hold an E, which has no bubble now: ask again.
  const usable = (key: Mark[]) => key.map((m) => ('ABCD'.includes(m) ? m : undefined));
  const chosen: (Mark | undefined)[] = usable(state.quiz?.key ?? []);
  const items = () => Math.min(MAX_QUESTIONS, Math.max(0, Math.floor(Number(count.value)) || 0));

  const setb = h('input', { name: 'setb', type: 'checkbox', checked: !!state.quiz?.orderB });
  const order = h('textarea', { name: 'order', rows: 3, placeholder: 'e.g. 7, 12, 3, …' });
  order.value = state.quiz?.orderB?.join(', ') ?? '';
  const keyB = h('p');
  const orderField = h(
    'div',
    {},
    h('label', { class: 'wide' }, 'Set B order: the Set A item number printed as item 1 of Set B, then item 2, and so on', order),
    keyB,
  );
  const saved = h('div');

  const importFile = h('input', {
    type: 'file',
    accept: '.docx,.xlsx',
    onchange: async () => {
      const file = importFile.files?.[0];
      if (!file) return;
      const got = await readKeyFile(file.name, await file.arrayBuffer());
      importFile.value = '';
      if ('error' in got) {
        status.textContent = got.error;
        return;
      }
      chosen.splice(0, chosen.length, ...got.key);
      count.value = String(got.key.length);
      render();
      status.textContent = `Read ${got.key.length} answers from ${file.name}. Check them, then press Save key.`;
    },
  });

  const preview = () => {
    orderField.hidden = !setb.checked;
    const parsed = parseOrder(order.value, items());
    keyB.textContent =
      typeof parsed === 'string' ? '' : `Set B key: ${parsed.map((q, i) => `${i + 1} ${chosen[q - 1] ?? '-'}`).join(', ')}`;
  };
  setb.addEventListener('change', preview);
  order.addEventListener('input', preview);

  const fill = ({ key, orderB }: SavedKey) => {
    chosen.splice(0, chosen.length, ...usable(key));
    count.value = String(key.length);
    setb.checked = !!orderB;
    order.value = orderB?.join(', ') ?? '';
    render();
  };

  const remove = async (id: string) => {
    const scans = state.quiz?.id === id ? state.sheets.length : 0;
    if (!window.confirm(`Delete the saved key of ${id}?${scans ? ` Its ${scans} scanned sheets will be removed.` : ''}`)) return;
    await deleteKey(id);
    if (state.quiz?.id === id) clearQuiz();
    status.textContent = `Deleted “${id}”.`;
    await list();
  };

  const list = async () => {
    const rows = (await listKeys()).map(({ id, ...quiz }) =>
      h(
        'li',
        {},
        `${id} (${quiz.key.length}${quiz.orderB ? ', A/B' : ''}) `,
        h(
          'button',
          {
            type: 'button',
            'aria-label': `Open ${id}`,
            onclick: () => {
              name.value = id;
              fill(quiz);
              status.textContent = 'Press Save key to use it.';
            },
          },
          'Open',
        ),
        ' ',
        h('button', { type: 'button', 'aria-label': `Delete ${id}`, onclick: () => remove(id) }, 'Delete'),
      ),
    );
    saved.replaceChildren(...(rows.length ? [h('h2', {}, 'Saved quizzes'), h('ul', {}, ...rows)] : []));
  };

  const render = () => {
    grid.replaceChildren(
      ...Array.from({ length: items() }, (_, i) =>
        h(
          'fieldset',
          {},
          h('legend', {}, String(i + 1)),
          ...[...'ABCD'].map((letter) =>
            h(
              'label',
              {},
              h('input', {
                type: 'radio',
                name: `q${i + 1}`,
                value: letter,
                checked: chosen[i] === letter,
                onchange: () => ((chosen[i] = letter as Mark), preview()),
              }),
              letter,
            ),
          ),
        ),
      ),
    );
    preview();
  };
  count.addEventListener('change', render);

  name.addEventListener('change', async () => {
    const found = await loadKey(name.value.trim());
    if (!found) return;
    fill(found);
    status.textContent = 'Loaded the saved key for this quiz.';
  });

  const save = async () => {
    const id = name.value.trim();
    const total = items();
    const missing = Array.from({ length: total }, (_, i) => i + 1).filter((q) => !chosen[q - 1]);
    if (!id) status.textContent = 'Give the quiz a name first.';
    else if (!total) status.textContent = `Enter 1 to ${MAX_QUESTIONS} items.`;
    else if (missing.length) status.textContent = `No answer chosen for item ${missing.join(', ')}.`;
    else {
      const orderB = setb.checked ? parseOrder(order.value, total) : undefined;
      if (typeof orderB === 'string') {
        status.textContent = orderB;
        return;
      }
      const discards =
        state.sheets.length &&
        (state.quiz?.id !== id || state.quiz.key.length !== total || String(state.quiz.orderB) !== String(orderB));
      if (discards && !window.confirm(`This removes the ${state.sheets.length} scanned sheets of the previous quiz. Continue?`)) return;
      const key = chosen.slice(0, total) as Mark[];
      await saveKey(id, key, orderB);
      setQuiz({ id, key, orderB });
      status.textContent = `Saved “${id}” (${total} items).`;
      await list();
    }
  };

  el.append(
    h('h1', {}, 'Answer key'),
    h(
      'div',
      { class: 'panel' },
      h('label', {}, 'Quiz name', name),
      h('label', {}, 'Number of items', count),
      h('label', {}, 'Import from Word or Excel (optional)', importFile),
      grid,
      h('p', {}, h('label', {}, setb, 'This quiz has a Set B')),
      orderField,
      h('button', { class: 'primary', type: 'button', onclick: save }, 'Save key'),
    ),
    status,
    saved,
  );
  render();
  list().catch((e) => (status.textContent = `The saved quizzes cannot be listed: ${(e as Error).message}`));
};
