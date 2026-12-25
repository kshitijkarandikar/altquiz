'use strict';

// Avatar styles from DiceBear (https://www.dicebear.com). The code is MIT;
// each art style has its own license, listed in the README and shown on the
// phone's join screen. The server draws the SVGs, so phones and the host
// screen just load /avatar/<style>.svg?<part>=<value>...

const { createAvatar } = require('@dicebear/core');
const collection = require('@dicebear/collection');

// [collection key, label shown to players, fixed options, part label overrides]
const STYLE_LIST = [
  ['bottts', 'Robots', {}, { top: 'Top', sides: 'Sides', texture: 'Texture', baseColor: 'Color' }],
  ['funEmoji', 'Emoji', { radius: 50 }, { backgroundColor: 'Color' }],
  ['thumbs', 'Thumbs', { backgroundColor: ['transparent'] }, { shapeColor: 'Color' }],
  ['pixelArt', 'Pixel', {}, {}],
  ['adventurer', 'Adventurer', {}, {}],
  ['bigSmile', 'Big smile', {}, {}],
  ['avataaars', 'Cartoon', { style: ['default'] }, { top: 'Hair and hats' }],
  ['toonHead', 'Toon', {}, {}],
  ['miniavs', 'Mini', {}, {}],
  ['personas', 'Personas', {}, {}],
  ['micah', 'Sketch', {}, {}],
  ['bigEars', 'Big ears', {}, {}],
  ['dylan', 'Dylan', { backgroundColor: ['transparent'] }, {}],
  ['openPeeps', 'Peeps', {}, {}],
  ['croodles', 'Doodles', {}, {}],
  ['lorelei', 'Lorelei', {}, {}],
];

const label = (key) => {
  const words = key.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

// The look a style's tile shows, as explicit part values, so that picking the
// tile gives the player exactly that avatar.
function sampleOptions(key, style, fixed, parts) {
  const { extra } = createAvatar(style, { seed: key, ...fixed }).toJson();
  const out = {};
  for (const part of parts) {
    const v = String([].concat(extra[part.key])[0]).replace(/^#/, '');
    out[part.key] = part.values.includes(v) ? v : part.values[0]; // values[0] is 'none' for optional parts
  }
  return out;
}

function buildStyle([key, name, fixed, labels]) {
  const style = collection[key];
  const props = style.schema.properties || {};
  const keepBackground = 'backgroundColor' in labels;
  const parts = [];
  for (const [prop, def] of Object.entries(props)) {
    if (prop in fixed || (prop === 'backgroundColor' && !keepBackground)) continue;
    if (def.type !== 'array' || !def.items) continue;
    const optional = `${prop}Probability` in props;
    if (def.items.enum) {
      const values = [...(optional ? ['none'] : []), ...def.items.enum];
      if (values.length > 1) parts.push({ key: prop, label: labels[prop] || label(prop), kind: 'variant', values, optional });
    } else if (/Color$/.test(prop) && Array.isArray(def.default)) {
      const values = def.default.filter((v) => /^[0-9a-f]{6}$/i.test(v));
      if (values.length > 1) parts.push({ key: prop, label: labels[prop] || label(prop), kind: 'color', values, optional: false });
    }
  }
  // Shape parts first, colors last.
  parts.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'color' ? 1 : -1));
  const meta = style.meta || {};
  return {
    key,
    label: name,
    parts,
    sample: sampleOptions(key, style, fixed, parts),
    fixed,
    style,
    credit: {
      title: meta.title || key,
      creator: meta.creator || '',
      source: meta.source || meta.homepage || '',
      license: (meta.license && meta.license.name) || '',
      licenseUrl: (meta.license && meta.license.url) || '',
    },
  };
}

const STYLES = new Map(STYLE_LIST.filter(([key]) => collection[key]).map((s) => [s[0], buildStyle(s)]));

// What the phone's avatar builder needs: styles, parts, values, sample looks and credits.
function publicStyles() {
  return [...STYLES.values()].map(({ key, label: name, parts, sample, credit }) => ({ key, label: name, parts, sample, credit }));
}

// Keeps only known parts and values, so a player cannot store junk.
function cleanOptions(st, input) {
  const s = STYLES.get(st);
  const out = {};
  for (const part of s.parts) {
    const v = input && input[part.key];
    out[part.key] = part.values.includes(v) ? v : part.values[part.optional ? 1 : 0];
  }
  return out;
}

const cache = new Map();

// Renders an SVG from query values. Unknown parts or values are ignored.
function render(st, query) {
  const s = STYLES.get(st);
  if (!s) return null;
  const opts = { seed: typeof query.seed === 'string' ? query.seed.slice(0, 40) : 'quiz', ...s.fixed };
  for (const part of s.parts) {
    const v = query[part.key];
    if (typeof v !== 'string' || !part.values.includes(v)) continue;
    if (part.kind === 'color') opts[part.key] = [v];
    else if (v === 'none') opts[`${part.key}Probability`] = 0;
    else {
      opts[part.key] = [v];
      if (part.optional) opts[`${part.key}Probability`] = 100;
    }
  }
  const key = `${st}|${JSON.stringify(opts)}`;
  let svg = cache.get(key);
  if (!svg) {
    svg = createAvatar(s.style, opts).toString();
    if (cache.size > 5000) cache.clear();
    cache.set(key, svg);
  }
  return svg;
}

module.exports = { STYLES, publicStyles, cleanOptions, render };
