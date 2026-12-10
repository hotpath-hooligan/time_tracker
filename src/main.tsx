import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { initTimer } from './app/timerService';
import { repos } from './db/repositories';
import './index.css';

void repos.routine.ensure();
initTimer();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
