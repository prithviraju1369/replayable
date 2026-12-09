// The benchmark's tasks: for each a page of site.mjs, the instruction a person would write,
// the end state that counts as done (the values the end page received), and a SCRIPT: what a
// sensible model would answer turn by turn, used to drive the loop without a model. The
// script is written against the planner's own input (elements, observation), so it also
// proves that input says enough to act on.
const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Three months ahead, the 12th to the 14th: every calendar needs a month change.
export function stay(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth() + 3, 12);
  const iso = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  const out = new Date(d.getFullYear(), d.getMonth(), 14);
  return { in: iso(d), out: iso(out), words: `${MONTHS[d.getMonth()]} 12-14` };
}

// Picks from the planner's input.
const find = (input, what, { control = true } = {}) => {
  const hit = input.elements.find((e) => (!control || e.kind !== 'content') && (what instanceof RegExp ? what.test(e.text || '') : (e.text || '').toLowerCase().includes(String(what).toLowerCase())));
  if (!hit) throw new Error(`the script expected an element "${what}" in: ${input.elements.map(e => e.text).filter(Boolean).slice(0, 40).join(' | ')}`);
  return hit.index;
};
const click = (what) => (i) => ({ type: 'click', element_index: find(i, what) });
const fill = (what, value) => (i) => ({ type: 'fill', element_index: find(i, what), value });
const check = (what, on = true) => (i) => ({ type: 'check', element_index: find(i, what), value: String(on) });
const counter = (label, value) => () => ({ type: 'set-counter', label, value: String(value) });
const option = (o) => () => ({ type: 'choose-option', ...o });
const pickFrom = (what, value) => (i) => ({ type: 'choose-option', element_index: find(i, what), value });
const close = () => ({ type: 'dismiss-layer' });

const HOTEL_EXPECT = (now) => ({ path: '/results', values: { dest: 'New York JFK Airport', in: stay(now).in, out: stay(now).out, rooms: '2', adults: '2', children: '2', ages: '3,5', points: '1' } });
const HOTEL_WORDS = (now) => `Search for New york and select the 2nd value from the suggestions, pick ${stay(now).words} as check in and check out for my family of 4 with 2 rooms, my kids are 3 and 5, using points, then search`;
const hotelGoals = (now, { dest = 'destination', points = 'points' } = {}) => [
  { text: 'Destination = the 2nd suggestion for "New york"', check: { type: 'value', label: dest, equals: 'New York' } },
  { text: `Dates = ${stay(now).in} to ${stay(now).out}`, check: { type: 'dates', dates: [stay(now).in, stay(now).out] } },
  { text: 'Rooms = 2', check: { type: 'value', label: 'rooms', equals: '2' } },
  { text: 'Adults = 2 (a family of 4 with two children)', check: { type: 'value', label: 'adults', equals: '2' }, assumed: 'A family of 4 with two children means 2 adults.' },
  { text: 'Children = 2', check: { type: 'value', label: 'children', equals: '2' } },
  { text: 'Child ages = 3 and 5', check: { type: 'value', label: 'child age', equals: ['3', '5'] } },
  { text: 'Use points = on', check: { type: 'checked', label: points, equals: true } },
  { text: 'The search was submitted', check: { type: 'url-contains', value: '/results' } },
];

export const TASKS = [
  { id: 'hotel-a', path: '/hotel-a', instruction: HOTEL_WORDS, expect: HOTEL_EXPECT, goals: (now) => hotelGoals(now, { points: 'use points' }),
    script: (now) => [fill('Destination', 'New york'), option({ position: 2 }), click(/^Dates/), () => ({ type: 'pick-date-range', value: stay(now).in, end_value: stay(now).out }),
      click(/Room.*Guest/), counter('Rooms', 2), counter('Adults', 2), counter('Children', 2), counter('Child 1 age', 3), counter('Child 2 age', 5), close, check('Use points'), click('Find stays')] },
  { id: 'hotel-b', path: '/hotel-b', instruction: HOTEL_WORDS, expect: HOTEL_EXPECT, goals: (now) => hotelGoals(now, { dest: 'going to', points: 'reward points' }),
    script: (now) => [fill('Going to', 'New york'), option({ position: 2 }), click('Check-in'), () => ({ type: 'pick-date-range', value: stay(now).in, end_value: stay(now).out }), close,
      click('Travellers'), counter('Rooms', 2), counter('Adults', 2), counter('Children', 2), counter('Age of child 1', 3), counter('Age of child 2', 5), close, check('reward points'), click('Show places')] },
  { id: 'hotel-native', path: '/hotel-native', expect: HOTEL_EXPECT,
    instruction: (now) => `Book for New York JFK Airport, arriving ${stay(now).words.replace('-14', '')} and leaving on the 14th, 2 rooms for my family of 4, my kids are 3 and 5, redeem points, then search`,
    goals: (now) => [{ text: 'City = New York JFK Airport', check: { type: 'value', label: 'city', equals: 'New York JFK Airport' } }, { text: `Arrival = ${stay(now).in}`, check: { type: 'value', label: 'arrival', equals: stay(now).in } }, { text: `Departure = ${stay(now).out}`, check: { type: 'value', label: 'departure', equals: stay(now).out } },
      ...hotelGoals(now, { points: 'points' }).slice(2, 5), { text: 'Child ages = 3 and 5', check: { type: 'value', label: 'age of child', equals: ['3', '5'] } }, ...hotelGoals(now, { points: 'loyalty points' }).slice(6)],
    script: (now) => [pickFrom('City', 'New York JFK Airport'), (i) => ({ type: 'pick-date', element_index: find(i, 'Arrival'), value: stay(now).in }), (i) => ({ type: 'pick-date', element_index: find(i, 'Departure'), value: stay(now).out }),
      counter('Rooms', 2), counter('Adults', 2), counter('Children', 2), pickFrom('Age of child 1', '3 years'), pickFrom('Age of child 2', '5 years'), check('loyalty points'), click('Search rooms')] },
  { id: 'hotel-aria', path: '/hotel-aria', instruction: HOTEL_WORDS, expect: HOTEL_EXPECT, goals: (now) => hotelGoals(now, { dest: 'location', points: 'points balance' }),
    script: (now) => [fill('Location', 'New york'), option({ position: 2 }), click(/^Stay/), () => ({ type: 'pick-date-range', value: stay(now).in, end_value: stay(now).out }),
      click(/^Occupancy/), counter('Rooms', 2), counter('Adults', 2), counter('Children', 2), counter('Child 1 age', 3), counter('Child 2 age', 5), close, click('points balance'), click(/^Search$/)] },
  { id: 'shop', path: '/shop', expect: () => ({ path: '/shop/done', values: { size: 'M', qty: '3', coupon: 'SAVE10', min: '20', max: '150' } }),
    instruction: () => 'Show prices from 20 to 150, choose size M, quantity 3, apply the coupon SAVE10 and check out',
    goals: () => [{ text: 'Lowest price = 20', check: { type: 'value', label: 'lowest price', equals: '20' } }, { text: 'Highest price = 150', check: { type: 'value', label: 'highest price', equals: '150' } }, { text: 'Size = M', check: { type: 'judge' } },
      { text: 'Quantity = 3', check: { type: 'value', label: 'quantity', equals: '3' } }, { text: 'Coupon SAVE10 is applied', check: { type: 'text-visible', value: 'Coupon applied' } }, { text: 'Checked out', check: { type: 'url-contains', value: '/shop/done' } }],
    script: () => [counter('Highest price', 150), counter('Lowest price', 20), click(/^Choose$/), option({ value: 'M' }), (i) => ({ ...counter('Quantity', 3)(), items_done: [3] }), click('Have a coupon'), fill('Coupon code', 'SAVE10'), click('Apply coupon'), click('Check out')] },
  { id: 'settings', path: '/settings', expect: () => ({ path: '/settings/saved', values: { email: '1', digest: '0', start: '07:30', end: '22:30', topics: 'Billing,Security' } }),
    instruction: () => 'Turn on email alerts, turn off the weekly digest, set quiet hours from 7:30 to 22:30, subscribe to the Billing and Security topics, and save',
    goals: () => [{ text: 'Email alerts = on', check: { type: 'checked', label: 'email alerts', equals: true } }, { text: 'Weekly digest = off', check: { type: 'checked', label: 'weekly digest', equals: false } },
      { text: 'Quiet hours start = 07:30', check: { type: 'value', label: 'hour', equals: '7' } }, { text: 'Quiet hours start minute = 30', check: { type: 'value', label: 'minute', equals: '30' } }, { text: 'Quiet hours end = 22:30', check: { type: 'value', label: 'quiet hours end', equals: '22:30' } },
      { text: 'Topics = Billing and Security', check: { type: 'judge' } }, { text: 'Saved', check: { type: 'url-contains', value: '/settings/saved' } }],
    script: () => [click('Email alerts'), check('Weekly digest', false), counter('Hour', 7), counter('Minute', 30), fill('Quiet hours end', '22:30'), click('Add topics'), option({ value: 'Billing' }), (i) => ({ ...option({ value: 'Security' })(), }), (i) => ({ ...click('Save settings')(i), items_done: [6] })] },
];

// A stand-in for the model that answers from a task's script. Counts what a run asks.
export function scriptedPlanner(task, { now = new Date(), guided = true } = {}) {
  const turns = task.script(now);
  const stats = { plans: 0, goals: 0, validations: 0, inputs: [] };
  const planner = {
    stats,
    async plan(input) {
      stats.plans += 1; stats.inputs.push(input);
      const fn = turns[Math.min(stats.plans, turns.length) - 1];
      const { items_done, ...action } = fn(input);
      return { reasoning: 'scripted', plan: `step ${stats.plans}`, action, done: stats.plans >= turns.length, hitl_required: false, hitl_reason: null, ...(items_done ? { items_done } : {}), tokens: 0 };
    },
    async validate() { stats.validations += 1; return { success: true, observation: 'looks done', tokens: 0 }; },
  };
  if (guided) planner.goals = async () => { stats.goals += 1; return { items: task.goals(now), questions: [], tokens: 0 }; };
  return planner;
}

// Did a run end where the task says? → { pass, why }
export function verdict(task, ends, now = new Date()) {
  const want = task.expect(now);
  const got = [...ends].reverse().find(e => e.path === want.path);
  if (!got) return { pass: false, why: `the end page ${want.path} was never opened` };
  const wrong = Object.entries(want.values).filter(([k, v]) => String(got.values[k] ?? '') !== v).map(([k, v]) => `${k}: wanted ${v}, got ${got.values[k] ?? '(nothing)'}`);
  return { pass: wrong.length === 0, why: wrong.join('; ') };
}
