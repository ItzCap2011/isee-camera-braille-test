import { createPhotoReader } from './photo-engine.mjs';
import { matchingLines, newLines, orderPhotoLines } from './photo-layout.mjs';

// Skip repeated frames when a reader holds the camera still. Use a small
// sample of the green channel so this costs much less than another scan.
function changed(session,video,area) {
  const {thumbnail} = session;
  const ctx = thumbnail.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(video,...area,0,0,thumbnail.width,thumbnail.height);
  const pixels = ctx.getImageData(0,0,thumbnail.width,thumbnail.height).data;
  const previous = session.previous;
  if (previous && !session.pending && performance.now()-session.lastRead < session.retryAfter) {
    let difference = 0;
    for (let i=1; i<pixels.length; i+=4) difference += Math.abs(pixels[i]-previous[i]);
    if (difference < pixels.length / 4 * 2) return false;
  }
  session.previous = pixels;
  session.lastRead = performance.now();
  return true;
}

// Compare the fine edges of two nearby frames while autofocus settles.
// A small preview keeps full resolution readback out of the capture loop.
function edgeScore(preview,video,area) {
  const ctx=preview.getContext('2d',{willReadFrequently:true});
  const {width,height}=preview;
  ctx.drawImage(video,...area,0,0,width,height);
  const pixels=ctx.getImageData(0,0,width,height).data;
  let score=0;
  for (let y=1;y<height-1;y++) {
    for (let x=1;x<width-1;x++) {
      const i=4*(y*width+x)+1;
      const edge=4*pixels[i]-pixels[i-4]-pixels[i+4]-pixels[i-4*width]-pixels[i+4*width];
      if (Math.abs(edge)>24) score+=Math.min(240,Math.abs(edge));
    }
  }
  return score;
}

export function connectLiveScan({onOpen, onRead}) {
  const el = id => document.getElementById('live-'+id);
  const dialog = el('dialog'), video = el('feed'), toggle = el('toggle');
  const log = el('lines'), scroll = el('scroll'), status = el('status');
  const clear = el('clear'), copy = el('copy'), read = el('read');
  const buttons = document.querySelectorAll('[data-open-live]');
  const focus = el('focus'), guide = el('guide');
  const lines = [];
  let active, revision = 0;

  function scanArea() {
    const w=video.videoWidth, h=video.videoHeight;
    if (!focus.checked || !w || !h) return [0,0,w,h];
    const width=Math.round(w*0.76), height=Math.round(h*0.44);
    return [Math.floor((w-width)/2),Math.floor((h-height)/2),width,height];
  }

  function fitGuide() {
    const enabled = focus.checked && !!video.srcObject && video.videoWidth > 0;
    guide.classList.toggle('focused',enabled);
    if (!enabled) return;
    const [, , width,height]=scanArea();
    const scale=Math.min(video.clientWidth/video.videoWidth,video.clientHeight/video.videoHeight);
    guide.style.width=width*scale+'px';
    guide.style.height=height*scale+'px';
  }
  new ResizeObserver(fitGuide).observe(video);
  video.addEventListener('resize',fitGuide);
  focus.addEventListener('change',()=>{
    revision++;
    fitGuide();
    if (active) {
      active.previous = active.pending = null;
      report(focus.checked ? 'Place the text inside the orange box and hold still.' : 'Scanning the full frame.');
    }
  });

  function report(message, error=false) {
    status.dataset.error = String(error);
    if (status.textContent !== message) status.textContent = message;
  }
  function controls(state) {
    el('state').textContent = state;
    el('state').dataset.active = String(!!video.srcObject);
    el('placeholder').hidden = !!video.srcObject;
    toggle.querySelector('span').textContent = active ? 'Stop camera' : 'Start camera';
    clear.disabled = copy.disabled = read.disabled = !lines.length;
    el('empty').hidden = !!lines.length;
    el('count').textContent = lines.length + (lines.length===1 ? ' line' : ' lines');
  }
  function append(batch) {
    const follow = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 35;
    const additions = newLines(lines,batch);
    if (!additions.length) return;
    lines.push(...additions);
    const fragment = document.createDocumentFragment();
    for (const text of additions) {
      const item = document.createElement('li');
      item.textContent = text;
      fragment.append(item);
    }
    log.append(fragment);
    if (follow) scroll.scrollTop = scroll.scrollHeight;
  }
  function stop(message='Camera stopped.', error=false) {
    const previous = active;
    active = undefined;
    revision++;
    clearTimeout(previous?.timer);
    previous?.controller.abort();
    video.srcObject?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    fitGuide();
    controls('Off');
    report(message,error);
  }
  function close() {
    stop();
    if (dialog.open) dialog.close();
  }

  async function scan(session) {
    if (active !== session) return;
    const current = revision;
    try {
      const area = scanArea();
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight && changed(session,video,area)) {
        const canvas = session.canvas;
        const scale = Math.min(1,2220 / Math.max(area[2],area[3]));
        const w = Math.round(area[2]*scale), h = Math.round(area[3]*scale);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(video,...area,0,0,w,h);
        const initial=edgeScore(session.preview,video,area);
        await new Promise(resolve=>setTimeout(resolve,120));
        if (active !== session) return;
        const latestArea = scanArea();
        if (current !== revision || video.readyState < 2 ||
            area.some((n,i)=>n!==latestArea[i])) {
          session.previous = session.pending = null;
          session.timer=setTimeout(()=>scan(session),120);
          return;
        }
        if (edgeScore(session.preview,video,area)>initial) ctx.drawImage(video,...area,0,0,w,h);
        const result = await session.reader.read(canvas);
        if (active !== session) return;
        if (current === revision) {
          const readable = result.lines.filter(line=>line.words.every(word=>word.confidence >= 65));
          const ordered = orderPhotoLines(readable).lines.map(line=>line.text);
          const previous = session.pending;
          session.pending = null;
          session.lastRead = performance.now();
          session.retryAfter = 1800;
          if (!ordered.length || result.confidence < 75) {
            report('Move closer and hold still. For a screen, reduce glare and enlarge the text.');
          } else {
            // A clock or flickering toolbar should not block the stable lines.
            const confirmed = matchingLines(previous ?? [],ordered);
            if (confirmed.length) append(confirmed);
            if (confirmed.length < ordered.length) {
              session.pending = ordered;
              report('Hold still while the camera checks the text again.');
            } else {
              session.retryAfter = 5000;
              report(result.unclear || readable.length < result.lines.length ? 'Some text was unclear. Move closer to rescan.'
                : 'Move down the page or screen, keeping a line in view.');
            }
          }
          controls('Scanning');
        }
      }
      // Never queue frames behind a slow recognition pass on a phone.
      session.timer = setTimeout(()=>scan(session),session.pending ? 240 : 650);
    } catch (error) {
      if (active === session) stop('Could not read the frame. Start the camera again or scan a photo.',true);
    }
  }

  async function start() {
    if (active || !dialog.open) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      stop('Camera unavailable. Open the HTTPS site in a browser or use Scan a photo.',true);
      return;
    }
    const session = {controller:new AbortController(), canvas:document.createElement('canvas')};
    session.preview = document.createElement('canvas');
    session.preview.width = 640;
    session.preview.height = 400;
    session.thumbnail = document.createElement('canvas');
    session.thumbnail.width = 128;
    session.thumbnail.height = 96;
    revision++;
    active = session;
    controls('Starting');
    report('Allow camera access to begin.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio:false, video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1440}},
      });
      if (active !== session) {
        stream.getTracks().forEach(track=>track.stop());
        return;
      }
      video.srcObject = stream;
      const track = stream.getVideoTracks()[0];
      if (track.getCapabilities?.().focusMode?.includes('continuous')) {
        await track.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(()=>{});
        if (active !== session) return;
      }
      track.addEventListener('ended',()=>{
        if (active === session) stop('Camera disconnected. Reconnect and start again.',true);
      });
      await video.play();
      if (active !== session) return;
      fitGuide();
      controls('Scanning');
      report('Looking for English text on paper or a screen…');
      session.reader = createPhotoReader(session.controller.signal);
      scan(session);
    } catch (error) {
      if (active !== session) return;
      stop(error.name === 'NotAllowedError'
        ? 'Allow camera access in your browser settings, then start again.'
        : 'Camera unavailable. Check the connection or choose a photo.',true);
    }
  }

  for (const button of buttons) button.addEventListener('click',()=>{
    onOpen();
    dialog.showModal();
    start();
  });
  toggle.addEventListener('click',()=>active ? stop() : start());
  clear.addEventListener('click',()=>{
    revision++;
    if (active) {
      active.previous = null;
      active.pending = null;
    }
    lines.length = 0;
    log.replaceChildren();
    controls(el('state').textContent);
    report(active ? 'Log cleared. Scanning continues.' : 'Log cleared.');
    toggle.focus();
  });
  copy.addEventListener('click',async()=>{
    const current = revision;
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      if (current === revision) report('Text copied.');
    } catch {
      if (current !== revision) return;
      const range = document.createRange();
      range.selectNodeContents(log);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      report('Text selected. Use your device’s Copy command.');
    }
  });
  read.addEventListener('click',async()=>{
    stop('Preparing Braille…');
    const current = revision;
    try {
      await onRead([...lines],()=>dialog.open && current === revision);
    } catch {
      if (dialog.open && current === revision) report('Could not load Braille. Check the connection and try again.',true);
    }
  });
  el('close').addEventListener('click',close);
  dialog.addEventListener('cancel',event=>{
    event.preventDefault();
    close();
  });
  window.addEventListener('pagehide',close);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden && active) stop('Camera stopped while the page was hidden.');
  });
  return {close,buttons};
}
