import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {CELLS, PITCH, DOT_PITCH, ROW_Z, SURFACE, STROKE, pinIsUp} from './demo.mjs';

const material = (color, metalness = 0.12, roughness = 0.48) => new T.MeshStandardMaterial({color, metalness, roughness});
const colors = {
  graphite: material(0x243131, .38), side: material(0x364445, .44), edge: material(0x86908b, .46),
  pale: material(0xdad9cc, .22, .38), ink: material(0x101a1c), guide: material(0x364446),
  russet: material(0xd66335, .30), brass: material(0xc78e54, .57), steel: material(0xb9c4c5, .42, .27),
  pcb: material(0x214d42), lime: material(0x8ec7a1), paper: material(0xffedd7), rubber: material(0x131d1e),
  teal: material(0x4c8f83, .22), darkTeal: material(0x194545, .3), inactive: material(0x8a9c9c, .40),
};
const glass = new T.MeshPhysicalMaterial({color:0x698b90, roughness:.18, metalness:.33, transparent:true, opacity:.36, side:T.DoubleSide, depthWrite:false});
const tintedGlass = new T.MeshPhysicalMaterial({color:0x263533, roughness:.19, metalness:.28, transparent:true, opacity:.93, side:T.DoubleSide, depthWrite:false});
const accent = new T.MeshStandardMaterial({color:0xffa071, emissive:0xb4461a, emissiveIntensity:.65, roughness:.35});
const pinStem = new T.CylinderGeometry(.65,.65,2.7,12);
const pinCap = new T.SphereGeometry(.72,14,8);
const cylinders = new Map();
const boxes = new Map();

function mesh(group, name, geometry, mat, x=0,y=0,z=0) {
  const object = new T.Mesh(geometry, mat);
  object.name = name;
  object.position.set(x,y,z);
  object.castShadow = true;
  object.receiveShadow = true;
  group.add(object);
  return object;
}
function part(parent, name, x=0,y=0,z=0) {
  const group = new T.Group();
  group.name = name;
  group.position.set(x,y,z);
  parent.add(group);
  return group;
}
function box(group,name,w,h,d,r,mat,x=0,y=0,z=0) {
  const key = [w,h,d,r].join('/');
  if (!boxes.has(key)) {
    boxes.set(key,r ? new RoundedBoxGeometry(w,h,d,3,r) : new T.BoxGeometry(w,h,d));
  }
  return mesh(group,name,boxes.get(key),mat,x,y,z);
}
function cylinder(group,name,r,h,mat,x,y,z) {
  const key = [r,h].join('/');
  if (!cylinders.has(key)) cylinders.set(key,new T.CylinderGeometry(r,r,h,24));
  return mesh(group,name,cylinders.get(key),mat,x,y,z);
}
function roundedRect(target,w,h,r,cx=0,cy=0) {
  const x=cx-w/2, y=cy-h/2;
  target.moveTo(x+r,y);
  target.lineTo(x+w-r,y);
  target.quadraticCurveTo(x+w,y,x+w,y+r);
  target.lineTo(x+w,y+h-r);
  target.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  target.lineTo(x+r,y+h);
  target.quadraticCurveTo(x,y+h,x,y+h-r);
  target.lineTo(x,y+r);
  target.quadraticCurveTo(x,y,x+r,y);
  target.closePath();
  return target;
}
function flatExtrude(shape, depth) {
  const geo = new T.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:8});
  geo.rotateX(-Math.PI/2);
  return geo;
}
function cable(group,name,points,r,mat) {
  const path=new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v)));
  return mesh(group,name,new T.TubeGeometry(path,36,r,8,false),mat);
}
function logo(group,x,y,z,mat,spacing=2.4,r=.45) {
  for (const dot of [0,1,3,5]) cylinder(group,'Tactile mark',r,.16,mat,x+Math.floor(dot/3)*spacing,y,z+dot%3*spacing);
}
function footScrew(group,x,y,z) {
  cylinder(group,'Fastener head',1.55,.22,colors.steel,x,y,z);
  box(group,'Screw slot',1.7,.065,.26,0,colors.ink,x,y+.13,z).rotation.y=.5;
}
function arrow(group,x,y,z,direction) {
  const shape=new T.Shape();
  shape.moveTo(3.3,0);
  shape.lineTo(-2.25,2.65);
  shape.lineTo(-1.55,0);
  shape.lineTo(-2.25,-2.65);
  shape.closePath();
  const geo=flatExtrude(shape,.30);
  geo.rotateY(direction < 0 ? Math.PI : 0);
  mesh(group, 'Tactile arrow',geo, colors.paper,x,y,z);
}

function audioMark(group, direction) {
  const triangle = new T.Shape();
  triangle.moveTo(2.6,0);
  triangle.lineTo(-2,-2.6);
  triangle.lineTo(-2,2.6);
  triangle.closePath();
  const geometry = flatExtrude(triangle,.27);
  if (direction < 0) geometry.rotateY(Math.PI);
  const y = 27.01;
  mesh(group,'Raised play symbol',geometry,colors.paper,direction || -2.25,y,0);
  const bars = direction ? [direction * 4.15] : [1.45,3.95];
  for (const x of bars) box(group,'Raised tactile bar',.96,.27,5.15,.08,colors.paper,x,y+.135,0);
}

function glassesModel(parent, variant) {
  const group=part(parent,'Camera glasses',-42,15,-153);
  group.rotation.set(-.09,-.18,0);
  const front=part(group,'Frame front',0,13,22);
  function outline(target, inset) {
    const x=24-inset,y=17-inset;
    target.moveTo(-x+8,y);
    target.bezierCurveTo(-x+17,y+1.8,x-15,y+2,x-5,y);
    target.quadraticCurveTo(x+1,y-1,x+1,y-8);
    target.bezierCurveTo(x+1,1,x, -y+4,x-9,-y+1);
    target.bezierCurveTo(7,-y-1,-7,-y-1,-x+8,-y+1);
    target.bezierCurveTo(-x,-y+3,-x-1,1,-x-1,y-7);
    target.quadraticCurveTo(-x-1,y-2,-x+8,y);
    target.closePath();
    return target;
  }
  const lenses=[];
  for (const side of [-1,1]) {
    const lensX = side*29;
    const rim=outline(new T.Shape(),0);
    rim.holes.push(outline(new T.Path(),3.15));
    const rimGeo=new T.ExtrudeGeometry(rim,{depth:2.2,bevelEnabled:true,bevelSegments:3,bevelSize:.85,bevelThickness:.55,curveSegments:16});
    mesh(front,side<0?'Left rim':'Right rim',rimGeo,colors.side,lensX,0,0);
    const lens=mesh(front,'Lens',new T.ShapeGeometry(outline(new T.Shape(),2.5),20),glass,lensX,0,.85);
    lens.castShadow=false;
    lenses.push(lens);
    box(front,'Brushed hinge trim',5,2.3,4,.65,colors.steel,side*52.8,10,1.15);
    cable(group,side<0?'Left temple':'Right temple',[
      [side*53,23,22],[side*55,23,11],[side*55,22,-12],
      [side*52,20,-32],[side*47,15,-46],
    ],2.25,colors.graphite);
    cable(group,'Soft temple tip',[[side*52,20,-32],[side*49.5,18.5,-40],[side*47,15,-46],[side*44,11,-51]],2.8,colors.rubber);
    box(front,'Nose pad',3.8,6,2,1,colors.edge,side*9,-2,-1.2).rotation.z=side*.35;
  }
  cable(front,'Nose bridge',[[-7.5,5,1],[-4,8,1],[0,9,1],[4,8,1],[7.5,5,1]],1.9,colors.side);
  box(front,'Corner camera housing',11,9,5,2,colors.ink,-51.5,11,3);
  const lens=cylinder(front,'Camera metal bezel',3.0,1.05,colors.brass,-51.5,11,5.7);
  lens.rotation.x=Math.PI/2;
  const eye=cylinder(front,'Camera lens',2.22,1.28,colors.darkTeal,-51.5,11,5.8);
  eye.rotation.x=Math.PI/2;
  const highlight=cylinder(front,'Camera lens center',.9,1.34,colors.teal,-51.5,11,5.9);
  highlight.rotation.x=Math.PI/2;
  const led=cylinder(front,'Capture indicator',.58,.27,accent,-47.65,11,5.6);
  led.rotation.x=Math.PI/2;
  function setVariant(option) {
    const tinted=option==='sunglasses';
    group.name=tinted?'Camera sunglasses':'Camera glasses';
    for(const lens of lenses) {
      lens.name=tinted?'Tinted lens':'Clear lens';
      lens.material=tinted?tintedGlass:glass;
    }
  }
  setVariant(variant);
  return {group,led,setVariant,camera:front.localToWorld(new T.Vector3(-51.5,11,5.9))};
}

export function buildProduct(masks, variant='standard') {
  const root=new T.Group();
  root.name='Tactile Reader • mm';
  root.userData={footprint_mm:[195.4,134.8], enclosure_height_mm:26, cell_count:CELLS, dot_pitch_mm:DOT_PITCH, cell_pitch_mm:PITCH, nominal_pin_travel_mm:STROKE, glasses_variant:variant,
    processor_candidate:'Radxa ZERO 3W, RK3566, 2 GB RAM, 16 GB eMMC', battery_target_wh:18.5,
    charging_port:'rear USB-C', power_switch:'left side', core_processing:'offline in reader', landed_cost_target_sgd:1250};
  const chassis=part(root,'Braille reader');
  const base=part(chassis,'Lower shell and feet');
  const floor=roundedRect(new T.Shape(),195.4,134.8,8.5);
  mesh(base,'Lower shell floor',flatExtrude(floor,2.3),colors.graphite,0,.5,0);
  const rim=roundedRect(new T.Shape(),195.4,134.8,8.5);
  rim.holes.push(roundedRect(new T.Path(),190.8,130.2,6.3));
  mesh(base,'Lower shell side walls',flatExtrude(rim,18.4),colors.graphite,0,2.8,0);
  mesh(base,'Anodized case seam',flatExtrude(rim,.65),colors.edge,0,21.2,0);
  mesh(base,'Upper case band',flatExtrude(rim,1.3),colors.side,0,21.85,0);
  box(base,'Rear socket insert',11,3.3,.70,.32,colors.ink,47,9.7,-67.25);
  box(base,'USB-C receptacle trim',7.4,1.15,.81,.3,colors.steel,47,9.7,-67.5);
  box(base,'USB-C connector opening',5.9,.72,.85,.25,colors.ink,47,9.7,-67.65);
  box(base,'Left-side power-switch recess',.8,7,15,.35,colors.ink,-97.55,12.5,-37);
  const powerSwitch=part(base,'Left ON OFF power switch',-98.2,12.5,-40);
  powerSwitch.userData.action='power';
  box(powerSwitch,'Power slider cap',1.7,4.8,6.4,.4,colors.russet);
  box(base,'ON tactile indicator',.45,1.2,1.2,.2,colors.paper,-98.45,17.2,-42);
  for(const x of [-78,78]) for(const z of [-51,51]) {
    box(base,'Rubber foot',18,.95,7,0.4,colors.rubber,x,.52,z);
    footScrew(base,x,2.8,z);
  }
  const pcb=part(chassis,'Processor, battery and piezo driver',0,-3.2,0);
  box(pcb,'Controller board',170,1.65,100,1.2,colors.pcb,0,10,0);
  box(pcb,'Battery pouch',74,6.5,37,2.0,colors.steel,-40,14,37);
  box(pcb,'Battery insulation wrap',67,.22,34,0.1,colors.guide,-40,17.28,37);
  box(pcb,'Piezo driver cover',50,5,33,1.5,colors.darkTeal,51,14,-30);
  box(pcb,'Edge AI module candidate 65 by 30 mm',65,1.6,30,.55,colors.pcb,-37,12.9,-45);
  box(pcb,'RK3566 processor candidate',17,2.3,17,.42,colors.ink,-45,14.6,-45);
  box(pcb,'LPDDR4 RAM',12,1.4,10,.35,colors.ink,-21,14.3,-47);
  box(pcb,'16 GB eMMC storage',10,1.3,10,.35,colors.ink,-21,14.3,-33);
  box(pcb,'Heat spreader',21,.7,20,.45,colors.steel,-45,16.1,-45);
  box(pcb,'Direct wireless radio',8,1.3,8,.3,colors.edge,-64,14.2,-45);
  box(pcb,'USB-C charging and protection controller',11,1.8,8,.3,colors.ink,47,12,-53);
  box(pcb,'Miniature speaker',20,3.5,14,1,colors.ink,43,13,43);
  for (let i=0;i<14;i++) {
    box(pcb,'Board contact',.8,.15,6,0,colors.brass,-16+i*1.65,10.87,-40);
    box(pcb,'Processor contact',.65,.25,3,0,colors.brass,34+i*1.4,11.9,29.8);
  }
  for (const x of [-80,80]) for (const z of [-44,44]) footScrew(pcb,x,10.9,z);
  const cassette=part(chassis,'28-cell piezo cassette');
  box(cassette,'Cassette upper backplane',185,2.4,10,0.75,colors.side,0,14.1,-35);
  box(cassette,'Cassette lower backplane',185,2.4,10,0.75,colors.side,0,14.1,50);
  const lid=part(chassis,'Top case and read-aloud buttons');
  const lidOutline=roundedRect(new T.Shape(),195.4,134.8,8.5);
  lidOutline.holes.push(roundedRect(new T.Path(),184,12.8,2.2,0,-ROW_Z));
  mesh(lid,'Machined top with guide slot',flatExtrude(lidOutline,2.65),colors.pale,0,23.15,0);
  box(lid,'Wrist-rest inlay',177,.18,29,.08,colors.pale,0,25.78,44);
  box(cassette,'Rail backer',183.8,1.0,12.6,.42,colors.ink,0,24.36,ROW_Z);
  logo(lid,-82,25.88,-49,colors.ink,3.18,.88);
  for (const x of [-79,79]) {
    box(lid,'Bead blasted alignment bar',4,.25,.9,.11,colors.side,x,25.81,-1.5);
  }
  cylinder(lid,'Power ring',1.25,.11,colors.pcb,86,25.84,-48);
  const powerLight=cylinder(lid,'Power light',.69,.14,colors.lime.clone(),86,25.9,-48);
  const buttons=[-1,1].map(direction=>{
    const side=direction<0?'Previous':'Next';
    const mount=part(base,side+' front-edge mounting face',direction*69,12.8,67.4);
    mount.rotation.x=Math.PI/2;
    box(mount,side+' key bezel',27,.36,13.4,.17,colors.ink,0,.13,0);
    const key=part(mount,side+' section button');
    key.userData.action=direction<0?'previous':'next';
    box(key,side+' key cap',24.3,1.45,11.1,.65,direction<0?colors.guide:colors.russet,0,.84,0);
    arrow(key,0,1.58,0,direction);
    return key;
  });
  const audioButtons=['audio-back','audio-toggle','audio-forward'].map((action,index)=>{
    const label=['Speech back','Speech play and pause','Speech forward'][index];
    const x=(index-1)*22;
    box(lid,label+' key recess',19.5,.26,13,.12,colors.ink,x,25.95,44);
    const key=part(lid,label+' button',x,0,44);
    key.userData.action=action;
    box(key,label+' key cap',17.5,1.3,11.2,.56,index===1?colors.darkTeal:colors.guide,0,26.3,0);
    audioMark(key,index-1);
    return key;
  });
  const guideShape=roundedRect(new T.Shape(),PITCH-.11,10.55,.48);
  for (let dot=0;dot<6;dot++) {
    const cx=(Math.floor(dot/3)-.5)*DOT_PITCH;
    const cz=(dot%3-1)*DOT_PITCH;
    const hole=new T.Path();
    hole.absarc(cx,-cz,.84,0,Math.PI*2,true);
    guideShape.holes.push(hole);
  }
  const guideGeometry=flatExtrude(guideShape,.84);
  const pins=[];
  for (let i=0;i<CELLS;i++) {
    const center=(i-(CELLS-1)/2)*PITCH;
    const cell=part(cassette,'Braille cell '+String(i+1).padStart(2,'0'),center,0,ROW_Z);
    mesh(cell,'Perforated tactile cap',guideGeometry,colors.guide,0,SURFACE-.84,0);
    for(let dot=0;dot<6;dot++) {
      const dx=(Math.floor(dot/3)-.5)*DOT_PITCH;
      const dz=(dot%3-1)*DOT_PITCH;
      const home=SURFACE-.63;
      const pin=part(cell,'Pin '+(dot+1),dx,home+STROKE*Number(pinIsUp(masks,pins.length)),dz);
      mesh(pin,'Pin stem',pinStem,colors.steel,0,-1.43,0);
      mesh(pin,'Rounded pin tip',pinCap,colors.steel).scale.y=.53;
      pin.userData.restY=home;
      pins.push(pin);
      const beamZ=dot<3?-43:42;
      const level=16.3+dot%3*1.24;
      box(cell,'Piezo cantilever '+(dot+1),1.38,.47,Math.abs(beamZ-dz),.13,colors.brass,dx,level,(beamZ+dz)/2);
      box(cell,'Driven linkage '+(dot+1),.82,23.25-level,.82,.15,colors.side,dx,(23.25+level)/2,dz);
    }
  }
  const glasses=glassesModel(root,variant);
  return {root,chassis,base,pcb,cassette,lid,buttons,audioButtons,pins,glasses,powerSwitch,powerLight};
}

export function makeAnimations(model, masks, next) {
  const {pins,buttons,audioButtons,base,pcb,cassette,lid,glasses}=model;
  const valuesAt=(object, y)=>[object.position.x,y,object.position.z];
  const shift=(object,y)=>new T.VectorKeyframeTrack(object.uuid+'.position',[0,.9,2.5,3.4],[
    ...valuesAt(object,object.position.y),...valuesAt(object,y),...valuesAt(object,y),...valuesAt(object,object.position.y),
  ]);
  const motion=pins.flatMap((pin,i)=>{
    const a=pinIsUp(masks,i), b=pinIsUp(next,i);
    if(a===b) return [];
    const y=pin.userData.restY;
    return [new T.VectorKeyframeTrack(pin.uuid+'.position',[0,.45,.72,2.05,2.35,3],[
      ...valuesAt(pin,y+a*STROKE),...valuesAt(pin,y+a*STROKE),...valuesAt(pin,y+b*STROKE),
      ...valuesAt(pin,y+b*STROKE),...valuesAt(pin,y+a*STROKE),...valuesAt(pin,y+a*STROKE),
    ])];
  });
  const press=(button,peak)=>new T.VectorKeyframeTrack(button.uuid+'.position',[0,peak-.08,peak,peak+.1,3],[
    ...valuesAt(button,0),...valuesAt(button,0),...valuesAt(button,-.65),...valuesAt(button,0),...valuesAt(button,0),
  ]);
  motion.push(press(buttons[0],2.03),press(buttons[1],.43));
  const audioPresses=audioButtons.map((button,index)=>press(button,[.95,.40,1.50][index]));
  return [new T.AnimationClip('Braille page forward and back',3,motion),
    new T.AnimationClip('Speech control buttons',3,audioPresses),
    new T.AnimationClip('Exploded assembly',3.4,[shift(base,-25),shift(pcb,2),shift(cassette,25),shift(lid,54),shift(glasses.group,20)])];
}

export function makeCutaway() {
  const root=new T.Group();
  root.name='Piezo pin demonstration • magnified';
  const pin=part(root,'Pin and follower',34,0,0);
  const guideBody = roundedRect(new T.Shape(),24,29,1.5);
  const bore = new T.Path();
  bore.absarc(0,0,4.22,0,2*Math.PI,true);
  guideBody.holes.push(bore);
  const cap=mesh(root,'Fixed pin guide',flatExtrude(guideBody,6),colors.guide,34,19,0);
  const guide=new T.RingGeometry(4.25,6,48);
  guide.rotateX(-Math.PI/2);
  mesh(root,'Wear sleeve',guide,colors.steel,34,25.03,0);
  cylinder(pin,'Follower stem',2.2,24,colors.steel,0,12,0);
  mesh(pin,'Pin crown',new T.SphereGeometry(3.66,32,16),colors.steel,0,23.8,0).scale.y=.34;
  cylinder(pin,'Contact foot',3.25,1.05,colors.graphite,0,.4,0);
  box(root,'Foundation',112,5.2,48,1.2,colors.graphite,0,-14,0);
  box(root,'Fixed clamp',15,18,29,1.3,colors.guide,-43,-4,0);
  box(root,'Clamp cap',17,3,24,1.1,colors.russet,-43,5,0);
  box(root,'Guide stanchion',6,35,7,1.12,colors.side,39,5,-10);
  box(root,'Driver board',35,2,31,1.0,colors.pcb,-16,-10,1);
  box(root,'Driver package',11,2.6,12,.75,colors.ink,-17,-7.8,2);
  for(let i=0;i<6;i++) box(root,'Driver pin',.55,.1,4,0,colors.brass,-21+i*1.6,-8.92,8);
  cable(root,'Piezo lead',[[-30,-8,5],[-37,-3,9],[-40,0,11],[-32,-.4,9]],.55,colors.russet);
  cable(root,'Return lead',[[-29,-8,-6],[-37,-2,-7],[-40,-1,-10],[-33,-.8,-9]],.52,colors.brass);
  const strips=[];
  const length=78;
  for(const [label,y,thickness,mat] of [
    ['Lower electrode',-1.5,.46,colors.steel],['Piezoelectric layer',-.86,.82,colors.teal],
    ['Substrate',-.20,.55,colors.brass],['Piezoelectric layer',.44,.82,colors.teal],['Upper electrode',1.1,.46,colors.steel],
  ]) {
    const geometry=new T.BoxGeometry(length,thickness,18,42,1,1);
    const beam=mesh(root,label,geometry,mat,-5,y,0);
    strips.push({geometry,original:geometry.attributes.position.array.slice()});
  }
  function deform(lift) {
    pin.position.y=lift;
    for(const {geometry,original} of strips) {
      const p=geometry.attributes.position;
      for(let j=0;j<p.count;j++) {
        const x=original[3*j], t=(x+length/2)/length;
        p.setY(j,original[3*j+1]+lift*t*t);
      }
      p.needsUpdate=true;
      geometry.computeVertexNormals();
    }
  }
  return {root,pin,deform,cap};
}
