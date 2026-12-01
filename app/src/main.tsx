import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { FilePickerProvider } from './components/FilePickerContext';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
// Board fonts (latin subsets, regular + semibold). All OFL, bundled so boards render identically offline.
import '@fontsource/nunito/latin-400.css';
import '@fontsource/nunito/latin-600.css';
import '@fontsource/manrope/latin-400.css';
import '@fontsource/manrope/latin-600.css';
import '@fontsource/lora/latin-400.css';
import '@fontsource/lora/latin-600.css';
import '@fontsource/playfair-display/latin-400.css';
import '@fontsource/playfair-display/latin-600.css';
import '@fontsource/source-serif-4/latin-400.css';
import '@fontsource/source-serif-4/latin-600.css';
import '@fontsource/caveat/latin-400.css';
import '@fontsource/caveat/latin-600.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <FilePickerProvider>
      <App />
    </FilePickerProvider>
  </React.StrictMode>,
);

// Dev/test hook: lets end-to-end tests inspect state. Not present in production builds.
if (import.meta.env.DEV) {
  import('./store/useStore').then((m) => {
    (window as unknown as { __icStore: unknown }).__icStore = m.useStore;
  });
}
