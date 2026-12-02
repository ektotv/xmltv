import { parse } from '@eksml/xml/parser';
import type { XmltvDom } from './types.ts';
import { dateToXmltvUtcTimestamp, xmltvTimestampToUtcDate } from './utils.ts';

// eksml ends its error messages with the 1-based line and column of the error.
const closeTagError = /^Unexpected close tag.* at line (\d+), column (\d+)$/s;

const plainWord = /^[\w-]+$/;

/**
 * Parses an XMLTV string with eksml and returns its tree untouched.
 *
 * Elements without attributes have `attributes: null`, and text keeps its surrounding whitespace.
 */
export function parseRaw(xmltvString: string): XmltvDom {
  try {
    return parse(xmltvString) as XmltvDom;
  } catch (error) {
    const match = error instanceof Error ? closeTagError.exec(error.message) : null;
    if (!match) throw error;

    // Keep the message format this library has always used, where the line is 0-based.
    throw new Error(`Unexpected close tag\nLine: ${Number(match[1]) - 1}\nColumn: ${match[2]}\nChar: >`);
  }
}

/**
 * Parses an XMLTV string into a DOM tree.
 *
 * Text is trimmed, every element has an `attributes` object, and the text of
 * `<date>` elements is rewritten as a full XMLTV timestamp.
 */
export function parser(xmltvString: string): XmltvDom {
  const dom = parseRaw(xmltvString);
  normalise(dom);

  for (let i = 0; i < dom.length; i++) {
    const node = dom[i];
    if (typeof node !== 'string' && node.tagName === '!DOCTYPE') {
      // eksml stores each doctype token as an attribute name. Tokens that are not plain words were quoted.
      let doctype = '!DOCTYPE';
      for (const token in node.attributes) {
        doctype += plainWord.test(token) ? ' ' + token : ' "' + token + '"';
      }
      dom[i] = doctype;
    }
  }

  return dom;
}

function normalise(nodes: XmltvDom) {
  let kept = 0;

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];

    if (typeof node === 'string') {
      const text = node.trim();
      if (text) nodes[kept++] = text;
      continue;
    }

    node.attributes ??= {};

    const children = node.children;
    const text = children[0];
    if (children.length === 1 && typeof text === 'string') {
      // Most elements hold a single piece of text, which is handled here without another function call.
      const trimmed = text.trim();
      if (!trimmed) children.length = 0;
      else children[0] = node.tagName === 'date' ? dateToXmltvUtcTimestamp(xmltvTimestampToUtcDate(trimmed)) : trimmed;
    } else {
      normalise(children);
    }

    nodes[kept++] = node;
  }

  nodes.length = kept;
}
