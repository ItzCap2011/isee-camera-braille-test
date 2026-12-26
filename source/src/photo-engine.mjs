import { createWorker, OEM, PSM } from 'tesseract.js';
import { CELLS } from './demo.mjs';
import { recognizedLines } from './photo-layout.mjs';
import { preparePhoto, cleanPage, screenText } from './photo-image.mjs';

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

// Rate an entire pass. Keep the winning text and coordinates together so a
// second scan can never introduce duplicate lines or mismatched prices.
function assess(data) {
  const {lines,omitted} = recognizedLines(data);
  const words = lines.flatMap(line => line.words ?? []);
  const confidence = words.reduce((sum,word)=>sum+word.confidence,0) / Math.max(1,words.length);
  let evidence = 0, unclear = omitted, legible = 0;
  for (const word of words) {
    const certainty = word.confidence ?? confidence;
    if (certainty < 70) unclear++;
    const letters = word.text.match(/[a-zA-Z0-9]/g)?.length ?? 0;
    if (certainty >= 70) legible += letters;
    evidence += (certainty - 46) * Math.min(12, letters || 1);
  }
  return {
    lines, unclear, confidence, legible,
    score: lines.length ? evidence / Math.sqrt(1 + words.length) + confidence : -Infinity,
  };
}

// A live session can reuse the English model. Read frames one at a time.
export function createPhotoReader(signal, progress = () => {}) {
  let worker;
  let rejectJob;
  let stopped = false;
  function close() {
    if (stopped) return;
    stopped = true;
    signal.removeEventListener('abort',close);
    rejectJob?.(signal.reason ?? new Error('Reader stopped.'));
    worker?.terminate();
  }
  signal.addEventListener('abort',close,{once:true});

  async function recognize(source) {
    const image = await preparePhoto(source);
    signal.throwIfAborted();
    const empty = {lines:[], unclear:0, confidence:0, legible:0, score:-Infinity};
    if (!image.hasInk || stopped) return empty;
    if (!worker) {
      worker = await createWorker('eng', OEM.LSTM_ONLY, {
        ...recognitionPaths,
        logger: message => {
          if (!stopped) progress(message);
        },
        errorHandler: () => rejectJob?.(new Error('The reader could not recognise text. Check the connection and try again.')),
      });
      if (stopped) {
        await worker.terminate();
        return empty;
      }
    }
    const pass = async (input, mode, autoTilt) => {
      signal.throwIfAborted();
      await worker.setParameters({ tessedit_pageseg_mode:mode });
      signal.throwIfAborted();
      // Encode before dispatch. A user can close the camera while the browser
      // converts a canvas, so check cancellation before handing bytes to OCR.
      const blob = await new Promise(resolve => input.toBlob(resolve,'image/png'));
      if (!blob) throw new Error('Could not capture the page. Try again.');
      const bytes = await blob.arrayBuffer();
      signal.throwIfAborted();
      if (stopped) return empty;
      const result = await worker.recognize(bytes, {rotateAuto:autoTilt}, {blocks:true,text:true});
      signal.throwIfAborted();
      return assess(result.data);
    };
    const enhanced = image.inverted || image.uneven;
    const resize = Math.max(image.original.width,image.original.height)<1080;
    let direction = image.sideways ? -90 : 0;
    const adjust = enhanced || resize || image.sideways || image.tilt !== 0;
    let selected = adjust ? cleanPage(image,direction,enhanced) : image.original;
    let best = await pass(selected,PSM.AUTO,!image.tilt);
    const retry = async (input, mode, autoTilt) => {
      progress({status:'checking text'});
      const reading = await pass(input,mode,autoTilt);
      if (!reading.lines.length) return false;
      // Keep the page pass on near ties. Splitting a page into scattered
      // words can otherwise erase punctuation on already legible lines.
      const margin = reading.legible > best.legible ? 0 : Math.abs(best.score) * 0.03;
      if (!best.lines.length || reading.score > best.score + margin) {
        best = reading;
        return true;
      }
      return false;
    };
    // The projection tells us which axis the lines follow, but not which
    // end is the top of the page. Check the opposite direction on weak reads.
    if (best.confidence < 60 || best.unclear > best.legible / 3 ||
        (image.sideways && (best.confidence < 80 || best.unclear))) {
      const opposite = image.sideways ? 90 : 180;
      const turned = cleanPage(image,opposite,enhanced);
      if (await retry(turned,PSM.AUTO,false)) {
        selected = turned;
        direction = opposite;
      }
    }
    // Uneven lighting can hide an entire column even when the remaining
    // words look clear. Sparse segmentation checks those gaps independently.
    if (!best.lines.length || best.confidence < 85 || best.unclear || image.uneven) {
      // A high-contrast sign may pick up false letters along a bright edge.
      // Re-check the original tones before trusting a weak enhanced result.
      if (enhanced && best.lines.length && best.confidence < 80) {
        const originalTones = direction === 0 ? image.original : cleanPage(image,direction,false);
        await retry(originalTones,PSM.AUTO,true);
      } else {
        const second = enhanced ? selected : cleanPage(image,direction,true);
        await retry(second,PSM.SPARSE_TEXT,!image.tilt);
      }
    }
    // A screen can have small, widely separated labels and light text on dark
    // panels. Preserve antialiasing on the retry instead of levelling each edge.
    if (!best.lines.length || best.unclear || best.confidence < 88) {
      const screen = screenText(image,direction);
      await retry(screen,PSM.SPARSE_TEXT,false);
    }
    return best;
  }

  async function read(source) {
    signal.throwIfAborted();
    if (stopped || rejectJob) throw new Error('The reader is busy or closed.');
    let timeout;
    const interrupted = new Promise((_, reject) => {
      rejectJob = reject;
      timeout = setTimeout(() => reject(new Error('Reading timed out. Move closer and try again.')), 90000);
    });
    try {
      return await Promise.race([recognize(source), interrupted]);
    } catch (error) {
      close();
      throw error;
    } finally {
      rejectJob = undefined;
      clearTimeout(timeout);
    }
  }
  return {read, close};
}

export async function readPhoto(url, signal, progress) {
  const reader = createPhotoReader(signal, progress);
  try {
    return await reader.read(url);
  } finally {
    reader.close();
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
