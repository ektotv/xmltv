import fs from 'node:fs';
import path from 'node:path';
import epgParser from 'epg-parser';
import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import { test } from 'vitest';
import xmltv from 'xmltv';
import type { XmltvAttributes, XmltvTags } from '../src/xmltvTagsAttributes.ts';
import { xmltvAttributeTranslations, xmltvTagTranslations } from '../src/xmltvTranslations.ts';

// Benchmark the built bundle, which is what users install. Vitest rewrites imports
// between source files into getter calls, and that makes the source measure slower
// than the bundle. The path is a variable so TypeScript does not need dist to exist.
const bundlePath = new URL('../dist/xmltv.js', import.meta.url).href;
const { parser, parseXmltv, writeXmltv }: typeof import('../src/main.ts') = await import(bundlePath);

const files = ['example.xml'];
const file = files[0];
const xmltvString = fs.readFileSync(`./tests/fixtures/${file}`, {
  encoding: 'utf-8',
});

const preParsed = parser(xmltvString);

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
const fxpParsed = fxpParser.parse(xmltvString);

test('Writing XML Files', async ({ bench }) => {
  await bench.compare(
    bench('@iptv/xmltv', () => {
      writeXmltv(preParsed, { fromDom: true });
    }),
    bench('fast-xml-parser', () => {
      fxpBuilder.build(fxpParsed);
    }),
  );
});

test('Parsing XML Files', async ({ bench }) => {
  await bench.compare(
    bench('@iptv/xmltv parseXmltv', () => {
      parseXmltv(xmltvString);
    }),
    bench('@iptv/xmltv parser', () => {
      parser(xmltvString);
    }),
    bench('fast-xml-parser', () => {
      fxpParser.parse(xmltvString);
    }),
    bench('epg-parser', () => {
      epgParser.parse(xmltvString);
    }),
    bench('xmltv', async () => {
      await new Promise<void>((resolve) => {
        const xmltvparser = new xmltv.Parser() as any;
        const readable = fs.createReadStream(path.resolve(path.resolve(`./tests/fixtures/${file}`)));

        readable.pipe(xmltvparser);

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
