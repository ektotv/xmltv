/// <reference types="vitest" />
import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import dts from 'unplugin-dts/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: resolve(import.meta.dirname, 'src/main.ts'),
      name: 'xmltv',
      fileName: 'xmltv',
    },
    rolldownOptions: {
      output: {
        // Vite turns top-level const and let into var. V8 then stops treating them
        // as constants, and code that uses them in a tight loop runs slower.
        topLevelVar: false,
      },
    },
  },
  plugins: [
    dts({
      afterBuild: () => {
        // To ensure the package is supported by all consumers, we must
        // export types that are read as ESM. To do this, there must be
        // duplicate types with the correct extension supplied in the
        // package.json exports field.
        copyFileSync('dist/index.d.ts', 'dist/index.d.cts');
      },
      include: ['src'],
      bundleTypes: true,
    }),
  ],
  test: {},
});
