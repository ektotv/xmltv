// Type checked against the built package by the CI TypeScript matrix.
// It uses the public API the way a CommonJS consumer would.
import xmltv = require('@iptv/xmltv');

const parsed: xmltv.Xmltv = xmltv.parseXmltv('<tv></tv>');

const fromObject: string = xmltv.writeXmltv(parsed);
const withoutExtensions: string = xmltv.writeXmltv(parsed, { extensions: false });

export = { fromObject, withoutExtensions };
