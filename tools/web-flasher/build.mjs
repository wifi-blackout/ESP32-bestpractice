// Bundle src/ and esptool-js into one self-contained HTML file that runs from file://.
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const here = new URL('./', import.meta.url);
const read = (p) => readFile(new URL(p, here), 'utf8');

const result = await build({
  entryPoints: [new URL('src/main.js', here).pathname],
  bundle: true,
  format: 'esm',
  target: 'chrome110',
  minify: false, // keep the shipped file readable and reviewable
  legalComments: 'inline',
  write: false,
  logLevel: 'warning',
});

const esptool = JSON.parse(await read('node_modules/esptool-js/package.json')).version;
let js = result.outputFiles[0].text;
if (js.includes('</script')) js = js.replaceAll('</script', '<\\/script');
const digest = createHash('sha256').update(js).digest('hex').slice(0, 12);
js = js.replace('__BUILD__', digest).replace('__ESPTOOL__', esptool);

// the built file is passed on by itself, so it carries the licences of what is bundled into it
const LICENSES = [
  ['this tool (everything in the page that is not listed below)', '../../LICENSE'],
  ['esptool-js 0.7.1 and its flasher stubs: Apache-2.0 (the stubs: Apache-2.0 or MIT)', 'LICENSES/esptool-js-Apache-2.0.txt'],
  ['flasher stubs, MIT alternative', 'LICENSES/flasher-stubs-LICENSE-MIT.txt'],
  ['miniz 2.1.0, inside the ESP8266 flasher stub', 'LICENSES/miniz-LICENSE.txt'],
  ['pako 2.1.0', 'LICENSES/pako-LICENSE.txt'],
  ['atob-lite 2.0.0', 'LICENSES/atob-lite-LICENSE.md'],
];
let licenses = '';
for (const [what, file] of LICENSES) licenses += `\n===== ${what} =====\n\n${(await read(file)).trim()}\n`;
if (/<\/script|<!--/i.test(licenses)) throw new Error('a licence text would end the element that holds it');

const css = await read('src/style.css');
// function replacers: the bundle contains "$&"-style sequences that must not be interpreted
const html = (await read('src/index.html')).replace('/*__CSS__*/', () => css).replace('/*__JS__*/', () => js)
  .replace('/*__LICENSES__*/', () => licenses);
await writeFile(new URL('web-flasher.html', here), html);
console.log(`web-flasher.html  ${(html.length / 1024).toFixed(0)} KB  build ${digest}  esptool-js ${esptool}`);
