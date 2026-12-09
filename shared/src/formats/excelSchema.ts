export const EXCEL_COLUMNS = [
  { key: 'url', header: 'URL', width: 50 },
  { key: 'action', header: 'Action', width: 15 },
  { key: 'inputType', header: 'InputType', width: 15 },
  { key: 'locatorType', header: 'LocatorType', width: 12 },
  { key: 'locatorValue', header: 'LocatorValue', width: 50 },
  { key: 'locatorValue2', header: 'LocatorValue2', width: 50 },
  { key: 'locatorValue3', header: 'LocatorValue3', width: 50 },
  { key: 'locatorValue4', header: 'LocatorValue4', width: 50 },
  { key: 'locatorValue5', header: 'LocatorValue5', width: 50 },
  { key: 'locatorValue6', header: 'LocatorValue6', width: 50 },
  { key: 'locatorValue7', header: 'LocatorValue7', width: 50 },
  { key: 'value', header: 'Value', width: 40 },
] as const;

export type ExcelColumnKey = (typeof EXCEL_COLUMNS)[number]['key'];
