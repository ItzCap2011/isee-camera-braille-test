import { createWorker, OEM, PSM } from 'tesseract.js';
import { CELLS } from './demo.mjs';
import { recognizedLines } from './photo-layout.mjs';

const hosted = location.protocol !== 'file:';
const runtime = new URL('./reading-engine/', document.baseURI).href;
const recognitionPaths = hosted ? {
  workerPath: runtime + 'worker.min.js',
  corePath: runtime,
  langPath: runtime,
  workerBlobURL: false,
} : {
  workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js',
  corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0',
  langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int',
};
const translatorPath = hosted ? runtime + 'liblouis-web/liblouis.js'
  : 'https://cdn.jsdelivr.net/npm/native-liblouis@0.2.1/build/liblouis-web/liblouis.js';
const table = '/tables/unicode.dis,/tables/en-ueb-g1.ctb';
let translatorPromise;

export function loadPhotoTranslator() {
  translatorPromise ??= prepareTranslator().catch(error => {
    translatorPromise = undefined;
    throw error;
  });
  return translatorPromise;
}

async function prepareTranslator() {
  if (!window.NativeLiblouis) {
    await new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.src = translatorPath;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        reject(new Error('Liblouis could not load'));
      };
      document.head.append(script);
    });
  }
  const library = await window.NativeLiblouis();
  const tablePointer = library.allocateUTF8(table);
  return text => {
    const capacity = text.length * 12 + 8;
    const inputSize = library._malloc(4);
    const outputSize = library._malloc(4);
    const input = library._malloc((text.length + 1) * 2);
    const output = library._malloc((capacity + 1) * 2);
    try {
      library.setValue(inputSize,text.length,'i32');
      library.setValue(outputSize,capacity,'i32');
      const units = new Uint16Array(text.length + 1);
      for (let i = 0; i < text.length; i++) units[i] = text.charCodeAt(i);
      library.HEAPU16.set(units,input >>> 1);
      const translated = library.ccall('lou_translateString','number',Array(8).fill('number'),
        [tablePointer,input,inputSize,output,outputSize,0,0,0]);
      if (!translated) throw new Error('The recognised text could not be translated into Braille.');
      const length = library.getValue(outputSize,'i32');
      return Array.from(library.HEAPU16.subarray(output >>> 1,(output >>> 1) + length),
        codepoint => String.fromCharCode(codepoint)).join('');
    } finally {
      for (const pointer of [inputSize,outputSize,input,output]) library._free(pointer);
    }
  };
}

async function prepareImage(url) {
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    throw new Error('This photo could not be opened. Try a JPG or PNG.');
  }
  const scale = Math.min(1, 2500 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function readPhoto(url, signal, progress) {
  let worker;
  let timeout;
  let rejectJob;
  let stopped = false;
  const interrupted = new Promise((_, reject) => {
    rejectJob = reject;
    timeout = setTimeout(() => reject(new Error('Photo reading timed out. Try again with a closer photo.')), 90000);
  });
  const abort = () => rejectJob(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  const recognize = async () => {
    const image = await prepareImage(url);
    signal.throwIfAborted();
    worker = await createWorker('eng', OEM.LSTM_ONLY, {
      ...recognitionPaths,
      logger: message => {
        if (!stopped) progress(message);
      },
      errorHandler: () => rejectJob(new Error('The photo reader could not start or finish. Check the connection and try again.')),
    });
    if (stopped) {
      await worker.terminate();
      return [];
    }
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    const options = { rotateAuto: true };
    const output = { blocks: true, text: true };
    let result = await worker.recognize(image, options, output);
    let lines = recognizedLines(result.data);
    if (!lines.length) {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
      result = await worker.recognize(image, options, output);
      lines = recognizedLines(result.data);
    }
    return lines;
  };
  try {
    signal.throwIfAborted();
    return await Promise.race([recognize(), interrupted]);
  } finally {
    stopped = true;
    signal.removeEventListener('abort', abort);
    clearTimeout(timeout);
    await worker?.terminate();
  }
}

export function photoReadingUnits(lines, mode, translate) {
  return lines.flatMap(({ text }, line) => (
    (mode === 'word' ? text.split(/\s+/) : [text]).map(shown => {
      const converted = translate(shown);
      const masks = Array.from(converted, character => {
        const dotMask = character.codePointAt(0) - 0x2800;
        return dotMask >= 0 && dotMask < 64 ? dotMask : 0;
      });
      let display = masks;
      const parts = [];
      while (display.length > CELLS) {
        const space = display.lastIndexOf(0, CELLS);
        const breakAt = space > 0 ? space : CELLS;
        parts.push(display.slice(0, breakAt));
        display = display.slice(breakAt + (space > 0 ? 1 : 0));
      }
      if (display.length || !parts.length) parts.push(display);
      return { shown, line, parts };
    })
  ));
}
