import React from 'react';
import ReactDOM from 'react-dom/client';
import { useEffect, useState } from 'react';

const quickPrompts = [
  'where did my money go this month?',
  'how can i save $300?',
  'what are my top categories?',
];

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
    { role: 'assistant', text: 'Ask where your money went or how to save $300 this month.' },
  ]);
  const [input, setInput] = useState('');
  const [summary, setSummary] = useState({ totalSpent: 0, transactionCount: 0, categories: [] });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch('/api/summary')
      .then((res) => res.json())
      .then((data) => setSummary(data))
      .catch(() => setSummary({ totalSpent: 0, transactionCount: 0, categories: [] }));
  }, []);

  const submitQuestion = async (event) => {
    event.preventDefault();
    const question = input.trim();
    if (!question || loading) return;

    setMessages((current) => [...current, { role: 'user', text: question }]);
    setInput('');
    setLoading(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      const data = await response.json();
      setMessages((current) => [...current, { role: 'assistant', text: data.answer }]);
    } catch {
      setMessages((current) => [...current, { role: 'assistant', text: 'Request failed. Try again.' }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={styles.page}>
      <div style={styles.shell}>
        <div style={styles.card}>
          <h1 style={{ margin: 0 }}>Personal Finance Chatbot</h1>
          <p style={{ margin: '8px 0 0', color: '#94a3b8' }}>Minimal demo with fewer files and no external integrations.</p>
          <div style={styles.row}>
            <span>Monthly spend</span>
            <strong>${summary.totalSpent.toFixed(2)}</strong>
          </div>
          <div style={styles.row}>
            <span>Transactions</span>
            <strong>{summary.transactionCount}</strong>
          </div>
        </div>

        <div style={styles.card}>
          <div style={styles.promptWrap}>
            {quickPrompts.map((prompt) => (
              <button key={prompt} type="button" style={styles.promptBtn} onClick={() => setInput(prompt)}>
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
            />
            <button type="submit" style={styles.send} disabled={loading}>Send</button>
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
