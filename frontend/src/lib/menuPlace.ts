// Where an open menu goes on the screen: under its button, or above it when there is no
// room below; lined up with the button's right or left edge; never off the screen. The menu
// is drawn on top of the whole page at this place (ui/TestsKit.tsx Menu), so no list row
// and no card around it can cover it or cut it off. All numbers are CSS pixels of the viewport.
export interface Box { top: number; bottom: number; left: number; right: number }
export function menuPlace(button: Box, menu: { width: number; height: number }, view: { width: number; height: number }, align: 'left' | 'right' = 'right'): { top: number; left: number; maxHeight: number } {
  const GAP = 4, EDGE = 8;
  const below = view.height - button.bottom - GAP - EDGE, above = button.top - GAP - EDGE;
  const up = menu.height > below && above > below;
  const maxHeight = Math.max(96, up ? above : below);
  const height = Math.min(menu.height, maxHeight);
  const top = up ? Math.max(EDGE, button.top - GAP - height) : button.bottom + GAP;
  const wanted = align === 'right' ? button.right - menu.width : button.left;
  const left = Math.max(EDGE, Math.min(wanted, view.width - menu.width - EDGE));
  return { top, left, maxHeight };
}
