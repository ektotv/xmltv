import type { Xmltv, XmltvDom, XmltvDomNode } from './types.ts';
import { dateToXmltvUtcTimestamp } from './utils.ts';
import { xmltvAttributes } from './xmltvTagsAttributes.ts';
import { xmltvAttributeTranslationsReversed, xmltvTagTranslationsReversed } from './xmltvTranslations.ts';

const attributeNames = new Set<string>(xmltvAttributes);

function toText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (value instanceof Date) return dateToXmltvUtcTimestamp(value);
  return String(value);
}

function toNode(tagName: string, value: unknown): XmltvDomNode {
  const attributes: Record<string, string> = {};
  const children: XmltvDomNode[] = [];

  if (tagName === 'new') {
    // <new /> is always empty
  } else if (typeof value !== 'object' || value === null || value instanceof Date) {
    children.push(toText(value));
  } else {
    const object = value as Record<string, unknown>;

    for (const key in object) {
      const child = object[key];
      if (child === undefined || child === null || (key === 'new' && !child)) continue;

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
      } else {
        children.push(toNode(childTagName, child));
      }
    }
  }

  return { tagName, attributes, children };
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
