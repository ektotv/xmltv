import type { XmltvDom, XmltvDomNode } from './types.ts';

const selfClosingElements = new Set(['new', 'icon', 'previously-shown']);

/**
 * Writes a DOM tree to an XMLTV string
 *
 * The XML declaration and the doctype are added when the tree does not have them.
 */
export function writer(xmltvDom: XmltvDom): string {
  let out = '';
  let hasDeclaration = false;
  let hasDoctype = false;

  function writeNode(node: XmltvDomNode) {
    if (typeof node === 'string') {
      out += node.trim();
      return;
    }

    const { tagName, attributes, children } = node;
    out += '<' + tagName;

    for (const name in attributes) {
      let value = attributes[name];
      if (typeof value === 'boolean') value = value ? 'yes' : 'no';
      value = String(value).trim();

      out += value.indexOf('"') === -1 ? ' ' + name + '="' + value + '"' : ' ' + name + "='" + value + "'";
    }

    if (tagName.charCodeAt(0) === 63 /* ? */) {
      out += '?>';
    } else if (selfClosingElements.has(tagName)) {
      out += '/>';
    } else {
      out += '>';
      for (let i = 0; i < children.length; i++) {
        writeNode(children[i]);
      }
      out += '</' + tagName + '>';
    }
  }

  for (let i = 0; i < xmltvDom.length; i++) {
    const node = xmltvDom[i];

    if (typeof node === 'string' && node.includes('!DOCTYPE')) {
      hasDoctype = true;
      out += '<' + node.trim() + '>';
      continue;
    }

    if (typeof node !== 'string' && node.tagName === '?xml') hasDeclaration = true;
    writeNode(node);
  }

  return (
    (hasDeclaration ? '' : '<?xml version="1.0" encoding="UTF-8"?>') +
    (hasDoctype ? '' : '<!DOCTYPE tv SYSTEM "xmltv.dtd">') +
    out
  );
}
