import { mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = name => readFile(new URL(`work/${name}`, root), 'utf8');
const [template, styles, ...scripts] = await Promise.all([
  'planet-page.html', 'planet.css', 'planet-world.js', 'planet-ecology.js',
  'planet-training.js', 'planet-training-experiment.js', 'planet-render.js',
  'planet-app.js', 'planet-training-ui.js',
].map(read));

const core = scripts.slice(0, 4).join('\n');
const browser = scripts.slice(4).join('\n');
const page = template.replace('/* PLANET_STYLES */', () => `\n${styles}\n`)
  .replace('/* PLANET_SCRIPTS */', () => `\n/* PLANET_CORE_BEGIN */\n${core}\n/* PLANET_CORE_END */\n${browser}\n`);

await Promise.all(['dist/', 'outputs/'].map(directory => mkdir(new URL(directory, root), { recursive: true })));
await Promise.all(['dist/index.html', 'outputs/AI生命星球.html'].map(file => writeFile(new URL(file, root), page)));
console.log('Built dist/index.html and outputs/AI生命星球.html');
