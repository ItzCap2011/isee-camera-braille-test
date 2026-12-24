function validBox(box) {
  return box && Number.isFinite(box.x0) && Number.isFinite(box.y0)
    && box.x1 > box.x0 && box.y1 > box.y0;
}

function line(text, box) {
  return { text, box, center: (box.y0 + box.y1) / 2, height: box.y1 - box.y0 };
}

export function recognizedLines(data) {
  const geometry = (data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines))
    .filter(item => validBox(item.bbox) && item.text.trim())
    .map(item => ({
      ...line(item.text.replace(/\s+/g, ' ').trim(), item.bbox),
      words: item.words.filter(word => validBox(word.bbox) && word.text.trim()),
    }));
  if (geometry.length) return geometry;
  return data.text.split(/\r?\n/).map(text => text.trim()).filter(Boolean).map(text => ({ text }));
}

const topDown = (a, b) => a.center - b.center || a.box.x0 - b.box.x0;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function joinRows(items, height) {
  const rows = [];
  for (const item of [...items].sort(topDown)) {
    const previous = rows.at(-1);
    if (previous && Math.abs(previous.center - item.center) <= height * 0.48) {
      previous.items.push(item);
    } else {
      rows.push({ center: item.center, items: [item] });
    }
  }
  return rows.map(row => ({
    text: row.items.sort((a, b) => a.box.x0 - b.box.x0).map(item => item.text).join(' '),
  }));
}

function aroundGutter(items, split, margin) {
  const left = [];
  const right = [];
  const spanning = [];
  function place(item) {
    if (item.box.x1 <= split - margin) left.push(item);
    else if (item.box.x0 >= split + margin) right.push(item);
    else return false;
    return true;
  }
  for (const item of items) {
    if (place(item)) continue;
    const words = item.words ?? [];
    const leftWords = words.filter(word => word.bbox.x1 <= split - margin);
    const rightWords = words.filter(word => word.bbox.x0 >= split + margin);
    if (!leftWords.length || !rightWords.length || leftWords.length + rightWords.length !== words.length) {
      spanning.push(item);
      continue;
    }
    for (const group of [leftWords, rightWords]) {
      const box = {
        x0: Math.min(...group.map(word => word.bbox.x0)),
        x1: Math.max(...group.map(word => word.bbox.x1)),
        y0: item.box.y0,
        y1: item.box.y1,
      };
      place(line(group.map(word => word.text.trim()).join(' '), box));
    }
  }
  return { left, right, spanning };
}

function findGutter(items, height, forced) {
  const x0 = Math.min(...items.map(item => item.box.x0));
  const x1 = Math.max(...items.map(item => item.box.x1));
  const span = x1 - x0;
  const minimum = forced ? 1 : 2;
  const margin = height * (forced ? 0.24 : 0.63);
  let best;
  for (let percent = 25; percent <= 75; percent++) {
    const split = x0 + span * percent / 100;
    const partition = aroundGutter(items, split, margin);
    const { left, right, spanning } = partition;
    if (left.length < minimum || right.length < minimum) continue;
    const top = Math.max(Math.min(...left.map(item => item.center)), Math.min(...right.map(item => item.center)));
    const bottom = Math.min(Math.max(...left.map(item => item.center)), Math.max(...right.map(item => item.center)));
    if (!forced && bottom - top < height * 0.7) continue;
    // Prices and other number-only entries usually belong beside their labels.
    const textOnRight = right.filter(item => /[A-Za-z]{2}/.test(item.text)).length;
    if (!forced && textOnRight < Math.max(2, right.length * 0.5)) continue;
    const crossings = spanning.filter(item => item.center > top && item.center < bottom).length;
    if (!forced && crossings > Math.min(left.length, right.length) * 0.25) continue;
    const gap = Math.min(...right.map(item => item.box.x0)) - Math.max(...left.map(item => item.box.x1));
    const score = Math.min(left.length, right.length) * 3 - crossings * 4
      + Math.min(gap / height, 5) - Math.abs(percent - 50) / 25;
    if (!best || score > best.score) best = { ...partition, score };
  }
  return best;
}

export function orderPhotoLines(items, layout = 'auto') {
  if (!items.length || !items[0].box) return { lines: items, layout: 'detected' };
  const height = median(items.map(item => item.height));
  const partition = layout === 'single' ? null : findGutter(items, height, layout === 'columns');
  if (!partition) return { lines: joinRows(items, height), layout: 'single' };

  const { left, right, spanning } = partition;
  const ordered = [];
  let floor = -Infinity;
  for (const heading of [...spanning].sort(topDown)) {
    ordered.push(...joinRows(left.filter(item => item.center >= floor && item.center < heading.center), height));
    ordered.push(...joinRows(right.filter(item => item.center >= floor && item.center < heading.center), height));
    ordered.push({ text: heading.text });
    floor = heading.center;
  }
  ordered.push(...joinRows(left.filter(item => item.center >= floor), height));
  ordered.push(...joinRows(right.filter(item => item.center >= floor), height));
  return { lines: ordered, layout: 'columns' };
}

const key = line => line.toLowerCase().replace(/\s+/g,' ').trim();

// A camera often sees the bottom of the previous frame at the top of
// the next. Only compare recent lines, so repeats later in a book survive.
export function newLines(history, frame) {
  const recent = history.slice(-Math.max(30,frame.length * 2)).map(key);
  const incoming = frame.map(key);
  if (!incoming.length) return [];
  // Match the longest suffix first, even when a page contains a repeated line.
  for (let n = Math.min(recent.length,incoming.length); n > 0; n--) {
    if (incoming.slice(0,n).every((line,i)=>line===recent[recent.length-n+i])) return frame.slice(n);
  }
  // A smaller view of text already in the log, or a partially clipped top
  // line with two matching lines underneath it, is still the same passage.
  for (let start = recent.length-1; start >= 0; start--) {
    const length = Math.min(incoming.length,recent.length-start);
    let matches = 0;
    for (let i=0; i<length; i++) {
      if (incoming[i] === recent[start+i]) matches++;
    }
    if (matches===incoming.length) return [];
    if (matches >= 2 && matches >= length-1 && recent[start+length-1]===incoming[length-1]) {
      return frame.slice(length);
    }
  }
  return frame;
}
