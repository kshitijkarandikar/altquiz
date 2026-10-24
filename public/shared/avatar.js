// Avatars, shared by the phone and the host screen. Two kinds:
// - { st: 'blob', c, s, e, m, h }: our own blob characters, drawn here as SVG.
//   Each value is an index into the lists below (color, body, eyes, mouth, hat).
// - { st: '<DiceBear style>', o: { part: value } }: drawn by the server at
//   /avatar/<style>.svg (see avatars.js).
(function (global) {
  const INK = '#2b2340';

  const COLORS = [
    '#ff6b6b', '#ffa94d', '#ffd43b', '#a9e34b', '#69db7c', '#38d9a9',
    '#4dabf7', '#748ffc', '#9775fa', '#da77f2', '#f783ac', '#adb5bd',
  ];

  const stroke = (w = 4) => `fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

  function star(cx, cy, r) {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 ? r * 0.45 : r;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      pts.push(`${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`);
    }
    return `<polygon points="${pts.join(' ')}" fill="${INK}"/>`;
  }

  function heart(x, y) {
    return `<path d="M${x} ${y + 6} C${x - 11} ${y - 1} ${x - 6} ${y - 10} ${x} ${y - 4} C${x + 6} ${y - 10} ${x + 11} ${y - 1} ${x} ${y + 6}Z" fill="#e03170"/>`;
  }

  const BODIES = [
    { name: 'Round', svg: (c) => `<circle cx="60" cy="68" r="38" fill="${c}"/>` },
    { name: 'Square', svg: (c) => `<rect x="22" y="30" width="76" height="76" rx="24" fill="${c}"/>` },
    { name: 'Egg', svg: (c) => `<ellipse cx="60" cy="68" rx="33" ry="39" fill="${c}"/>` },
    {
      name: 'Blob',
      svg: (c) => `<path d="M62 29 C86 31 100 50 96 72 C92 94 76 107 56 105 C34 103 20 87 23 64 C26 42 40 27 62 29Z" fill="${c}"/>`,
    },
    {
      name: 'Ghost',
      svg: (c) =>
        `<path d="M22 68 A38 38 0 0 1 98 68 L98 106 Q91.7 98 85.3 106 Q79 114 72.7 106 Q66.3 98 60 106 Q53.7 114 47.3 106 Q41 98 34.7 106 Q28.3 114 22 106 Z" fill="${c}"/>`,
    },
    {
      name: 'Cat',
      svg: (c) =>
        `<path d="M27 52 L30 20 L54 36Z M93 52 L90 20 L66 36Z" fill="${c}"/><path d="M32 44 L33 29 L45 37Z M88 44 L87 29 L75 37Z" fill="#fff" opacity=".35"/><circle cx="60" cy="68" r="38" fill="${c}"/>`,
    },
  ];

  const EYES = [
    { name: 'Dots', svg: () => `<circle cx="46" cy="62" r="5" fill="${INK}"/><circle cx="74" cy="62" r="5" fill="${INK}"/>` },
    {
      name: 'Big',
      svg: () =>
        [46, 74]
          .map((x) => `<circle cx="${x}" cy="61" r="10" fill="#fff" stroke="${INK}" stroke-width="2.5"/><circle cx="${x + 1}" cy="63" r="5" fill="${INK}"/><circle cx="${x + 3}" cy="60" r="1.8" fill="#fff"/>`)
          .join(''),
    },
    { name: 'Happy', svg: () => [46, 74].map((x) => `<path d="M${x - 7} 65 Q${x} 54 ${x + 7} 65" ${stroke()}/>`).join('') },
    { name: 'Wink', svg: () => `<circle cx="46" cy="62" r="5" fill="${INK}"/><path d="M67 64 Q74 55 81 64" ${stroke()}/>` },
    { name: 'Sleepy', svg: () => [46, 74].map((x) => `<path d="M${x - 7} 61 Q${x} 69 ${x + 7} 61" ${stroke()}/>`).join('') },
    { name: 'Stars', svg: () => star(46, 62, 8) + star(74, 62, 8) },
    {
      name: 'Glasses',
      svg: () =>
        `<circle cx="45" cy="62" r="10" fill="#fff" fill-opacity=".35" stroke="${INK}" stroke-width="3"/><circle cx="75" cy="62" r="10" fill="#fff" fill-opacity=".35" stroke="${INK}" stroke-width="3"/><path d="M55 61 Q60 57 65 61" ${stroke(3)}/><circle cx="45" cy="62" r="3.5" fill="${INK}"/><circle cx="75" cy="62" r="3.5" fill="${INK}"/>`,
    },
    {
      name: 'Grumpy',
      svg: () =>
        `<circle cx="46" cy="64" r="5" fill="${INK}"/><circle cx="74" cy="64" r="5" fill="${INK}"/><path d="M37 51 L52 56 M83 51 L68 56" ${stroke()}/>`,
    },
    { name: 'Hearts', svg: () => heart(46, 62) + heart(74, 62) },
    {
      name: 'Cyclops',
      svg: () => `<circle cx="60" cy="60" r="14" fill="#fff" stroke="${INK}" stroke-width="2.5"/><circle cx="61" cy="62" r="7" fill="${INK}"/><circle cx="64" cy="58" r="2.4" fill="#fff"/>`,
    },
  ];

  const MOUTHS = [
    { name: 'Smile', svg: () => `<path d="M50 82 Q60 92 70 82" ${stroke()}/>` },
    {
      name: 'Grin',
      svg: () => `<path d="M47 80 Q60 98 73 80 Z" fill="${INK}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/><ellipse cx="60" cy="86" rx="5" ry="2.5" fill="#ff6b8b"/>`,
    },
    { name: 'Wow', svg: () => `<ellipse cx="60" cy="86" rx="7" ry="8" fill="${INK}"/>` },
    {
      name: 'Tongue',
      svg: () => `<path d="M55 86 Q55 96 60 96 Q65 96 65 86 Z" fill="#ff6b8b" stroke="${INK}" stroke-width="2"/><path d="M50 82 Q60 92 70 82" ${stroke()}/>`,
    },
    { name: 'Flat', svg: () => `<path d="M51 86 L69 86" ${stroke()}/>` },
    { name: 'Cat', svg: () => `<path d="M48 82 Q54 89 60 83 Q66 89 72 82" ${stroke(3.5)}/>` },
    {
      name: 'Teeth',
      svg: () => `<rect x="48" y="79" width="24" height="12" rx="4" fill="#fff" stroke="${INK}" stroke-width="3"/><path d="M48 85 L72 85 M56 79 L56 91 M64 79 L64 91" stroke="${INK}" stroke-width="2"/>`,
    },
    { name: 'Oh', svg: () => `<circle cx="60" cy="86" r="4" fill="${INK}"/>` },
    { name: 'Smirk', svg: () => `<path d="M50 86 Q62 89 71 79" ${stroke()}/>` },
    { name: 'Wobbly', svg: () => `<path d="M47 86 Q51 81 55 86 Q59 91 63 86 Q67 81 71 86" ${stroke(3.5)}/>` },
  ];

  const HATS = [
    { name: 'None', svg: () => '' },
    {
      name: 'Party',
      svg: () =>
        `<path d="M45 36 L60 4 L75 36 Z" fill="#ff4d8d"/><circle cx="60" cy="26" r="2.5" fill="#ffd43b"/><circle cx="54" cy="32" r="2.5" fill="#ffd43b"/><circle cx="66" cy="32" r="2.5" fill="#ffd43b"/><circle cx="60" cy="16" r="2" fill="#ffd43b"/><circle cx="60" cy="5" r="5" fill="#ffd43b"/>`,
    },
    {
      name: 'Crown',
      svg: () =>
        `<path d="M38 38 L40 14 L50 26 L60 9 L70 26 L80 14 L82 38 Z" fill="#ffc531" stroke="#c98a00" stroke-width="2" stroke-linejoin="round"/><circle cx="50" cy="32" r="2.6" fill="#ff4d6d"/><circle cx="60" cy="30" r="3" fill="#4dabf7"/><circle cx="70" cy="32" r="2.6" fill="#69db7c"/>`,
    },
    {
      name: 'Cap',
      svg: () => `<path d="M28 45 A32 29 0 0 1 92 45 Z" fill="#4263eb"/><path d="M78 42 Q103 39 109 48 Q96 51 78 48Z" fill="#2f44c9"/><circle cx="60" cy="17" r="3" fill="#2f44c9"/>`,
    },
    {
      name: 'Beanie',
      svg: () => `<path d="M26 48 Q26 14 60 14 Q94 14 94 48 Z" fill="#f76707"/><rect x="23" y="41" width="74" height="11" rx="5.5" fill="#d9480f"/><circle cx="60" cy="12" r="7" fill="#fff3bf"/>`,
    },
    {
      name: 'Bow',
      svg: () => `<path d="M77 30 L64 19 L64 41 Z M77 30 L90 19 L90 41 Z" fill="#f06595" stroke="#c2255c" stroke-width="2" stroke-linejoin="round"/><circle cx="77" cy="30" r="4.5" fill="#c2255c"/>`,
    },
    {
      name: 'Headphones',
      svg: () => `<path d="M24 64 A36 38 0 0 1 96 64" fill="none" stroke="#343a40" stroke-width="6"/><rect x="14" y="54" width="15" height="26" rx="7" fill="#fa5252"/><rect x="91" y="54" width="15" height="26" rx="7" fill="#fa5252"/>`,
    },
    {
      name: 'Horns',
      svg: () => `<path d="M37 41 Q29 22 40 10 Q40 27 49 35 Z" fill="#e03131"/><path d="M83 41 Q91 22 80 10 Q80 27 71 35 Z" fill="#e03131"/>`,
    },
    { name: 'Halo', svg: () => `<ellipse cx="60" cy="15" rx="22" ry="6" fill="none" stroke="#fcc419" stroke-width="5"/>` },
    {
      name: 'Flower',
      svg: () => {
        let petals = '';
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          petals += `<circle cx="${(80 + 7 * Math.cos(a)).toFixed(1)}" cy="${(30 + 7 * Math.sin(a)).toFixed(1)}" r="5.5" fill="#fff" stroke="#e9ecef" stroke-width="1"/>`;
        }
        return `${petals}<circle cx="80" cy="30" r="5" fill="#fcc419"/>`;
      },
    },
    {
      name: 'Top hat',
      svg: () => `<rect x="41" y="4" width="38" height="29" rx="3" fill="#212529"/><rect x="41" y="24" width="38" height="5" fill="#e03131"/><rect x="29" y="31" width="62" height="7" rx="3.5" fill="#212529"/>`,
    },
    { name: 'Antenna', svg: () => `<path d="M60 31 L60 11" ${stroke(3)}/><circle cx="60" cy="9" r="5.5" fill="#ff6b6b" stroke="${INK}" stroke-width="2"/>` },
  ];

  const PARTS = [
    { key: 'c', label: 'Color', list: COLORS },
    { key: 's', label: 'Body', list: BODIES },
    { key: 'e', label: 'Eyes', list: EYES },
    { key: 'm', label: 'Mouth', list: MOUTHS },
    { key: 'h', label: 'Hat', list: HATS },
  ];

  const pick = (list, i) => list[((Number(i) || 0) % list.length + list.length) % list.length];

  function normalize(a) {
    const out = { st: 'blob' };
    for (const p of PARTS) out[p.key] = ((Number(a && a[p.key]) || 0) % p.list.length + p.list.length) % p.list.length;
    return out;
  }

  function random() {
    const out = { st: 'blob' };
    for (const p of PARTS) out[p.key] = Math.floor(Math.random() * p.list.length);
    return out;
  }

  function svg(a, cls = 'avatar') {
    a = a || {};
    const color = pick(COLORS, a.c);
    return (
      `<svg class="${cls}" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
      `<ellipse cx="60" cy="111" rx="27" ry="4.5" fill="#000" opacity=".15"/>` +
      pick(BODIES, a.s).svg(color) +
      `<ellipse cx="43" cy="46" rx="10" ry="6" fill="#fff" opacity=".28" transform="rotate(-32 43 46)"/>` +
      `<circle cx="36" cy="79" r="6" fill="#ff7aa2" opacity=".35"/><circle cx="84" cy="79" r="6" fill="#ff7aa2" opacity=".35"/>` +
      pick(EYES, a.e).svg() +
      pick(MOUTHS, a.m).svg() +
      pick(HATS, a.h).svg() +
      `</svg>`
    );
  }

  const isBlob = (a) => !a || !a.st || a.st === 'blob';

  function url(a) {
    const q = new URLSearchParams(a.o || {}).toString();
    return `/avatar/${encodeURIComponent(a.st)}.svg${q ? `?${q}` : ''}`;
  }

  // HTML for any avatar: inline SVG for blobs, an <img> for DiceBear styles.
  function html(a, cls = 'avatar') {
    if (isBlob(a)) return svg(a, cls);
    return `<img class="${cls}" src="${url(a)}" alt="" loading="lazy" draggable="false">`;
  }

  global.Avatar = { COLORS, PARTS, normalize, random, svg, html, url, isBlob };
})(window);
