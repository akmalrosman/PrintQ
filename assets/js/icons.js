const svg = (body) =>
  `<svg class="choice-icon" viewBox="0 0 48 40" width="48" height="40" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const sheet = (x, y, w, h, cls = '') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2"${cls ? ` class="${cls}"` : ''}/>`;

const lines = (x, y, w, count, gap = 5) =>
  Array.from({ length: count }, (_, i) =>
    `<line x1="${x}" y1="${y + i * gap}" x2="${x + w}" y2="${y + i * gap}" stroke-width="1.5"/>`).join('');

const label = (x, y, text) =>
  `<text x="${x}" y="${y}" text-anchor="middle" font-size="9" font-weight="800" fill="currentColor" stroke="none">${text}</text>`;

export function sizeIcon(size) {
  return size === 'A3'
    ? svg(sheet(11, 2, 26, 36) + label(24, 23, 'A3'))
    : svg(sheet(15, 7, 18, 26) + label(24, 23, size));
}

export function colourIcon(mode) {
  if (mode === 'colour') {
    return svg(
      sheet(13, 3, 22, 34)
      + '<circle cx="21" cy="17" r="5" fill="#00a6d6" fill-opacity=".85" stroke="none"/>'
      + '<circle cx="27" cy="17" r="5" fill="#d6246e" fill-opacity=".85" stroke="none"/>'
      + '<circle cx="24" cy="22" r="5" fill="#f2b705" fill-opacity=".85" stroke="none"/>'
      + lines(17, 31, 14, 1),
    );
  }
  return svg(
    sheet(13, 3, 22, 34)
    + '<rect x="17" y="9" width="14" height="12" rx="1" fill="currentColor" fill-opacity=".35" stroke="none"/>'
    + lines(17, 26, 14, 2),
  );
}

export function sidesIcon(sides) {
  if (sides === 'double') {
    return svg(
      sheet(21, 2, 18, 26) + lines(29, 9, 7, 3)
      + sheet(9, 10, 18, 26, 'cover') + lines(13, 17, 10, 3),
    );
  }
  return svg(sheet(14, 4, 20, 32) + lines(18, 11, 12, 4));
}

export function paperTypeIcon(name) {
  const n = name.toLowerCase();
  const gsm = parseInt((n.match(/(\d+)\s*gsm/) || [])[1], 10) || 0;

  if (n.includes('gloss') || n.includes('photo')) {
    return svg(
      sheet(13, 3, 22, 34)
      + '<line x1="17" y1="22" x2="25" y2="9" stroke-width="2.5" opacity=".6"/>'
      + '<line x1="20" y1="30" x2="31" y2="12" stroke-width="2.5" opacity=".6"/>'
      + '<path d="M38 4v6M35 7h6" stroke-width="1.5"/>',
    );
  }
  if (n.includes('card') || gsm >= 200) {
    return svg(
      '<path d="M11 33v3h31V13h-3" stroke-width="2"/>'
      + `<rect x="7" y="9" width="32" height="24" rx="2" stroke-width="3.5" class="cover"/>`
      + (gsm ? label(23, 25, gsm) : ''),
    );
  }
  if (gsm >= 100) {
    return svg(
      '<path d="M17 37v1h20V7h-1" stroke-width="2"/>'
      + sheet(13, 3, 21, 33, 'cover')
      + '<rect x="13" y="3" width="21" height="33" rx="2" stroke-width="3"/>'
      + label(23.5, 23, gsm),
    );
  }
  return svg(sheet(14, 4, 20, 32) + (gsm ? label(24, 24, gsm) : lines(18, 11, 12, 4)));
}

export function finishingIcon(name) {
  const n = name.toLowerCase();

  if (n.includes('staple')) {
    return svg(
      '<path d="M19 38h18V9" stroke-width="2"/>'
      + sheet(12, 4, 22, 31, 'cover') + lines(17, 16, 12, 3)
      + '<line x1="14" y1="11" x2="20" y2="5" stroke-width="3.5"/>',
    );
  }
  if (n.includes('tape')) {
    return svg(
      sheet(12, 4, 25, 32) + lines(21, 12, 12, 4)
      + '<rect x="12" y="4" width="6" height="32" rx="1" fill="currentColor" stroke="none"/>',
    );
  }
  if (n.includes('comb') || n.includes('ring') || n.includes('spiral')) {
    return svg(
      sheet(16, 4, 22, 32) + lines(22, 12, 11, 4)
      + [9, 15, 21, 27, 33].map((y) => `<circle cx="16" cy="${y}" r="2.5" class="cover" stroke-width="2"/>`).join(''),
    );
  }
  return svg(
    '<rect x="9" y="8" width="18" height="26" rx="2" transform="rotate(-8 18 21)"/>'
    + '<rect x="21" y="6" width="18" height="26" rx="2" transform="rotate(7 30 19)" class="cover"/>',
  );
}

export function productIcon(product) {
  if (product === 'banner') {
    return svg(
      '<rect x="3" y="10" width="42" height="20" rx="1.5"/>'
      + lines(10, 17, 28, 2, 6)
      + [6, 42].flatMap((x) => [13, 27].map((y) => `<circle cx="${x}" cy="${y}" r="1.4" fill="currentColor" stroke="none"/>`)).join(''),
    );
  }
  return svg(
    sheet(19, 2, 18, 26) + sheet(13, 7, 18, 26, 'cover') + sheet(7, 12, 18, 26, 'cover') + lines(11, 20, 10, 3),
  );
}

export function bannerSizeIcon(width, height) {
  if (!width || !height) {
    return svg(
      '<rect x="6" y="9" width="36" height="22" rx="1.5" stroke-dasharray="4 3"/>'
      + label(24, 24, '?'),
    );
  }
  const scale = Math.min(42 / width, 28 / height);
  const w = width * scale;
  const h = height * scale;
  return svg(`<rect x="${(48 - w) / 2}" y="${(40 - h) / 2}" width="${w}" height="${h}" rx="1.5"/>`);
}

export function bannerMaterialIcon(name) {
  const n = name.toLowerCase();
  const frame = '<rect x="3" y="9" width="42" height="22" rx="1.5" class="cover"/>';
  if (n.includes('canvas')) {
    return svg(
      frame
      + [12, 18, 24, 30, 36].map((x) => `<line x1="${x}" y1="9" x2="${x}" y2="31" stroke-width="1" opacity=".5"/>`).join('')
      + [15, 20, 25].map((y) => `<line x1="3" y1="${y}" x2="45" y2="${y}" stroke-width="1" opacity=".5"/>`).join(''),
    );
  }
  if (n.includes('gloss')) {
    return svg(
      frame
      + '<line x1="9" y1="27" x2="17" y2="13" stroke-width="2.5" opacity=".6"/>'
      + '<line x1="15" y1="28" x2="24" y2="12" stroke-width="2.5" opacity=".6"/>'
      + '<path d="M40 3v6M37 6h6" stroke-width="1.5"/>',
    );
  }
  return svg(
    frame
    + '<path d="M3 31c6-3 10 3 16 0s10-3 16 0 7 1 10 0" stroke-width="1.5" opacity=".6"/>'
    + '<path d="M36 14c0 2.5-2 4-2 4s-2-1.5-2-4a2 2 0 0 1 4 0z" fill="currentColor" stroke="none"/>',
  );
}

export function bannerFinishingIcon(name) {
  const n = name.toLowerCase();
  if (n.includes('eyelet') || n.includes('ring')) {
    return svg(
      '<rect x="3" y="9" width="42" height="22" rx="1.5"/>'
      + [7, 24, 41].flatMap((x) => [13, 27].map((y) => `<circle cx="${x}" cy="${y}" r="2"/>`)).join(''),
    );
  }
  if (n.includes('rod') || n.includes('pole')) {
    return svg(
      '<rect x="8" y="10" width="32" height="20" rx="1"/>'
      + '<line x1="4" y1="9" x2="44" y2="9" stroke-width="3.5"/>'
      + '<line x1="4" y1="31" x2="44" y2="31" stroke-width="3.5"/>'
      + '<path d="M10 9 24 2l14 7" stroke-width="1.5"/>',
    );
  }
  if (n.includes('stand') || n.includes('roll')) {
    return svg(
      '<rect x="15" y="2" width="18" height="30" rx="1"/>'
      + '<rect x="11" y="32" width="26" height="4" rx="2"/>'
      + lines(19, 9, 10, 3),
    );
  }
  return svg('<rect x="3" y="9" width="42" height="22" rx="1.5"/>' + lines(10, 16, 28, 2, 8));
}
