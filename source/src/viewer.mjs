import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {buildProduct, makeCutaway} from './model.mjs';
import {CELLS, STROKE, pinIsUp, ROW_Z} from './demo.mjs';

const poses = {
  system: { eye:[218,230,330], point:[-3,25,-38], height:199 },
  rear: { eye:[220,160,310], point:[0,15,0], height:165 },
  exploded: { eye:[229,255,340], point:[0,29,1], height:225 },
  cutaway: { eye:[81,58,138], point:[-1,4,0], height:76 },
};
const names = {
  system:['Glasses camera','Braille row','Front-edge arrows','Read-aloud keys'],
  rear:['Previous section arrow','Next section arrow','Read-aloud keys'],
  exploded:['Top case','28-cell piezo cassette','Offline AI + radio','Battery + charging'],
  cutaway:['Fixed clamp','Piezo cantilever','Moving pin'],
};

function floor(scene) {
  const grid=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{},
    vertexShader:`
      varying vec2 floorPoint;
      void main(){
        vec4 world = modelMatrix * vec4(position, 1.0);
        floorPoint = world.xz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader:`
      varying vec2 floorPoint;
      void main(){
        vec2 p = floorPoint / 15.0;
        vec2 dist = abs(fract(p - 0.5) - 0.5) / max(fwidth(p), vec2(0.001));
        float line = 1.0 - min(min(dist.x, dist.y), 1.0);
        float fade = 1.0 - smoothstep(65.0, 340.0, length(floorPoint - vec2(0.0,-28.0)));
        gl_FragColor = vec4(0.61,0.75,0.69, 0.25 * line * fade);
      }`,
  });
  const ground=new T.Mesh(new T.PlaneGeometry(1350,1350),grid);
  ground.rotation.x=-Math.PI/2;
  scene.add(ground);
  const shadow=new T.Mesh(new T.PlaneGeometry(950,950),new T.ShadowMaterial({opacity:.24,depthWrite:false}));
  shadow.rotation.x=-Math.PI/2;
  shadow.receiveShadow=true;
  scene.add(shadow);
  return {ground,shadow};
}
function light(scene) {
  scene.add(new T.HemisphereLight(0xfff6e6,0x91a6b0,1.85));
  const key=new T.DirectionalLight(0xffeed9,3.15);
  key.position.set(-87,260,145);
  key.castShadow=true;
  Object.assign(key.shadow.camera,{left:-220,right:220,top:220,bottom:-220,near:2,far:650});
  key.shadow.mapSize.set(1536,1536);
  key.shadow.normalBias=.46;
  key.shadow.bias=-.0001;
  key.shadow.radius=3;
  scene.add(key,key.target);
  const rim=new T.DirectionalLight(0xc1e0df,1.65);
  rim.position.set(20,120,-190);
  scene.add(rim);
  const fill=new T.DirectionalLight(0xdde5ef,.8);
  fill.position.set(160,45,-7);
  scene.add(fill);
}

function batchCassette({cassette,pins}) {
  // Keep the exported model as named parts. Batch display geometry for smooth browser animation.
  const byMaterial=new Map();
  const grouped=new Set(pins);
  cassette.updateMatrixWorld(true);
  cassette.traverse(object=>{
    if(!object.isMesh || grouped.has(object.parent)) return;
    const list=byMaterial.get(object.material) ?? [];
    list.push(object);
    byMaterial.set(object.material,list);
  });
  for(const [material,meshes] of byMaterial){
    const geometries=meshes.map(mesh=>{
      const geometry=mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      geometry.applyMatrix4(mesh.matrixWorld);
      mesh.removeFromParent();
      return geometry;
    });
    const merged=mergeGeometries(geometries);
    const object=new T.Mesh(merged,material);
    object.castShadow=true;
    object.receiveShadow=true;
    cassette.add(object);
    geometries.forEach(geometry=>geometry.dispose());
  }
  const batches=pins[0].children.map(({geometry,material})=>{
    const object=new T.InstancedMesh(geometry,material,pins.length);
    object.instanceMatrix.setUsage(T.DynamicDrawUsage);
    object.castShadow=true;
    object.receiveShadow=true;
    object.frustumCulled=false;
    cassette.add(object);
    return object;
  });
  const matrix=new T.Matrix4();
  return function updatePins() {
    pins.forEach((pin,index)=>{
      const {x,y,z}=pin.position;
      pin.children.forEach((mesh,part)=>{
        const p=mesh.position;
        matrix.makeScale(mesh.scale.x,mesh.scale.y,mesh.scale.z);
        matrix.setPosition(x+p.x+pin.parent.position.x,y+p.y,z+p.z+pin.parent.position.z);
        batches[part].setMatrixAt(index,matrix);
      });
    });
    batches.forEach(batch=>{batch.instanceMatrix.needsUpdate=true;});
    for(const pin of pins) pin.visible=false;
  };
}

export function mountViewer(container, masks, onKey) {
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true});
  const touchDevice=matchMedia('(pointer: coarse)').matches;
  renderer.setPixelRatio(Math.min(devicePixelRatio,touchDevice?1.35:1.7));
  renderer.setClearColor(0x000000,0);
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFShadowMap;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.02;
  renderer.shadowMap.autoUpdate=false;
  container.append(renderer.domElement);
  renderer.domElement.tabIndex=0;
  renderer.domElement.setAttribute('aria-label','Rotate with arrow keys, zoom with plus and minus, reset with Home');
  renderer.domElement.setAttribute('role','group');

  const camera=new T.OrthographicCamera(-200,200,100,-100,1,2100);
  const scene=new T.Scene();
  const controls=new OrbitControls(camera,renderer.domElement);
  controls.enableDamping=true;
  controls.dampingFactor=.15;
  controls.enablePan=false;
  controls.minZoom=.65;
  controls.maxZoom=3.75;
  controls.maxPolarAngle=Math.PI*.497;
  const model = buildProduct(masks);
  const keys = [...model.buttons,...model.audioButtons];
  const updatePins = batchCassette(model);
  updatePins();
  const cutaway = makeCutaway();
  const {ground,shadow}=floor(scene);
  light(scene);
  scene.add(model.root,cutaway.root);

  const labels=[...document.querySelectorAll('.model-label')];
  const v=new T.Vector3();
  const ray=new T.Raycaster();
  let mode='system', down=null, pending=true, fullShadow=true, lastTime=0;
  let glide=0, lift=0, targetLift=0, driveValue=-1;
  let pinTargets=Array.from({length:CELLS*6},(_,i)=>Number(pinIsUp(masks,i)));
  const keyTimers=new Map();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');

  function fit() {
    const {width,height}=container.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width,height,false);
    const aspect=width/height;
    const h=Math.max(poses[mode].height, (mode==='cutaway'?145:300)/aspect);
    Object.assign(camera,{left:-h*aspect/2,right:h*aspect/2,top:h/2,bottom:-h/2});
    camera.updateProjectionMatrix();
    pending=true;
  }
  function reset() {
    camera.position.set(...poses[mode].eye);
    controls.target.set(...poses[mode].point);
    camera.zoom=1;
    camera.updateProjectionMatrix();
    controls.update();
    pending=true;
  }
  function setMode(view) {
    mode=view;
    const detail=mode==='cutaway';
    model.root.visible=!detail;
    cutaway.root.visible=detail;
    for(const [i,label] of labels.entries()) label.firstElementChild.textContent=names[mode][i] ?? '';
    fit();
    reset();
    fullShadow=true;
  }
  function positionLabels() {
    const anchors= mode === 'cutaway'
      ? [[-42,4,7],[2,lift*1.6,10],[34,27+lift*6.5,0]]
      : mode==='rear'
        ? [model.buttons[0].localToWorld(v.set(0,1.58,0)).toArray(),
          model.buttons[1].localToWorld(v.set(0,1.58,0)).toArray(),
          model.audioButtons[1].localToWorld(v.set(0,27.3,0)).toArray()]
      : mode==='exploded'
        ? [[-44,26+model.lid.position.y,-24],[81,21+model.cassette.position.y,35],[-45,17+model.pcb.position.y,-45],[-40,17+model.pcb.position.y,37]]
        : [model.glasses.camera.toArray(), [12,26,ROW_Z],
          model.buttons[1].localToWorld(v.set(0,1.58,0)).toArray(),
          model.audioButtons[0].localToWorld(v.set(0,27.3,0)).toArray()];
    const {clientWidth:w,clientHeight:h}=container;
    for (const [i,label] of labels.entries()) {
      const anchor=anchors[i];
      if (!anchor) {
        label.hidden=true;
        continue;
      }
      const [x,y,z]=anchor;
      v.set(x,y,z).project(camera);
      const left=(v.x*.5+.5)*w, top=(-v.y*.5+.5)*h;
      label.style.left=left+'px';
      label.style.top=top+'px';
      label.classList.toggle('right',mode==='cutaway'?i===2:mode==='rear'?i===0:mode==='system'?i===1||i===2:i===1||i===3);
      label.hidden=left<65||left>w-65||top<38||top>h-30||(mode==='exploded'&&glide<.72);
    }
  }
  function update(time) {
    const dt=Math.min(Math.max(0,time-lastTime),50);
    lastTime=time;
    if(!container.clientWidth || !container.clientHeight){requestAnimationFrame(update);return;}
    const step=reduced.matches?1:1-Math.exp(-dt/95);
    const controlMoved=controls.update();
    let moving=false;
    const animate=(current,target)=>{
      if (Math.abs(current-target)<.0008) return target;
      moving=true;
      return T.MathUtils.lerp(current,target,step);
    };
    if(mode==='cutaway'){
      lift=animate(lift,targetLift);
      if(lift!==driveValue) {
        cutaway.deform(6.5*lift);
        driveValue=lift;
      }
    } else {
      glide=animate(glide,Number(mode==='exploded'));
      model.base.position.y=-25*glide;
      model.pcb.position.y=-3.2+5.2*glide;
      model.cassette.position.y=25*glide;
      model.lid.position.y=54*glide;
      model.glasses.group.visible=mode==='system';
      let pinsMoved=false;
      model.pins.forEach((pin,i)=>{
        const target=pin.userData.restY+pinTargets[i]*STROKE;
        const y=animate(pin.position.y,target);
        pinsMoved ||= pin.position.y!==y;
        pin.position.y=y;
      });
      if(pinsMoved) updatePins();
      for(const key of keys){
        const phase=(time-(keyTimers.get(key.userData.action) ?? -500))/170;
        const displacement=phase>=0 && phase<1 && !reduced.matches ? -.72*Math.sin(Math.PI*phase):0;
        moving ||= key.position.y!==displacement;
        key.position.y=displacement;
      }
    }
    ground.position.y=shadow.position.y=mode==='cutaway'?-18:-.45-25*glide;
    shadow.position.y+=.05;
    if (moving || pending || controlMoved || fullShadow) {
      renderer.shadowMap.needsUpdate=moving||fullShadow;
      renderer.render(scene,camera);
      positionLabels();
      pending=false;
      fullShadow=false;
    }
    requestAnimationFrame(update);
  }
  controls.addEventListener('change',()=>{pending=true;});
  const shortcuts={
    ArrowLeft:()=>controls.rotateLeft(.22), ArrowRight:()=>controls.rotateLeft(-.22),
    ArrowUp:()=>controls.rotateUp(.15), ArrowDown:()=>controls.rotateUp(-.15),
    '+':()=>controls.dollyIn(1/1.22), '=':()=>controls.dollyIn(1/1.22), '-':()=>controls.dollyOut(1/1.22),
    Home:reset,
  };
  renderer.domElement.addEventListener('keydown',event=>{
    if (Object.hasOwn(shortcuts,event.key)) {
      event.preventDefault();
      shortcuts[event.key]();
    }
  });
  const activePointers=new Set();
  let multiTouch=false;
  renderer.domElement.addEventListener('pointerdown',event=>{
    activePointers.add(event.pointerId);
    multiTouch ||= activePointers.size>1;
    down=[event.clientX,event.clientY];
  });
  renderer.domElement.addEventListener('pointercancel',event=>{
    activePointers.delete(event.pointerId);
    down=null;
    if(activePointers.size===0)multiTouch=false;
  });
  renderer.domElement.addEventListener('pointerup',event=>{
    const start=down;
    down=null;
    const wasMultiTouch=multiTouch;
    activePointers.delete(event.pointerId);
    if(activePointers.size===0)multiTouch=false;
    if(wasMultiTouch)return;
    if (!start || event.button!==0 || Math.hypot(event.clientX-start[0],event.clientY-start[1])>6 || mode==='cutaway') return;
    const r=renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new T.Vector2(2*(event.clientX-r.left)/r.width-1,-2*(event.clientY-r.top)/r.height+1),camera);
    const hit=ray.intersectObject(model.root,true)[0];
    let target=hit?.object;
    while(target && !target.userData.action)target=target.parent;
    if(target)onKey(target.userData.action);
  });
  new ResizeObserver(fit).observe(container);
  setMode('system');
  requestAnimationFrame(update);

  return {
    setMode,reset,
    setPower(powered){
      model.powerSwitch.position.z=powered?-40:-34;
      model.powerLight.material.color.setHex(powered?0x8ec7a1:0x243131);
      pending=true;
      fullShadow=true;
    },
    setGlassesVariant(variant){
      model.glasses.setVariant(variant);
      pending=true;
    },
    setPins(updated){pinTargets=pinTargets.map((_,i)=>Number(pinIsUp(updated,i)));},
    press(action){keyTimers.set(action,performance.now());},
    setLift(value){targetLift=value;},
    setCameraActive(active){
      model.glasses.led.material.emissiveIntensity=active?2.8:.65;
      pending=true;
    },
  };
}
