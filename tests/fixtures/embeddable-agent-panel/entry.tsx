import { createRoot } from 'react-dom/client';
import { Live } from './live.js';
import { Thin } from './thin.js';
import '@scholoom/agent-ui/styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing consumer root.');
createRoot(root).render(
  window.scholoomAgentPanel ? <Live bridge={window.scholoomAgentPanel} /> : <Thin />,
);
