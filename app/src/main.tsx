import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Dev/test hook: lets end-to-end tests inspect state. Not present in production builds.
if (import.meta.env.DEV) {
  import('./store/useStore').then((m) => {
    (window as unknown as { __icStore: unknown }).__icStore = m.useStore;
  });
}
