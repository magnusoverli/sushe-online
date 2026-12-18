import { escapeHtml } from '../../utils/html-utils.js';

// Lists are already alphabetised. Keep that order within each match group.
export function filterChoices(choices, query) {
  const term = query.trim().toLowerCase();
  const exact = [];
  const prefix = [];
  const contains = [];
  for (const choice of choices) {
    if (!choice) continue;
    const text = choice.toLowerCase();
    if (text === term) exact.push(choice);
    else if (text.startsWith(term)) prefix.push(choice);
    else if (text.includes(term)) contains.push(choice);
  }
  return [...exact, ...prefix, ...contains];
}

function highlight(value, term) {
  if (!term) return escapeHtml(value);
  const start = value.toLowerCase().indexOf(term.toLowerCase());
  const end = start + term.length;
  return `${escapeHtml(value.slice(0, start))}<strong>${escapeHtml(value.slice(start, end))}</strong>${escapeHtml(value.slice(end))}`;
}

function renderOptions(matches, term, current) {
  if (!matches.length)
    return '<li class="af-empty" role="presentation">No matches</li>';
  return matches
    .map((value, index) => {
      const selected = value === current;
      return `<li id="fieldChoice-${index}" role="option" aria-selected="${selected}" data-index="${index}">
      <span aria-hidden="true">${selected ? '✓' : ''}</span>
      <span>${highlight(value, term)}</span>
    </li>`;
    })
    .join('');
}

function bindKeys(input, move, select) {
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      move(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      select();
    }
  });
}

export function mountSelection(
  { root, place },
  { choices, current, field, title, save }
) {
  const label = field === 'country' ? 'Search countries' : 'Search genres';
  root.insertAdjacentHTML(
    'beforeend',
    `
    <div class="af-search">
      <input role="combobox" autocomplete="off" aria-autocomplete="list" aria-expanded="true"
        aria-controls="fieldChoices" aria-label="${label}" placeholder="${label}…">
    </div>
    <ul id="fieldChoices" role="listbox" aria-label="${title}"></ul>
    <button type="button" class="af-clear">Clear selection</button>`
  );
  const input = root.querySelector('input');
  const list = root.querySelector('ul');
  const clear = root.querySelector('.af-clear');
  let matches;
  let index = -1;

  function focusOption(next) {
    list.children[index]?.classList.remove('is-active');
    index = matches.length
      ? Math.max(0, Math.min(next, matches.length - 1))
      : -1;
    const option = list.children[index];
    if (!option) return input.removeAttribute('aria-activedescendant');
    option.classList.add('is-active');
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  }

  function filter() {
    const term = input.value.trim();
    matches = filterChoices(choices, term);
    list.innerHTML = renderOptions(matches, term, current);
    clear.hidden = !current;
    place();
    focusOption(term ? 0 : matches.indexOf(current));
  }

  input.addEventListener('input', filter);
  bindKeys(
    input,
    (step) => focusOption(index + step),
    () => {
      if (index >= 0) save(matches[index]);
    }
  );
  list.addEventListener('mousedown', (event) => event.preventDefault());
  list.addEventListener('click', (event) => {
    const option = event.target.closest('[role="option"]');
    if (option) save(matches[Number(option.dataset.index)]);
  });
  clear.addEventListener('click', () => save(''));
  filter();
  input.focus({ preventScroll: true });
  return (value) => {
    if (value === current) return;
    current = value;
    filter();
  };
}
