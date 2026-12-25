/** A name put into a sentence, kept in its own direction: without this, an English title inside Arabic words
 *  throws the punctuation around it to the wrong side. */
export const isolate = (text: string): string => `\u2068${text}\u2069`;
