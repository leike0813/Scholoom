// Isolated preload for the Electron host. The renderer only sees the panel operations;
// the kernel endpoint, session scope and credentials stay in the main process.
const { contextBridge } = require('electron');

const argument = Array.isArray(process.argv)
  ? process.argv.find((value) => value.startsWith('--scholoom-agent-origin='))
  : undefined;
const origin = argument ? argument.slice('--scholoom-agent-origin='.length) : location.origin;
const base = `${origin}/__agent-panel`;

const call = async (path, body) => {
  const response = await fetch(`${base}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    credentials: 'same-origin',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error?.message || '面板请求失败。');
  return payload;
};

const sendInstruction = async (input) => {
  const response = await fetch(`${base}/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      instructionId: String(input?.instructionId),
      text: String(input?.text),
    }),
    credentials: 'same-origin',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (payload.error && typeof payload.error.code === 'string') return { error: payload.error };
    throw new Error(payload.error?.message || '面板请求失败。');
  }
  return payload;
};

contextBridge.exposeInMainWorld('scholoomAgentPanel', {
  transport: 'electron',
  snapshot: async (input) => {
    const query = new URLSearchParams();
    if (input?.before) query.set('before', String(input.before));
    if (input?.limit) query.set('limit', String(input.limit));
    const suffix = query.toString();
    return call(`/snapshot${suffix ? `?${suffix}` : ''}`);
  },
  send: (input) => sendInstruction(input),
  cancel: (input) => call('/cancel', { cancelToken: String(input?.cancelToken) }),
  open: (result) => call('/open', result),
  subscribe: (listener) => {
    const source = new EventSource(`${base}/events`);
    const notify = (connected) => {
      try {
        listener(connected);
      } catch {}
    };
    source.onopen = () => notify(true);
    source.onerror = () => notify(false);
    source.onmessage = () => notify(true);
    return () => {
      source.onopen = null;
      source.onerror = null;
      source.onmessage = null;
      source.close();
    };
  },
});
