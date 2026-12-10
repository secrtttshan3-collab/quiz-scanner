// OpenCV.js is a thenable: once bundled, a careless `await import()` spins forever and freezes the page.
// The test runner imports it differently from the production build, so check a real build.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { expect, test } from 'vitest';

test('the built loader finishes loading OpenCV', async () => {
  const out = mkdtempSync(join(tmpdir(), 'cv-build-'));
  try {
    await build({
      configFile: false,
      logLevel: 'silent',
      build: { outDir: out, lib: { entry: 'src/omr/opencv.ts', formats: ['es'], fileName: () => 'loader.mjs' } },
    });
    // __dirname and require: Emscripten wants them under Node only; a browser never takes that path.
    const script = `const { createRequire } = await import('node:module');
      globalThis.__dirname = process.cwd();
      globalThis.require = createRequire(process.cwd() + '/x.js');
      const m = await import(${JSON.stringify(pathToFileURL(join(out, 'loader.mjs')).href)});
      await m.loadOpenCv();
      console.log(typeof m.getCv().Mat);
      process.exit(0);`;
    const printed = execFileSync(process.execPath, ['--input-type=module', '-e', script], { timeout: 30_000, encoding: 'utf8' });
    expect(printed.trim()).toBe('function');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
