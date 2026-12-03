import type { Xmltv, XmltvDom, XmltvDomNode } from './types.ts';
import { dateToXmltvUtcTimestamp } from './utils.ts';
import { xmltvAttributes } from './xmltvTagsAttributes.ts';
import { xmltvAttributeTranslationsReversed, xmltvTagTranslationsReversed } from './xmltvTranslations.ts';

const attributeNames = new Set<string>(xmltvAttributes);

// Elements that can be set to `true` or `false`. `false` writes nothing.
const flagElements = new Set(['new', 'premiere', 'lastChance']);

function toText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (value instanceof Date) return dateToXmltvUtcTimestamp(value);
  return String(value);
}

function toNode(tagName: string, value: unknown): XmltvDomNode {
  const attributes: Record<string, string> = {};
  let hasAttributes = false;
  const children: XmltvDomNode[] = [];

  if (tagName === 'new' || (value === true && (tagName === 'premiere' || tagName === 'last-chance'))) {
    // <new/> is always empty, and so is a <premiere/> or <last-chance/> set to `true`
  } else if (typeof value !== 'object' || value === null || value instanceof Date) {
    children.push(toText(value));
  } else {
    const object = value as Record<string, unknown>;

    for (const key in object) {
      const child = object[key];
      if (child === undefined || child === null || (flagElements.has(key) && !child)) continue;

      if (key === '_value') {
        children.push(toText(child));
        continue;
      }

      const childTagName = xmltvTagTranslationsReversed.get(key) ?? key;

      if (Array.isArray(child)) {
        for (let i = 0; i < child.length; i++) {
          children.push(toNode(childTagName, child[i]));
        }
        continue;
      }

      const attributeName = xmltvAttributeTranslationsReversed.get(key) ?? key;

      // `date` and `guest` are attributes on some elements and child elements on others.
      const isChildElement = (tagName === 'programme' && key === 'date') || (tagName === 'credits' && key === 'guest');

      if (
        !isChildElement &&
        (child instanceof Date || (typeof child !== 'object' && attributeNames.has(attributeName)))
      ) {
        attributes[attributeName] = toText(child);
        hasAttributes = true;
      } else {
        children.push(toNode(childTagName, child));
      }
    }
  }

  // The DTD gives <episode-num> a default system
  if (tagName === 'episode-num' && attributes.system === undefined) {
    attributes.system = 'onscreen';
    hasAttributes = true;
  }

  // Elements without attributes have `attributes: null`, the same as a parsed tree
  return { tagName, attributes: hasAttributes ? attributes : null, children };
}

/**
 * Converts an `Xmltv` object to a DOM tree
 *
 * @param xmltv The `Xmltv` object to convert
 * @returns The DOM tree, which holds a single `<tv>` node
 */
export function objectToDom(xmltv: Xmltv): XmltvDom {
  return [toNode('tv', xmltv)];
}
