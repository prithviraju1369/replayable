import XLSX from 'xlsx';

export function actionsToExcelBuffer(actions) {
  const excelData = actions.map(a => ({
    'URL': a.url || '',
    'Action': a.action_type,
    'InputType': a.input_type || '',
    'LocatorType': a.locator_type || '',
    'LocatorValue': a.locator_value_1 || '',
    'LocatorValue2': a.locator_value_2 || '',
    'LocatorValue3': a.locator_value_3 || '',
    'LocatorValue4': a.locator_value_4 || '',
    'LocatorValue5': a.locator_value_5 || '',
    'LocatorValue6': a.locator_value_6 || '',
    'LocatorValue7': a.locator_value_7 || '',
    'Value': a.action_type === 'visual-check' && a.visual_check_data
      ? JSON.stringify(a.visual_check_data)
      : (a.value || ''),
  }));

  const worksheet = XLSX.utils.json_to_sheet(excelData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Flow');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

export function actionsToJson(actions) {
  return actions.map(a => ({
    sequence: a.sequence,
    actionType: a.action_type,
    url: a.url,
    locatorType: a.locator_type,
    locatorValues: [
      a.locator_value_1, a.locator_value_2, a.locator_value_3, a.locator_value_4,
      a.locator_value_5, a.locator_value_6, a.locator_value_7,
    ].filter(Boolean),
    inputType: a.input_type,
    value: a.value,
    visualCheckData: a.visual_check_data,
    // What the step also needs to run the same: without these a step inside a frame, a
    // typed fill or a warn-only check read from this file would be another step.
    warnOnly: !!a.warn_only,
    onlyIfShown: !!a.only_if_shown,
    typed: !!a.typed,
    ...(a.typed && a.typed_over ? { typedOver: true } : {}),
    ...(a.turned_off ? { turnedOff: true } : {}),
    extraHeaders: a.extra_headers ?? null,
    frameChain: a.frame_chain ?? null,
    clickPoint: a.click_point ?? null,
    ...(a.code ? { code: a.code } : {}),
    ...(a.known_fault ? { knownFault: a.known_fault } : {}),
  }));
}
