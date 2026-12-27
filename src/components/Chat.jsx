import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { CloseIcon, RefreshIcon, SendIcon, SparkIcon } from './Icons.jsx';

const SUGGESTIONS = [
  'Where did my money go this month?',
  'How can I save $300?',
  'What subscriptions am I paying for?',
  'How does this month compare to last month?',
];

const WELCOME = {
  role: 'assistant',
  welcome: true,
  text: 'Hi! I can see your accounts and the last 6 months of transactions. Ask me where your money went, how to reach a savings goal, or what is recurring.',
};

const STORAGE_KEY = 'finance-chat-v1';

function loadSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return Array.isArray(saved) && saved.length ? saved : null;
  } catch {
    return null;
  }
}

// Render plain-text answers: "- " lines become bullet lists, the rest paragraphs.
function MessageText({ text }) {
  const blocks = [];
  for (const raw of text.replace(/\*\*/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const bullet = line.match(/^[-*•]\s+(.*)/);
    if (bullet) {
      const last = blocks[blocks.length - 1];
      if (last?.type === 'list') last.items.push(bullet[1]);
      else blocks.push({ type: 'list', items: [bullet[1]] });
    } else {
      blocks.push({ type: 'p', text: line });
    }
  }
  return blocks.map((block, i) => (block.type === 'list'
    ? <ul key={i}>{block.items.map((item, j) => <li key={j}>{item}</li>)}</ul>
    : <p key={i}>{block.text}</p>));
}

export function Chat({ connected, onClose }) {
  const [messages, setMessages] = useState(() => loadSaved() || [WELCOME]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-40))); } catch { /* ignore */ }
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  const resize = () => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  };

  const ask = async (raw) => {
    const question = raw.trim();
    if (!question || loading || !connected) return;
    const history = messages
      .filter((m) => !m.welcome && !m.error)
      .map(({ role, text }) => ({ role, text }));
    setMessages((current) => [...current, { role: 'user', text: question }]);
    setInput('');
    requestAnimationFrame(resize);
    setLoading(true);
    try {
      const data = await api('/api/chat', { method: 'POST', body: { question, history } });
      setMessages((current) => [...current, { role: 'assistant', text: data.answer }]);
    } catch (error) {
      setMessages((current) => [...current, { role: 'assistant', text: error.message, error: true }]);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  const onKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      ask(input);
    }
  };

  const showSuggestions = connected && !loading && messages.filter((m) => m.role === 'user').length === 0;

  return (
    <div className="chat">
      <header className="chat-head">
        <span className="chat-mark"><SparkIcon width={16} height={16} /></span>
        <div className="grow">
          <h2 className="chat-title">Finance assistant</h2>
          <p className="chat-sub">Answers from your own transactions</p>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setMessages([WELCOME])}
          title="Start a new chat"
          aria-label="Start a new chat"
          disabled={loading}
        >
          <RefreshIcon width={16} height={16} />
        </button>
        {onClose && (
          <button type="button" className="icon-btn chat-close" onClick={onClose} aria-label="Close chat">
            <CloseIcon width={16} height={16} />
          </button>
        )}
      </header>

      <div className="chat-messages" ref={listRef} aria-live="polite">
        {messages.map((m, i) => (
          <Fragment key={i}>
            <div className={`msg ${m.role} ${m.error ? 'error' : ''}`}>
              <MessageText text={m.text} />
            </div>
          </Fragment>
        ))}
        {loading && (
          <div className="msg assistant typing" aria-label="Assistant is typing">
            <span /><span /><span />
          </div>
        )}
        {!connected && (
          <p className="chat-hint">Connect a bank to start chatting about your money.</p>
        )}
      </div>

      {showSuggestions && (
        <div className="suggestions">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="suggestion" onClick={() => ask(s)}>{s}</button>
          ))}
        </div>
      )}

      <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
        <textarea
          ref={inputRef}
          rows={1}
          value={input}
          onChange={(e) => { setInput(e.target.value); resize(); }}
          onKeyDown={onKeyDown}
          placeholder={connected ? 'Ask about your spending…' : 'Connect a bank first'}
          disabled={!connected || loading}
          aria-label="Your question"
        />
        <button type="submit" className="send-btn" disabled={!connected || loading || !input.trim()} aria-label="Send">
          <SendIcon width={16} height={16} />
        </button>
      </form>
      <p className="chat-foot">AI answers can be wrong. Double-check before making big decisions.</p>
    </div>
  );
}
