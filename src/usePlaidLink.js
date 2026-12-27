import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const STORAGE_KEY = 'plaid-link-session';

function remember(session) {
  try {
    if (session) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch { /* storage unavailable */ }
}

function recall() {
  try { return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null'); } catch { return null; }
}

// Opens Plaid Link to connect a new bank, or (with itemId) to sign in to an
// existing one again. Handles the OAuth round trip that many real banks use:
// the bank redirects back to PLAID_REDIRECT_URI with ?oauth_state_id=...
export function usePlaidLink({ onConnected, onError }) {
  // idle | starting | open | importing
  const [state, setState] = useState('idle');
  const handlerRef = useRef(null);
  const oauthHandled = useRef(false);
  const callbacks = useRef({ onConnected, onError });
  callbacks.current = { onConnected, onError };

  const launch = useCallback((token, itemId, receivedRedirectUri) => {
    if (!window.Plaid) {
      setState('idle');
      callbacks.current.onError(new Error('Plaid Link could not load. Check your internet connection and reload.'));
      return;
    }
    handlerRef.current?.destroy();
    const handler = window.Plaid.create({
      token,
      ...(receivedRedirectUri ? { receivedRedirectUri } : {}),
      onSuccess: async (publicToken, metadata) => {
        setState('importing');
        try {
          if (itemId) {
            await api(`/api/items/${encodeURIComponent(itemId)}/reconnected`, { method: 'POST' });
          } else {
            await api('/api/plaid/exchange', {
              method: 'POST',
              body: { public_token: publicToken, institution: metadata?.institution },
            });
          }
          await callbacks.current.onConnected();
        } catch (error) {
          callbacks.current.onError(error);
        } finally {
          remember(null);
          setState('idle');
        }
      },
      onExit: (error) => {
        remember(null);
        setState('idle');
        if (error) {
          callbacks.current.onError(new Error(error.display_message || error.error_message || 'The bank connection did not finish.'));
        }
      },
    });
    handlerRef.current = handler;
    setState('open');
    handler.open();
  }, []);

  const open = useCallback(async ({ itemId } = {}) => {
    setState('starting');
    try {
      const { link_token: token } = await api('/api/plaid/link-token', { method: 'POST', body: { itemId } });
      remember({ token, itemId });
      launch(token, itemId);
    } catch (error) {
      setState('idle');
      callbacks.current.onError(error);
    }
  }, [launch]);

  // Returning from a bank's OAuth page: resume the same Link session.
  useEffect(() => {
    if (oauthHandled.current) return;
    oauthHandled.current = true;
    const href = window.location.href;
    if (!new URLSearchParams(window.location.search).has('oauth_state_id')) return;
    const saved = recall();
    window.history.replaceState({}, '', window.location.pathname);
    if (saved?.token) launch(saved.token, saved.itemId, href);
  }, [launch]);

  useEffect(() => () => handlerRef.current?.destroy(), []);

  return { open, state, busy: state !== 'idle' };
}
