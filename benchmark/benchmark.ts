#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { add, complete, cycle, save, suite } from 'benny';
import epgParser from 'epg-parser';
import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import xmltv from 'xmltv';
import { parseXmltv, writeXmltv } from '../src/main.ts';
import { files } from '../tests/fixtures/files.ts';

// The same names @iptv/xmltv uses, eg `display-name` becomes `displayName`
const camelCase = (name: string) => name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase());

// These options bring fast-xml-parser to feature parity with @iptv/xmltv
const fxpParser = new XMLParser({
  ignoreAttributes: false,
  alwaysCreateTextNode: true,
  parseTagValue: true,
  preserveOrder: true,
  trimValues: true,
  transformTagName: camelCase,
  transformAttributeName: camelCase,
});

const file = files[0];
const xmltvString = fs.readFileSync(`./tests/fixtures/${file}`, {
  encoding: 'utf-8',
});

const parsed = parseXmltv(xmltvString);

const fxpParsed = fxpParser.parse(xmltvString);

suite(
  'XMLTV Parsing',
  add('@iptv/xmltv', () => {
    parseXmltv(xmltvString);
  }),
  // add("txml", () => {
  //   txml.parse(xmltvString);
  // }),
  add('epg-parser', () => {
    epgParser.parse(xmltvString);
  }),
  add('fast-xml-parser', () => {
    fxpParser.parse(xmltvString);
  }),
  add('xmltv', async () => {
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
  cycle(),
  complete(),
  save({ file: 'xmltv-parse-benchmark', version: '1.0.0' }),
  save({ file: 'xmltv-parse-benchmark', format: 'chart.html' }),
);

suite(
  'Creating XML',
  add('@iptv/xmltv creating xml', () => {
    writeXmltv(parsed);
  }),
  add('fast-xml-parser XMLBuilder', () => {
    const builder = new XMLBuilder({
      ignoreAttributes: false,
      preserveOrder: true,
    });
    builder.build(fxpParsed);
  }),
  cycle(),
  complete(),
  save({ file: 'xmltv-creation-benchmark', version: '1.0.0' }),
  save({ file: 'xmltv-creation-benchmark', format: 'chart.html' }),
);
