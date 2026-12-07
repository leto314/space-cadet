// The asset gallery box: every model of assets/models/ in a paged grid, and
// the models built in code (render/procModels.js: "Made in code").
// The list comes from assets/models/manifest.json (npm run assets).

import { getThumbnail, getObjectThumbnail } from '../render/assetGallery.js';
import { buildProc } from '../render/procModels.js';
import { PERSONA_NAMES, SUIT_NAMES } from '../render/crew.js';
import { getPlatform } from '../platform/index.js';

const PACK_NAMES = {
  'kaykit-space-base': 'KayKit',
  'kenney-space-kit': 'Kenney',
  code: 'Made in code',
};

// The models built in code, with the options that change them (on the
// ground: no pad under the rockets).
const CODE_MODELS = [
  ['generator', { proc: 'generator' }],
  ['geothermal', { proc: 'geothermal' }],
  ['drill pit', { proc: 'pit' }],
  ['ore hoppers', { proc: 'hoppers' }],
  ['crystal hoppers', { proc: 'hoppers', crystal: true }],
  ['crystals', { proc: 'crystals' }],
  ['moon rocket', { proc: 'moonRocket' }],
  ['heavy rocket', { proc: 'heavyRocket' }],
  ['crystal rocket', { proc: 'crystalRocket' }],
  ['ember rocket', { proc: 'emberRocket' }],
  ...[1, 2, 3, 4].map((stage) => [`starship stage ${stage}`, { proc: 'starship', stage }]),
  ['dropship kit', { proc: 'dropshipKit' }],
  ...PERSONA_NAMES.map((persona) => [`astronaut (${persona})`, { proc: 'astronaut', persona, helmet: false }]),
  ...SUIT_NAMES.map((suit) => [`astronaut (${suit} suit)`, { proc: 'astronaut', persona: 'woman', suit }]),
].map(([name, part]) => ({ pack: 'code', name, path: `proc:${name}`, part }));

export async function createGalleryPanel(root, { pageSize = 12 } = {}) {
  const grid = root.querySelector('.gallery-grid');
  const pageLabel = root.querySelector('.gallery-page');
  const prev = root.querySelector('.gallery-prev');
  const next = root.querySelector('.gallery-next');
  const packSelect = root.querySelector('.gallery-pack');
  const count = root.querySelector('.gallery-count');

  const manifest = await getPlatform().assets.json('assets/models/manifest.json');
  const models = [...manifest.models, ...CODE_MODELS];

  for (const pack of [...new Set(models.map((m) => m.pack))]) {
    const option = document.createElement('option');
    option.value = pack;
    option.textContent = PACK_NAMES[pack] ?? pack;
    packSelect.appendChild(option);
  }

  let page = 0;
  let token = 0;

  const filtered = () => models.filter((m) => !packSelect.value || m.pack === packSelect.value);
  const pageCount = () => Math.max(1, Math.ceil(filtered().length / pageSize));

  function show() {
    const list = filtered();
    page = Math.min(page, pageCount() - 1);
    count.textContent = `(${list.length})`;
    pageLabel.textContent = `Page ${page + 1} / ${pageCount()}`;
    prev.disabled = page === 0;
    next.disabled = page >= pageCount() - 1;

    const current = ++token;
    grid.innerHTML = '';
    for (const model of list.slice(page * pageSize, (page + 1) * pageSize)) {
      const card = document.createElement('figure');
      card.className = 'gallery-card';
      card.title = model.path;
      const img = document.createElement('img');
      img.alt = '';
      const caption = document.createElement('figcaption');
      caption.innerHTML = `<span>${model.name}</span><small>${PACK_NAMES[model.pack] ?? model.pack}</small>`;
      card.append(img, caption);
      grid.appendChild(card);
      const thumbnail = model.part
        ? getObjectThumbnail(model.path, async () => buildProc(model.part), () => current === token)
        : getThumbnail(model.path, () => current === token);
      thumbnail
        .then((url) => { if (current === token) img.src = url; })
        .catch((err) => { if (err.message !== 'cancelled') card.classList.add('failed'); });
    }
  }

  prev.addEventListener('click', () => { page -= 1; show(); });
  next.addEventListener('click', () => { page += 1; show(); });
  packSelect.addEventListener('change', () => { page = 0; show(); });
  show();
}
