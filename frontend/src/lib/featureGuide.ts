// Everything a person can do with a test, and how: what the recorder records by itself,
// the checks added while recording, the steps added on the test's page, the same test
// with other data, running and reading. ONE list, shown in the dashboard (/guide) and
// written out as a document (scripts/print-feature-guide.mjs), so people can see what a test can do.
//
// The names are the product's own labels: featureGuide.test.ts fails when an entry of the
// recorder's "+ Add check" menu or of the dashboard's "Add step" list is missing here or
// is named differently, so this page cannot drift from what people see.

export interface GuideItem {
  /** the label a person sees in the product */
  name: string;
  /** what it does or checks, in one sentence */
  does: string;
  /** how to do it, as short steps */
  how: string[];
  /** a sentence a test could hold */
  example?: string;
  /** what else it offers, or what to know */
  more?: string;
  /** a step for a developer or a technical tester: the guide lists it under "Advanced steps" */
  advanced?: boolean;
  /** a link shown under the entry: `to` a page of the dashboard, or 'download' for the desktop app */
  link?: { label: string; to: string };
}
export interface GuideSection {
  id: string;
  title: string;
  /** where in the product this is done */
  where: string;
  intro: string;
  items: GuideItem[];
}

/** One of the first tests a person records: what to do on the site, what to check, and a thing worth knowing. */
export interface FirstTest { id: string; title: string; record: string[]; check: string[]; tip?: string }

// "Your first five tests": the tests nearly every site needs, written as what a person does. Before the tables.
export const FIRST_TESTS: FirstTest[] = [
  { id: 'sign-in', title: 'Sign in',
    record: ['Open your site’s sign-in page, click the Replayable icon and press “Record this site”.', 'Type the email and the password of a test account and press your site’s sign-in button.'],
    check: ['Press “+ Add check”, choose “Something on the page” and click what only a signed-in person sees, such as your name or “My account”.', 'Tick the line that says what it reads, press “Add check”, then “Stop”.'],
    tip: 'The password is kept encrypted and shown as {{PASSWORD}}, never as what you typed.' },
  { id: 'search', title: 'Search',
    record: ['Start recording on a page that has the search box.', 'Type a word that has results, such as “shirt”, and press Enter.'],
    check: ['Press “+ Add check”, choose “Something on the page” and click the name of one result, then of a second one.', 'On the card choose “all like the ones you clicked” and tick “each one contains”, with your word.'],
    tip: 'Record a second test with a word that finds nothing, and check that the page says so.' },
  { id: 'basket', title: 'Add to basket',
    record: ['Start recording on a product’s page.', 'Press the button that adds it to the basket.'],
    check: ['Press “+ Add check”, choose “Something on the page” and click the basket’s count.', 'Tick the line that says it reads “1”, and press “Add check”.'],
    tip: '“Remember it for later” on the same card keeps the count, so a later step can check that it went up by one.' },
  { id: 'checkout', title: 'Checkout',
    record: ['Start recording with a product in the basket, on a test or staging copy of your site.', 'Go to the checkout, fill in the address, choose how to pay and place the order.'],
    check: ['On the page that thanks you, press “+ Add check” and choose “The whole page”.', 'Tick the line with the page’s address, and “It says…” with the words of the thank-you, such as “Thank you for your order”.'],
    tip: 'Do not record a checkout that charges a real card. Card numbers are kept encrypted, like passwords.' },
  { id: 'contact', title: 'Contact form',
    record: ['Start recording on the contact page.', 'Fill in the name, the email address and a message, and send the form.'],
    check: ['Press “+ Add check”, choose “Something on the page” and click the message that says it was sent.', 'Tick the line that says it is shown, and press “Add check”.'],
    tip: 'Record one more with the email left empty, and check that the page says what is missing.' },
];
/** What comes after the first tests, in two sentences. */
export const FIRST_TESTS_NEXT = 'Then open each test and press “Run test”: every step is replayed and gets a screenshot. Give the five the tag “smoke” (on the test’s page, “Tags and links”) and run them together under Batches.';

/** A word a tester knows from other tools, the word Replayable uses for it, and where it is found. `to` is where the search opens. */
export interface QaWord { term: string; here: string; where: string; to: string }
export const QA_WORDS: QaWord[] = [
  { term: 'Assertion', here: 'Check: something that must be true on the page, such as “It says Products”', where: 'While recording: “+ Add check”. Later: on the test’s page.', to: '/guide#checks' },
  { term: 'Test case', here: 'Test', where: 'A project’s Tests page. The key of the same test in Zephyr, Xray or TestRail is its “Linked test case”.', to: '/projects' },
  { term: 'Test suite, test cycle', here: 'Batch: several tests run together, for example every test that has the same tag', where: 'Batches → “New batch plan” → “The tests with a tag”.', to: '/batches' },
  { term: 'Test plan', here: 'Batches', where: 'Batches → “New batch plan”: all tests of a project, or the ones with a tag or a story.', to: '/batches' },
  { term: 'Regression, smoke', here: 'Tags', where: 'The test’s page → “Tags and links”. Run them under Batches → “New batch plan” → “The tests with a tag”.', to: '/batches' },
  { term: 'Test execution', here: 'Run', where: 'A project’s Runs page, and each test’s page.', to: '/projects' },
  { term: 'Expected and actual result', here: 'Expected / What happened', where: 'A run’s page, on each step.', to: '/guide#run' },
  { term: 'Defect', here: 'Bug (a “known issue” is one the team has accepted for now)', where: 'A failed run → “Report a bug”. Traceability lists the open bugs.', to: '/traceability' },
  { term: 'Requirement', here: 'Story', where: 'The test’s page → “Tags and links”. Traceability lists every story with its tests.', to: '/traceability' },
  { term: 'Retry', here: 'Try again when a run fails', where: 'The test’s page → More settings → “When a run fails”.', to: '/guide#edit' },
  { term: 'Data-driven test', here: 'A dataset with “Run once per row”', where: 'Datasets, then the test’s page → More → Run once per row.', to: '/datasets' },
  { term: 'Mock, stub', here: 'Pretend the server answers something', where: 'The test’s page → Add step → Advanced steps.', to: '/guide#advanced-steps' },
  { term: 'Locator, selector, XPath', here: 'Technical details', where: 'A step on the test’s page → “Technical details”. Steps are found by the words on them, so you rarely need it.', to: '/guide#steps' },
  { term: 'Baseline, visual regression', here: 'Accepted screenshot (“looks the same as last time”)', where: 'While recording: “+ Add check” → “The whole page”. A run’s page shows both screenshots.', to: '/guide#checks' },
  { term: 'Evidence', here: 'Screenshot', where: 'A run’s page: one for every step.', to: '/guide#run' },
  { term: 'Runner, agent, worker', here: 'Computer', where: 'Where tests run.', to: '/workers' },
  { term: 'Environment (staging, live)', here: 'Environment', where: 'Environments: the website address and the sign-ins a run uses.', to: '/environments' },
];

/** Said wherever schedules are mentioned (the same sentence as SCHEDULES_WHERE in links.ts; featureGuide.test.ts holds them equal). */
export const GUIDE_SCHEDULES_WHERE = 'Schedules are set in the desktop app, on the computer that runs them: open the app → Where tests run → Scheduled runs on this computer.';

export const FEATURE_GUIDE: GuideSection[] = [
  {
    id: 'records',
    title: 'What the recorder records by itself',
    where: 'Chrome, while you record',
    intro: 'Press “Record this site” in the Replayable Recorder and use your site as you normally would. Each thing you do becomes a step. You add nothing by hand.',
    items: [
      { name: 'Clicks', does: 'A click, a double-click or a right-click becomes a step.', how: ['Click on the page.'], example: 'Click “Login”' },
      { name: 'Typing', does: 'What you type into a field becomes one step for that field.', how: ['Type into the field. Go on when you are done; the step is saved when you move on.'], example: 'Type “standard_user” into “username”', more: 'A password, a card number or a one-time code is kept encrypted and shown as a name such as {{PASSWORD}}, never as what you typed. A field that already holds text is emptied before typing; “Type over the field\'s text (never empty it)” on the step\'s menu types over it instead.' },
      { name: 'Lists, tick boxes and files', does: 'Choosing from a drop-down list, ticking a box and choosing a file to upload are steps.', how: ['Choose, tick or upload as usual.'], example: 'Choose “Price (low to high)” in “Sort products”', more: 'When the test runs, a stand-in file of the same name is used in place of the file you chose.' },
      { name: 'Keys', does: 'Enter, Escape, the arrow keys and shortcuts are steps. Ordinary typing is not a key step.', how: ['Press the key.'], example: 'Press Enter' },
      { name: 'Hover, drag and scroll', does: 'A hover that opens a menu, a drag and a scroll you made are recorded when the next step needs them.', how: ['Hover, drag or scroll as usual.'] },
      { name: 'Pages, tabs and frames', does: 'Going to another page, reloading the page, switching to another tab and working inside a frame are followed.', how: ['Use the site as usual.'], example: 'Arrive on /checkout' },
      { name: 'Questions the page asks', does: 'When the page shows a browser dialog (OK, Cancel, a text to enter), your answer is recorded.', how: ['Answer the dialog.'], example: 'Accept confirm dialog' },
      { name: 'A downloaded file', does: 'When a click downloads a file, a check that the file arrives is added by itself.', how: ['Click the download link or button.'], example: 'Check that a file is downloaded: it is not empty', more: 'Its name, size and text can be checked on the test’s page.' },
      { name: 'Pause, undo, copy, stop', does: 'The toolbar on the page pauses the recording, takes back the last step, copies it, opens the steps in the dashboard, and stops.', how: ['Use the buttons on the recorder’s toolbar. Drag the toolbar by its left end when it is in the way.'] },
    ],
  },
  {
    id: 'checks',
    title: 'Checks you add while recording',
    where: 'Chrome, the “+ Add check” button on the recorder’s toolbar',
    intro: 'A check says what must be true at this point of the test. There are two ways to add one: point at something on the page, or say something about the whole page. A small card opens beside what you clicked and offers only the few checks that fit it; each line says whether it is true on the page now. After a check is added the recorder goes on recording.',
    items: [
      { name: 'Something on the page', does: 'Checks one thing: what it says, that it is a number above zero, that it can be clicked, that it is shown, what a field holds.', how: ['Press “+ Add check” and choose “Something on the page”.', 'Click the thing. A card opens beside it with at most four lines.', 'Tick what should be true and press “Add check”.'], example: 'Check that button “Add to cart” in “Linen shirt” can be clicked', more: 'Shortcut: hold Alt and click anything while recording; the card opens without the menu. On the test’s page, a check of what something says can also be told “Spaces and line breaks must match exactly”.' },
      { name: 'Several values together', does: 'Checks values against each other: prices that must be sorted, how many results there are, that every result has the word you searched for, lines that add up to a total.', how: ['Choose “Something on the page” and click one value, then a second one. The card becomes “several values” and shows which ones it took.', 'Choose “all like the ones you clicked” or “only the ones you clicked”.', 'Tick what should be true: sorted, each one reads like “$…”, each one contains a word you type, how many, what they add up to, one is the sum of the others.'], example: 'Check all prices: sorted low to high', more: '“Compare with another value on the page” sets them against a value elsewhere, such as the line that says “24 results”. Rules that are needed less often (in sequence, at least one, none of them, exactly these) are added on the test’s page.' },
      { name: 'Remember a value', does: 'Keeps a value from the page (an order number, the basket’s count) so that later steps can type it or compare with it.', how: ['Choose “Something on the page” and click the value.', 'On the card press “Remember it for later” and confirm its name.'], example: 'Remember CART_BADGE from the text of badge “1”', more: 'When you click that value again later, the card offers “It is 1 more than … was”.' },
      { name: 'The whole page', does: 'Checks the page itself: its address or title, a text it says or does not say, that it has no errors and no broken images, that it looks the same as last time, that it has no serious accessibility problems.', how: ['Press “+ Add check” and choose “The whole page”.', 'Tick the lines you want; each becomes one step.', '“options” on a line opens more for it: a known error, a part of the page left out of the screenshot.'], example: 'Check that “Something went wrong” is not shown', more: 'The accessibility line also looks inside the frames of the page, such as a chat window or a payment form. A check added before says in its run how many frames it did not look inside: tick “Also inside frames” on it, on the test’s page.' },
      { name: 'What the page sent or received', does: 'Looks behind the page: whether the order was really sent, whether saving worked, what the server answered.', how: ['Do the thing on your site, for example press “Place order”.', 'Press “+ Add check” and choose “What the page sent or received”.', 'Tick the line you mean, such as “Sent “orders””, and press “Check this”.', 'Keep “It works”, or click a value of the answer to check it too, and press “Add check”.'], example: 'Check that the page sends “orders” to the server and it works (code 201)', more: 'Also: that something must never be sent, and how many times it happens. Addresses, codes and labels (headers) are under “More options”.' },
      { name: 'Matches the Figma design', does: 'Compares a component on the page with its frame in Figma: colours, typography, corner radius, size. This is where how something LOOKS is checked.', how: ['The project needs its Figma file first (in the dashboard).', 'Choose “Matches the Figma design”, pick the Figma frame, then click the element on the page.'], example: '“Primary button” matches its Figma design' },
      { name: 'Spacing or padding', does: 'Measures the gap between two elements, or the padding of one inside the other.', how: ['Choose “Spacing or padding”.', 'Click the two elements.'], example: 'Spacing check: 16 px between “Title” and “Price”' },
    ],
  },
  {
    id: 'steps',
    title: 'Steps you add on the test’s page',
    where: 'Dashboard, the test’s page, “Add step”',
    intro: 'Some steps have no page to click on: a wait, a call to an API, a question to a database. They are added on the test’s page. A step that acts on the page finds what it needs by the words on it, so nothing technical has to be typed. The steps a developer or a technical tester needs are listed apart, under “Advanced steps”.',
    items: [
      { name: 'Check something on the page', does: 'Adds a check without recording: the page says some words or does not say them, its address or title, or one thing on it is shown or reads something.', how: ['Add step → Check something on the page, and choose what should be true.', 'Write the words as the page shows them. For one thing on the page, write the words on it, such as “Total”.'], example: 'Check that the page says “Thank you for your order!”', more: 'The same checks the recorder adds with “+ Add check”; while recording you point instead of typing.' },
      { name: 'Wait', does: 'Waits a number of seconds.', how: ['Add step → Wait, and the duration.'] },
      { name: 'Open a page', does: 'Opens an address.', how: ['Add step → Open a page, and the address.'] },
      { name: 'Wait until a page opens', does: 'Waits until the browser has reached a page.', how: ['Add step → Wait until a page opens, and the path, such as /orders/*.'] },
      { name: 'Click', does: 'Clicks something, found by the words on it.', how: ['Add step → Click, and the words on it.'], example: 'Click “Checkout”' },
      { name: 'Type into a field', does: 'Types into a field, found by its label or placeholder.', how: ['Add step → Type into a field, the field’s label, and what to type.'] },
      { name: 'Choose from a list', does: 'Chooses an option of a drop-down list.', how: ['Add step → Choose from a list, and the option as the list shows it.'], example: 'Choose “Price (low to high)” from a list' },
      { name: 'Point at something', does: 'Moves the pointer onto something.', how: ['Add step → Point at something, and the words on it.'] },
      { name: 'Press a key', does: 'Presses a key, on the page or on one element.', how: ['Add step → Press a key, and the key.'] },
      { name: 'Scroll', does: 'Scrolls the page up or down by so many pixels from where it is.', how: ['Add step → Scroll, the direction and how far.'] },
      { name: 'Reload the page, go back or forward', does: 'Loads the open page again, or uses the arrows beside the browser’s address.', how: ['Add step → Reload the page, go back or forward, and which of them.'], example: 'Reload the page' },
      { name: 'Go offline or back online', does: 'Takes the browser off the network, or puts it back.', how: ['Add step → Go offline or back online.'], more: 'Not done in a run in your own Chrome.' },
      { name: "Run another test's steps", does: 'Runs the steps of another test in this place, such as a sign-in that many tests share.', how: ["Add step → Run another test's steps, and choose the test.", 'Or: More → Copy steps → “A shared test” to turn steps of this test into one.'], example: 'Run the steps of “Sign in”' },
      { name: 'Scroll to something, put the cursor in it, set its value…', does: 'Scrolls to something, puts the cursor in a field or takes it out, sends a form, sets a slider’s value, or clicks with a key held.', how: ['Add step → Scroll to something…, what to do, and the words on it.'], example: 'Set the value of “Volume” to 25' },
      { name: 'A block: repeat steps, or run them only if…', advanced: true, does: 'Repeats steps a number of times, runs them only if something is shown or a remembered value is so (such as the status a call answered), or repeats them while something is shown: for example once for each row shown, acting on the first one each time.', how: ['Add step → A block, the steps it holds, and its condition.'], example: 'Only if “Accept all cookies” is shown' },
      { name: "Pretend the server answers something", advanced: true, does: 'From this step on, answers a request of the page with what you say (an error, an empty list), to test how the page copes.', how: ["Add step → Pretend the server answers something.", 'Pick the request from the requests of the last run, and the answer.'], more: 'Not done in a run in your own Chrome.' },
      { name: 'Wait for an email', advanced: true, does: 'Waits for an email in a mailbox of yours and takes its code or link for the next steps.', how: ['Set the mailbox under Environments → Advanced.', 'Add step → Wait for an email. Paste one such email to show which part is the code.'], more: 'Not done in a run in your own Chrome.' },
      { name: 'Ask a server directly (API)', advanced: true, does: 'Calls an address directly and checks the answer. A field of the answer, or its status, can be remembered for later steps.', how: ['Add step → Ask a server directly (API), the method and the address.', 'After one run, open the step and choose fields from the answer of the last run.'], example: 'Call GET api.shop.test/orders/1041', more: 'Form fields: the header Content-Type: application/x-www-form-urlencoded and the fields written as { "name": "value" }. To check a remembered number against another, such as the total after is the total before minus 1: “Compare it with another value” on the menu of the step that remembers it.' },
      { name: 'Look something up in a database', advanced: true, does: 'Asks a database a question and checks the answer.', how: ['The environment needs the database’s address as a secret.', 'Add step → Look something up in a database, and the query.'], more: 'Not done in a run in your own Chrome.' },
      { name: 'Set something in the browser: cookie, storage, window, clock, place, tab', advanced: true, does: 'Sets or deletes a cookie or a stored value, changes the size of the window, sets the page’s date and time while everything else keeps running (or stops its clock, timers too), says where the browser is, or opens a new tab.', how: ['Add step → Set something in the browser, and what.', 'A sign-in goes into a secret of the environment: write {{NAME}} as the value.', 'A date and time is picked in the time zone of the test’s environment, or in yours when it sets none.'], example: 'Set the page’s date to 24 Dec 2026, 18:00, Europe/London time (its timers keep running)' },
      { name: 'Check a cookie, a stored value or the tabs', advanced: true, does: 'Looks at a cookie, at a value in the local or session storage, or at how many tabs are open. What a cookie or a stored value holds is never shown on a run.', how: ['Add step → Check a cookie, a stored value or the tabs, its name, and how it should compare.'], example: 'The cookie “theme” is exactly dark' },
    ],
  },
  {
    id: 'edit',
    title: 'Changing a recorded test',
    where: 'Dashboard, the test’s page',
    intro: 'A test is a list of steps in words. Anyone on the team can change it without recording it again.',
    items: [
      { name: 'Add what should be true of recorded values', does: 'A “Values” step keeps the values as they were recorded. Rules are added to it later, and each says at once whether it holds for those values.', how: ['Open the step and choose from “Add a rule…”.'], example: 'There are 6 of them; every one reads like “$…”' },
      { name: 'Change, move or delete a step', does: 'What a step types or expects can be changed; steps can be reordered and deleted.', how: ['Open the step to change it. Use “Reorder” to move steps, and the step’s menu to delete it.'] },
      { name: 'Record more steps into a test', does: 'Records new steps into the middle or the end of a test.', how: ['On a step’s menu choose “Record steps after this”, or at the end “More ways → Record steps here”.'] },
      { name: 'A step that may or may not be there', does: 'A step can run only when its element is shown (a cookie banner), or be allowed to fail without failing the run.', how: ['On the step’s menu tick “Run this step only if what it needs is on the page” or “If this step fails, carry on (the run still passes)”.'] },
      { name: 'A known issue', does: 'A step that fails because of a bug the team already knows lets the run pass, in amber, until the day the step passes: then the run turns red, so you hear that it is fixed. Any other step that fails still fails the run.', how: ['On the test’s page, open the step’s menu (“…”) and choose “Mark as a known issue…”, or, under a step that failed in the latest run, “A known issue: let the run pass until it is fixed”. Then say what the issue is (a ticket number helps).', 'When it is fixed, choose “This is fixed: remove the known issue” on the step’s menu.'], example: 'Sorting does nothing for problem_user (BUG-123)' },
      { name: 'Compare it with another value', does: 'Checks a value the test remembered against another one, or against a sum of them: the basket’s count after adding is the count before, plus 1.', how: ['On the menu of the step that remembers the value, choose “Compare it with another value”, then say what it should be.'], example: 'Check cart after is cart before + 1' },
      { name: 'Fail a step when the page…', does: 'Fails the step in which the page shows an error page (such as “Page not found” or “Server error”), has a hidden error (something in the page broke although it looks fine), or opens a pop-up question that no step answers. Each one is off until you tick it, so tests that pass today go on passing.', how: ['More settings → “Fail a step when the page…”, and tick what should fail a step.'], more: 'A “Go to” step that opens an error page on purpose says so in its menu: “This page may be an error page”.' },
      { name: 'Copy steps, split a test', does: 'Steps are copied to another test or turned into a shared test; a long test is split in two.', how: ['More → Copy steps, or More → Split into two tests.'] },
      { name: 'Page elements', does: 'One list of the buttons, fields and links your tests use, across all projects. Change one there and it changes in every test that uses it, or only in the tests you choose.', how: ['Page elements → click a name → Change.', 'Or copy the element on your site with the Chrome extension (Copy an element), then Paste a copied element.', 'On a test’s page: Change, beside the element’s name in a step.'], more: 'An element belongs to one website. A change can be undone, and earlier selectors are kept.' },
      { name: 'Try again when a run fails', does: 'A failed run is tried again up to three times before it counts as failed.', how: ['More settings → “When a run fails”.'] },
    ],
  },
  {
    id: 'data',
    title: 'The same test with other data',
    where: 'Dashboard, Environments and Datasets',
    intro: 'One recording runs against other sites, sign-ins and rows of data.',
    items: [
      { name: 'Environments', does: 'The same test on another copy of your site: another website address (staging, live), with other sign-ins and values.', how: ['Environments → create one for each copy of your site, such as Staging and Live.', 'Give it the website address and the values your test types there (a user name, a password).', 'Choose it when you run: the same steps open that copy and sign in with those values.'], more: 'Under Advanced: where the browser says it is, what the site may use (camera, notifications), and the mailbox for email steps.' },
      { name: 'Variables', does: 'A value written as {{NAME}} in a step is taken from the environment, the dataset row or a value remembered earlier in the test.', how: ['Write {{NAME}} where the value goes.'], more: 'Made new for every run (a step’s value → Use a variable): a new email address, today, a number between two numbers, new letters, a day counted from today. A run’s page says which values it made. A date field always takes the year first: {{TODAY}} is 2026-11-27.' },
      { name: 'Datasets', does: 'A dataset is a table: each row is one case, such as one login. A test runs once for every row with that row’s values, and you see one result per row.', how: ['Datasets → create one and fill in its rows.', 'On the test’s page: More → Run once per row.', 'Or add the dataset under Data on the test’s page: Run then shows its rows, and you tick the ones for that run.'] },
    ],
  },
  {
    id: 'run',
    title: 'Running a test and reading the result',
    where: 'Dashboard, the test’s page and the run’s page',
    intro: 'The platform chooses where a test runs: your own computer with the desktop app, a teammate’s, the cloud, or your own Chrome.',
    items: [
      { name: 'Run test', does: 'Runs the test and opens the result.', how: ['Press “Run test”. “Configure and run…” chooses the browser, the screen size and the environment.'] },
      { name: 'Batches and batch plans', does: 'Runs several tests together and gives one page with every result. A batch plan says which tests (every test of a project, the tests with a tag, of a story, of a Jira sprint, or tests you pick) and how they run: the environment, the screen size, the browsers.', how: ['Batches → “New batch plan” → choose which tests → “Make the plan”. On the plan’s page choose how it runs, then “Run this plan”.', 'To make tests run in order in the same browser, put them in a group on the plan’s page.', 'To run a group or a test once for each row of a dataset, press “Run the group with data”, or “Run with data” on the test.', 'To give one test of a group a row of its own, press “Data” on it. “Repeat” runs the same test again right after, with another row if you like; “Copy this group” adds a second group to change.', 'When another environment needs other data, tests or steps, add it as a tab at the top of the plan’s page. It starts as a copy, and you change the copy.', 'Or press “Run all” on a project’s page: it starts one batch of that project’s recorded tests.'], more: 'The plan stays: run it again with one press, on a schedule, or from your pipeline. Leave the environment on “As recorded” to run each test on the address it was recorded on, or choose an environment such as Staging to run them all there. A test with no steps yet is left out, and the batch page lists it under “Left out”.', link: { label: 'Open Batches', to: '/batches' } },
      { name: 'Schedules', does: 'Runs tests by themselves at set times, such as every night, on a computer that has the desktop app.', how: [GUIDE_SCHEDULES_WHERE], more: 'There is no schedules page in the web app: a schedule lives on the computer that runs it.', link: { label: 'Download the desktop app', to: 'download' } },
      { name: 'The result of a run', does: 'Every step with what was expected, what happened and a screenshot of the page. A failure names the value and its place.', how: ['Open the run. The failed step is marked; “Sent and received” lists what the page sent to the server and what came back.'], example: 'should be sorted low to high, but “$29.99” (1st) comes before “$9.99” (2nd)' },
      { name: 'Share a result', does: 'A run’s result as a PDF, or a report page for people in the workspace.', how: ['On the run’s page: “Export PDF” or “View report”.'] },
      { name: 'Linked test case, stories and bugs', does: 'Says which test case (its key in Zephyr, Xray or TestRail), which stories and which bugs of your own tool a test belongs to.', how: ['Open the test, “Tags and links”, and add their keys. Keys in the test’s title are offered there.'], example: 'Linked test case WEB-T12, story WEB-185711', more: 'Several tests may share a linked test case: it passes when all of them do.' },
      { name: 'Traceability', does: 'Shows every story with its tests, their last results and the open bugs, and which stories are verified.', how: ['Open a test and add its story (your ticket’s key) under “Tags and links”.', 'Open Traceability in the menu: each story is listed with its tests, “Verified” when all of them passed in their last run, otherwise which one failed or has not run yet, and the open bugs.', 'Choose a project or an environment, or get it as a spreadsheet.'], more: 'A story is verified when every test linked to it passed. What counts is the newest result of each environment, browser, device and data row of the last 30 days; a test that was changed has to run again.' },
      { name: 'Report a bug', does: 'Writes a failed run as the text of a bug: the steps, what was expected and what happened.', how: ['Open the failed run, “Report a bug”, read and edit the text, and copy it into your tool.', 'Write the key your tool gave it, so that the test and its stories know about it.'] },
      { name: 'JUnit', does: 'Gives the results of a run or a batch as JUnit XML, which Zephyr, Xray, TestRail and most CI servers read.', how: ['Open the run or the batch, and JUnit. In a pipeline: qa-runner run-batch --junit results.xml, or the API.'], more: 'The test case is in the test’s name and in the property test_key, the stories in requirements.' },
    ],
  },
  {
    id: 'workspace',
    title: 'Your workspace: messages, people and usage',
    where: 'Dashboard and Settings',
    intro: 'A workspace holds your projects and your people. These are the parts around the tests.',
    items: [
      { name: 'A message in Slack when a run finishes', does: 'Sends a message to a Slack channel when a run or a batch finishes.', how: ['Settings → Notifications, and paste the address Slack gives you.', 'Choose failed runs only or every run, and send a test message.'], link: { label: 'Open Notifications', to: '/settings#notifications' } },
      { name: 'Usage', does: 'Shows what the workspace used this month: cloud minutes, storage kept and AI use.', how: ['Settings → Usage.'], more: 'A cloud minute is one minute of a test running on our servers. An editor is a person who can record, change and run tests; viewers read and change nothing.', link: { label: 'Open Usage', to: '/settings#usage' } },
      { name: 'People', does: 'Invites the people who work with you: members (editors) record, change and run tests; viewers read results and change nothing.', how: ['Settings → Members, type an email address and choose what they may do.'], link: { label: 'Open Members', to: '/settings#members' } },
    ],
  },
  {
    id: 'code',
    title: 'Tests you already have in code',
    where: 'Dashboard, a project’s Tests page, “New test”, “Bring tests from code”',
    intro: 'Tests in Playwright, Selenium, Cypress or another framework can be taken over. Your coding agent (Cursor, GitHub Copilot, Claude Code, Codex or another) reads them and writes one file; Replayable makes tests of it. Your code is not sent here, only that file.',
    items: [
      { name: 'Bring tests from code', does: 'Makes tests of the file your agent wrote, and says what comes over and what does not before anything is stored.', how: ['Open “Bring tests from code” and download the kit. Put its folder into the repository of your tests.', 'Tell your agent the sentence on the page, with a strong model. It writes replayable-migration.json and a program compares it with your code; report.html shows each line beside what it has become.', 'Choose that file on the page, look at what comes over, enter the passwords your tests use, and bring them in.'], example: '17 tests with 33 checks; 1 thing of your code does not come over', more: 'The agent is told to leave passwords out of the file; you enter them on the page. A test that has no check left is shown as “Nothing checked”, never as passed.' },
      { name: 'Try them', does: 'Runs each test once on your site. The first run finds every element the way your code does and remembers how, so later runs find it like a recorded test.', how: ['Open the project’s “From code” tab and press “Run five first”, then the rest.', 'Open the ones that failed: either the site does something else than the test expects, or the file says something else than your code.', 'For the second, press “Copy for your agent”. It corrects the file and you upload it again.'] },
      { name: 'Upload the file again', does: 'Updates the tests when your code has changed.', how: ['Let your agent write the file again and upload it into the same project.', 'Choose, for a test you also changed here, whether to keep yours or take the code’s.'], more: 'No test is ever deleted by an upload; one that is no longer in your code is named.' },
    ],
  },
];

/** The labels of one section, for the tests that hold this list to the product. */
export const guideNames = (id: string): string[] => (FEATURE_GUIDE.find(s => s.id === id)?.items || []).map(i => i.name);
