import fs from 'node:fs';
import { Readable } from 'node:stream';
import epgParser from 'epg-parser';
import { parseXmltvString, writeXmltvStream } from 'epg-tools/xmltv';
import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import { test } from 'vitest';
import xmltv from 'xmltv';
import type { XmltvAttributes, XmltvTags } from '../src/xmltvTagsAttributes.ts';
import { xmltvAttributeTranslations, xmltvTagTranslations } from '../src/xmltvTranslations.ts';
import { makeDenseGuide } from './fixtures/denseGuide.ts';

// Benchmark the built bundle, which is what users install. Vitest rewrites imports
// between source files into getter calls, and that makes the source measure slower
// than the bundle. The path is a variable so TypeScript does not need dist to exist.
const bundlePath = new URL('../dist/xmltv.js', import.meta.url).href;
const { parser, parseXmltv, writeXmltv }: typeof import('../src/main.ts') = await import(bundlePath);

// A small hand-written file, and a large generated guide of 20 channels with
// 72 programmes each (1,440 in total), where every programme uses most of the DTD
const documents = [
  { name: 'example.xml', xml: fs.readFileSync('./tests/fixtures/example.xml', { encoding: 'utf-8' }) },
  { name: 'dense guide', xml: writeXmltv(makeDenseGuide(20, 3, 24)) },
];

// Local references, so the benchmark does not pay for vitest's module export getters
const tagTranslations = xmltvTagTranslations;
const attributeTranslations = xmltvAttributeTranslations;

// these options bring it to feature parity with @iptv/xmltv
const fxpParser = new XMLParser({
  ignoreAttributes: false,
  alwaysCreateTextNode: true,
  parseTagValue: true,
  preserveOrder: true,
  trimValues: true,
  transformTagName: (tag) => tagTranslations.get(tag as XmltvTags) || tag,
  transformAttributeName: (tag) => attributeTranslations.get(tag as XmltvAttributes) || tag,
});

// unable to transform tags and attributes with XMLBuilder
const fxpBuilder = new XMLBuilder({
  ignoreAttributes: false,
  preserveOrder: true,
});

for (const { name, xml } of documents) {
  const size = `${(Buffer.byteLength(xml) / 1024).toFixed(0)} KiB`;
  const preParsedDom = parser(xml);
  const preParsedObject = parseXmltv(xml);
  const fxpParsed = fxpParser.parse(xml);
  const epgToolsParsed = parseXmltvString(xml);

  test(`Writing XML Files (${name}, ${size})`, async ({ bench }) => {
    await bench.compare(
      bench('@iptv/xmltv writeXmltv', () => {
        writeXmltv(preParsedObject);
      }),
      bench('@iptv/xmltv writeXmltv (from DOM)', () => {
        writeXmltv(preParsedDom, { fromDom: true });
      }),
      bench('epg-tools writeXmltvStream', async () => {
        let out = '';

        for await (const chunk of writeXmltvStream(epgToolsParsed)) {
          out += chunk;
        }
      }),
      bench('fast-xml-parser', () => {
        fxpBuilder.build(fxpParsed);
      }),
    );
  });

  test(`Parsing XML Files (${name}, ${size})`, async ({ bench }) => {
    await bench.compare(
      bench('@iptv/xmltv parseXmltv', () => {
        parseXmltv(xml);
      }),
      bench('@iptv/xmltv parser (DOM only)', () => {
        parser(xml);
      }),
      bench('epg-tools parseXmltvString', () => {
        parseXmltvString(xml);
      }),
      bench('fast-xml-parser', () => {
        fxpParser.parse(xml);
      }),
      bench('epg-parser', () => {
        epgParser.parse(xml);
      }),
      bench('xmltv', async () => {
        await new Promise<void>((resolve) => {
          const xmltvparser = new xmltv.Parser() as any;

          Readable.from([xml]).pipe(xmltvparser);

          const obj: { programmes: any[] } = {
            programmes: [],
          };

          xmltvparser.on('programme', function (programme: any) {
            obj.programmes.push(programme);
          });

          xmltvparser.on('end', () => {
            resolve();
          });
        });
      }),
    );
  });
}
