/** A name as the console takes it, never code (runner engine/browserSteps.js pageValueParts). */
const PAGE_VALUE = /^[\p{L}_$][\p{L}\p{N}_$]*(?:\.(?:[\p{L}_$][\p{L}\p{N}_$]*|\d+)|\[(?:\d+|\*|"[^"\\]*"|'[^'\\]*')\])*$/u;
export const isPageValueName = (name: string) => name.length <= 300 && (name.includes('{{') || PAGE_VALUE.test(name));
