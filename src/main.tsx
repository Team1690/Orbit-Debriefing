import '@fontsource-variable/assistant';
import '@fontsource-variable/rubik';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { AutosaveProvider } from './autosave.tsx';
import { StoreProvider } from './store.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <AutosaveProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </AutosaveProvider>
    </StoreProvider>
  </StrictMode>,
);
