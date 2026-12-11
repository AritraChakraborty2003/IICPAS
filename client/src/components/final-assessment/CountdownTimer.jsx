'use client';
/**
 * Countdown synced to the SERVER clock. The server sends expiresAt and
 * serverNow; we keep the offset so a wrong PC clock cannot add time.
 * (The server rejects late answers anyway.)
 */
import { useEffect, useRef, useState } from 'react';
import styles from './FinalAssessment.module.css';

const fmt = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export default function CountdownTimer({ expiresAt, serverOffsetMs = 0, onExpire, onTick }) {
  const end = new Date(expiresAt).getTime();
  const [left, setLeft] = useState(() => end - (Date.now() + serverOffsetMs));
  const fired = useRef(false);

  useEffect(() => {
    const t = setInterval(() => {
      const ms = end - (Date.now() + serverOffsetMs);
      setLeft(ms);
      if (onTick) onTick(ms);
      if (ms <= 0 && !fired.current) {
        fired.current = true;
        clearInterval(t);
        if (onExpire) onExpire();
      }
    }, 250);
    return () => clearInterval(t);
  }, [end, serverOffsetMs, onExpire, onTick]);

  const cls = [styles.timer, left <= 60000 ? styles.timerDanger : left <= 5 * 60000 ? styles.timerWarn : ''].join(' ');
  return (
    <div className={cls} role="timer" aria-label={`Time left ${fmt(left)}`}>
      <span className={styles.timerLabel}>TIME LEFT</span>
      {fmt(left)}
    </div>
  );
}
