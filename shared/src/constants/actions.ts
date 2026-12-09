// The runner's ACTION_HANDLERS (runner/src/engine/testExecutor.js) is the truth for what
// replays; this enum names the step types the recorder and the dashboard produce.
export enum ActionType {
  NAVIGATE = 'navigate',
  CLICK = 'click',
  DBLCLICK = 'dblclick',
  RIGHTCLICK = 'rightclick',
  FILL = 'fill',
  SELECT = 'select',
  WAIT = 'wait',
  SCROLL = 'scroll',
  PRESS = 'press',
  HOVER = 'hover',
  CHECK = 'check',
  UPLOAD = 'upload',
  DIALOG = 'dialog',
  WAIT_FOR_URL = 'wait-for-url',
  VISUAL_CHECK = 'visual-check',
  SPACING_CHECK = 'spacing-check',
  // Checks on what an element shows and holds, and on the page itself (2026-11-27).
  ASSERT_ELEMENT_HAS = 'assert-element-has',
  ASSERT_PAGE = 'assert-page',
  // The items of a list or one column of a table: order, each item, repeats, how many.
  ASSERT_LIST = 'assert-list',
  // The page itself: script errors, broken images and links, load time.
  ASSERT_PAGE_HEALTH = 'assert-page-health',
  // A relation between values that were pointed at (a total and its parts, a count and a list).
  ASSERT_COMPARE = 'assert-compare',
  // An email the application sent, read from the customer's own mailbox.
  EMAIL = 'email',
  // A picture of the page or of one part of it, compared with the accepted one.
  ASSERT_LOOKS_SAME = 'assert-looks-same',
  // The browser of the run loses or gets back its network (value 'on' | 'off').
  SET_OFFLINE = 'set-offline',
  // The file the previous step made the browser download (recorded by itself).
  DOWNLOAD = 'download',
  // The test itself sends a request and judges the answer (added on the test page).
  API_CALL = 'api-call',
  // From this step on, requests to an address get the answer the step holds.
  FORCE_RESPONSE = 'force-response',
  // The test asks the application's database and judges the answer.
  DB_QUERY = 'db-query',
  // A block of steps in a test (repeat, only if, repeat while) and its end; a run has
  // `condition` steps in their place (the server unrolls blocks).
  BLOCK_START = 'block-start',
  BLOCK_END = 'block-end',
  CONDITION = 'condition',
  // Back or forward in the browser's history, or the open page loaded again.
  HISTORY = 'history',
  // Keeps a value of the page for the steps after it ({{NAME}}).
  REMEMBER = 'remember',
}

export const FUNCTIONAL_ACTIONS = [
  ActionType.NAVIGATE,
  ActionType.CLICK,
  ActionType.DBLCLICK,
  ActionType.RIGHTCLICK,
  ActionType.FILL,
  ActionType.SELECT,
  ActionType.WAIT,
  ActionType.SCROLL,
  ActionType.PRESS,
  ActionType.HOVER,
  ActionType.CHECK,
  ActionType.UPLOAD,
  ActionType.DIALOG,
  ActionType.WAIT_FOR_URL,
] as const;

// Sentence-case names, as the dashboard shows them (frontend/src/lib/stepLabels.ts).
export const ACTION_LABELS: Record<ActionType, string> = {
  [ActionType.NAVIGATE]: 'Navigate',
  [ActionType.CLICK]: 'Click',
  [ActionType.DBLCLICK]: 'Double-click',
  [ActionType.RIGHTCLICK]: 'Right-click',
  [ActionType.FILL]: 'Fill',
  [ActionType.SELECT]: 'Select',
  [ActionType.WAIT]: 'Wait',
  [ActionType.SCROLL]: 'Scroll',
  [ActionType.PRESS]: 'Press key',
  [ActionType.HOVER]: 'Hover',
  [ActionType.CHECK]: 'Checkbox',
  [ActionType.UPLOAD]: 'Upload',
  [ActionType.DIALOG]: 'Dialog',
  [ActionType.WAIT_FOR_URL]: 'Wait for page',
  [ActionType.VISUAL_CHECK]: 'Visual',
  [ActionType.SPACING_CHECK]: 'Spacing',
  [ActionType.ASSERT_ELEMENT_HAS]: 'Element has',
  [ActionType.ASSERT_PAGE]: 'Page check',
  [ActionType.ASSERT_LIST]: 'List check',
  [ActionType.ASSERT_PAGE_HEALTH]: 'Page health',
  [ActionType.SET_OFFLINE]: 'Network',
  [ActionType.DOWNLOAD]: 'Download',
  [ActionType.API_CALL]: 'API call',
  [ActionType.FORCE_RESPONSE]: 'Forced answer',
  [ActionType.DB_QUERY]: 'Database',
  [ActionType.BLOCK_START]: 'Block',
  [ActionType.BLOCK_END]: 'Block',
  [ActionType.CONDITION]: 'Condition',
  [ActionType.HISTORY]: 'Back, forward or reload',
  [ActionType.REMEMBER]: 'Remember',
};

export const INPUT_TYPES = [
  'button', 'text', 'email', 'password', 'number',
  'date', 'checkbox', 'radio', 'select', 'figma-comparison',
] as const;

export const LOCATOR_TYPES = ['css', 'xpath', 'id', 'class'] as const;
