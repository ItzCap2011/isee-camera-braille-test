import { createPhotoReader } from './photo-engine.mjs';
import { newLines, orderPhotoLines } from './photo-layout.mjs';

// Skip repeated frames when a reader holds the camera still. Use a small
// sample of the green channel so this costs much less than another scan.
function changed(session,video) {
  const {thumbnail} = session;
  const ctx = thumbnail.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(video,0,0,thumbnail.width,thumbnail.height);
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

export function connectLiveScan({onOpen, onRead}) {
  const el = id => document.getElementById('live-'+id);
  const dialog = el('dialog'), video = el('feed'), toggle = el('toggle');
  const log = el('lines'), scroll = el('scroll'), status = el('status');
  const clear = el('clear'), copy = el('copy'), read = el('read');
  const buttons = document.querySelectorAll('[data-open-live]');
  const lines = [];
  let active, revision = 0;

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
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight && changed(session,video)) {
        const canvas = session.canvas;
        const scale = Math.min(1,2220 / Math.max(video.videoWidth,video.videoHeight));
        const w = Math.round(video.videoWidth*scale), h = Math.round(video.videoHeight*scale);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        canvas.getContext('2d',{willReadFrequently:true}).drawImage(video,0,0,w,h);
        const result = await session.reader.read(canvas);
        if (active !== session) return;
        if (current === revision) {
          const ordered = orderPhotoLines(result.lines).lines.map(line=>line.text);
          const previous = session.pending;
          session.pending = null;
          session.lastRead = performance.now();
          session.retryAfter = 1800;
          if (!ordered.length || result.confidence < 75) {
            report('Move closer and hold still. For a screen, reduce glare and enlarge the text.');
          } else {
            // Confirm the ordered passage together so a changing first line
            // cannot be appended after the end of its paragraph.
            if (!previous || previous.length !== ordered.length ||
                ordered.some((line,index)=>line !== previous[index])) {
              session.pending = ordered;
              report('Hold still while the camera checks the text again.');
            } else {
              append(ordered);
              session.retryAfter = 5000;
              report(result.unclear ? 'Some text was unclear. Move closer to rescan.'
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
