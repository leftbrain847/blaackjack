// Player settings: the gear sheet's choices and slider. Pure (no DOM); stored as JSON in localStorage.
// Anything missing or unreadable falls back to the default, one setting at a time.

export const SETTINGS = {
  key: 'blackjack.settings.v1',
  choices: {
    decks: {
      heading: 'Decks',
      newShoe: true,
      options: [
        { id: 'two', label: '2', value: 2, note: 'The count swings fast and shoes are short.' },
        { id: 'six', label: '6', value: 6, note: 'The usual shoe game.' },
        { id: 'eight', label: '8', value: 8, note: 'A long shoe. Big counts are rarer.' },
      ],
      default: 'six',
    },
    soft17: {
      heading: 'Dealer on soft 17',
      newShoe: true,
      options: [
        { id: 'hits', label: 'Hits', value: true, note: 'Most tables. Costs you about 0.2%.' },
        { id: 'stands', label: 'Stands', value: false, note: 'Better for you.' },
      ],
      default: 'hits',
    },
    surrender: {
      heading: 'Late surrender',
      newShoe: true,
      options: [
        { id: 'on', label: 'Allowed', value: true, note: 'Give up half your bet on your first two cards.' },
        { id: 'off', label: 'Not allowed', value: false, note: 'You have to play every hand out.' },
      ],
      default: 'on',
    },
    pace: {
      heading: 'Deal speed',
      options: [
        { id: 'calm', label: 'Calm', value: 480, note: 'Time to count each card.' },
        { id: 'steady', label: 'Steady', value: 300, note: 'A relaxed dealer.' },
        { id: 'brisk', label: 'Brisk', value: 140, note: 'Casino speed. Count in pairs.' },
      ],
      default: 'steady',
    },
  },
  sliders: {
    depth: { heading: 'Shoe dealt before shuffle', newShoe: true, min: 50, max: 85, step: 5, default: 75, unit: '%', note: 'Deeper shoes give a counter more to work with.' },
  },
};

export function defaults() {
  const out = { teach: true };
  for (const [k, c] of Object.entries(SETTINGS.choices)) out[k] = c.default;
  for (const [k, s] of Object.entries(SETTINGS.sliders)) out[k] = s.default;
  return out;
}

export function clampSlider(key, v) {
  const s = SETTINGS.sliders[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) return s.default;
  const snapped = s.min + Math.round((v - s.min) / s.step) * s.step;
  return Math.min(s.max, Math.max(s.min, snapped));
}

export function parseSettings(raw) {
  const out = defaults();
  if (!raw) return out;
  let v;
  try { v = JSON.parse(raw); } catch { return out; }
  if (!v || typeof v !== 'object') return out;
  if (typeof v.teach === 'boolean') out.teach = v.teach;
  for (const [k, c] of Object.entries(SETTINGS.choices)) if (c.options.some((o) => o.id === v[k])) out[k] = v[k];
  for (const k of Object.keys(SETTINGS.sliders)) if (k in v) out[k] = clampSlider(k, v[k]);
  return out;
}

export function option(key, id) {
  const c = SETTINGS.choices[key];
  return c.options.find((o) => o.id === id) ?? c.options.find((o) => o.id === c.default);
}

export function rulesFrom(s) {
  return {
    decks: option('decks', s.decks).value,
    h17: option('soft17', s.soft17).value,
    surrender: option('surrender', s.surrender).value,
    depth: s.depth / 100,
  };
}
