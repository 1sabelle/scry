import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { loadData, requestPersistentStorage } from './storage.js';
import { setUpHandoff } from './handoff.js';
import { currentLanguage } from './language.js';
import { takeSetupFlag } from './useSync.js';
import '@fontsource-variable/figtree';
import '@fontsource-variable/lora';
import './styles.css';

document.documentElement.lang = currentLanguage();
requestPersistentStorage();
setUpHandoff();

// Reading IndexedDB takes a few milliseconds; render once the data is there, rather than empty first.
const startSyncSetup = takeSetupFlag();
loadData().then((initialData) =>
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App initialData={initialData} startSyncSetup={startSyncSetup} />
    </StrictMode>,
  ),
);
