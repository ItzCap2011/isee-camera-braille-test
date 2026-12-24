import {capture, align, pagesFor, encode, CELLS, pinIsUp, STROKE} from './demo.mjs';
import {mountViewer} from './viewer.mjs';
import {createReadAloud} from './speech.mjs';
import {kits, formatPrice} from './kits.mjs';
import {orderPhotoLines} from './photo-layout.mjs';
import {loadPhotoTranslator, photoReadingUnits, readPhoto} from './photo-engine.mjs';
import {connectPhotoCamera} from './photo-camera.mjs';
import {connectLiveScan} from './live-scan.mjs';

const el=id=>document.getElementById(id);
const sample=el('sample'), cameraFrame=el('camera'), run=el('run');
const cameraState=el('camera-state'), paper=el('sample-page');
const stages=[...document.querySelectorAll('#stages li')];
const prev=el('previous'), next=el('next'), transcript=el('transcript'), pageCount=el('page-count');
const audioBack=el('audio-back'), audioToggle=el('audio-toggle'), audioForward=el('audio-forward');
const speechStatus=el('speech-status'), speechButtonLabel=el('speech-button-label'), sectionSummary=el('section-summary');
const kitSelect=el('kit-variant'), modelDownload=el('model-download');
const powerToggle=el('power-toggle'), lessonLetter=el('lesson-letter');
const mobilePlay=el('mobile-play'), mobilePrev=el('mobile-previous'), mobileNext=el('mobile-next');
const photoButtons=[el('take-photo'),el('choose-photo')];
const photoModeButtons=[...document.querySelectorAll('[data-photo-mode]')];
const layoutSelect=el('photo-layout'), photoProgress=el('photo-progress'), photoPreview=el('photo-preview');
const photoParts=el('photo-parts'), previousCells=el('previous-cells'), nextCells=el('next-cells');
const mobileLayout=matchMedia('(max-width: 800px), (max-width: 1000px) and (pointer: coarse)');
const panelButtons=[...document.querySelectorAll('button[data-mobile-panel]')];
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let pages=pagesFor(align(capture(sample.value))), page=0;
let running=false, drive=false, powered=true, scanGeneration=0, viewer;
let photo=null, photoMode='line', part=0;
const speech=createReadAloud({onChange:showSpeechControls,onEnd:()=>(photo || sample.value!=='lesson') && turn(page+1)});
const closeCamera=connectPhotoCamera({
  button:photoButtons[0],input:el('photo-source-camera'),onPhoto:scanPhoto,onOpen:()=>speech.stop(),
});
const liveScan=connectLiveScan({onOpen:()=>speech.stop(),onRead:readLiveLog});
const lessons=[...'abcdefghijklmnopqrstuvwxyz'].map(letter=>{
  const masks=encode(letter);
  const dots=Array.from({length:6},(_,i)=>i+1).filter(dot=>masks[0] & (1 << (dot-1)));
  const positions=['upper-left','middle-left','lower-left','upper-right','middle-right','lower-right'];
  const hint=dots.map(dot=>'dot '+dot+', '+positions[dot-1]).join('; ');
  return {shown:letter,masks,hint:'Feel '+hint+'.',speech:'Lowercase '+letter+'. Feel '+hint+'.'};
});
for(const letter of 'abcdefghijklmnopqrstuvwxyz')lessonLetter.add(new Option(letter,letter));
const dots=Array.from({length:CELLS},()=>{
  const cell=document.createElement('span');
  cell.className='cell';
  const pins=Array.from({length:6},()=>cell.appendChild(document.createElement('i')));
  el('braille').append(cell);
  return pins;
}).flat();

function showSpeechControls() {
  const playing=speech.state==='playing';
  const paused=speech.state==='paused';
  const unavailable=!powered || !speech.available || running || !pages[page];
  const label=playing?'Pause':paused?'Resume':'Play';
  audioToggle.disabled=unavailable;
  audioBack.disabled=unavailable || page===0;
  audioForward.disabled=unavailable || page>=pages.length-1;
  audioToggle.setAttribute('aria-label',label+' speech');
  speechButtonLabel.textContent=label;
  el('speech-play-icon').hidden=playing;
  el('speech-pause-icon').hidden=!playing;
  const status=!powered?'Reader off':{
    idle:pages[page]?'Ready':'Run a scan',
    playing:'Reading',
    paused:'Paused',
    finished:'Finished',
    unavailable:'Voice unavailable',
    error:'Speech failed. Try Play again.',
  }[speech.state];
  if (speechStatus.textContent!==status) speechStatus.textContent=status;
  mobilePlay.disabled=unavailable;
  mobilePlay.setAttribute('aria-label',label+' speech');
  el('mobile-play-label').textContent=label;
  el('mobile-play-icon').hidden=playing;
  el('mobile-pause-icon').hidden=!playing;
  if(el('mobile-speech-status').textContent!==status)el('mobile-speech-status').textContent=status;
  sectionSummary.setAttribute('aria-live',playing?'off':'polite');
}
function showPage() {
  showSpeechControls();
  const current=powered?pages[page]:null;
  const masks=photo ? current?.parts[part] : current?.masks;
  dots.forEach((dot,index)=>dot.classList.toggle('up',pinIsUp(masks,index)));
  viewer?.setPins(masks ?? []);
  const type=photo?(photoMode==='line'?'Line':'Word'):(sample.value==='lesson'?'Letter':'Section');
  const empty=photo?'Recognised text will appear here.':'Run the scan to fill the Braille row.';
  transcript.textContent=!powered?'Turn the reader on to continue.':current?.shown ?? empty;
  pageCount.textContent=current ? type+' '+(page+1)+' of '+pages.length : 'No section loaded';
  prev.disabled=!powered || running || page===0;
  next.disabled=!powered || running || page>=pages.length-1;
  mobilePrev.disabled=prev.disabled;
  mobileNext.disabled=next.disabled;
  el('mobile-page-count').textContent=pageCount.textContent;
  const parts=photo ? current?.parts.length ?? 0 : 0;
  photoParts.hidden=parts<=1;
  if(parts>1){
    el('braille-part').textContent='Part '+(part+1)+' of '+parts;
    previousCells.disabled=part===0;
    nextCells.disabled=part>=parts-1;
  }
  if(photo){
    for(const [button,direction] of [[prev,'Previous'],[next,'Next'],[mobilePrev,'Previous'],[mobileNext,'Next']]){
      button.setAttribute('aria-label',direction+' '+type.toLowerCase());
    }
    const lines=el('photo-lines').children;
    el('photo-lines').querySelector('[aria-current]')?.removeAttribute('aria-current');
    if(current && lines[current.line]) lines[current.line].setAttribute('aria-current','true');
  }else if(sample.value==='lesson' && pages[page]){
    lessonLetter.value=pages[page].shown;
    el('lesson-hint').textContent=pages[page].hint+' Press Play to hear the lesson.';
    paper.replaceChildren(Object.assign(document.createElement('strong'),{textContent:pages[page].shown}));
  }
}
function turn(candidate, key) {
  if(!powered || running || candidate<0 || candidate>=pages.length) return false;
  if(key) viewer?.press(key);
  page=candidate;
  part=0;
  speech.seek(pages[page].speech ?? pages[page].shown);
  showPage();
  return true;
}
function pressKey(key) {
  if(key==='power'){setPower(!powered);return;}
  if(!powered)return;
  if (key==='audio-toggle') {
    if (audioToggle.disabled) return;
    viewer?.press(key);
    speech.toggle(pages[page].speech ?? pages[page].shown);
    return;
  }
  if (key.startsWith('audio-') && !speech.available) return;
  const direction=key==='previous'||key==='audio-back'?-1:1;
  turn(page+direction,key);
}
function displayFrame(frame, mode, ordered=[]) {
  cameraFrame.dataset.mode=mode;
  paper.dataset.sample=frame.key;
  cameraState.textContent={raw:'Sample frame',scanning:'Capturing',detected:'Raw detection order',ordered:'Reading order restored'}[mode];
  const upright=mode==='ordered';
  paper.style.transform='rotate('+(upright?0:frame.angle)+'deg)';
  const list=upright?ordered:frame.boxes;
  const aligned=align(frame);
  paper.replaceChildren(...list.map((box,i)=>{
    const line=document.createElement('span');
    const matching=upright?box:aligned.find(row=>row.id===box.id);
    line.dataset.kind=box.kind;
    line.style.left=matching.left+'%';
    line.style.top=matching.top+'%';
    const seq=document.createElement('b');
    seq.textContent=String(i+1).padStart(2,'0');
    line.append(seq,box.text);
    return line;
  }));
}
function stage(value) {
  stages.forEach((li,i)=>{
    const index=i+1;
    li.classList.toggle('active',index===value);
    li.classList.toggle('done',index<value);
    li.querySelector('.step-state').textContent=index<value?'Done':index===value?'Running':'';
  });
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,reduced.matches?40:ms));
function setPower(value){
  powered=value;
  document.body.dataset.power=value?'on':'off';
  powerToggle.setAttribute('aria-checked',String(value));
  el('power-button-label').textContent=value?'ON':'OFF';
  el('device-state').textContent=value?'Reader on':'Reader off';
  scanGeneration++;
  running=false;
  if(!value && photo?.loading){
    photo.controller.abort();
    photo.loading=false;
    setPhotoProgress('Scan stopped. Turn the reader on and choose the photo again.');
  }
  speech.stop();
  viewer?.setPower(value);
  viewer?.setCameraActive(false);
  run.disabled=sample.disabled=lessonLetter.disabled=!value;
  for(const button of [...photoButtons,...liveScan.buttons]) button.disabled=!value;
  layoutSelect.disabled=!value;
  for(const button of photoModeButtons) button.disabled=!value;
  for(const button of document.querySelectorAll('button[data-sample]'))button.disabled=!value;
  el('drive-piezo').disabled=!value;
  if(!value){
    closeCamera();
    liveScan.close();
    stage(0);
    cameraFrame.dataset.mode='raw';
    cameraState.textContent='Reader off';
    drive=false;
    driveButton.setAttribute('aria-pressed','false');
    driveButton.lastChild.textContent=' Raise pin';
    el('piezo-lift').textContent='0.00 mm';
    viewer?.setLift(0);
  }else{
    cameraState.textContent=sample.value==='lesson'?'Braille lesson':pages.length?'Reading order restored':'Sample frame';
  }
  el('scan-live').textContent=value?'Reader switched on.':'Reader switched off. Scan and speech stopped.';
  showPage();
}
powerToggle.addEventListener('click',()=>setPower(!powered));
function startLesson(){
  pages=lessons;
  page=0;
  stage(0);
  cameraFrame.dataset.mode='raw';
  cameraState.textContent='Braille lesson';
  paper.dataset.sample='lesson';
  showPage();
}
lessonLetter.addEventListener('change',()=>turn(lessons.findIndex(item=>item.shown===lessonLetter.value)));
run.addEventListener('click',async()=>{
  if(running || !powered) return;
  if(sample.value==='lesson'){speech.stop();startLesson();return;}
  const generation=++scanGeneration;
  running=true;
  run.disabled=sample.disabled=true;
  for(const button of document.querySelectorAll('button[data-sample]'))button.disabled=true;
  pages=[];
  page=0;
  speech.stop();
  showPage();
  const frame=capture(sample.value);
  el('scan-live').textContent='Capturing the sample frame.';
  stage(1);
  viewer?.setCameraActive(true);
  displayFrame(frame,'scanning');
  await wait(670);
  if(generation!==scanGeneration)return;
  viewer?.setCameraActive(false);
  stage(2);
  cameraState.textContent='Direct link to reader';
  el('scan-live').textContent='Simulating direct image transfer to the reader.';
  await wait(280);
  if(generation!==scanGeneration)return;
  stage(3);
  displayFrame(frame,'detected');
  el('scan-live').textContent='Detected text boxes. Restoring reading order.';
  await wait(900);
  if(generation!==scanGeneration)return;
  const ordered=align(frame);
  displayFrame(frame,'ordered',ordered);
  stage(4);
  await wait(370);
  if(generation!==scanGeneration)return;
  pages=pagesFor(ordered);
  running=false;
  run.disabled=sample.disabled=false;
  for(const button of document.querySelectorAll('button[data-sample]'))button.disabled=false;
  stage(5);
  showPage();
  el('scan-live').textContent='Scan complete. '+ordered.length+' lines ordered into '+pages.length+' Braille sections.';
});
sample.addEventListener('change',()=>{
  if(photo) return;
  pages=[];
  page=0;
  speech.stop();
  const learning=sample.value==='lesson';
  for(const button of document.querySelectorAll('button[data-sample]'))button.setAttribute('aria-pressed',String(button.dataset.sample===sample.value));
  el('lesson-controls').hidden=!learning;
  el('stages').hidden=learning;
  el('scan-title').textContent=learning?'Learn Braille':'Scan simulator';
  el('scan-description').textContent=learning?'One letter, one tactile pattern':'Preset glasses camera input';
  run.lastChild.textContent=learning?' Restart lesson':' Run simulated scan';
  if(learning){startLesson();return;}
  stage(0);
  displayFrame(capture(sample.value),'raw');
  showPage();
});

function setPhotoProgress(message, failed=false) {
  if(photoProgress.textContent!==message) photoProgress.textContent=message;
  photoProgress.dataset.state=failed?'error':'normal';
}

function photoStatus(entry) {
  const count=entry.ordered.length;
  const result=entry.actualLayout==='columns'?'Columns ordered left to right.'
    :entry.actualLayout==='single'?'Read across rows.':'Showing text in the recognition engine’s order.';
  const fallback=layoutSelect.value==='columns' && entry.actualLayout!=='columns'
    ? ' Two distinct columns could not be separated.' : '';
  const warning=entry.needsReview?' Some text is unclear. Check the result or take a closer photo.':'';
  setPhotoProgress(count+(count===1?' line':' lines')+' recognised. '+result+fallback+warning);
}

function showPhotoUnits(lineNumber=0) {
  const {ordered,translator}=photo;
  speech.stop();
  pages=photoReadingUnits(ordered,photoMode,translator);
  page=Math.max(0,pages.findIndex(unit=>unit.line===lineNumber));
  part=0;
  for(const button of photoModeButtons){
    button.setAttribute('aria-pressed',String(button.dataset.photoMode===photoMode));
  }
  showPage();
}

function applyPhotoLayout() {
  const {lines,layout}=orderPhotoLines(photo.detected,layoutSelect.value);
  photo.ordered=lines;
  photo.actualLayout=layout;
  el('photo-lines').replaceChildren(...lines.map(({text})=>{
    const item=document.createElement('li');
    item.textContent=text;
    return item;
  }));
  showPhotoUnits();
  el('photo-results').hidden=el('photo-mode').hidden=el('go-to-braille').hidden=false;
  photoStatus(photo);
}

function releasePhoto() {
  if(!photo) return;
  photo.controller.abort();
  if(photo.url) URL.revokeObjectURL(photo.url);
  photo=null;
  photoPreview.removeAttribute('src');
  photoPreview.hidden=true;
}

function resetPhotoControls() {
  el('photo-results').hidden=el('photo-mode').hidden=el('go-to-braille').hidden=true;
  el('photo-transcript').open=false;
  el('photo-lines').replaceChildren();
  layoutSelect.value='auto';
  photoMode='line';
  part=0;
}

function startReading(entry) {
  releasePhoto();
  photo=entry;
  scanGeneration++;
  running=false;
  viewer?.setCameraActive(false);
  run.disabled=sample.disabled=false;
  for(const button of document.querySelectorAll('button[data-sample]'))button.disabled=false;
  resetPhotoControls();
  speech.stop();
  pages=[];
  page=0;
  el('scan-title').textContent=entry.url?'Photo reader':'Live scan log';
  el('clear-photo').textContent=entry.url?'Clear photo':'Clear output';
  el('photo-layout').parentElement.hidden=!entry.url;
  el('scan-description').textContent='Print to English Braille';
  el('preset-controls').hidden=true;
  el('photo-session').hidden=false;
  el('camera-message').hidden=true;
  showPage();
}

async function readLiveLog(lines,stillCurrent) {
  const translator=await loadPhotoTranslator();
  if(!powered || !stillCurrent()) return;
  liveScan.close();
  startReading({controller:new AbortController(),translator,detected:lines.map(text=>({text}))});
  applyPhotoLayout();
  updateMobilePanel('read');
  el('go-to-braille').click();
}

async function scanPhoto(file) {
  if(!file || !powered) return;
  const entry={url:URL.createObjectURL(file),controller:new AbortController(),loading:true,progressStep:-1};
  startReading(entry);
  photoPreview.onerror=()=>{if(photo===entry) photoPreview.hidden=true;};
  photoPreview.onload=()=>{if(photo===entry) photoPreview.hidden=false;};
  setPhotoProgress('Opening photo and loading the reading engine…');
  try {
    if(file.size>30*1024*1024) throw new Error('Choose an image smaller than 30 MB.');
    photoPreview.src=entry.url;
    const signal=entry.controller.signal;
    const [reading,translator]=await Promise.all([
      readPhoto(entry.url,signal,({status,progress})=>{
        if(photo!==entry || signal.aborted) return;
        if(status==='checking text'){
          entry.progressStep=100;
          setPhotoProgress('Checking the photo again for missed text…');
          return;
        }
        if(status!=='recognizing text') return;
        const step=Math.min(90,Math.floor(progress*10)*10);
        if(step<=entry.progressStep) return;
        entry.progressStep=step;
        setPhotoProgress(step===0?'Recognising printed text…':'Recognising printed text… '+step+'%');
      }),
      loadPhotoTranslator().catch(()=>{
        throw new Error('The Braille translator could not load. Reopen the site and try again.');
      }),
    ]);
    if(photo!==entry || signal.aborted) return;
    if(!reading.lines.length) throw new Error('No printed text was found. Move closer, keep the page flat and try another photo.');
    entry.detected=reading.lines;
    entry.needsReview=reading.unclear>0 || reading.confidence<80;
    entry.translator=translator;
    applyPhotoLayout();
  } catch(error) {
    if(photo===entry && !entry.controller.signal.aborted){
      entry.controller.abort();
      setPhotoProgress(error instanceof Error?error.message:'The photo could not be read. Try another image.',true);
    }
  } finally {
    entry.loading=false;
  }
}

photoButtons[1].addEventListener('click',()=>el('photo-source-file').click());
for(const input of [el('photo-source-camera'),el('photo-source-file')]){
  input.addEventListener('change',()=>{
    const file=input.files[0];
    input.value='';
    void scanPhoto(file);
  });
}
el('clear-photo').addEventListener('click',()=>{
  releasePhoto();
  resetPhotoControls();
  el('preset-controls').hidden=false;
  el('photo-session').hidden=true;
  setPhotoProgress('');
  for(const button of [prev,next,mobilePrev,mobileNext])button.removeAttribute('aria-label');
  sample.dispatchEvent(new Event('change',{bubbles:true}));
  photoButtons.find(button=>!button.disabled)?.focus();
});
layoutSelect.addEventListener('change',()=>{
  if(!powered || !photo?.detected) return;
  applyPhotoLayout();
});
for(const button of photoModeButtons)button.addEventListener('click',()=>{
  if(!powered || !photo?.ordered || photoMode===button.dataset.photoMode) return;
  const lineNumber=pages[page]?.line;
  photoMode=button.dataset.photoMode;
  showPhotoUnits(lineNumber);
});
for(const [button,delta] of [[previousCells,-1],[nextCells,1]])button.addEventListener('click',()=>{
  const target=part+delta;
  if(!powered || !photo || target<0 || target>=pages[page]?.parts.length) return;
  part=target;
  showPage();
});
for (const button of [prev,next,audioBack,audioToggle,audioForward]) {
  button.addEventListener('click',()=>pressKey(button.id));
}
mobilePrev.addEventListener('click',()=>pressKey('previous'));
mobilePlay.addEventListener('click',()=>pressKey('audio-toggle'));
mobileNext.addEventListener('click',()=>pressKey('next'));
for(const button of document.querySelectorAll('button[data-sample]'))button.addEventListener('click',()=>{
  if(!powered || running)return;
  sample.value=button.dataset.sample;
  sample.dispatchEvent(new Event('change',{bubbles:true}));
});
function updateMobilePanel(panel=document.body.dataset.mobilePanel){
  document.body.dataset.mobilePanel=panel;
  for(const button of panelButtons)button.setAttribute('aria-pressed',String(button.dataset.mobilePanel===panel));
  el('mobile-reader').hidden=!mobileLayout.matches || panel!=='read';
}
for(const button of panelButtons)button.addEventListener('click',()=>{
  updateMobilePanel(button.dataset.mobilePanel);
  if(mobileLayout.matches)el('mobile-navigation').scrollIntoView({block:'start',behavior:'instant'});
});
mobileLayout.addEventListener('change',()=>updateMobilePanel());
updateMobilePanel();
el('open-photo').addEventListener('click',event=>{
  event.preventDefault();
  updateMobilePanel('read');
  el('photo-tools').scrollIntoView({block:'start'});
  photoButtons.find(button=>!button.disabled)?.focus({preventScroll:true});
});
el('go-to-braille').addEventListener('click',event=>{
  event.preventDefault();
  el('readout-title').scrollIntoView({block:'start'});
  el('readout-title').focus({preventScroll:true});
});
for (const [variant,kit] of Object.entries(kits)) {
  kitSelect.add(new Option(kit.label+' · '+formatPrice(kit.price),variant));
}
function showKit() {
  const kit=kits[kitSelect.value];
  modelDownload.href='./'+kit.model;
  modelDownload.setAttribute('aria-label','Download '+kit.label.toLowerCase()+' 3D model');
  viewer?.setGlassesVariant(kitSelect.value);
}
kitSelect.addEventListener('change',showKit);
window.addEventListener('pagehide',event=>{
  speech.stop();
  if(!event.persisted) releasePhoto();
});
const viewButtons=[...document.querySelectorAll('button[data-view]')];
let selectedView='system';
for(const button of viewButtons) button.addEventListener('click',()=>{
  const view=button.dataset.view;
  if (view===selectedView) return;
  selectedView=view;
  viewButtons.forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
  el('viewport').dataset.view=view;
  el('model-context').lastChild.textContent={system:' PRODUCT ASSEMBLY',rear:' REAR USB-C · LEFT POWER',exploded:' OFFLINE PROCESSOR · INTERNALS',cutaway:' SINGLE DOT · MAGNIFIED'}[view];
  el('view-summary').hidden=view==='cutaway';
  el('piezo-controls').hidden=view!=='cutaway';
  viewer?.setMode(view);
});
el('reset-view').addEventListener('click',()=>viewer?.reset());
const driveButton=el('drive-piezo');
driveButton.addEventListener('click',()=>{
  if(!powered)return;
  drive=!drive;
  driveButton.setAttribute('aria-pressed',String(drive));
  driveButton.lastChild.textContent=drive?' Lower pin':' Raise pin';
  el('piezo-lift').textContent=(drive?STROKE:0).toFixed(2)+' mm';
  viewer?.setLift(Number(drive));
});
displayFrame(capture(sample.value),'raw');
try {
  viewer=mountViewer(el('render'),pages[0].masks,pressKey);
} catch (error) {
  console.error(error);
  el('render-error').hidden=false;
}
showPage();
showKit();
