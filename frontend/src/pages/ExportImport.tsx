import { useState } from 'react';
import { Link } from 'react-router';
import { ExportTab } from '../components/ExportTab';
import { ImportTab } from '../components/ImportTab';
import { usePageTitle, Page, PageHeader, Segmented } from '../ui';

export function ExportImport() {
  usePageTitle('Export and import');
  const [tab, setTab] = useState<'export' | 'import'>('export');
  return (
    <Page width="narrow">
      <PageHeader title="Export and import" meta="Move projects, tests, environments and datasets between workspaces as a file: download it here, then choose it under Import in the other workspace." />
      <Segmented className="mb-6" value={tab} onChange={setTab} options={[{ value: 'export', label: 'Export' }, { value: 'import', label: 'Import' }]} />
      {tab === 'export' ? <ExportTab /> : <ImportTab />}
      {tab === 'import' && <p className="mt-6 text-sm text-muted">Have tests in Playwright, Selenium, Cypress or another framework instead? <Link to="/from-code" className="text-brand-700 hover:underline">Bring tests from code</Link></p>}
    </Page>
  );
}
