/**
 * Sub-second (0.00s) Match Clock Display Component & Pure Formatter.
 * Isolates 50ms centisecond interpolation inside this leaf component so the
 * Studio board does not re-render 20 times per second.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface AiThinkingBudgetSnapshot {
  side: 0 | 1;
  startedAtMs: number;
  budgetMs: number;
}

export interface SideClockDisplayInput {
  side: 0 | 1;
  isActiveTickingSide: boolean;
  isMatchEnded: boolean;
  baseTimeMin: number;
  byoyomiSec: number;
  remainingSec: number;
  byoyomiRemainingSec: number;
  tickAnchorMs: number;
  nowMs: number;
  aiThinking: AiThinkingBudgetSnapshot | null;
}

export interface FormattedClockReading {
  text: string;
  isSubSecond: boolean;
  isUrgent: boolean;
  isAiBudgetOnly: boolean;
  hasDisplay: boolean;
  aiBudgetSubText?: string;
}

function formatMinutesSeconds(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** Pure formatter for match clock readings with 0.00s interpolation for per-move, byoyomi, <=10s, and AI thinking budgets. */
export function computeFormattedClockReading(
  input: SideClockDisplayInput
): FormattedClockReading {
  const isAiThinkingThisSide =
    !input.isMatchEnded &&
    input.aiThinking !== null &&
    input.aiThinking.side === input.side;

  const aiRemainingMs = isAiThinkingThisSide
    ? Math.max(
        0,
        input.aiThinking!.budgetMs -
          Math.max(0, input.nowMs - input.aiThinking!.startedAtMs)
      )
    : 0;

  // Unlimited time control: show AI's per-move thinking budget while AI is thinking
  if (input.baseTimeMin === 0 && input.byoyomiSec === 0) {
    if (isAiThinkingThisSide) {
      return {
        text: `${(aiRemainingMs / 1000).toFixed(2)}s`,
        isSubSecond: true,
        isUrgent: aiRemainingMs <= 3000,
        isAiBudgetOnly: true,
        hasDisplay: true,
      };
    }
    return {
      text: '--:--',
      isSubSecond: false,
      isUrgent: false,
      isAiBudgetOnly: false,
      hasDisplay: false,
    };
  }

  const elapsedSinceTickSec =
    input.isActiveTickingSide && !input.isMatchEnded
      ? Math.min(0.99, Math.max(0, (input.nowMs - input.tickAnchorMs) / 1000))
      : 0;

  // Case A: Main time remaining
  if (input.remainingSec > 0) {
    if (input.remainingSec <= 10) {
      const exactSec =
        input.isActiveTickingSide && !input.isMatchEnded
          ? Math.max(0, input.remainingSec - elapsedSinceTickSec)
          : input.remainingSec;
      return {
        text: `${exactSec.toFixed(2)}s`,
        isSubSecond: true,
        isUrgent: true,
        isAiBudgetOnly: false,
        hasDisplay: true,
      };
    }
    return {
      text: formatMinutesSeconds(input.remainingSec),
      isSubSecond: false,
      isUrgent: false,
      isAiBudgetOnly: false,
      hasDisplay: true,
      aiBudgetSubText: isAiThinkingThisSide
        ? `${(aiRemainingMs / 1000).toFixed(2)}s`
        : undefined,
    };
  }

  // Case B: Byoyomi / 1-move N sec
  if (input.byoyomiSec > 0) {
    const exactByo =
      input.byoyomiRemainingSec <= 0
        ? 0
        : input.isActiveTickingSide && !input.isMatchEnded
          ? Math.max(0, input.byoyomiRemainingSec - elapsedSinceTickSec)
          : input.byoyomiRemainingSec;
    return {
      text: `${exactByo.toFixed(2)}s`,
      isSubSecond: true,
      isUrgent: exactByo <= 5,
      isAiBudgetOnly: false,
      hasDisplay: true,
      aiBudgetSubText:
        isAiThinkingThisSide &&
        input.aiThinking!.budgetMs < input.byoyomiRemainingSec * 1000
          ? `${(aiRemainingMs / 1000).toFixed(2)}s`
          : undefined,
    };
  }

  // Case C: Sudden death expired
  return {
    text: '0.00s',
    isSubSecond: true,
    isUrgent: true,
    isAiBudgetOnly: false,
    hasDisplay: true,
  };
}

export interface MatchClockTimeTextProps {
  variant: 'komadai' | 'hud' | 'physical';
  side: 0 | 1;
  isActiveTickingSide: boolean;
  isMatchEnded: boolean;
  baseTimeMin: number;
  byoyomiSec: number;
  remainingSec: number;
  byoyomiRemainingSec: number;
  aiThinking: AiThinkingBudgetSnapshot | null;
  className?: string;
}

/** Self-contained 50ms sub-second clock display for Komadai, HUD, and Physical Clock. */
export const MatchClockTimeText: React.FC<MatchClockTimeTextProps> = ({
  variant,
  side,
  isActiveTickingSide,
  isMatchEnded,
  baseTimeMin,
  byoyomiSec,
  remainingSec,
  byoyomiRemainingSec,
  aiThinking,
  className = '',
}) => {
  const { t } = useTranslation();
  const anchorRef = useRef<number>(
    typeof performance !== 'undefined' ? performance.now() : Date.now()
  );
  const [, setTick] = useState(0);

  useEffect(() => {
    anchorRef.current =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
  }, [
    remainingSec,
    byoyomiRemainingSec,
    isActiveTickingSide,
    aiThinking?.startedAtMs,
  ]);

  const isAiThinkingThisSide =
    !isMatchEnded && aiThinking !== null && aiThinking.side === side;
  const needsSubSecondInterval =
    !isMatchEnded &&
    (isAiThinkingThisSide ||
      (isActiveTickingSide &&
        ((baseTimeMin > 0 && remainingSec <= 10) ||
          (remainingSec <= 0 && byoyomiSec > 0))));

  useEffect(() => {
    if (!needsSubSecondInterval) return;
    const id = window.setInterval(() => {
      setTick((prev) => (prev + 1) % 1000000);
    }, 50);
    return () => window.clearInterval(id);
  }, [needsSubSecondInterval]);

  const nowMs =
    typeof performance !== 'undefined' ? performance.now() : Date.now();
  const reading = computeFormattedClockReading({
    side,
    isActiveTickingSide,
    isMatchEnded,
    baseTimeMin,
    byoyomiSec,
    remainingSec,
    byoyomiRemainingSec,
    tickAnchorMs: anchorRef.current,
    nowMs,
    aiThinking,
  });

  if (variant === 'komadai') {
    if (!reading.hasDisplay) return null;
    return (
      <span
        className={`text-[11px] font-mono font-bold tabular-nums px-1.5 py-0.5 rounded border shrink-0 ${
          reading.isAiBudgetOnly
            ? 'bg-sky-950/60 text-sky-200 border-sky-500/40'
            : reading.isUrgent
              ? 'bg-red-950/60 text-red-300 border-red-500/50'
              : 'bg-black/40 text-amber-200/90 border-amber-500/30'
        } ${className}`}
      >
        {reading.isAiBudgetOnly ? `🤖 ${reading.text}` : reading.text}
        {reading.aiBudgetSubText && (
          <span className="ml-1 text-[10px] text-sky-300">
            ({t('studio.match.ai_think_remaining_badge', { time: reading.aiBudgetSubText })})
          </span>
        )}
      </span>
    );
  }

  if (variant === 'physical') {
    const colorClass = reading.isUrgent
      ? 'text-red-400 font-bold'
      : reading.isAiBudgetOnly
        ? 'text-sky-300'
        : className;
    const sizeClass = reading.isSubSecond
      ? 'text-lg sm:text-xl tracking-tight'
      : 'text-xl sm:text-2xl tracking-widest';
    return (
      <span
        className={`font-mono font-black tabular-nums whitespace-nowrap ${sizeClass} ${colorClass}`}
      >
        {reading.text}
      </span>
    );
  }

  // variant === 'hud'
  return (
    <span className={`inline-flex items-baseline gap-1.5 font-mono tabular-nums ${className}`}>
      <span
        className={`text-base font-black ${
          reading.isUrgent
            ? 'text-red-400'
            : reading.isAiBudgetOnly
              ? 'text-sky-300'
              : 'text-slate-100'
        }`}
      >
        {reading.text}
      </span>
      {reading.aiBudgetSubText && (
        <span className="text-[10px] font-semibold text-sky-300">
          ({t('studio.match.ai_think_remaining_badge', { time: reading.aiBudgetSubText })})
        </span>
      )}
    </span>
  );
};
