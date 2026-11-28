import { createRoot } from 'react-dom/client';
import '@scholoom/library-ui/styles.css';
import { App } from './host.js';
import './host.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing consumer root.');
createRoot(root).render(<App />);
