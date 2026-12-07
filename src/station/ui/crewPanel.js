// The crew box, under the scene: every crew member of the base, with its
// look (a small picture, in the planet's suit), its name (or "Crew Member
// 3"), its role (and the night watch). Its name can be changed (click it)
// or deleted (the small cross, only when it has one). Calls back:
//   onRename(id, text)   a name was typed (text '' deletes it)
//   onHover(id)          a crew member is pointed at in the list (null: none)

import { getObjectThumbnail } from '../render/assetGallery.js';
import { crewModel } from '../render/crew.js';
import { NAME_MAX } from '../engine/index.js';

// How each role is called in the list.
export const ROLE_LABELS = {
  commander: 'Commander', engineer: 'Engineer', cargo: 'Cargo handler', scientist: 'Scientist',
  botanist: 'Botanist', miner: 'Miner', pilot: 'Pilot', free: 'Crew',
};

export function createCrewPanel(root, { onRename, onHover }) {
  root.innerHTML = `
    <header class="crew-head"><h2>Crew <span class="crew-count"></span></h2><span class="crew-hint">Click an astronaut or a name to name it</span></header>
    <ul class="crew-list"></ul>`;
  const list = root.querySelector('.crew-list');
  const count = root.querySelector('.crew-count');
  let shown = '';

  // Shows `members`: [{ id, n, name (or null), label, role, watch, look:
  // { persona, suit, helmet, lamp }, planet }].
  function update(members) {
    const key = JSON.stringify(members);
    if (key === shown) return;
    shown = key;
    count.textContent = members.length ? `(${members.length})` : '';
    list.innerHTML = '';
    for (const m of members) {
      const li = document.createElement('li');
      li.className = 'crew-card';
      li.dataset.id = m.id;
      li.innerHTML = `
        <img class="crew-thumb" alt="">
        <span class="crew-text">
          <button type="button" class="crew-name" title="Rename"></button>
          <span class="crew-role"></span>
        </span>`;
      const name = li.querySelector('.crew-name');
      name.textContent = m.label;
      name.classList.toggle('unnamed', !m.name);
      li.querySelector('.crew-role').textContent = ROLE_LABELS[m.role] + (m.watch ? ' \u00b7 night watch' : '');
      name.addEventListener('click', () => edit(li, m));
      if (m.name) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'crew-delete';
        del.title = `Delete the name (back to Crew Member ${m.n})`;
        del.textContent = '\u00d7';
        del.addEventListener('click', () => onRename(m.id, ''));
        li.append(del);
      }
      li.addEventListener('mouseenter', () => onHover(m.id));
      li.addEventListener('mouseleave', () => onHover(null));
      list.append(li);
      const img = li.querySelector('img');
      const { persona, suit, helmet, lamp } = m.look;
      getObjectThumbnail(`crew:${persona}:${suit}:${helmet}:${lamp}`, async () => crewModel({ persona, suit, helmet, lamp }))
        .then((url) => { img.src = url; })
        .catch(() => {});
    }
  }

  // Renaming in the list: the name turns into a small text field.
  function edit(li, m) {
    const input = document.createElement('input');
    input.className = 'crew-input';
    input.maxLength = NAME_MAX;
    input.value = m.name ?? '';
    input.placeholder = `Crew Member ${m.n}`;
    const name = li.querySelector('.crew-name');
    name.replaceWith(input);
    input.focus();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      shown = '';
      if (save) onRename(m.id, input.value);
      else input.replaceWith(name);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
      e.stopPropagation();
    });
    input.addEventListener('blur', () => finish(true));
  }

  return { update };
}
