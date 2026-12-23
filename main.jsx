import React from 'react';
import ReactDOM from 'react-dom/client';
import { useEffect, useState } from 'react';

const quickPrompts = [
  'where did my money go this month?',
  'how can i save $300?',
  'what are my top categories?',
];

async function readApiResponse(responsePromise) {
  let response;
  let data;
  try {
    response = await responsePromise;
    data = await response.json();
  } catch {
    throw new Error('Could not reach the server. Is the API running (npm run server)?');
  }
  if (!response.ok) {
    throw new Error(data.error || 'Request failed.');
  }
  return data;
}

const formatMoney = (value) => `$${Number(value || 0).toFixed(2)}`;

const styles = {
  page: {
    minHeight: '100vh',
    margin: 0,
    background: '#0f172a',
    color: '#e2e8f0',
    fontFamily: 'Segoe UI, sans-serif',
    padding: '24px',
  },
  shell: {
    maxWidth: '900px',
    margin: '0 auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  },
  card: {
    background: '#111827',
    border: '1px solid #334155',
    borderRadius: '12px',
    padding: '14px',
  },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: '10px',
    marginTop: '8px',
  },
  promptWrap: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
  },
  promptBtn: {
    border: '1px solid #475569',
    background: '#1e293b',
    color: '#e2e8f0',
    borderRadius: '999px',
    padding: '8px 12px',
    cursor: 'pointer',
  },
  message: {
    padding: '10px 12px',
    borderRadius: '10px',
    marginBottom: '8px',
    lineHeight: 1.4,
    whiteSpace: 'pre-wrap',
  },
  user: {
    background: '#1d4ed8',
    marginLeft: '20%',
  },
  assistant: {
    background: '#1e293b',
    border: '1px solid #334155',
    marginRight: '20%',
  },
  form: {
    display: 'flex',
    gap: '8px',
    marginTop: '6px',
  },
  input: {
    flex: 1,
    borderRadius: '10px',
    border: '1px solid #475569',
    background: '#0b1220',
    color: '#e2e8f0',
    padding: '10px 12px',
  },
  send: {
    border: 'none',
    borderRadius: '10px',
    background: '#38bdf8',
    color: '#082f49',
    fontWeight: 700,
    padding: '0 14px',
    cursor: 'pointer',
  },
};

function App() {
  const [messages, setMessages] = useState([
    { role: 'assistant', text: 'Connect your bank account, then ask about your recent spending.' },
  ]);
  const [input, setInput] = useState('');
  const [summary, setSummary] = useState({
    connected: false,
    totalSpent: 0,
    transactionCount: 0,
    categories: [],
  });
  const [loading, setLoading] = useState(false);
  const [linkToken, setLinkToken] = useState(null);
  const [connecting, setConnecting] = useState(false);
  const [apiError, setApiError] = useState('');

  useEffect(() => {
    let cancelled = false;
    readApiResponse(fetch('/api/summary'))
      .then((data) => {
        if (!cancelled) setSummary(data);
      })
      .catch((error) => {
        if (!cancelled) setApiError(error.message);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!linkToken) return undefined;
    if (!window.Plaid) {
      setApiError('Plaid Link could not be loaded. Check your network connection and try again.');
      setConnecting(false);
      setLinkToken(null);
      return undefined;
    }

    const handler = window.Plaid.create({
      token: linkToken,
      onSuccess: async (publicToken) => {
        setConnecting(true);
        setApiError('');
        try {
          await readApiResponse(fetch('/api/plaid/exchange', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ public_token: publicToken }),
          }));
          const data = await readApiResponse(fetch('/api/summary'));
          setSummary(data);
        } catch (error) {
          setApiError(error.message);
        } finally {
          setConnecting(false);
          setLinkToken(null);
        }
      },
      onExit: () => {
        setConnecting(false);
        setLinkToken(null);
      },
    });
    handler.open();

    return () => handler.destroy();
  }, [linkToken]);

  const connectBank = async () => {
    setConnecting(true);
    setApiError('');
    try {
      const data = await readApiResponse(fetch('/api/plaid/link-token', { method: 'POST' }));
      setLinkToken(data.link_token);
    } catch (error) {
      setApiError(error.message);
      setConnecting(false);
    }
  };

  const askQuestion = async (rawQuestion) => {
    const question = rawQuestion.trim();
    if (!question || loading || !summary.connected) return;

    const history = messages
      .slice(1)
      .filter((message) => !message.error)
      .map(({ role, text }) => ({ role, text }));
    setMessages((current) => [...current, { role: 'user', text: question }]);
    setInput('');
    setLoading(true);

    try {
      const data = await readApiResponse(fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, history }),
      }));
      setMessages((current) => [...current, { role: 'assistant', text: data.answer }]);
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', text: error.message, error: true }]);
    } finally {
      setLoading(false);
    }
  };

  const submitQuestion = (event) => {
    event.preventDefault();
    askQuestion(input);
  };

  return (
    <div style={styles.page}>
      <div style={styles.shell}>
        <div style={styles.card}>
          <h1 style={{ margin: 0 }}>Personal Finance Chatbot</h1>
          <p style={{ margin: '8px 0 0', color: '#94a3b8' }}>
            {summary.connected ? 'Last 30 days of Plaid transactions' : 'Connect a bank to analyze your spending.'}
          </p>
          <div style={styles.row}>
            <button type="button" style={styles.promptBtn} onClick={connectBank} disabled={connecting}>
              {connecting ? 'Connecting...' : summary.connected ? 'Reconnect bank account' : 'Connect bank account'}
            </button>
          </div>
          {apiError ? <p role="alert" style={{ color: '#fca5a5' }}>{apiError}</p> : null}
          <div style={styles.row}>
            <span>Spent this month</span>
            <strong>{formatMoney(summary.monthToDate?.totalSpent)}</strong>
          </div>
          <div style={styles.row}>
            <span>Spent in last 30 days</span>
            <strong>{formatMoney(summary.totalSpent)}</strong>
          </div>
          <div style={styles.row}>
            <span>Transactions (last 30 days)</span>
            <strong>{summary.transactionCount}</strong>
          </div>
          {summary.categories?.length ? (
            <div style={{ marginTop: '12px' }}>
              <div style={{ color: '#94a3b8', fontSize: '0.9em' }}>Top categories (last 30 days)</div>
              {summary.categories.slice(0, 5).map((category) => (
                <div key={category.name} style={styles.row}>
                  <span>{category.name}</span>
                  <span>{formatMoney(category.total)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div style={styles.card}>
          <div style={styles.promptWrap}>
            {quickPrompts.map((prompt) => (
              <button key={prompt} type="button" style={styles.promptBtn} onClick={() => askQuestion(prompt)}
                disabled={!summary.connected || loading}>
                {prompt}
              </button>
            ))}
          </div>
        </div>

        <div style={styles.card}>
          {messages.map((message, index) => (
            <div
              key={`${message.role}-${index}`}
              style={{
                ...styles.message,
                ...(message.role === 'user' ? styles.user : styles.assistant),
              }}
            >
              {message.text}
            </div>
          ))}
          {loading ? <div style={{ color: '#94a3b8' }}>Thinking...</div> : null}
          <form style={styles.form} onSubmit={submitQuestion}>
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask your question"
              style={styles.input}
              disabled={!summary.connected || loading}
            />
            <button type="submit" style={styles.send} disabled={!summary.connected || loading}>Send</button>
          </form>
        </div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
