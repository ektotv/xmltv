/**
 * The lists of values the XMLTV DTD gives for attributes. The parser leaves out another
 * value, and the writer skips the item that has one.
 */

export const LENGTH_UNITS: readonly string[] = ['seconds', 'minutes', 'hours'];
export const SUBTITLES_TYPES: readonly string[] = ['teletext', 'onscreen', 'deaf-signed'];
export const REVIEW_TYPES: readonly string[] = ['text', 'url'];
export const IMAGE_TYPES: readonly string[] = ['poster', 'backdrop', 'still', 'person', 'character'];
export const IMAGE_SIZES: readonly number[] = [1, 2, 3];
// The DTD allows P and L. The type also allows lower case, which the writer writes in
// upper case.
export const IMAGE_ORIENTATIONS: readonly string[] = ['P', 'L', 'p', 'l'];
