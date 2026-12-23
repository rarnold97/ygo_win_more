import { lstat, stat, readdir, readFile, mkdir, mkdtemp, writeFile, copyFile, rename, rm } from 'node:fs/promises';
import { resolve, join, parse } from 'node:path';

const args = process.argv.slice(2);
if (!args.length || args.length % 2 || args.some((arg, i) => i % 2 === 0 && !['--art', '--scans'].includes(arg)) || args.filter(x => x === '--art').length !== 1 || args.filter(x => x === '--scans').length > 1) throw new Error('Usage: --art DIR [--scans DIR]');
const art = resolve(args[args.indexOf('--art') + 1]);
const scans = args.includes('--scans') ? resolve(args[args.indexOf('--scans') + 1]) : null;
const publicDir = resolve('web/public');
const output = join(publicDir, 'local-study');
for (const source of [art, scans].filter(Boolean)) {
  if (source === output || source.startsWith(output + '/') || output.startsWith(source + '/')) throw new Error('Input and output directories must not overlap');
}

async function noLinks(path, allowMissing = false) {
  const absolute = resolve(path);
  const root = parse(absolute).root;
  let current = root;
  for (const part of absolute.slice(root.length).split('/').filter(Boolean)) {
    current = join(current, part);
    try { if ((await lstat(current)).isSymbolicLink()) throw new Error(`Symlink rejected: ${current}`); }
    catch (error) { if (allowMissing && error.code === 'ENOENT') return; throw error; }
  }
}
await noLinks(join(publicDir, 'generated/content.json'));
await noLinks(output, true);
const catalog = JSON.parse(await readFile(join(publicDir, 'generated/content.json'), 'utf8'));
if (!Array.isArray(catalog.cards)) throw new Error('Invalid catalog');
const ids = new Set(catalog.cards.filter(c => Number.isSafeInteger(c.id) && c.id > 0).map(c => String(c.id)));
const manifest = {};
const copies = [];
for (const [folder, source, key] of [['illustrations', art, 'illustration'], ['scans', scans, 'scan']]) {
  if (!source) continue;
  await noLinks(source);
  for (const name of await readdir(source)) {
    const match = /^([1-9][0-9]*)\.(jpg|jpeg|png|webp)$/i.exec(name);
    if (!match || !ids.has(match[1])) continue;
    const path = join(source, name);
    await noLinks(path);
    if (!(await lstat(path)).isFile()) throw new Error(`Not a regular file: ${path}`);
    const id = match[1];
    manifest[id] ??= {};
    if (manifest[id][key]) throw new Error(`Ambiguous ${key}: ${id}`);
    const filename = `${id}.${match[2].toLowerCase()}`;
    manifest[id][key] = `/local-study/${folder}/${filename}`;
    copies.push({ path, folder, filename });
  }
}
// Validate every owned destination before any writes, including stale entries.
for (const folder of ['illustrations', 'scans']) {
  const dir = join(output, folder);
  await noLinks(dir, true);
  try {
    for (const name of await readdir(dir)) {
      if (!/^[1-9][0-9]*\.(jpg|jpeg|png|webp)$/.test(name)) throw new Error(`Unexpected file in owned directory: ${name}`);
      const file = join(dir, name);
      await noLinks(file);
      if (!(await lstat(file)).isFile()) throw new Error(`Not a regular file: ${file}`);
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
await noLinks(join(output, 'index.json'), true);
try {
  if (!(await lstat(join(output, 'index.json'))).isFile()) throw new Error('Invalid manifest destination');
  const previous = JSON.parse(await readFile(join(output, 'index.json'), 'utf8'));
  if (!previous || typeof previous !== 'object' || Array.isArray(previous)) throw new Error('Invalid previous manifest');
  for (const [id, entry] of Object.entries(previous)) {
    if (!/^[1-9][0-9]*$/.test(id) || !entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).some(key => !['scan', 'illustration'].includes(key))) throw new Error('Invalid previous manifest');
    for (const [key, url] of Object.entries(entry)) {
      const folder = key === 'scan' ? 'scans' : 'illustrations';
      if (typeof url !== 'string' || !new RegExp(`^/local-study/${folder}/${id}\\.(jpg|jpeg|png|webp)$`).test(url)) throw new Error('Invalid previous manifest path');
    }
  }
} catch (error) { if (error.code !== 'ENOENT') throw error; }
const stageParent = resolve('web');
const stageDevice = (await stat(stageParent)).dev;
if ((await stat(publicDir)).dev !== stageDevice) throw new Error('Public and staging directories must be on the same filesystem');
try {
  if ((await stat(output)).dev !== stageDevice) throw new Error('Output and staging directories must be on the same filesystem');
} catch (error) { if (error.code !== 'ENOENT') throw error; }
const stage = await mkdtemp(join(stageParent, '.study-stage-'));
let keepStage = false;
try {
  const next = join(stage, 'next');
  const backup = join(stage, 'backup');
  await mkdir(next);
  await mkdir(backup);
  for (const folder of ['illustrations', 'scans']) await mkdir(join(next, folder));
  for (const copy of copies) await copyFile(copy.path, join(next, copy.folder, copy.filename));
  await writeFile(join(next, 'index.json'), JSON.stringify(manifest, null, 2) + '\n');
  await mkdir(output, { recursive: true });
  const moved = [];
  const published = [];
  try {
    for (const name of ['illustrations', 'scans', 'index.json']) {
      try { await rename(join(output, name), join(backup, name)); moved.push(name); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    for (const name of ['illustrations', 'scans', 'index.json']) {
      await rename(join(next, name), join(output, name));
      published.push(name);
    }
  } catch (error) {
    try {
      for (const name of published.reverse()) await rename(join(output, name), join(next, name));
      for (const name of moved.reverse()) await rename(join(backup, name), join(output, name));
    } catch (rollbackError) {
      keepStage = true;
      throw new AggregateError([error, rollbackError], `Publication and rollback failed; recovery files retained in ${stage}`);
    }
    throw error;
  }
} finally {
  if (!keepStage) await rm(stage, { recursive: true, force: true });
}
