import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url);
const out=await build({absWorkingDir:fileURLToPath(root),entryPoints:['frontend/App.jsx'],bundle:true,minify:true,format:'iife',target:['es2020'],write:false,define:{'process.env.NODE_ENV':'"production"'}});
const js=out.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const css=await readFile(new URL('frontend/styles.css',root),'utf8');
await writeFile(new URL('worker/ui.generated.js',root),'export const dashboardJS='+JSON.stringify(js)+';\nexport const dashboardCSS='+JSON.stringify(css)+';\n');
console.log('Built React frontend: '+Math.round(js.length/1024)+' KB JavaScript.');
