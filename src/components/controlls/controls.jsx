import styles from './controls.module.css';
import { useState } from 'react';

export function Controls({ isDisabled, onSend }) {
  const [content, setContent] = useState("");

  function handleInputChange(event) {
    setContent(event.target.value);
  }

  function handleSend() {
    const trimmed = content.trim();
    if (trimmed.length > 0) {
      onSend(trimmed);
      setContent("");
    }
  }

  function handleEnterPress(event) {
    if(event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault(); // Prevents new line
      handleSend(); // Calls the send function
    }
  }
  return (
    <div className={styles.controls}>
      <div className={styles.inputRow}>
        <textarea
          disabled={isDisabled}
          className={styles.textarea}
          placeholder="Message AI Chatbot"
          value={content}
          onChange={handleInputChange} 
          onKeyDown={handleEnterPress}
        />
        <button className={styles.sendButton} disabled={isDisabled} onClick={handleSend}>
          <SendIcon />
        </button>
      </div>
    </div>
  );
}

function SendIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      height="24"
      viewBox="0 0 24 24"
      width="24"
      fill="currentColor"
    >
      <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
    </svg>
  );
}
