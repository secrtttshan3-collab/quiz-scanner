import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // OpenCV.js exports a thenable; the default interop proxy makes importing it loop forever.
    deps: { interopDefault: false },
  },
});
