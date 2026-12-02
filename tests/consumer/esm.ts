// Type checked against the built package by the CI TypeScript matrix.
// It uses the public API the way an ES module consumer would.
import { parseXmltv, writeXmltv } from '@iptv/xmltv';
import type { Xmltv, XmltvProgramme } from '@iptv/xmltv';

const parsed: Xmltv = parseXmltv('<tv></tv>');
const dom = parseXmltv('<tv></tv>', { asDom: true });

const programmes: XmltvProgramme[] = parsed.programmes ?? [];
const firstStart: Date | undefined = programmes[0]?.start;

const fromObject: string = writeXmltv(parsed);
const fromDom: string = writeXmltv(dom, { fromDom: true });

export { firstStart, fromDom, fromObject };
