import { parse } from './parser.ts';
import type {
  Xmltv,
  XmltvActor,
  XmltvAudio,
  XmltvChannel,
  XmltvCreditImage,
  XmltvCredits,
  XmltvDisplayName,
  XmltvEpisodeNumber,
  XmltvExtraAttributes,
  XmltvExtraElement,
  XmltvExtras,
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
import { write } from './writer.ts';
import type { WriteXmltvOptions, XmltvWriteProblem } from './writer.ts';

/**
 * parseXmltv
 *
 * Parses an xmltv file and returns an `Xmltv` object
 *
 * @param xmltvString The xmltv file content as a string
 * @throws If a tag is closed by the wrong close tag, or the file ends inside an element
 */
function parseXmltv(xmltvString: string): Xmltv {
  return parse(xmltvString);
}

/**
 * writeXmltv
 *
 * Writes an `Xmltv` object to an xmltv string
 *
 * @param xmltv The `Xmltv` object
 * @param options Options to write the xmltv file
 * @param options.extensions Set to `false` to leave out everything that is not in the XMLTV DTD
 * @returns The xmltv file content as a string
 */
function writeXmltv(xmltv: Xmltv, options?: WriteXmltvOptions): string {
  return write(xmltv, options);
}

export { parseXmltv, writeXmltv };

export type {
  WriteXmltvOptions,
  XmltvWriteProblem,
  Xmltv,
  XmltvChannel,
  XmltvDisplayName,
  XmltvProgramme,
  XmltvActor,
  XmltvAudio,
  XmltvCreditImage,
  XmltvCredits,
  XmltvEpisodeNumber,
  XmltvExtraAttributes,
  XmltvExtraElement,
  XmltvExtras,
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
