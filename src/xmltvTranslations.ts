import { xmltvAttributes, xmltvTags } from './xmltvTagsAttributes.ts';
import type { XmltvAttributes, XmltvTags } from './xmltvTagsAttributes.ts';

/**
 * Maps between XMLTV names and the keys used on the `Xmltv` object.
 *
 * A name that has no entry is used unchanged. Maps are used instead of a
 * camelCase function because a lookup is much faster, and because some
 * translations are not a case change (`channel` becomes `channels`).
 */
const xmltvTagTranslations = new Map<string, string>();
const xmltvTagTranslationsReversed = new Map<string, string>();
const xmltvAttributeTranslations = new Map<string, string>();
const xmltvAttributeTranslationsReversed = new Map<string, string>();

/**
 * Adds or modifies a translation for a XMLTV tag
 *
 * @param key A valid Xmltv tag string
 * @param value Your translation
 */
function addTagTranslation(key: XmltvTags, value: string) {
  if (!xmltvTags.includes(key)) {
    throw new Error(`Invalid tag: ${key}`);
  }

  xmltvTagTranslations.set(key, value);
  xmltvTagTranslationsReversed.set(value, key);
}

/**
 * Adds or modifies a translation for a XMLTV attribute
 *
 * @param key A valid Xmltv attribute string
 * @param value Your translation
 */
function addAttributeTranslation(key: XmltvAttributes, value: string) {
  if (!xmltvAttributes.includes(key)) {
    throw new Error(`Invalid attribute: ${key}`);
  }

  xmltvAttributeTranslations.set(key, value);
  xmltvAttributeTranslationsReversed.set(value, key);
}

addTagTranslation('display-name', 'displayName');
addTagTranslation('episode-num', 'episodeNum');
addTagTranslation('last-chance', 'lastChance');
addTagTranslation('orig-language', 'origLanguage');
addTagTranslation('previously-shown', 'previouslyShown');
addTagTranslation('star-rating', 'starRating');
addTagTranslation('sub-title', 'subTitle');
addTagTranslation('channel', 'channels');
addTagTranslation('programme', 'programmes');

addAttributeTranslation('generator-info-name', 'generatorInfoName');
addAttributeTranslation('generator-info-url', 'generatorInfoUrl');
addAttributeTranslation('pdc-start', 'pdcStart');
addAttributeTranslation('vps-start', 'vpsStart');
addAttributeTranslation('source-data-url', 'sourceDataUrl');
addAttributeTranslation('source-info-name', 'sourceInfoName');
addAttributeTranslation('source-info-url', 'sourceInfoUrl');

export {
  xmltvTagTranslations,
  xmltvTagTranslationsReversed,
  xmltvAttributeTranslations,
  xmltvAttributeTranslationsReversed,
  addTagTranslation,
  addAttributeTranslation,
};
