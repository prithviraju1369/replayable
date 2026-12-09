// Made-up text and passwords for dynamic placeholders (lib/placeholderFormat.js).
//   text      words or an exact number of characters, in a style: plain words, letters, letters and
//             digits, with the symbols forms trip on, other alphabets, emoji, or spaces around it.
//             "characters" counts what a person counts: an emoji or 中 is one character (one code point;
//             only emoji that are one code point are used, so no joined emoji are split).
//   password  of a length, from the kinds of characters chosen, each of them at least once.
// `random(min, max)` gives a whole number from min to max - 1 (crypto's randomInt; fixed in tests).
import { randomInt } from 'node:crypto';

export const TEXT_MODES = Object.freeze(['words', 'characters']);
export const TEXT_STYLES = Object.freeze(['sentence', 'letters', 'letters_digits', 'with_symbols', 'unicode', 'emoji', 'spaces_around']);
export const TEXT_MOST = Object.freeze({ words: 200, characters: 5000 });

const WORDS = `lorem ipsum dolor sit amet the quick brown fox jumps over a lazy dog under bright morning sky with
  small green garden near old stone house where people walk talk read write and rest every day after long
  work some bring fresh bread others carry warm tea while children play by quiet river until evening light fades`
  .trim().split(/\s+/);
export const SYMBOLS = [...'!@#$%&*\'"<>'];
const UNICODE_WORDS = ['café', 'über', 'straße', 'garçon', '中文', 'العربية', 'naïve', 'jalapeño', 'smörgåsbord', 'façade', 'Ελληνικά', 'Привет'];
const UNICODE_CHARS = ['é', 'ü', 'ß', 'ç', '中', '文', 'ع', 'ر', 'ب', 'ñ', 'ø', 'å'];
// One code point each (no joiners, no variation selectors).
const EMOJI = ['😀', '😁', '😂', '🙂', '😎', '🎉', '🚀', '🔥', '🌟', '🍕', '🐱', '🐶', '👍', '👋', '💡', '📦', '🎈', '🌈', '🍀', '⚽'];
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const UPPER = LOWER.toUpperCase();
const DIGITS = '0123456789';

const pick = (list, random) => list[random(0, list.length)];
const run = (pool, n, random) => Array.from({ length: n }, () => pick(pool, random));
const capital = (w) => w.charAt(0).toUpperCase() + w.slice(1);

// `count` characters (code points) of `pool`, with each of `must` put in once where there is room,
// at places of its own.
function charactersWith(pool, count, must, random) {
  const out = run(pool, count, random);
  const places = Array.from({ length: count }, (_, i) => i);
  for (const ch of must.slice(0, count)) {
    const at = places.splice(random(0, places.length), 1)[0];
    out[at] = ch;
  }
  return out;
}
// A plain sentence of exactly `count` characters: capital first, never a space at either end.
function sentenceCharacters(count, random) {
  if (count <= 0) return [];
  let text = capital(pick(WORDS, random));
  while ([...text].length < count + 1) text += ` ${pick(WORDS, random)}`;
  const out = [...text].slice(0, count);
  if (out[out.length - 1] === ' ') out[out.length - 1] = pick(LOWER, random);
  return out;
}

function words(style, count, random) {
  const plain = () => pick(WORDS, random);
  const letters = (set) => run(set, random(3, 9), random).join('');
  const list = [];
  for (let i = 0; i < count; i++) {
    switch (style) {
      case 'letters': list.push(letters(LOWER + UPPER)); break;
      case 'letters_digits': list.push(letters(LOWER + UPPER + DIGITS)); break;
      case 'with_symbols': list.push(`${plain()}${pick(SYMBOLS, random)}`); break;
      case 'unicode': list.push(i % 2 === 0 ? pick(UNICODE_WORDS, random) : plain()); break;
      case 'emoji': list.push(i % 2 === 0 ? plain() : pick(EMOJI, random)); break;
      default: list.push(plain());
    }
  }
  if (style === 'emoji' && count === 1) list[0] = pick(EMOJI, random);
  if (style === 'sentence' || style === 'spaces_around') {
    list[0] = capital(list[0]);
    list[list.length - 1] += '.';
  }
  const text = list.join(' ');
  return style === 'spaces_around' ? ` ${text} ` : text;
}

function characters(style, count, random) {
  switch (style) {
    case 'letters': return run(LOWER + UPPER, count, random).join('');
    case 'letters_digits': return run(LOWER + UPPER + DIGITS, count, random).join('');
    case 'with_symbols': return charactersWith([...LOWER, ...UPPER, ...DIGITS, ...SYMBOLS], count, SYMBOLS, random).join('');
    case 'unicode': return charactersWith([...LOWER, ...UNICODE_CHARS], count, ['é', 'ü', 'ß', 'ç', '中', '文', 'ع'], random).join('');
    case 'emoji': return charactersWith([...LOWER, ...EMOJI], count, Array.from({ length: Math.max(1, Math.floor(count / 3)) }, () => pick(EMOJI, random)), random).join('');
    case 'spaces_around':
      if (count <= 2) return ' '.repeat(count);
      return ` ${sentenceCharacters(count - 2, random).join('')} `;
    default: return sentenceCharacters(count, random).join('');
  }
}

/** Text as a placeholder of kind `text` makes it ({ mode, count, style }, cleaned). */
export function makeText({ mode = 'words', count = 5, style = 'sentence' } = {}, random = randomInt) {
  return mode === 'characters' ? characters(style, count, random) : words(style, count, random);
}

export const PASSWORD_CLASSES = Object.freeze({ upper: UPPER, lower: LOWER, digits: DIGITS, symbols: '!@#$%^&*-_=+?' });
/** A password of `length` from the chosen classes, each at least once, in a random order. */
export function makePassword({ length = 16, upper = true, lower = true, digits = true, symbols = true } = {}, random = randomInt) {
  const chosen = Object.entries({ upper, lower, digits, symbols }).filter(([, on]) => on).map(([k]) => PASSWORD_CLASSES[k]);
  const pool = chosen.join('');
  const out = [...chosen.map((set) => pick(set, random)), ...run(pool, Math.max(0, length - chosen.length), random)];
  for (let i = out.length - 1; i > 0; i--) {
    const j = random(0, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join('');
}
