// Complex instructions, written the way a person writes them: one long sentence, several
// goals, facts that are implied, ordinals, things left unsaid. For a REAL model only (there
// is no script for these). The first ten run on the benchmark site and are judged by the
// values the end page received; the last three run on public practice sites that welcome
// automation and are judged by where the run ended and which checks it recorded.
import { stay } from './tasks.mjs';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// A second stay, so nothing can be learned by heart: the 20th to the 23rd, two months ahead.
function later(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth() + 2, 20);
  const pad = (n) => String(n).padStart(2, '0');
  return { in: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-20`, out: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-23`, mon: MONTHS[d.getMonth()] };
}
const mon = (now) => stay(now).words.slice(0, 3).toLowerCase();
const family = (now) => ({ dest: 'New York JFK Airport', in: stay(now).in, out: stay(now).out, rooms: '2', adults: '2', children: '2', ages: '3,5', points: '1' });
const results = (values) => (now) => ({ path: '/results', values: values(now) });

export const COMPLEX = [
  { id: 'c1-hotel-a', path: '/hotel-a', expect: results(family),
    instruction: (now) => `Search for New york and select 2nd value from auto complete, pick ${mon(now)} 12-14 as check in and check out for my family of 4 with 2 room and my kids are 3 & 5 using points` },
  { id: 'c2-hotel-b', path: '/hotel-b', expect: results(family),
    instruction: (now) => `find lodging in new york, take the second suggestion, ${mon(now)} 12 to 14, we are 2 adults and 2 children aged 3 and 5 in 2 rooms, pay with reward points and show the places` },
  { id: 'c3-hotel-aria', path: '/hotel-aria', expect: results(family),
    instruction: (now) => `Reserve at the 2nd suggestion for New york from the 12th to the 14th of ${mon(now)}, family of 4 in 2 rooms, kids are 3 & 5, use my points and search` },
  { id: 'c4-hotel-native', path: '/hotel-native', expect: results(family),
    instruction: (now) => `book the JFK airport one for 2 nights from ${mon(now)} 12, 2 rooms, family of four with kids of 3 and 5, redeem the loyalty points and search rooms` },
  { id: 'c5-hotel-a-other', path: '/hotel-a', expect: results((now) => ({ dest: 'Boston, MA', in: later(now).in, out: later(now).out, rooms: '1', adults: '3', children: '1', ages: '7', points: '0' })),
    instruction: (now) => `search boston and take the first suggestion, ${later(now).mon} 20-23, one room for 3 adults and a 7 year old, no points, then find stays` },
  { id: 'c6-hotel-b-other', path: '/hotel-b', expect: results((now) => ({ dest: 'New Orleans, LA', in: later(now).in, out: later(now).out, rooms: '1', adults: '2', children: '0', ages: '', points: '1' })),
    instruction: (now) => `lodging in new orleans for the two of us, no kids, one room, checking in ${later(now).mon} 20 and out 3 nights later, with reward points, show places to stay` },
  { id: 'c7-shop', path: '/shop', expect: () => ({ path: '/shop/done', values: { size: 'M', qty: '3', coupon: 'SAVE10', min: '20', max: '150' } }),
    instruction: () => 'only show prices between 20 and 150, I want the jacket in medium, 3 of them, use the coupon save10 and check out' },
  { id: 'c8-shop-other', path: '/shop', expect: () => ({ path: '/shop/done', values: { size: 'XL', qty: '5', coupon: '', min: '0', max: '100' } }),
    instruction: () => 'nothing over 100, the largest size, five pieces, I have no coupon, check out' },
  { id: 'c9-settings', path: '/settings', expect: () => ({ path: '/settings/saved', values: { email: '1', digest: '0', start: '07:30', end: '22:30', topics: 'Billing,Security' } }),
    instruction: () => 'switch email alerts on and the weekly digest off, quiet hours from half past seven in the morning until 22:30, subscribe me to billing and security and save' },
  { id: 'c10-settings-other', path: '/settings', expect: () => ({ path: '/settings/saved', values: { email: '0', digest: '1', start: '23:45', end: '06:15', topics: 'Tips' } }),
    instruction: () => 'quiet hours should start at quarter to midnight and end at 6:15 in the morning, the only topic I want is tips, leave everything else as it is and save' },

  // Public practice sites. Sign-in values are the sites' own published demo values.
  { id: 'r1-saucedemo', url: 'https://www.saucedemo.com/', variables: { LOGIN_USER: 'standard_user', LOGIN_PASSWORD: 'secret_sauce' },
    instruction: () => 'sign in with {{LOGIN_USER}} and {{LOGIN_PASSWORD}}, sort by price high to low, add the two cheapest items, remove the dearer one in the cart, check out as Ada Lovelace 12345 and confirm the total',
    judge: ({ lastUrl, actions }) => [[/checkout-(step-two|complete)/.test(lastUrl), `ended on ${lastUrl}`], [actions.some(a => /^assert-text/.test(a.actionType) && /8\.63/.test(String(a.value))), 'no recorded check names the total 8.63 (one item at 7.99 plus tax)']] },
  { id: 'r2-the-internet', url: 'https://the-internet.herokuapp.com/', variables: { LOGIN_USER: 'tomsmith', LOGIN_PASSWORD: 'SuperSecretPassword!' },
    instruction: () => 'open the Dropdown page and choose the 2nd option, go back and open Checkboxes, make sure the first box is ticked and the second is not, then go to the Form Authentication page, log in with {{LOGIN_USER}} and {{LOGIN_PASSWORD}} and check that the secure area message is shown',
    judge: ({ lastUrl, actions }) => [[/\/secure/.test(lastUrl), `ended on ${lastUrl}`], [actions.some(a => a.actionType === 'select' || (a.actionType === 'click' && /option/i.test(String(a.locatorValues?.[0])))), 'no option was chosen in the dropdown'],
      [actions.some(a => /^assert-/.test(a.actionType)), 'no check was recorded for the secure area message']] },
  { id: 'r3-demoqa-form', url: 'https://demoqa.com/automation-practice-form',
    instruction: () => 'fill the student form for Ada Lovelace, ada@example.com, female, mobile 9876543210, born on 10 Dec 1990, hobbies reading and music, address 12 Analytical St, then submit and check that the thanks message appears',
    judge: ({ actions }) => [[actions.some(a => /^assert-/.test(a.actionType) && /thanks/i.test(String(a.value))), 'no recorded check for the thanks message']] },
];

// → { pass, why } for a task of this set.
export function judgeComplex(task, { ends, lastUrl, actions, now }) {
  if (task.judge) { const failed = task.judge({ lastUrl: lastUrl || '', actions }).filter(([ok]) => !ok).map(([, why]) => why); return { pass: !failed.length, why: failed.join('; ') }; }
  const want = task.expect(now);
  const got = [...ends].reverse().find(e => e.path === want.path);
  if (!got) return { pass: false, why: `the end page ${want.path} was never opened` };
  const wrong = Object.entries(want.values).filter(([k, v]) => String(got.values[k] ?? '') !== v).map(([k, v]) => `${k}: wanted ${v || '(empty)'}, got ${got.values[k] || '(empty)'}`);
  return { pass: !wrong.length, why: wrong.join('; ') };
}
