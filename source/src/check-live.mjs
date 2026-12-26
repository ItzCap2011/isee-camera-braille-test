import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {newLines,matchingLines} from './photo-layout.mjs';

const sample=['Market','Tea','Tea','Milk'];
assert.deepEqual(matchingLines(['10:22','Bus 10','Main Street'],['10:23','Bus 11','Main Street']),['Main Street']);
assert.deepEqual(matchingLines(['Tea','Tea'],['Tea','Tea','Tea']),['Tea','Tea']);
assert.deepEqual(newLines(sample,['Tea','Tea','Milk','Bread']),['Bread']);
assert.deepEqual(newLines(sample,['Tea','Tea']),[]);
assert.deepEqual(newLines(sample,['arket','Tea','Tea','Milk','Fruit']),['Fruit']);
assert.deepEqual(newLines(sample,['Milk','Tea']),['Tea']);
assert.deepEqual(newLines(['Bus 10'],['Bus 11']),['Bus 11']);

const root=path.resolve(process.argv[2] ?? '..');
const server=createServer(async (req,res)=>{
  try {
    const name=new URL(req.url,'http://localhost').pathname;
    const file=path.resolve(root,'.'+(name==='/'?'/index.html':name));
    if(!file.startsWith(root+path.sep))throw new Error();
    const bytes=await readFile(file);
    const type=file.endsWith('.js')?'text/javascript':file.endsWith('.html')?'text/html':'application/octet-stream';
    res.writeHead(200,{'Content-Type':type}).end(bytes);
  } catch {res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=process.env.CHECK_LIVE_URL || 'http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch({
  executablePath:process.env.CHROME_PATH??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args:['--disable-webgl'],headless:true,
});
try {
  const page=await browser.newPage({viewport:{width:1280,height:850},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.stack || error.message));
  page.on('request',request=>{if(request.method()!=='GET')errors.push(request.method()+' '+request.url());});
  await page.goto(url);
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.clip=text;}}});
    const canvas=document.createElement('canvas');
    window.cameraCanvas=canvas;
    canvas.width=1200;
    canvas.height=800;
    window.printLines=lines=>{
      const c=canvas.getContext('2d');
      c.fillStyle='#fffbef';
      c.fillRect(0,0,1200,800);
      c.font='52px Arial';
      c.fillStyle='#141d17';
      lines.forEach((line,i)=>c.fillText(line,100,160+110*i));
    };
    window.printLines(['Garden Cafe','Green tea','Fresh bread']);
    window.cameraSource=()=>{
      const stream=canvas.captureStream(8);
      const track=stream.getVideoTracks()[0];
      const timer=setInterval(()=>{
        if(track.readyState==='ended')return clearInterval(timer);
        canvas.getContext('2d').fillRect(0,0,1,1);
        track.requestFrame();
      },90);
      window.testTrack=track;
      return stream;
    };
    navigator.mediaDevices.getUserMedia=async options=>{
      if(options.audio!==false)throw Error('Unexpected microphone request');
      return window.cameraSource();
    };
  });
  const open=()=>page.locator('[data-open-live]').first().click();
  const getLines=()=>page.locator('#live-lines li').allTextContents();
  const waitLines=async count=>{
    try{
      await page.waitForFunction(n=>document.querySelector('#live-lines').children.length>=n,count,{timeout:45000});
    }catch(e){console.error(await page.locator('#live-status').textContent(),await getLines());throw e;}
  };
  const stopped=async()=>assert(await page.evaluate(()=>window.testTrack.readyState==='ended' && !document.querySelector('#live-feed').srcObject));
  await page.evaluate(()=>window.printLines(['Temporary frame']));
  await open();
  await page.waitForFunction(()=>document.getElementById('live-status').textContent.includes('checks the text'));
  assert.deepEqual(await getLines(),[]);
  await page.evaluate(()=>window.printLines(['Garden Cafe','Green tea','Fresh bread']));
  await waitLines(3);
  const first=['Garden Cafe','Green tea','Fresh bread'];
  assert.deepEqual(await getLines(),first);
  await page.waitForTimeout(2200);
  assert.deepEqual(await getLines(),first);
  await page.evaluate(()=>window.printLines(['Fresh bread','Hot coffee','Apple juice']));
  await waitLines(5);
  const all=[...first,'Hot coffee','Apple juice'];
  assert.deepEqual(await getLines(),all);
  await page.click('#live-copy');
  assert.equal(await page.evaluate(()=>window.clip),all.join('\n'));
  const feed=await page.locator('#live-feed').boundingBox();
  const paper=await page.locator('#live-scroll').boundingBox();
  assert(feed.x+feed.width<=paper.x);
  if(process.env.LIVE_SHOTS)await page.locator('#live-dialog').screenshot({path:process.env.LIVE_SHOTS+'/live.png'});
  await page.click('#live-toggle');
  await stopped();
  await page.evaluate(()=>{
    const c=window.cameraCanvas.getContext('2d');
    c.fillStyle='#16181d';
    c.fillRect(0,0,1200,800);
    c.fillStyle='#f9faff';
    c.font='18px Arial';
    c.fillText('Outside the focus box',100,160);
    c.fillText('Library card',225,380);
  });
  await page.waitForTimeout(950);
  assert.deepEqual(await getLines(),all);
  await page.check('#live-focus');
  await page.click('#live-toggle');
  await waitLines(6);
  assert(await page.locator('#live-guide').evaluate(g=>g.classList.contains('focused') && g.clientWidth>0));
  assert.deepEqual(await getLines(),[...all,'Library card']);
  await page.click('#live-read');
  await page.locator('#live-dialog').waitFor({state:'hidden'});
  await stopped();
  assert.equal(await page.locator('#transcript').innerText(),'Garden Cafe');
  await page.locator('#next').click();
  assert.equal(await page.locator('#transcript').innerText(),'Green tea');
  await page.locator('#clear-photo').click();
  await page.setViewportSize({width:390,height:844});
  await open();
  await page.waitForFunction(()=>document.getElementById('live-state').textContent==='Scanning');
  const top=await page.locator('#live-feed').boundingBox();
  const bottom=await page.locator('#live-scroll').boundingBox();
  assert(top.y+top.height<=bottom.y);
  assert(await page.locator('#live-dialog').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth));
  if(process.env.LIVE_SHOTS)await page.locator('#live-dialog').screenshot({path:process.env.LIVE_SHOTS+'/phone.png'});
  await page.setViewportSize({width:320,height:650});
  assert(await page.locator('#live-dialog').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth));
  await page.evaluate(()=>window.testTrack.dispatchEvent(new Event('ended')));
  await stopped();
  await page.click('#live-toggle');
  await page.waitForFunction(()=>document.getElementById('live-state').textContent==='Scanning');
  await page.click('#live-clear');
  assert.deepEqual(await getLines(),[]);
  await page.keyboard.press('Escape');
  await stopped();
  await page.waitForTimeout(750);
  assert.deepEqual(await getLines(),[]);
  await page.evaluate(()=>navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError');});
  await open();
  await page.waitForFunction(()=>document.getElementById('live-status').dataset.error==='true');
  assert.match(await page.locator('#live-status').textContent(),/Allow camera/);
  await page.click('#live-close');
  await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=()=>new Promise(r=>window.allowLater=r);});
  await open();
  await page.click('#live-close');
  await page.evaluate(()=>window.allowLater(window.cameraSource()));
  await page.waitForFunction(()=>window.testTrack.readyState==='ended');
  await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>window.cameraSource();});
  for (const delay of [70,140,230,360,480]) {
    await open();
    await page.waitForFunction(()=>document.getElementById('live-state').textContent==='Scanning');
    await page.waitForTimeout(delay);
    await page.keyboard.press('Escape');
    await stopped();
  }
  await page.waitForTimeout(1200);
  assert.deepEqual(errors,[]);
  console.log('Live camera test passed: automatic OCR, overlap, ordering, stop, resume, Braille navigation, mobile layout, clear, denial and late permission.');
} finally {
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
