import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/inter';
import './index.css';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { WardProvider } from './context/WardContext';
import { AIProvider } from './context/AIContext';
import { ToastProvider } from './components/ui';

// The stored theme is applied before React paints so the first frame is never
// the wrong colour.
try {
  const stored = JSON.parse(localStorage.getItem('aco.theme') || '"dark"');
  if (stored === 'dark') document.documentElement.classList.add('dark');
} catch (e) {
  document.documentElement.classList.add('dark');
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <WardProvider>
            <AIProvider>
              <App />
            </AIProvider>
          </WardProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
