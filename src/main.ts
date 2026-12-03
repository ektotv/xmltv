import { parse } from '@eksml/xml/parser';
import { objectToDom } from './objectToDom.ts';
import { toObject } from './toObject.ts';
import type {
  Xmltv,
  XmltvAudio,
  XmltvChannel,
  XmltvCreditImage,
  XmltvCredits,
  XmltvDisplayName,
  XmltvDom,
  XmltvEpisodeNumber,
  XmltvIcon,
  XmltvImage,
  XmltvLength,
  XmltvPerson,
  XmltvPreviouslyShown,
  XmltvProgramme,
  XmltvRating,
  XmltvReview,
  XmltvStarRating,
  XmltvSubtitle,
  XmltvUrl,
  XmltvVideo,
} from './types.ts';
import { writer } from './writer.ts';
import { addAttributeTranslation, addTagTranslation } from './xmltvTranslations.ts';

type ParseXmltvOptions = {
  asDom: boolean;
};

type WriteXmltvOptions = {
  fromDom: boolean;
};

const parseOptions = {
  // Decode entities such as &amp; in text and attribute values
  entities: true,
  // Trim text and drop the whitespace between elements
  trimWhitespace: true,
};

/**
 * Parses an XMLTV string into a DOM tree.
 *
 * The tree is the one Eksml produces. Elements without attributes have
 * `attributes: null`, and the doctype is a node named `!DOCTYPE`.
 */
function parser(xmltvString: string): XmltvDom {
  return parse(xmltvString, parseOptions);
}

/**
 * parseXmltv
 *
 * Parses an xmltv file and returns an `Xmltv` object or a DOM tree
 *
 * @param xmltvString The xmltv file content as a string
 * @param options Options to parse the xmltv file
 * @param options.asDom If true, the xmltv file will be returned as a DOM tree
 */
function parseXmltv(xmltvString: string, options: ParseXmltvOptions & { asDom: true }): XmltvDom;
function parseXmltv(xmltvString: string, options: ParseXmltvOptions & { asDom: false }): Xmltv;
function parseXmltv(xmltvString: string): Xmltv;

function parseXmltv(xmltvString: string, options: ParseXmltvOptions = { asDom: false }): Xmltv | XmltvDom {
  const dom = parser(xmltvString);

  return options.asDom ? dom : toObject(dom);
}

/**
 * writeXmltv
 *
 * Writes an `Xmltv` object or a DOM tree to an xmltv string
 *
 * @param xmltv The `Xmltv` object or a DOM tree
 * @param options Options to write the xmltv file
 * @param options.fromDom If true, the xmltv file will be written from a DOM tree
 * @returns The xmltv file content as a string
 * @throws If `options.fromDom` is true and `xmltv` is an `Xmltv` object
 */
function writeXmltv(xmltv: XmltvDom, options: WriteXmltvOptions & { fromDom: true }): string;
function writeXmltv(xmltv: Xmltv, options: WriteXmltvOptions & { fromDom: false }): string;
function writeXmltv(xmltv: Xmltv): string;

function writeXmltv(xmltv: Xmltv | XmltvDom, options: WriteXmltvOptions = { fromDom: false }): string {
  if (options.fromDom) {
    if (typeof xmltv === 'object' && !Array.isArray(xmltv)) {
      throw new Error('Cannot write XMLTV from a DOM object that has been converted to an object');
    }
    return writer(xmltv);
  }
  return writer(objectToDom(xmltv as Xmltv));
}

export { parseXmltv, writeXmltv, writer, parser, objectToDom, addTagTranslation, addAttributeTranslation };

export type {
  Xmltv,
  XmltvChannel,
  XmltvDisplayName,
  XmltvProgramme,
  XmltvAudio,
  XmltvCreditImage,
  XmltvCredits,
  XmltvEpisodeNumber,
  XmltvIcon,
  XmltvImage,
  XmltvLength,
  XmltvPerson,
  XmltvPreviouslyShown,
  XmltvRating,
  XmltvReview,
  XmltvStarRating,
  XmltvSubtitle,
  XmltvUrl,
  XmltvVideo,
};
