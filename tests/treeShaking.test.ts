import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, expect, test } from 'vitest';

const mainPath = fileURLToPath(new URL('../src/main.ts', import.meta.url));

// Bundles an application that imports only `name` from the library, the way a
// bundler in a consuming project does, and returns the code of the bundle
async function bundleImportOf(name: string): Promise<string> {
  const entry = 'virtual:application';
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [
      {
        name: 'application',
        resolveId: (id) => (id === entry ? entry : null),
        load: (id) =>
          id === entry ? `import { ${name} } from ${JSON.stringify(mainPath)};\nconsole.log(${name});` : null,
      },
    ],
    build: { write: false, minify: false, rollupOptions: { input: entry } },
  });
  const outputs = Array.isArray(result) ? result : [result];

  return outputs
    .flatMap((output) => ('output' in output ? output.output : []))
    .map((chunk) => ('code' in chunk ? chunk.code : ''))
    .join('\n');
}

// Text that only the parser has, and text that only the writer has
const PARSER_TEXT = 'Unexpected end of input';
const WRITER_TEXT = '<!DOCTYPE tv SYSTEM';

describe('Tree shaking', () => {
  test('an application that only writes does not include the parser', async () => {
    const code = await bundleImportOf('writeXmltv');

    expect(code).toContain(WRITER_TEXT);
    expect(code).not.toContain(PARSER_TEXT);
    // The rules, the typed arrays and reading a timestamp belong to the parser
    expect(code).not.toContain('Too many XMLTV names');
    expect(code).not.toContain('Uint16Array');
    expect(code).not.toContain('xmltvTimestampToUtcDate');
  });

  test('an application that only parses does not include the writer', async () => {
    const code = await bundleImportOf('parseXmltv');

    expect(code).toContain(PARSER_TEXT);
    expect(code).not.toContain(WRITER_TEXT);
  });
});
