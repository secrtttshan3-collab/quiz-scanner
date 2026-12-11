import { MAX_QUESTIONS } from '../../geometry';
import type { Mark } from '../../scoring';
import { loadKey, saveKey } from '../../store/mapping';
import type { Screen } from '../app';
import { h } from '../dom';
import { setQuiz, state } from '../state';

export const keyScreen: Screen = (el) => {
  const name = h('input', { name: 'quiz', value: state.quiz?.id ?? '', autocomplete: 'off', placeholder: 'e.g. Prelim Quiz 1' });
  const count = h('input', { name: 'count', type: 'number', min: 1, max: MAX_QUESTIONS, value: state.quiz?.key.length ?? MAX_QUESTIONS });
  const grid = h('div', { class: 'key-grid' });
  const status = h('p', { role: 'status' });
  const chosen: (Mark | undefined)[] = [...(state.quiz?.key ?? [])];
  const items = () => Math.min(MAX_QUESTIONS, Math.max(0, Math.floor(Number(count.value)) || 0));

  const render = () => {
    grid.replaceChildren(
      ...Array.from({ length: items() }, (_, i) =>
        h(
          'fieldset',
          {},
          h('legend', {}, String(i + 1)),
          ...[...'ABCDE'].map((letter) =>
            h(
              'label',
              {},
              h('input', {
                type: 'radio',
                name: `q${i + 1}`,
                value: letter,
                checked: chosen[i] === letter,
                onchange: () => (chosen[i] = letter as Mark),
              }),
              letter,
            ),
          ),
        ),
      ),
    );
  };
  count.addEventListener('change', render);

  name.addEventListener('change', async () => {
    const saved = await loadKey(name.value.trim());
    if (!saved) return;
    chosen.splice(0, chosen.length, ...saved.key);
    count.value = String(saved.key.length);
    render();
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
      const discards = state.sheets.length && (state.quiz?.id !== id || state.quiz.key.length !== total);
      if (discards && !window.confirm(`This removes the ${state.sheets.length} scanned sheets of the previous quiz. Continue?`)) return;
      const key = chosen.slice(0, total) as Mark[];
      await saveKey(id, key);
      setQuiz({ id, key });
      status.textContent = `Saved “${id}” (${total} items).`;
    }
  };

  el.append(
    h('h1', {}, 'Answer key'),
    h('label', {}, 'Quiz name', name),
    h('label', {}, 'Number of items', count),
    grid,
    h('button', { class: 'primary', type: 'button', onclick: save }, 'Save key'),
    status,
  );
  render();
};
