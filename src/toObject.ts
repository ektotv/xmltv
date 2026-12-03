import type { Xmltv, XmltvDom, XmltvDomNode } from './types.ts';
import { xmltvTimestampToUtcDate } from './utils.ts';
import { xmltvAttributeTranslations, xmltvTagTranslations } from './xmltvTranslations.ts';

type XmltvElement = Exclude<XmltvDomNode, string>;

/**
 * Elements that can only be used once wherever they appear, so they are stored as a
 * single value. Every other element is stored as an array.
 *
 * eg <credits> can only be used once in a <programme> element
 * but <actor> can be used multiple times in a <credits> element
 */
const singleUseElements = new Set([
  'credits',
  'date',
  'language',
  'orig-language',
  'length',
  'previously-shown',
  'premiere',
  'last-chance',
  'new',
  'video',
  'audio',
  // Sub-elements of 'video' and 'audio'
  'present',
  'colour',
  'aspect',
  'quality',
  'stereo',
  // Sub-element of 'rating' and 'star-rating'
  'value',
]);

/**
 * Converts the text of an element that never has attributes or child elements.
 * These elements are stored as the value itself instead of `{ _value: ... }`.
 */
const scalarElements: Record<string, (text: string) => unknown> = {
  date: xmltvTimestampToUtcDate,
  present: (text) => text === 'yes',
  colour: (text) => text === 'yes',
  value: (text) => text,
  aspect: (text) => text,
  quality: (text) => text,
  stereo: (text) => text,
};

function convertAttribute(name: string, value: string) {
  switch (name) {
    case 'start':
    case 'stop':
    case 'pdc-start':
    case 'vps-start':
    case 'date':
      return xmltvTimestampToUtcDate(value);
    case 'width':
    case 'height':
    case 'size':
      return Number(value);
    case 'guest':
      return value === 'yes';
    default:
      return value;
  }
}

function convertElement(node: XmltvElement): unknown {
  const { tagName, attributes, children } = node;

  if (tagName === 'new') return true;

  // An empty <premiere/> or <last-chance/> is a flag with no explanation
  if ((tagName === 'premiere' || tagName === 'last-chance') && !attributes && children.length === 0) return true;

  const out: Record<string, unknown> = {};

  for (let i = 0; i < children.length; i++) {
    const child = children[i];

    if (typeof child === 'string') {
      if ('_value' in out) continue;

      if (!attributes && children.length === 1 && tagName in scalarElements) {
        return scalarElements[tagName](child);
      }

      out._value = tagName === 'length' ? Number(child) : child;
      continue;
    }

    const key = xmltvTagTranslations.get(child.tagName) ?? child.tagName;
    const value = convertElement(child);

    if (singleUseElements.has(child.tagName)) {
      out[key] = value;
    } else if (Array.isArray(out[key])) {
      (out[key] as unknown[]).push(value);
    } else {
      out[key] = [value];
    }
  }

  for (const name in attributes) {
    const value = attributes[name];
    out[xmltvAttributeTranslations.get(name) ?? name] = value ? convertAttribute(name, value) : value;
  }

  // The DTD gives <episode-num> a default system
  if (tagName === 'episode-num' && out.system === undefined) out.system = 'onscreen';

  return out;
}

/**
 * Converts an XmltvDom tree to an `Xmltv` object
 *
 * @param dom The XmltvDom tree to convert
 */
export function toObject(dom: XmltvDom): Xmltv {
  for (let i = 0; i < dom.length; i++) {
    const node = dom[i];
    if (typeof node !== 'string' && node.tagName === 'tv') {
      return convertElement(node) as Xmltv;
    }
  }

  return {};
}
