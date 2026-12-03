import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { createDemoApi } from './app/demoApi';
import { consoleLogger } from './observability/logger';
import './styles.css';

// Client-side errors are logged in the same structured format as API calls.
window.addEventListener('error', (e) =>
  consoleLogger.log({ level: 'error', op: 'ui.error', requestId: 'n/a', outcome: e.error?.name ?? 'Error' }),
);
window.addEventListener('unhandledrejection', () =>
  consoleLogger.log({ level: 'error', op: 'ui.unhandledrejection', requestId: 'n/a', outcome: 'rejected' }),
);

const { api, timeZone } = createDemoApi();
const root = document.getElementById('root');
if (!root) throw new Error('Root element #root is missing');

createRoot(root).render(
  <StrictMode>
    <App api={api} demo={api} timeZone={timeZone} />
  </StrictMode>,
);
