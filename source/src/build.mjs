import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {build} from 'esbuild';
const resolve=(path)=>new URL(path,import.meta.url);
const read=(path)=>readFile(resolve(path),'utf8');
const font=async path=>(await readFile(resolve(path))).toString('base64');
let html=await read('./index.html');
const icons=await Promise.all([...new Set([...html.matchAll(/\{\{([\w-]+)\}\}/g)].map(item=>item[1]))].map(async name=>[
  name,(await read('../node_modules/lucide-static/icons/'+name+'.svg')).replace('<svg','<svg aria-hidden="true" focusable="false"').replace(/<!--[\s\S]*?-->/g,'').trim(),
]));
for(const [name,icon] of icons) html=html.replaceAll('{{'+name+'}}',icon);
const css=(await read('./style.css'))
  .replace('MANROPE_FONT',await font('../node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2'))
  .replace('MONO_FONT',await font('../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2'));
const result=await build({
  entryPoints:[resolve('./app.mjs').pathname],bundle:true,minify:true,write:false,format:'iife',legalComments:'eof',target:'es2022',
});
const script=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const siteDirectory=process.argv[2] && path.resolve(process.argv[2]);
const destination=siteDirectory ? path.join(siteDirectory,'index.html') : resolve('../../outputs/tactile-reader-simulator.html');
const built=html.replace('/*STYLE*/',()=>css).replace('/*SCRIPT*/',()=>script);
if(siteDirectory){
  const engine=path.join(siteDirectory,'reading-engine');
  await mkdir(path.join(engine,'liblouis-web'),{recursive:true});
  const files=[
    ['tesseract.js/dist/worker.min.js','worker.min.js'],
    ['tesseract.js/dist/worker.min.js.LICENSE.txt','worker.min.js.LICENSE.txt'],
    ['tesseract.js/LICENSE.md','Tesseract-js-LICENSE.md'],
    ['tesseract.js-core/LICENSE','Tesseract-core-LICENSE'],
    ...['','simd-','relaxedsimd-'].map(variant=>{
      const name='tesseract-core-'+variant+'lstm.wasm.js';
      return ['tesseract.js-core/'+name,name];
    }),
    ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','eng.traineddata.gz'],
    ['native-liblouis/build/liblouis-web/liblouis.js','liblouis-web/liblouis.js'],
    ['native-liblouis/LICENSE','Liblouis-LICENSE'],
    ['native-liblouis/LGPL-2.1.txt','Liblouis-LGPL-2.1.txt'],
    ['native-liblouis/NOTICE','Liblouis-NOTICE'],
  ];
  await Promise.all(files.map(([from,to])=>copyFile(resolve('../node_modules/'+from),path.join(engine,to))));
}
await writeFile(destination,built);
