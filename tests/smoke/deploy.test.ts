/**
 * Layer 2: Package and deploy smoke test — builds the .tgz and uploads
 * it to the Cribl instance, verifying the app installs successfully.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { criblApi } from '../helpers/cribl-api';

const PROJECT_ROOT = join(import.meta.dirname, '../..');
const BUILD_DIR = join(PROJECT_ROOT, 'build');
const APP_ID = 'flow-map-test';

describe('App packaging', () => {
  beforeAll(() => {
    execSync('npm run build', { cwd: PROJECT_ROOT, stdio: 'pipe' });
    execSync('npm run package -- --version 0.0.0-smoke', {
      cwd: PROJECT_ROOT,
      stdio: 'pipe',
    });
  }, 120_000);

  it('produces a .tgz file in build/', async () => {
    expect(existsSync(BUILD_DIR)).toBe(true);
    const files = await readdir(BUILD_DIR);
    const tgz = files.find((f) => f.endsWith('.tgz'));
    expect(tgz).toBeDefined();
  });
});

describe('App deployment', () => {
  let tgzPath: string;

  beforeAll(async () => {
    const files = await readdir(BUILD_DIR);
    const tgz = files.find((f) => f.endsWith('.tgz'));
    if (!tgz) throw new Error('No .tgz found in build/ — run packaging test first');
    tgzPath = join(BUILD_DIR, tgz);
  });

  it('uploads and installs on the Cribl instance', async () => {
    const api = criblApi();
    const result = await api.upload(`/a/${APP_ID}`, tgzPath);
    expect(result).toBeDefined();
  }, 60_000);

  it('app appears in installed apps list', async () => {
    const api = criblApi();
    const res = await api.get<{ items: Array<{ id: string }> }>('/system/apps');
    const installed = res.items.find((a) => a.id === APP_ID);
    expect(installed).toBeDefined();
  });
});
