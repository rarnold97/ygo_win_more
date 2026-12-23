import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const script = fileURLToPath(new URL('./prepare-study-art.mjs', import.meta.url));
test('preparation is opt-in, selective and repeatable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'study-art-'));
  try {
    for (const dir of ['web/public/generated', 'art', 'scans']) await mkdir(join(root, dir), { recursive: true });
    await writeFile(join(root, 'web/public/generated/content.json'), JSON.stringify({ cards: [{ id: 123 }, { id: 456 }] }));
    await writeFile(join(root, 'art/123.jpg'), 'illustration');
    await writeFile(join(root, 'art/999.jpg'), 'not in catalog');
    await writeFile(join(root, 'scans/123.png'), 'scan');
    const run = () => spawnSync(process.execPath, [script, '--art', 'art', '--scans', 'scans'], { cwd: root, encoding: 'utf8' });
    assert.equal(run().status, 0);
    const output = join(root, 'web/public/local-study');
    assert.deepEqual(JSON.parse(await readFile(join(output, 'index.json'))), { '123': { scan: '/local-study/scans/123.png', illustration: '/local-study/illustrations/123.jpg' } });
    assert.equal(await readFile(join(root, 'art/123.jpg'), 'utf8'), 'illustration');
    await writeFile(join(output, 'keep.txt'), 'unrelated');
    await rm(join(root, 'scans/123.png'));
    assert.equal(run().status, 0);
    assert.deepEqual(await readdir(join(output, 'scans')), []);
    assert.equal(await readFile(join(output, 'keep.txt'), 'utf8'), 'unrelated');
    await writeFile(join(root, 'art/123.png'), 'duplicate');
    assert.notEqual(run().status, 0);
    assert.equal(await readFile(join(output, 'illustrations/123.jpg'), 'utf8'), 'illustration');
    await rm(join(root, 'art/123.png'));
    const overlap = spawnSync(process.execPath, [script, '--art', 'web/public/local-study/illustrations'], { cwd: root, encoding: 'utf8' });
    assert.notEqual(overlap.status, 0);
    await symlink(join(root, 'art/123.jpg'), join(root, 'scans/123.jpg'));
    assert.notEqual(run().status, 0);
    assert.equal(await readFile(join(output, 'illustrations/123.jpg'), 'utf8'), 'illustration');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('failed publication rolls back old images and manifest', async () => {
  const root = await mkdtemp(join(tmpdir(), 'study-rollback-'));
  try {
    for (const dir of ['web/public/generated', 'art']) await mkdir(join(root, dir), { recursive: true });
    await writeFile(join(root, 'web/public/generated/content.json'), JSON.stringify({ cards: [{ id: 123 }, { id: 456 }] }));
    await writeFile(join(root, 'art/123.jpg'), 'old');
    const run = (options = []) => spawnSync(process.execPath, [...options, script, '--art', 'art'], { cwd: root, encoding: 'utf8' });
    assert.equal(run().status, 0);
    const output = join(root, 'web/public/local-study');
    const oldManifest = await readFile(join(output, 'index.json'), 'utf8');
    await rm(join(root, 'art/123.jpg'));
    await writeFile(join(root, 'art/456.jpg'), 'new');
    const injector = join(root, 'inject.mjs');
    await writeFile(injector, `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module'; const original = fs.promises.rename; let failed = false; fs.promises.rename = async (from, to) => { if (!failed && String(to).endsWith('/local-study/index.json')) { failed = true; throw new Error('injected publish failure'); } return original(from, to); }; syncBuiltinESMExports();`);
    assert.notEqual(run(['--import', injector]).status, 0);
    assert.equal(await readFile(join(output, 'index.json'), 'utf8'), oldManifest);
    assert.equal(await readFile(join(output, 'illustrations/123.jpg'), 'utf8'), 'old');
    assert.deepEqual(await readdir(join(output, 'illustrations')), ['123.jpg']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('retained recovery data stays outside the public tree if rollback fails', async () => {
  const root = await mkdtemp(join(tmpdir(), 'study-recovery-'));
  try {
    for (const dir of ['web/public/generated', 'art', 'scans']) await mkdir(join(root, dir), { recursive: true });
    await writeFile(join(root, 'web/public/generated/content.json'), JSON.stringify({ cards: [{ id: 123 }] }));
    await writeFile(join(root, 'scans/123.png'), 'old scan');
    const run = (options = []) => spawnSync(process.execPath, [...options, script, '--art', 'art', '--scans', 'scans'], { cwd: root, encoding: 'utf8' });
    assert.equal(run().status, 0);
    await rm(join(root, 'scans/123.png'));
    const injector = join(root, 'inject.mjs');
    await writeFile(injector, `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module'; const original = fs.promises.rename; fs.promises.rename = async (from, to) => { if (String(to).endsWith('/local-study/index.json') || (String(from).includes('/backup/') && String(to).endsWith('/local-study/scans'))) throw new Error('injected failure'); return original(from, to); }; syncBuiltinESMExports();`);
    const result = run(['--import', injector]);
    assert.notEqual(result.status, 0);
    const stages = (await readdir(join(root, 'web'))).filter(name => name.startsWith('.study-stage-'));
    assert.equal(stages.length, 1);
    assert.match(result.stderr, /recovery files retained/);
    assert.equal(await readFile(join(root, 'web', stages[0], 'backup/scans/123.png'), 'utf8'), 'old scan');
    assert.deepEqual((await readdir(join(root, 'web/public'))).filter(name => name.startsWith('.study-stage-')), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('rejects unsafe existing manifest without replacing it or its files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'study-unsafe-'));
  try {
    for (const dir of ['web/public/generated', 'web/public/local-study/illustrations', 'art']) await mkdir(join(root, dir), { recursive: true });
    await writeFile(join(root, 'web/public/generated/content.json'), JSON.stringify({ cards: [{ id: 123 }] }));
    await writeFile(join(root, 'art/123.jpg'), 'new');
    const output = join(root, 'web/public/local-study');
    await writeFile(join(output, 'illustrations/123.jpg'), 'old');
    const unsafe = JSON.stringify({ '123': { illustration: '/local-study/illustrations/../../escape.jpg' } });
    await writeFile(join(output, 'index.json'), unsafe);
    const run = () => spawnSync(process.execPath, [script, '--art', 'art'], { cwd: root, encoding: 'utf8' });
    assert.notEqual(run().status, 0);
    assert.equal(await readFile(join(output, 'index.json'), 'utf8'), unsafe);
    assert.equal(await readFile(join(output, 'illustrations/123.jpg'), 'utf8'), 'old');
    await rm(join(output, 'index.json'));
    await symlink(join(root, 'art'), join(output, 'scans'));
    assert.notEqual(run().status, 0);
    assert.equal(await readFile(join(output, 'illustrations/123.jpg'), 'utf8'), 'old');
  } finally { await rm(root, { recursive: true, force: true }); }
});
