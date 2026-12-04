import {readFile} from 'node:fs/promises';

export async function renderUi(demo){
  const html=await readFile(new URL('./statable-handoff/app/index.html',import.meta.url),'utf8');
  if(demo)return html.replace('<html lang="en">','<html lang="en" data-statable-mode="demo">')
    .replace(/<!-- BEGIN LIVE HTML -->[\s\S]*?<!-- END LIVE HTML -->/g,'');
  return html.replace('<html lang="en">','<html lang="en" data-statable-mode="live">')
    .replace(/\/\* BEGIN DEMO FIXTURES \*\/[\s\S]*?\/\* END DEMO FIXTURES \*\//,'const R=[];\nconst P={};')
    .replace(/<!-- BEGIN DEMO HTML -->[\s\S]*?<!-- END DEMO HTML -->/g,'');
}
