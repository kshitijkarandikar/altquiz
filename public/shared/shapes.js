// Answer colors and shapes, shared by the host screen, phones and editor.
(function (global) {
  const COLORS = ['#e21b3c', '#1368ce', '#d89e00', '#26890c'];
  const NAMES = ['Triangle', 'Diamond', 'Circle', 'Square'];
  const PATHS = [
    '<path d="M50 12 L90 84 L10 84Z"/>',
    '<path d="M50 8 L92 50 L50 92 L8 50Z"/>',
    '<circle cx="50" cy="50" r="40"/>',
    '<rect x="14" y="14" width="72" height="72" rx="6"/>',
  ];

  function svg(i, cls = 'shape') {
    return `<svg class="${cls}" viewBox="0 0 100 100" fill="#fff" aria-hidden="true">${PATHS[i]}</svg>`;
  }

  global.Shapes = { COLORS, NAMES, svg };
})(window);
