// Icons for the lists, and drawn covers for saves that have no picture.
const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const ICONS = {
  recipes: icon('M6 3h12v18H6zM6 17h12M10 7h4'),
  restaurants: icon('M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21V3c-3 1-4 4-4 8h4'),
  hotels: icon('M3 19V6M3 15h18v4M21 15v-2a3 3 0 0 0-3-3h-7v5M7 12h.01'),
  places: icon('M12 21s7-6.5 7-11.5a7 7 0 1 0-14 0C5 14.5 12 21 12 21zM12 10h.01'),
  outfits: icon('M9 3 3 6l2 5 2-1v11h10V10l2 1 2-5-6-3a3 3 0 0 1-6 0z'),
  music: icon('M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z'),
  reads: icon('M12 6c-2-2-5-2-9-2v14c4 0 7 0 9 2 2-2 5-2 9-2V4c-4 0-7 0-9 2zM12 6v14'),
  shopping: icon('M5 8h14l1 13H4zM8 8a4 4 0 0 1 8 0'),
  other: icon('M6 3h12v18l-6-5-6 5z'),
};

const PALETTES = [['#ffc62e', '#d9541e', '#fff4d6'], ['#ffb3c4', '#8c1536', '#fff'], ['#9fd8ff', '#12357a', '#fff'], ['#bfe8c5', '#0e5c4a', '#fffbe8'], ['#cdbcff', '#3a1c94', '#fff'], ['#ffd2a8', '#7a2e12', '#fff7ec']];
// a: background, b: main shape, c: light shape
const DRAW = {
  recipes: (a, b, c) => `<ellipse cx="100" cy="128" rx="74" ry="10" fill="${b}" opacity=".25"/><path d="M34 72h132c0 36-26 58-66 58S34 108 34 72z" fill="${c}"/><ellipse cx="100" cy="72" rx="66" ry="17" fill="${b}"/><circle cx="76" cy="68" r="11" fill="#c42847"/><circle cx="97" cy="75" r="9" fill="#2b3fe0"/><circle cx="116" cy="66" r="10" fill="#c42847"/><circle cx="133" cy="73" r="7" fill="#ffc62e"/><path d="m128 66 42-44" stroke="${c}" stroke-width="7" stroke-linecap="round"/>`,
  restaurants: (a, b, c) => `<circle cx="100" cy="78" r="50" fill="${c}"/><circle cx="100" cy="78" r="33" fill="${b}"/><path d="M80 82c8-22 32-24 42-6-6 18-32 22-42 6z" fill="#ffc62e"/><path d="M28 34v88M20 34v22q8 10 16 0V34M172 122V34q-14 14-10 48h10" stroke="${b}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
  hotels: (a, b, c) => `<circle cx="158" cy="34" r="17" fill="${c}"/><path d="M52 150V38h68v112z" fill="${b}"/><path d="M120 150V74h46v76z" fill="${b}" opacity=".7"/><g fill="${c}"><path d="M64 52h12v14H64zM96 52h12v14H96zM64 80h12v14H64zM96 80h12v14H96zM136 90h12v14h-12zM64 108h12v14H64zM96 108h12v14H96z"/></g><path d="M28 28h14v64H28z" fill="#ffc62e"/>`,
  places: (a, b, c) => `<circle cx="146" cy="40" r="19" fill="${c}"/><path d="m0 150 62-92 40 54 26-32 72 70z" fill="${b}"/><path d="m62 58 18 25-13 9-10-8-11 8z" fill="${c}"/><path d="M92 150c-6-18 26-20 18-38" stroke="#ffc62e" stroke-width="6" stroke-linecap="round" fill="none"/>`,
  outfits: (a, b, c) => `<path d="M100 40V28a9 9 0 1 1 9-9" stroke="${b}" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M78 40 34 62l14 34 16-7v52h72V89l16 7 14-34-44-22-22 16z" fill="${b}"/><path d="m78 40 22 16 22-16-8 32-14-12-14 12z" fill="${c}"/><path d="M100 80h.1M100 98h.1M100 116h.1" stroke="#ffc62e" stroke-width="7" stroke-linecap="round"/>`,
  music: (a, b, c) => `<path d="M30 26h92v98H30z" fill="${c}"/><circle cx="122" cy="75" r="48" fill="${b}"/><circle cx="122" cy="75" r="18" fill="#ffc62e"/><circle cx="122" cy="75" r="5" fill="${b}"/>`,
  reads: (a, b, c) => `<path d="M40 104h118v22H40z" fill="${b}"/><path d="M50 82h98v22H50z" fill="#ffc62e"/><path d="M34 60h112v22H34z" fill="${c}"/><path d="m64 52 60-22 8 20-60 10z" fill="${b}"/>`,
  shopping: (a, b, c) => `<path d="M52 56h96l10 82H42z" fill="${b}"/><path d="M76 68V46a24 24 0 0 1 48 0v22" stroke="${c}" stroke-width="7" fill="none" stroke-linecap="round"/><circle cx="100" cy="102" r="12" fill="#ffc62e"/>`,
  other: (a, b, c) => `<path d="M66 24h68v104l-34-27-34 27z" fill="${b}"/><circle cx="100" cy="62" r="13" fill="${c}"/>`,
};

export function art(item) {
  let h = 0;
  for (const ch of String(item.title || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const p = PALETTES[h % PALETTES.length];
  return `<svg class="art" viewBox="0 0 200 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="${p[0]}" d="M0 0h200v150H0z"/>${(DRAW[item.list] || DRAW.other)(...p)}</svg>`;
}
