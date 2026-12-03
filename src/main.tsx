import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

function App() {
  return <h1>Aging Stock</h1>;
}

const root = document.getElementById('root');
if (!root) throw new Error('Root element #root is missing');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
