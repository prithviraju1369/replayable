// Payment details for tests, for dynamic placeholders (lib/placeholderFormat.js).
//
// Card numbers: ONLY the numbers payment providers publish for their test modes. Never another number
// that passes the card check: a made-up one could be somebody's card. Source: Stripe's testing page
// (https://docs.stripe.com/testing, "Cards by brand" and "Declined payments"), as of 2026-12. The
// same numbers are accepted as test cards by most other providers' sandboxes. Stripe publishes a
// declined number for Visa only (4000 0000 0000 0002, "generic decline").
//
// IBANs: correctly formed, with the right check numbers (the IBAN's own, and the country's account
// check where it has one: France's RIB key, Spain's two control digits, Italy's CIN, the Dutch 11 test).
// None of these countries keeps a bank code for tests, so the bank part is the one in the example
// IBAN of SWIFT's IBAN Registry for that country (a documentation example, recognised as such); the
// account number is random.
import { randomInt } from 'node:crypto';

export const CARD_BRANDS = Object.freeze(['visa', 'mastercard', 'amex', 'discover']);
export const CARD_OUTCOMES = Object.freeze(['success', 'declined']);
const CARDS = Object.freeze({
  success: { visa: '4242 4242 4242 4242', mastercard: '5555 5555 5555 4444', amex: '3782 822463 10005', discover: '6011 1111 1111 1117' },
  declined: { visa: '4000 0000 0000 0002' },
});
/** The published test number of `brand` that gives `outcome`, or null when none is published. */
export function testCard(brand = 'visa', outcome = 'success') {
  return CARDS[outcome]?.[brand] ?? null;
}

export const IBAN_COUNTRIES = Object.freeze([
  { code: 'DE', label: 'Germany' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'FR', label: 'France' },
  { code: 'NL', label: 'Netherlands' },
  { code: 'ES', label: 'Spain' },
  { code: 'IT', label: 'Italy' },
].map(Object.freeze));
export const IBAN_COUNTRY_CODES = Object.freeze(IBAN_COUNTRIES.map((c) => c.code));

const digits = (n, random) => Array.from({ length: n }, () => String(random(0, 10))).join('');
// A=10 … Z=35, as the IBAN check counts letters.
const asNumber = (s) => s.toUpperCase().replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
function mod97(numeric) {
  let r = 0;
  for (const ch of numeric) r = (r * 10 + Number(ch)) % 97;
  return r;
}
/** The two check digits of an IBAN of `country` with `bban`. */
export function ibanCheck(country, bban) {
  return String(98 - mod97(asNumber(`${bban}${country}00`))).padStart(2, '0');
}
/** Whether `iban` (spaces allowed) has the right check digits. */
export function ibanValid(iban) {
  const s = String(iban).replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s)) return false;
  return mod97(asNumber(`${s.slice(4)}${s.slice(0, 4)}`)) === 1;
}

// France: the RIB key over bank, branch and account (letters of the account as digits: A–I 1–9, J–R 1–9, S–Z 2–9).
export function ribKey(bank, branch, account) {
  const acc = account.toUpperCase().replace(/[A-Z]/g, (c) => {
    const i = c.charCodeAt(0) - 65;
    return String(i < 9 ? i + 1 : i < 18 ? i - 8 : i - 16);
  });
  const r = (89 * (Number(bank) % 97) + 15 * (Number(branch) % 97) + 3 * (Number(acc) % 97)) % 97;
  return String(97 - r).padStart(2, '0');
}
// Spain: one control digit over "00" + bank + branch, one over the account.
const ES_WEIGHTS = [1, 2, 4, 8, 5, 10, 9, 7, 3, 6];
function esDigit(ten) {
  const sum = [...ten].reduce((s, ch, i) => s + Number(ch) * ES_WEIGHTS[i], 0);
  const d = 11 - (sum % 11);
  return String(d === 11 ? 0 : d === 10 ? 1 : d);
}
export const esControl = (bank, branch, account) => `${esDigit(`00${bank}${branch}`)}${esDigit(account)}`;
// Italy: the CIN letter over ABI + CAB + account.
const IT_ODD = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23];
export function itCin(abi, cab, account) {
  const s = `${abi}${cab}${account}`.toUpperCase();
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    const v = /\d/.test(s[i]) ? Number(s[i]) : s.charCodeAt(i) - 65;
    sum += i % 2 === 0 ? IT_ODD[v] : v;
  }
  return String.fromCharCode(65 + (sum % 26));
}
// The Netherlands: ten digits whose weighted sum (10 … 1) is a multiple of 11.
function nlAccount(random) {
  for (;;) {
    const first = digits(9, random);
    const partial = [...first].reduce((s, ch, i) => s + Number(ch) * (10 - i), 0);
    const last = (11 - (partial % 11)) % 11;
    if (last < 10) return `${first}${last}`;
  }
}

function bbanOf(country, random) {
  switch (country) {
    case 'GB': return `NWBK601613${digits(8, random)}`;
    case 'FR': { const account = digits(11, random); return `2004101005${account}${ribKey('20041', '01005', account)}`; }
    case 'NL': return `ABNA${nlAccount(random)}`;
    case 'ES': { const account = digits(10, random); return `21000418${esControl('2100', '0418', account)}${account}`; }
    case 'IT': { const account = digits(12, random); return `${itCin('05428', '11101', account)}0542811101${account}`; }
    default: return `37040044${digits(10, random)}`;     // DE
  }
}
/** A correctly formed IBAN of `country`, written in groups of four. */
export function makeIban(country = 'DE', random = randomInt) {
  const c = IBAN_COUNTRY_CODES.includes(country) ? country : 'DE';
  const bban = bbanOf(c, random);
  return `${c}${ibanCheck(c, bban)}${bban}`.replace(/(.{4})(?=.)/g, '$1 ');
}
