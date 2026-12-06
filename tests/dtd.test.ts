import fs from 'node:fs';
import { DtdValidator, XmlDocument, XmlDtd } from 'libxml2-wasm';
import { describe, expect, test } from 'vitest';
import { parseXmltv, writeXmltv } from '../src/main.ts';
import type { Xmltv } from '../src/types.ts';
import { makeDenseGuide } from './fixtures/denseGuide.ts';

const read = (file: string) => fs.readFileSync(`./tests/fixtures/${file}`, { encoding: 'utf-8' });

const dtd = XmlDtd.fromString(read('xmltv.dtd'));
const validator = new DtdValidator(dtd);

// Returns the error message, or null when the XML is well formed and follows the XMLTV DTD
function dtdError(xml: string): string | null {
  let doc: XmlDocument | undefined;

  try {
    doc = XmlDocument.fromString(xml);
    validator.validate(doc);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    doc?.dispose();
  }
}

describe('XMLTV DTD', () => {
  test('the validator rejects a file that does not follow the DTD', () => {
    expect(dtdError(read('invalid.xml'))).toContain('Element programme content does not follow the DTD');
  });

  test('the example file follows the DTD', () => {
    expect(dtdError(read('example.xml'))).toBeNull();
  });

  test('an object written back to XML follows the DTD', () => {
    expect(dtdError(writeXmltv(parseXmltv(read('example.xml'))))).toBeNull();
  });

  test('the dense guide used by the benchmarks follows the DTD and reads back unchanged', () => {
    const guide = makeDenseGuide(2, 1, 24);
    const xml = writeXmltv(guide);

    expect(dtdError(xml)).toBeNull();
    expect(parseXmltv(xml)).toEqual(guide);
  });

  test('an object built by hand in DTD order follows the DTD when written', () => {
    const xmltv: Xmltv = {
      generatorInfoName: 'Tom & Jerry generator',
      channels: [{ id: 'one', displayName: [{ _value: 'One' }], icon: [{ src: 'one.png', width: 10, height: 10 }] }],
      programmes: [
        {
          start: new Date('2022-03-31T18:00:00.000Z'),
          channel: 'one',
          title: [{ _value: 'A "quoted" title with <angle brackets> & more', lang: 'en' }],
          credits: { actor: [{ _value: 'Ryan Lee', role: 'Karl', guest: true }], guest: [{ _value: 'Lucas Martin' }] },
          date: new Date('2022-01-01T00:00:00.000Z'),
          length: { _value: 60, units: 'minutes' },
          country: [{ _value: 'US' }, { _value: 'GB', lang: 'en' }],
          video: { present: true, colour: false },
          previouslyShown: { start: new Date('2022-03-30T18:00:00.000Z') },
          premiere: true,
          lastChance: { _value: 'Last showing', lang: 'en' },
          new: true,
        },
      ],
    };

    expect(dtdError(writeXmltv(xmltv))).toBeNull();
  });

  test('a file with content the DTD does not have follows the DTD when extensions are left out', () => {
    const xml =
      '<tv region="uk"><channel id="one" uniqueID="u1"><display-name>One</display-name><lcn>5</lcn></channel>' +
      '<programme start="20220331180000 +0000" channel="one" tvg="x"><title eit="1">T</title><live/></programme></tv>';
    const parsed = parseXmltv(xml);

    expect(dtdError(writeXmltv(parsed))).toContain('No declaration for');
    expect(dtdError(writeXmltv(parsed, { extensions: false }))).toBeNull();
  });

  test('an object with its keys in any order follows the DTD when written', () => {
    const xmltv: Xmltv = {
      programmes: [
        {
          new: true,
          image: [{ _value: 'a.jpg' }],
          rating: [{ value: 'PG' }],
          date: new Date('2022-01-01T00:00:00.000Z'),
          title: [{ _value: 'T' }],
          channel: 'one',
          start: new Date('2022-03-31T18:00:00.000Z'),
        },
      ],
      channels: [{ icon: [{ src: 'one.png' }], displayName: [{ _value: 'One' }], id: 'one' }],
    };

    expect(dtdError(writeXmltv(xmltv))).toBeNull();
  });

  test('an attribute value containing < is written as well-formed XML', () => {
    const xml = writeXmltv({ generatorInfoName: 'a < b' });

    expect(xml).toContain('generator-info-name="a &lt; b"');
    expect(dtdError(xml)).toBeNull();
  });
});
