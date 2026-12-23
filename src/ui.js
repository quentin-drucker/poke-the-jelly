import { SETTINGS } from './renderer.js';

export const FLAVORS = { Strawberry: '#f7304f', Tangerine: '#ff8a1c', Lemon: '#ffd83a', Lime: '#62d84e', 'Blue raspberry': '#2f9dff', Grape: '#9a55f0' };
const ICONS = {
  blob: ['Blob', 'M3 19C2 11 6 5 12 5s10 6 9 14c-.2 1.300-17.800 1.300-18 0z'],
  cube: ['Cube', 'M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z'],
  pudding: ['Pudding', 'M7 7c0-3 10-3 10 0l4 11c.4 1.500-1.300 2.600-2.600 1.500-1.200 1.200-2.700 1.200-3.900 0-1.400 1.200-3.600 1.200-5 0-1.200 1.200-2.700 1.200-3.900 0C4.300 20.600 2.600 19.500 3 18z'],
  ring: ['Ring', 'M12 6c6 0 10 2.700 10 6.500S18 19 12 19 2 16.300 2 12.500 6 6 12 6zm0 4c-2.400 0-4 .8-4 2s1.600 2 4 2 4-.8 4-2-1.600-2-4-2z'],
  heart: ['Heart', 'M12 20.500C5 16 2.500 12.500 2.500 9A5 5 0 0 1 12 6.700 5 5 0 0 1 21.500 9c0 3.500-2.500 7-9.500 11.500z'],
  bear: ['Bear', 'M8.500 2.500a2.300 2.300 0 0 1 2 1.200h3a2.300 2.300 0 1 1 2.900 3.300c.5 1.700-.1 3-1.100 4 2 .2 3.400.9 3.400 2.200 0 1-.8 1.500-1.900 1.500.3 1 .3 1.700.2 2.600 1.300.4 2 1.200 2 2.200 0 1.700-3.500 2.500-7 2.500s-7-.8-7-2.500c0-1 .7-1.800 2-2.200-.1-.9-.1-1.600.2-2.600-1.100 0-1.900-.5-1.900-1.500 0-1.300 1.400-2 3.400-2.200-1-1-1.600-2.300-1.100-4a2.300 2.300 0 0 1 .9-4.500z'],
};
const SLIDERS = {
  firmness: ['Firmness', 'Runny', 'Rubbery'],
  viscosity: ['Viscosity', 'Bouncy', 'Syrupy'],
  clarity: ['Clarity', 'Milky', 'Clear'],
  gravity: ['Gravity', 'Moon', 'Jupiter'],
};
export const DEFAULTS = { color: FLAVORS.Strawberry, shape: 'blob', firmness: 0.42, viscosity: 0.3, clarity: 0.72, gravity: 0.4, setting: 'kitchen' };

/** Read a recipe from the URL, ignoring anything malformed. */
export function readRecipe() {
  const q = new URLSearchParams(location.hash.slice(1)), r = { ...DEFAULTS };
  if (/^[0-9a-f]{6}$/i.test(q.get('color') ?? '')) r.color = '#' + q.get('color').toLowerCase();
  if (Object.hasOwn(ICONS, q.get('shape') ?? '')) r.shape = q.get('shape');
  if (Object.hasOwn(SETTINGS, q.get('setting') ?? '')) r.setting = q.get('setting');
  for (const k in SLIDERS) if (q.has(k)) { const v = parseFloat(q.get(k)); if (v >= 0 && v <= 1) r[k] = v; }
  return r;
}
const writeRecipe = (r) => history.replaceState(null, '', '#' + new URLSearchParams({ ...r, color: r.color.slice(1) }));

const $ = (id) => document.getElementById(id);
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

/** Builds the controls. onChange(recipe, changedKeys) runs on every edit. */
export function createUI(recipe, onChange) {
  const choice = (group, name, value, label, inner) => $(group).append(el(
    `<label class="choice"><input type="radio" name="${name}" value="${value}" aria-label="${label}" title="${label}"><span>${inner}</span></label>`));
  for (const [label, hex] of Object.entries(FLAVORS)) choice('flavors', 'color', hex, label, `<i class="gel" style="--c:${hex}"></i>`);
  $('flavors').append(el('<label class="choice mix" title="Mix your own"><input type="color" name="custom" aria-label="Mix your own flavor"><span><i class="gel"></i></span></label>'));
  for (const [id, [label, d]] of Object.entries(ICONS)) choice('shapes', 'shape', id, label, `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill-rule="evenodd"/></svg>`);
  for (const [id, { label }] of Object.entries(SETTINGS)) choice('settings', 'setting', id, label, label);
  for (const [id, [label, low, high]] of Object.entries(SLIDERS)) $('sliders').append(el(
    `<label class="slider"><b>${label}</b><input type="range" name="${id}" min="0" max="1" step="0.01"><small>${low}</small><small>${high}</small></label>`));

  const panel = $('panel'), root = document.documentElement;
  const sync = () => {
    for (const input of panel.elements) {
      if (input.type === 'radio') input.checked = recipe[input.name] === input.value;
      else if (input.type === 'range') { input.value = recipe[input.name]; input.style.setProperty('--fill', input.value); }
      else if (input.type === 'color') { input.value = recipe.color; input.parentElement.classList.toggle('on', !Object.values(FLAVORS).includes(recipe.color)); }
    }
    root.style.setProperty('--gel', recipe.color);
    root.dataset.theme = SETTINGS[recipe.setting].theme;
  };
  const change = (next) => {
    const keys = Object.keys(next).filter((k) => recipe[k] !== next[k]);
    if (!keys.length) return;
    Object.assign(recipe, next);
    sync();
    writeRecipe(recipe);
    onChange(recipe, keys);
  };

  panel.addEventListener('submit', (e) => e.preventDefault());
  panel.addEventListener('input', ({ target }) => {
    if (target.type === 'range') {
      // The slider bead is a little jelly too: it squashes with speed and springs back.
      const speed = Math.min(Math.abs(target.value - recipe[target.name]) * 9, 0.45);
      target.classList.add('moving');
      target.style.setProperty('--squish', speed);
      requestAnimationFrame(() => requestAnimationFrame(() => { target.classList.remove('moving'); target.style.setProperty('--squish', 0); }));
      change({ [target.name]: +target.value });
    } else change({ [target.name === 'custom' ? 'color' : target.name]: target.value });
  });
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  $('surprise').onclick = () => {
    const other = (list, now) => pick(list.filter((v) => v !== now));
    change({
      color: other(Object.values(FLAVORS), recipe.color), shape: other(Object.keys(ICONS), recipe.shape), setting: pick(Object.keys(SETTINGS)),
      firmness: +(0.15 + Math.random() * 0.6).toFixed(2), viscosity: +(Math.random() * 0.6).toFixed(2), clarity: +(0.3 + Math.random() * 0.7).toFixed(2), gravity: +(0.2 + Math.random() * 0.4).toFixed(2),
    });
  };
  $('defaults').onclick = () => change({ ...DEFAULTS });
  $('grip').onclick = () => {
    const open = panel.classList.toggle('open');
    $('grip').setAttribute('aria-expanded', open);
    $('grip').textContent = open ? 'Done' : 'Change the jelly';
    dispatchEvent(new Event('resize'));
  };
  const toggleHidden = () => { document.body.classList.toggle('bare'); dispatchEvent(new Event('resize')); };
  $('hide').onclick = () => { toggleHidden(); say(matchMedia('(pointer: coarse)').matches ? 'Tap the background to bring the controls back.' : 'Press H to bring the controls back.'); };
  addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey) toggleHidden(); });
  $('share').onclick = async () => {
    writeRecipe(recipe);
    try { await navigator.clipboard.writeText(location.href); say('Link copied. It opens this exact jelly.'); }
    catch { say('Your browser blocked copying. Copy the address bar instead.'); }
  };
  sync();
}

let timer;
/** Show a short message under the title. */
export function say(text, seconds = 4) {
  $('hint').textContent = text;
  $('hint').classList.remove('gone');
  clearTimeout(timer);
  if (seconds) timer = setTimeout(() => $('hint').classList.add('gone'), seconds * 1000);
}
