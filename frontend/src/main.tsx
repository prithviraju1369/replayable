import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary';
import { stashJiraReturn } from './lib/jiraReturn';
import { startAnalytics } from './lib/analytics';
import { noteCameFrom } from './lib/cameFrom';
import { watchForNewVersion } from './lib/newVersion';
import { Toaster } from 'sonner';
import { applyTheme, readTheme, useTheme } from './lib/theme';

// First of all: an address Atlassian sent somebody back with does not stay as it is.
stashJiraReturn();
applyTheme(readTheme());
noteCameFrom();
startAnalytics();
watchForNewVersion();

function ThemedToaster() {
  const [theme] = useTheme();
  // At the top, in the middle: where the form a person just used is (most forms are at the top of a
  // page). Bottom-right was far from them on a long page, and easy to miss.
  return <Toaster position="top-center" theme={theme} richColors closeButton />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
      {/* Every toast.* call in the app shows here. Until 2026-11-14 nothing mounted it, so
          "Saved" and errors were all invisible. */}
      <ThemedToaster />
    </ErrorBoundary>
  </React.StrictMode>
);
