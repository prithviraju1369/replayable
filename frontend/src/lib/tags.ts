// One spelling of a tag wherever it is typed: lower case, spaces as hyphens, at most 40 letters.
export const TAG_MAX = 40;
export const cleanTag = (text: string): string => Array.from(text.trim().toLowerCase().replace(/\s+/g, '-')).slice(0, TAG_MAX).join('');
