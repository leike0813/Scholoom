import { createRoot } from 'react-dom/client';
import { App } from './host.js';
import '@scholoom/workbench-shell/styles.css';
import './host.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing consumer root.');
createRoot(root).render(<App />);
