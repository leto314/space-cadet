// The journey box: where the journey stands (the route, the planet and its
// traits, the resources of the base, what the launch needs) and the build
// menu, as a tree in levels: each level a block with its cards, open or
// locked (and what opens it). Locked levels stay visible (dimmed): what comes
// next. It shows engine/progression.js baseStatus() and calls back on clicks:
//   onBuild(key)   a card that can be built was clicked (a type, or an
//                  upgrade "type@tier")
//   onFly()        the fly button was clicked
//   onClear()      the button clearing the decorations off the tiles was clicked
//   onWake()       the button waking the next crew member up was clicked
//   onHover(key)   a card is pointed at or focused (null when it is left)

import { getBuildingType, getPlanet, keyName, parseKey, roleName } from '../engine/index.js';
import { getObjectThumbnail } from '../render/assetGallery.js';
import { loadBuildingType } from '../render/buildings.js';
import { getLook } from '../render/planetLooks.js';

// Resources: short label and colour (styles.css .res-*).
const RESOURCE_LABELS = { power: 'Power', storage: 'Storage', water: 'Water', food: 'Food', materials: 'Materials', research: 'Research' };

// What an offer gives, in a few words ("+2 power", an upgrade: "3 storage").
function gives(offer) {
  const t = getBuildingType(offer.type);
  const list = Object.entries(offer.gives).filter(([, v]) => v > 0).map(([k, v]) => `${offer.upgrade ? '' : '+'}${v} ${k}`);
  if (!list.length && t.icon) list.push(t.icon);
  const [w, d] = t.footprint ?? [1, 1];
  if (offer.upgrade) list.unshift('upgrade');
  else if (t.kind === 'roof') list.push('roof');
  else if (w * d > 1) list.push(`${w}\u00d7${d}`);
  return list.join(' \u00b7 ');
}

// "Habitat, 2 power" from canBuild's missing list (levels are said by the level block).
function needs(missing) {
  return missing
    .filter((m) => m.kind !== 'level')
    .map((m) => (m.kind === 'building' || m.kind === 'module' ? keyName(m.type) : m.kind === 'crew' ? `${m.need} crew awake` : `${m.need} ${m.kind}`))
    .join(', ');
}

// What opens a locked level: "2 builds in Level 2 (1/2), Habitat, 2 food (0)".
function unlockText(level, index) {
  return level.missing.map((m) => {
    if (m.kind === 'builds') return `${m.need} builds in level ${m.level + 1} (${m.have}/${m.need})`;
    if (m.kind === 'building') return keyName(m.type);
    return `${m.need} ${m.kind} (${m.have})`;
  }).join(', ') || `level ${index} first`;
}

// What the decorations of each planet are called (engine/planets.js terrain.rocks).
const DECORATION_NAMES = { rock: 'rocks', shard: 'ice spikes', mushroom: 'mushrooms', tree: 'trees', palm: 'palm trees and bushes', moonrock: 'craters and rocks', frostpine: 'pines and rocks', geode: 'crystals and geodes', basalt: 'basalt and obsidian' };

export function createJourneyPanel(root, { onBuild, onFly, onHover, onClear, onWake }) {
  root.innerHTML = `
    <header class="journey-head">
      <h2>Journey</h2>
      <ol class="route" aria-label="The journey"></ol>
      <span class="route-where"></span>
    </header>
    <p class="journey-note"></p>
    <ul class="traits"></ul>
    <div class="resources"></div>
    <div class="crew-line">
      <span class="crew-count"></span>
      <button class="wake secondary" type="button"></button>
    </div>
    <div class="goal">
      <h3 class="goal-title"></h3>
      <ul class="checklist"></ul>
    </div>
    <div class="levels"></div>
    <footer class="journey-foot">
      <p class="message" aria-live="polite"></p>
      <div class="foot-buttons">
        <button class="clear secondary" title="Clear the decorations off the tiles: those tiles can be built on later"></button>
        <button class="fly" disabled></button>
      </div>
    </footer>`;
  const $ = (selector) => root.querySelector(selector);
  const route = $('.route');
  const levelsBox = $('.levels');
  const fly = $('.fly');
  fly.addEventListener('click', () => onFly());
  const clear = $('.clear');
  clear.addEventListener('click', () => onClear());
  const wake = $('.wake');
  wake.addEventListener('click', () => onWake());
  let cards = new Map();
  let blocks = [];
  let planet = null;

  function buildCards(status, routeIds) {
    route.innerHTML = '';
    const here = routeIds.indexOf(status.planet);
    routeIds.forEach((id, i) => {
      const li = document.createElement('li');
      li.title = getPlanet(id).name;
      li.className = i < here ? 'past' : i === here ? 'current' : '';
      route.appendChild(li);
    });
    $('.route-where').textContent = here >= 0 ? `${here + 1}/${routeIds.length} \u00b7 ${getPlanet(status.planet).name}` : getPlanet(status.planet).name;
    const traits = $('.traits');
    traits.innerHTML = '';
    for (const text of status.traits) {
      const li = document.createElement('li');
      li.textContent = text;
      traits.appendChild(li);
    }
    const resources = $('.resources');
    resources.innerHTML = '';
    for (const k of status.resources) {
      const span = document.createElement('span');
      span.className = `res res-${k}`;
      span.dataset.resource = k;
      span.title = `Total ${k} of the base`;
      span.innerHTML = `<i></i>${RESOURCE_LABELS[k]} <b></b>`;
      resources.appendChild(span);
    }

    levelsBox.innerHTML = '';
    cards = new Map();
    blocks = status.levels.map((level, index) => {
      const block = document.createElement('section');
      block.className = 'level';
      block.innerHTML = `
        <h3 class="level-head"><span class="level-num">${index + 1}</span><span class="level-name"></span><span class="level-state"></span></h3>
        <div class="build-grid"></div>`;
      block.querySelector('.level-name').textContent = level.name;
      const grid = block.querySelector('.build-grid');
      for (const offer of level.offers) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `card${offer.upgrade ? ' upgrade' : ''}`;
        card.innerHTML = `
          <img class="card-thumb" alt="">
          <span class="card-text">
            <span class="card-name"></span>
            <span class="card-gives"></span>
            <span class="card-state"></span>
          </span>`;
        card.querySelector('.card-name').innerHTML = `${offer.needed ? '<i class="star">\u2605</i> ' : ''}${offer.upgrade ? '\u2191 ' : ''}`;
        card.querySelector('.card-name').append(offer.name);
        card.querySelector('.card-gives').textContent = gives(offer) + (offer.pending ? ' \u00b7 new look coming' : '');
        card.addEventListener('click', () => { if (card.dataset.state === 'available') onBuild(offer.key); });
        card.addEventListener('mouseenter', () => onHover(offer.key));
        card.addEventListener('focus', () => onHover(offer.key));
        card.addEventListener('mouseleave', () => onHover(null));
        card.addEventListener('blur', () => onHover(null));
        grid.appendChild(card);
        cards.set(offer.key, card);
        const img = card.querySelector('img');
        const { type, tier } = parseKey(offer.key);
        // In the colours of the planet's buildings.
        getObjectThumbnail(`building:${status.planet}:${offer.key}`, () => loadBuildingType(type, tier, getLook(status.planet).buildings))
          .then((url) => { img.src = url; })
          .catch(() => {});
      }
      levelsBox.appendChild(block);
      return block;
    });
  }

  // Shows `status` (baseStatus of the current base). `routeIds`: the planets in order.
  function update(status, routeIds) {
    if (status.planet !== planet) {
      planet = status.planet;
      buildCards(status, routeIds);
    }
    const preview = `Preview: ${getPlanet(status.planet).name} is not on the journey. First version: a landing pad and a rocket.`;
    $('.journey-note').textContent = !status.onRoute ? preview : status.placeholder ? 'First version of this planet.' : '';
    for (const span of root.querySelectorAll('.res')) span.querySelector('b').textContent = status.totals[span.dataset.resource];

    // The goal: the vehicle (its type's name), and what it still needs (what
    // stands already is only counted, so the list stays short).
    const vehicle = keyName(parseKey(status.vehicle).type);
    const done = status.checklist.filter((c) => c.done).length;
    const where = status.next ? `to fly to ${getPlanet(status.next).name}` : status.onRoute ? 'the end of the journey' : 'not on the journey';
    $('.goal-title').innerHTML = '';
    $('.goal-title').append(`${vehicle}, ${where} `);
    const count = document.createElement('span');
    count.className = 'goal-count';
    count.textContent = `${done}/${status.checklist.length} ready`;
    $('.goal-title').append(count);
    const checklist = $('.checklist');
    checklist.innerHTML = '';
    for (const item of status.checklist.filter((c) => !c.done)) {
      const li = document.createElement('li');
      li.className = item.done ? 'done' : '';
      li.textContent = item.kind === 'building'
        ? keyName(item.type)
        : `${item.kind === 'crew' ? 'Crew awake' : RESOURCE_LABELS[item.kind]} ${Math.min(item.have, item.need)}/${item.need}`;
      checklist.appendChild(li);
    }

    status.levels.forEach((level, index) => {
      const block = blocks[index];
      const complete = level.offers.every((o) => o.state === 'done' || o.state === 'full');
      block.dataset.state = !level.open ? 'locked' : complete ? 'complete' : 'open';
      block.querySelector('.level-state').textContent = !level.open
        ? `\u{1F512} ${unlockText(level, index)}`
        : complete ? '\u2713 complete' : `${level.builds} built`;
      for (const offer of level.offers) {
        const card = cards.get(offer.key);
        card.dataset.state = offer.state;
        card.classList.toggle('needed', offer.needed);
        card.setAttribute('aria-disabled', offer.state !== 'available');
        const state = card.querySelector('.card-state');
        const many = offer.max > 1 ? ` ${offer.built}/${offer.max}` : '';
        const verb = offer.upgrade ? 'Upgrade' : 'Build';
        const wants = needs(offer.missing);
        if (offer.state === 'available') state.textContent = `${verb}${many}`;
        else if (offer.state === 'done') state.textContent = `\u2713 ${offer.upgrade ? 'Upgraded' : 'Built'}${many}`;
        else if (offer.state === 'full') state.textContent = 'Every roof is taken';
        else if (offer.state === 'moving') state.textContent = 'Place the moved buildings first';
        else if (!level.open) state.textContent = wants ? `Later \u00b7 needs ${wants}` : 'Later';
        else state.textContent = wants ? `Needs ${wants}` : 'No room left';
        card.title = `${offer.name}: ${gives(offer)}. ${state.textContent}.${offer.pending ? ` Its own look is to come: ${offer.pending}.` : ''}`;
      }
    });
    // The first open level with something to build comes into view.
    const current = blocks.find((b) => b.dataset.state === 'open');
    if (current && status.planet !== levelsBox.dataset.scrolledFor) {
      levelsBox.dataset.scrolledFor = status.planet;
      levelsBox.scrollTop = 0;
    }

    // The crew: awake, asleep, and the button waking the next one up.
    const { awake, asleep } = status.crew;
    $('.crew-count').innerHTML = `Crew <b>${awake}</b> awake${asleep.length ? ` \u00b7 ${asleep.length} asleep` : ''}`;
    wake.disabled = !asleep.length;
    wake.textContent = asleep.length ? `Wake up a${/^[aeiou]/.test(roleName(asleep[0].role)) ? 'n' : ''} ${roleName(asleep[0].role)}` : 'Everyone is awake';
    wake.title = asleep.length ? 'The buildings made room for more crew: wake them up (some buildings need more crew awake)' : 'Build more to make room for more crew';
    wake.classList.toggle('ready', asleep.length > 0);

    const what = DECORATION_NAMES[status.decorationKind] ?? 'decorations';
    clear.disabled = status.decorations === 0 || status.moving > 0;
    clear.textContent = status.decorations ? `Clear ${what} (${status.decorations} tile${status.decorations > 1 ? 's' : ''})` : `No ${what} on tiles`;

    fly.disabled = !status.ready || !status.next || status.moving > 0;
    fly.textContent = status.next
      ? `Fly to ${getPlanet(status.next).name}`
      : status.onRoute ? (status.ready ? 'Journey complete' : 'The last planet') : 'Not on the journey';
    fly.classList.toggle('ready', status.ready && !!status.next && !status.moving);
    root.classList.toggle('moving', status.moving > 0);
    fly.title = status.moving ? 'Place the moved buildings first' : '';
    // In flight: the same button lands, once cruising; nothing else is played.
    const f = status.flight;
    root.classList.toggle('flying', !!f);
    if (f) {
      const cruising = f.phase === 'cruise' && !f.landing;
      fly.disabled = !cruising;
      fly.textContent = cruising ? `Land on ${f.to}` : f.phase === 'board' || f.phase === 'launch' ? `Taking off for ${f.to}\u2026` : `Landing on ${f.to}\u2026`;
      fly.classList.toggle('ready', cruising);
      fly.title = '';
      clear.disabled = true;
      wake.disabled = true;
    }
  }

  function say(text) {
    $('.message').textContent = text;
  }

  return { update, say };
}
