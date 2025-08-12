import React from 'react';
import Markdown from 'react-markdown';
import styles from './chat.module.css';

const Welcome_message = {
  role: 'assistant',
  content: 'Welcome to AI Chatbot, how can I help you?'
};

export function Chat({ messages }) {
  const chatRef = React.useRef(null);
  const [isAtBottom, setIsAtBottom] = React.useState(true);

  const scrollToBottom = React.useCallback((behavior = 'smooth') => {
    const el = chatRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  }, []);

  // Jump to bottom on mount (no animation)
  React.useLayoutEffect(() => {
    scrollToBottom('auto');
  }, [scrollToBottom]);

  // Smoothly scroll on new messages only if user is near bottom
  React.useLayoutEffect(() => {
    if (!isAtBottom) return;
    // Let layout/Markdown settle first
    requestAnimationFrame(() => scrollToBottom('smooth'));
  }, [messages, isAtBottom, scrollToBottom]);

  // Keep track of whether user is near bottom to avoid yanking them
  const handleScroll = React.useCallback(() => {
    const el = chatRef.current;
    if (!el) return;
    const threshold = 80; // px
    const atBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
    setIsAtBottom(atBottom);
  }, []);

  // If messages include images, re-scroll after they load
  React.useEffect(() => {
    const el = chatRef.current;
    if (!el) return;
    const imgs = Array.from(el.querySelectorAll('img'));
    if (!imgs.length) return;

    let pending = imgs.filter(img => !img.complete).length;
    if (!pending) return;

    const onLoad = () => {
      pending -= 1;
      if (pending === 0 && isAtBottom) scrollToBottom('smooth');
    };

    imgs.forEach(img => {
      if (!img.complete) img.addEventListener('load', onLoad, { once: true });
    });

    return () => imgs.forEach(img => img.removeEventListener('load', onLoad));
  }, [messages, isAtBottom, scrollToBottom]);

  return (
    <div
      ref={chatRef}
      className={styles.chat}
      onScroll={handleScroll}
      aria-live="polite"
    >
      {/* Static welcome message */}
      <div data-role={Welcome_message.role} className={styles.message}>
        {Welcome_message.content}
      </div>

      {/* User & assistant messages */}
      {messages.map(({ role, content }, index) => (
        <div key={index} data-role={role} className={styles.message}>
          <Markdown>{content}</Markdown>
        </div>
      ))}
    </div>
  );
}
