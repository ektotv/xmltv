import fs from 'node:fs';
import { Readable } from 'node:stream';
import epgParser from 'epg-parser';
import { parseXmltvString, writeXmltvStream } from 'epg-tools/xmltv';
import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import { test } from 'vitest';
import xmltv from 'xmltv';
import { makeDenseGuide } from './fixtures/denseGuide.ts';

// Benchmark the built bundle, which is what users install. Vitest rewrites imports
// between source files into getter calls, and that makes the source measure slower
// than the bundle. The path is a variable so TypeScript does not need dist to exist.
const bundlePath = new URL('../dist/xmltv.js', import.meta.url).href;
const { parseXmltv, writeXmltv }: typeof import('../src/main.ts') = await import(bundlePath);

// A small hand-written file, and a large generated guide of 20 channels with
// 72 programmes each (1,440 in total), where every programme uses most of the DTD
const documents = [
  { name: 'example.xml', xml: fs.readFileSync('./tests/fixtures/example.xml', { encoding: 'utf-8' }) },
  // The writer returns a string made of many joined pieces. Going through a Buffer gives one
  // flat string, which is what a parser gets when the XML comes from a file or the network.
  { name: 'dense guide', xml: Buffer.from(writeXmltv(makeDenseGuide(20, 3, 24))).toString() },
];

// The same names @iptv/xmltv uses, eg `display-name` becomes `displayName`
const camelCase = (name: string) => name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase());

// these options bring it to feature parity with @iptv/xmltv
const fxpParser = new XMLParser({
  ignoreAttributes: false,
  alwaysCreateTextNode: true,
  parseTagValue: true,
  preserveOrder: true,
  trimValues: true,
  transformTagName: camelCase,
  transformAttributeName: camelCase,
});

// unable to transform tags and attributes with XMLBuilder
const fxpBuilder = new XMLBuilder({
  ignoreAttributes: false,
  preserveOrder: true,
});

for (const { name, xml } of documents) {
  const size = `${(Buffer.byteLength(xml) / 1024).toFixed(0)} KiB`;
  const preParsedObject = parseXmltv(xml);
  const fxpParsed = fxpParser.parse(xml);
  const epgToolsParsed = parseXmltvString(xml);

  test(`Writing XML Files (${name}, ${size})`, async ({ bench }) => {
    await bench.compare(
      bench('@iptv/xmltv writeXmltv', () => {
        writeXmltv(preParsedObject);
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
