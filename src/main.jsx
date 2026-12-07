import React from 'react';
import { createRoot } from 'react-dom/client';
import './bridge';
import App from './App';
import './index.css';

// No StrictMode: in development it renders every component twice, and the lyric stage re-renders
// every animation frame, so it doubled the per-frame work and made `npm run dev` stutter.
createRoot(document.getElementById('root')).render(<App />);
