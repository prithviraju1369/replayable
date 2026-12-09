export const VISUAL_TOLERANCES = {
  width: 2,
  height: 2,
  paddingLeft: 1,
  paddingRight: 1,
  paddingTop: 1,
  paddingBottom: 1,
  fontSize: 1,
  lineHeight: 1,
  opacity: 0.05,
  color: 5,
  backgroundColor: 5,
} as const;

export type ToleranceProperty = keyof typeof VISUAL_TOLERANCES;
