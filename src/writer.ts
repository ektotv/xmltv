import { write } from '@eksml/xml/writer';
import type { XmltvDom, XmltvDomNode } from './types.ts';

const writeOptions = {
  selfClosingTags: ['new', 'icon', 'previously-shown'],
  // Encode characters such as & and < in text and attribute values
  entities: true,
};

const defaultDeclaration: XmltvDomNode = {
  tagName: '?xml',
  attributes: { version: '1.0', encoding: 'UTF-8' },
  children: [],
};

// Eksml stores each doctype token as an attribute name with no value
const defaultDoctype: XmltvDomNode = {
  tagName: '!DOCTYPE',
  attributes: { 'tv': null, 'SYSTEM': null, 'xmltv.dtd': null },
  children: [],
};

/**
 * Writes a DOM tree to an XMLTV string
 *
 * The XML declaration and the doctype are added when the tree does not have them.
 */
export function writer(xmltvDom: XmltvDom): string {
  let declaration = defaultDeclaration;
  let doctype = defaultDoctype;
  const body: XmltvDom = [];

  for (let i = 0; i < xmltvDom.length; i++) {
    const node = xmltvDom[i];

    if (typeof node !== 'string' && node.tagName === '?xml') declaration = node;
    else if (typeof node !== 'string' && node.tagName === '!DOCTYPE') doctype = node;
    else body.push(node);
  }

  return write([declaration, doctype, ...body], writeOptions);
}
