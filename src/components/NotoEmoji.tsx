import { useState } from 'react';

interface NotoEmojiProps {
  /** Unicode codepoint slug for Google Noto animated emoji (e.g. '1f389', '26a1', '1f4e6') */
  code: string;
  /** Native emoji fallback when offline or blocked */
  fallback: string;
  size?: number;
  className?: string;
}

export function NotoEmoji({ code, fallback, size = 24, className = '' }: NotoEmojiProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        className={`inline-flex items-center justify-center leading-none select-none ${className}`}
        style={{ width: size, height: size, fontSize: Math.round(size * 0.82) }}
        aria-hidden="true"
      >
        {fallback}
      </span>
    );
  }

  return (
    <img
      src={`https://fonts.gstatic.com/s/e/notoemoji/latest/${code}/512.webp`}
      alt={fallback}
      width={size}
      height={size}
      onError={() => setFailed(true)}
      className={`inline-block shrink-0 select-none pointer-events-none ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
