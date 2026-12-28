import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { createQueryClient } from './app/queryClient';
import '@fontsource-variable/albert-sans/wght.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/watch.css';
import './styles/player.css';
import './styles/swipe.css';

// The server updates itself, so an app that has been open for a while can ask for a part that is gone. Loading the app
// again gets the new one. The time stops it from going round in circles if the part is missing for another reason.
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('reloadedAt'));
  if (Date.now() - last < 60_000) return;
  sessionStorage.setItem('reloadedAt', String(Date.now()));
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={createQueryClient()}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
