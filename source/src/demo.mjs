export const CELLS = 28;
export const PITCH = 6.42;
export const DOT_PITCH = 2.45;
export const STROKE = 0.65;
export const ROW_Z = 8;
export const SURFACE = 26;

const scenarios = {
  article: {
    angle: -8, columns: true,
    blocks: [
      [64, 63, 'A garden in the city.'],
      [14, 47, 'Follow the stone path.'],
      [64, 27, 'Sit beneath the fig tree.'],
      [14, 27, 'The gate opens at dawn.'],
      [64, 45, 'Listen for the fountain.'],
      [14, 67, 'Look for the blue door.'],
    ],
  },
  sign: {
    angle: 12, columns: false,
    blocks: [
      [17, 67, 'The gallery is upstairs.'],
      [14, 25, 'Welcome to the museum.'],
      [16, 45, 'Tickets are at the desk.'],
    ],
  },
  note: {
    angle: -5, columns: false,
    blocks: [
      [14, 70, 'Meet at the north entrance at 10.'],
      [13, 24, 'Bring a notebook and a pen.'],
      [15, 47, 'Wear comfortable shoes.'],
    ],
  },
  book: {
    angle: -6, columns: false,
    blocks: [
      [14, 58, 'She carried it to the pier.'],
      [14, 10, 'The Lantern', 'title'],
      [14, 72, 'By dusk, the water glowed.'],
      [14, 31, 'At the end of the path,'],
      [14, 44, 'Maya found a paper lantern.'],
    ],
  },
  newspaper: {
    angle: 5, columns: true,
    blocks: [
      [55, 55, 'Crews begin on Friday.'],
      [9, 42, 'Market opens early', 'headline'],
      [9, 7, 'Morning Gazette', 'title'],
      [55, 69, 'The walkway stays open.'],
      [9, 69, 'Fresh bread is on sale.'],
      [9, 55, 'Stalls open at dawn.'],
      [55, 42, 'Bridge work begins', 'headline'],
      [9, 23, 'Thursday, May 6', 'dateline'],
    ],
  },
};
const rotate = (x, y, angle) => {
  const radians = angle * Math.PI / 180;
  return [50 + (x - 50) * Math.cos(radians) - (y - 50) * Math.sin(radians),
    50 + (x - 50) * Math.sin(radians) + (y - 50) * Math.cos(radians)];
};
export function capture(key) {
  const {angle, columns, blocks} = scenarios[key];
  return {key, angle, columns, boxes: blocks.map(([x, y, text, kind = 'body'], id) => {
    const [rx, ry] = rotate(x, y, angle);
    return {id, x: rx, y: ry, text, kind};
  })};
}
export function align({angle, columns, boxes}) {
  const rows = boxes.map(({x, y, ...box}) => {
    const [left, top] = rotate(x, y, -angle);
    return {...box, left, top};
  });
  const readingColumn = ({kind, left}) => kind === 'title' || kind === 'dateline'
    ? -1
    : Number(left >= 50);
  return rows.sort((a, b) => {
    const column = columns ? readingColumn(a) - readingColumn(b) : 0;
    return column || a.top - b.top || a.left - b.left;
  });
}

const letters = Object.fromEntries([...('abcdefghijklmnopqrstuvwxyz')].map((letter, i) => [
  letter, [1, 3, 9, 25, 17, 11, 27, 19, 10, 26, 5, 7, 13, 29, 21, 15, 31, 23, 14, 30, 37, 39, 58, 45, 61, 53][i],
]));
const punctuation = {' ': 0, '.': 50, ',': 2, '?': 38, '!': 22, '-': 36, "'": 4};
export function encode(text) {
  const cells = [];
  let numeric = false;
  for (const [i, char] of [...text].entries()) {
    if (/^[0-9]$/.test(char)) {
      if (!numeric) cells.push(60);
      numeric = true;
      cells.push(letters['abcdefghij'[(Number(char) + 9) % 10]]);
      continue;
    }
    if (numeric && /^[a-j]$/.test(char)) cells.push(48);
    numeric = numeric && /^[.,]$/.test(char) && /[0-9]/.test(text[i + 1] ?? '');
    if (/^[A-Z]$/.test(char)) cells.push(32);
    const dots = letters[char.toLowerCase()] ?? punctuation[char];
    if (dots === undefined) throw new Error('Unsupported demo character');
    cells.push(dots);
  }
  return cells;
}
export function pagesFor(rows) {
  return rows.flatMap(({text}, line) => {
    const pages = [];
    let shown = '';
    for (const word of text.split(' ')) {
      const appended = shown ? shown + ' ' + word : word;
      if (encode(appended).length > CELLS && shown) {
        pages.push({shown, line, masks: encode(shown)});
        shown = word;
      } else {
        shown = appended;
      }
    }
    if (shown) pages.push({shown, line, masks: encode(shown)});
    return pages;
  });
}

export function pinIsUp(masks = [], index) {
  return Boolean((masks[Math.floor(index / 6)] ?? 0) & (1 << (index % 6)));
}
