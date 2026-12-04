import {copyFile, mkdir} from 'node:fs/promises';

const output = new URL('./dist/', import.meta.url);
await mkdir(output, {recursive: true});
for (const [source, filename] of [
  ['statable-handoff/app/index.html', 'index.html'],
  ['wallet.js', 'wallet.js'],
  ['account.js', 'account.js'],
]) {
  await copyFile(new URL(source, import.meta.url), new URL(filename, output));
}
