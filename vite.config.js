/// <reference types="vitest" />
import { copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import dts from 'unplugin-dts/vite';
import { defineConfig } from 'vite';

// `vite build` writes the ES module, which imports @eksml/xml as a normal dependency.
// `vite build --mode umd` writes the UMD file with @eksml/xml bundled inside it,
// because @eksml/xml is ESM-only and cannot be loaded with `require`.
export default defineConfig(({ mode }) => {
  const umd = mode === 'umd';

  return {
    build: {
      emptyOutDir: !umd,
      lib: {
        entry: resolve(import.meta.dirname, 'src/main.ts'),
        name: 'xmltv',
        fileName: 'xmltv',
        formats: [umd ? 'umd' : 'es'],
      },
      rollupOptions: {
        external: umd ? [] : [/^@eksml\/xml/],
      },
    },
    plugins: umd
      ? []
      : [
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
  };
});
