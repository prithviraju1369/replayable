import { createBrowserRouter, Navigate, useLocation, useParams } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { Projects } from './pages/Projects';
import { Home } from './pages/Home';
import { ProjectLayout } from './components/layout/ProjectLayout';
import { Sessions } from './pages/Sessions';
import { SessionDetail } from './pages/SessionDetail';
import { Runs } from './pages/Runs';
import { Environments } from './pages/Environments';
import { DynamicPlaceholders } from './pages/DynamicPlaceholders';
import { Datasets } from './pages/Datasets';
import { PageElements } from './pages/PageElements';
import { RunResults } from './pages/RunResults';
import { MatrixReport } from './pages/MatrixReport';
import { ReportPage } from './pages/Report';
import { Batches } from './pages/Batches';
import { BatchReport } from './pages/BatchReport';
import { RunPlan } from './pages/RunPlan';
import { JiraConnected } from './pages/JiraConnected';
import { Traceability } from './pages/Traceability';
import { ExportImport } from './pages/ExportImport';
import { FromCode } from './pages/FromCode';
import { ProjectFromCode } from './pages/ProjectFromCode';
import { NotFound } from './pages/NotFound';
import { Settings } from './pages/Settings';
import { AuditLog } from './pages/AuditLog';
import { Workers } from './pages/Workers';
import { Guide } from './pages/Guide';
import { Admin } from './pages/Admin';
import { Agent } from './pages/Agent';
import { AdminAnalytics } from './pages/AdminAnalytics';
import { pageView } from './lib/analytics';

/** An address the dashboard used before: goes to today's, keeping the query and the hash. */
function OldAddress({ to }: { to: (params: Record<string, string | undefined>) => string }) {
  const params = useParams();
  const { search, hash } = useLocation();
  return <Navigate to={`${to(params)}${search}${hash}`} replace />;
}

export const router = createBrowserRouter([
  {
    path: '/',
    Component: AppShell,
    errorElement: <NotFound />,
    children: [
      { index: true, Component: Home },
      // /signup opens the sign-in page on "Create account" (Login reads the address); signed in, it is Home.
      { path: 'signup', element: <Navigate to="/" replace /> },
      { path: 'login', element: <Navigate to="/" replace /> },
      // The recorder sends people here to connect Figma ("the project's settings in the
      // dashboard" opens /projects): every project's settings hold its Figma connection.
      { path: 'projects', Component: Projects },
      { path: 'environments', Component: Environments },
      { path: 'datasets', Component: Datasets },
      { path: 'dynamic-placeholders', Component: DynamicPlaceholders },
      { path: 'page-elements', Component: PageElements },
      // A project is a workspace: one header and the Tests | Runs tabs around both pages.
      {
        path: 'projects/:projectId',
        Component: ProjectLayout,
        children: [
          { index: true, element: <Navigate to="tests" replace /> },
          { path: 'tests', Component: Sessions },
          // The address before 2026-12-07: kept for good (bookmarks, older links).
          { path: 'sessions', element: <OldAddress to={p => `/projects/${p.projectId}/tests`} /> },
          { path: 'runs', Component: Runs },
          { path: 'from-code', Component: ProjectFromCode },
        ],
      },
      { path: 'tests/:sessionId', Component: SessionDetail },
      // A test's page was /sessions/<id> until 2026-12-07. That address is in emails, Slack and Jira
      // messages, answers to connected apps and the recorder, so it opens the same page for good,
      // with everything after the "?" and the "#" kept (?step=, ?added=, ?split=, ?settings=).
      { path: 'sessions/:sessionId', element: <OldAddress to={p => `/tests/${p.sessionId}`} /> },
      { path: 'runs/matrix/:matrixId', Component: MatrixReport },
      { path: 'runs/:runId/results', Component: RunResults },
      { path: 'runs/:runId/report', Component: ReportPage },
      { path: 'batches', Component: Batches },
      { path: 'batches/plans/:planId', Component: RunPlan },
      { path: 'batches/:batchId', Component: BatchReport },
      { path: 'traceability', Component: Traceability },
      { path: 'jira/connected', Component: JiraConnected },
      { path: 'export-import', Component: ExportImport },
      { path: 'from-code', Component: FromCode },
      { path: 'settings', Component: Settings },
      { path: 'settings/audit-log', Component: AuditLog },
      { path: 'workers', Component: Workers },
      { path: 'agent', Component: Agent },
      { path: 'guide', Component: Guide },
      { path: 'admin', Component: Admin },
      { path: 'admin/analytics', Component: AdminAnalytics },
      { path: '*', Component: NotFound },
    ],
  },
]);

// Every route change is one page view for the usage numbers (lib/analytics.ts).
router.subscribe(() => window.setTimeout(pageView, 0));
