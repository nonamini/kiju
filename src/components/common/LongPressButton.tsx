/**
 * Long-Press Confirmation Button (Issue #103).
 * Prevents accidental taps during face-to-face Zen mode matches by requiring
 * a sustained hold (default 1500ms) with a smooth visual progress bar.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useEffect, useRef, useState } from 'react';

export const LONG_PRESS_EXIT_ZEN_MS = 1500;

export interface LongPressButtonProps {
  durationMs?: number;
  onComplete: () => void;
  className?: string;
  hintLabel?: string;
  children: React.ReactNode;
}

export const LongPressButton: React.FC<LongPressButtonProps> = ({
  durationMs = LONG_PRESS_EXIT_ZEN_MS,
  onComplete,
  className = '',
  hintLabel,
  children,
}) => {
  const [progress, setProgress] = useState<number>(0);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number | null>(null);
  const completedRef = useRef<boolean>(false);

  const stopHold = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    startTimeRef.current = null;
    completedRef.current = false;
    setProgress(0);
  };

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    stopHold();
    startTimeRef.current = performance.now();

    const tick = (now: number) => {
      if (startTimeRef.current === null || completedRef.current) return;
      const elapsed = now - startTimeRef.current;
      const pct = Math.min(100, (elapsed / durationMs) * 100);
      setProgress(pct);
      if (pct >= 100) {
        completedRef.current = true;
        rafRef.current = null;
        setProgress(0);
        onComplete();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  return (
    <button
      type="button"
      onPointerDown={handlePointerDown}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
      className={`relative overflow-hidden select-none touch-none ${className}`}
    >
      {progress > 0 && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 bg-amber-500/35 pointer-events-none transition-none"
          style={{ width: `${progress}%` }}
        />
      )}
      <span className="relative z-10 flex items-center justify-between w-full gap-2">
        <span className="flex items-center gap-2">{children}</span>
        {hintLabel && (
          <span className="text-[10px] text-amber-300/80 font-normal shrink-0">
            {hintLabel}
          </span>
        )}
      </span>
    </button>
  );
};
