import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { requestPersistentStorage } from './storage.js';
import { setUpHandoff } from './handoff.js';
import '@fontsource-variable/figtree';
import '@fontsource-variable/lora';
import './styles.css';

requestPersistentStorage();
setUpHandoff();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
