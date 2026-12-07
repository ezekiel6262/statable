import {copyFile, cp, mkdir, writeFile} from 'node:fs/promises';
import {renderUi} from './render-ui.mjs';

const output = new URL('./dist/', import.meta.url);
await mkdir(output, {recursive: true});
await mkdir(new URL('demo/',output),{recursive:true});
await mkdir(new URL('onboarding/',output),{recursive:true});
const liveUi=await renderUi(false);
await Promise.all([
  writeFile(new URL('index.html',output),liveUi),
  writeFile(new URL('onboarding/index.html',output),liveUi),
  writeFile(new URL('demo/index.html',output),await renderUi(true)),
  cp(new URL('./demovideo/',import.meta.url),new URL('demovideo/',output),{recursive:true}),
  cp(new URL('./quick-preview/',import.meta.url),new URL('quick-preview/',output),{recursive:true}),
]);
for (const [source, filename] of [
  ['wallet.js', 'wallet.js'],
  ['account.js', 'account.js'],
  ['source-rules.js', 'source-rules.js'],
  ['statement-templates.js', 'statement-templates.js'],
]) {
  await copyFile(new URL(source, import.meta.url), new URL(filename, output));
}
