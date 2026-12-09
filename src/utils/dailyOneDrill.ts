/**
 * Daily 1-Question 30-Second Drill Picker (Issue #107).
 * Selects a single high-priority position from the user's quiz pool / SRS
 * cards so HomePage stays focused without exposing overwhelming backlog counts.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import type { TacticalQuizCard } from '../types/quiz';
import type { SRSReviewCard } from '../types/srs';
import {
  applySm2Review,
  isCardDue,
} from './sm2Scheduler';
import { loadSrsCards, saveSrsCards } from './srsStorage';

export interface DailyOneDrillSelection {
  card: TacticalQuizCard;
  isDue: boolean;
}

/**
 * Picks a single daily drill card:
 * 1. Due SRS-linked card (oldest due first), or
 * 2. Newest enabled quiz card from recent games.
 */
export function pickDailyOneDrill(
  quizCards: TacticalQuizCard[],
  srsCards: SRSReviewCard[],
  todayIso?: string
): DailyOneDrillSelection | null {
  const enabled = quizCards.filter((c) => c.isEnabled !== false);
  if (enabled.length === 0) return null;

  const srsById = new Map<string, SRSReviewCard>();
  for (const s of srsCards) {
    srsById.set(s.id, s);
  }

  const todayDate = todayIso ? new Date(todayIso) : undefined;
  for (const card of enabled) {
    const srs = srsById.get(card.id);
    if (srs && isCardDue(srs, todayDate)) {
      return { card, isDue: true };
    }
  }

  const sortedByNewest = [...enabled].sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );
  const picked = sortedByNewest[0];
  return picked ? { card: picked, isDue: false } : null;
}

/**
 * Updates SRS scheduling for a card after completing the daily 30s drill.
 */
export function recordDailyDrillOutcome(
  cardId: string,
  correct: boolean
): void {
  const cards = loadSrsCards();
  const idx = cards.findIndex((c) => c.id === cardId);
  const existing = idx >= 0 ? cards[idx] : undefined;
  if (!existing) return;

  const updated = applySm2Review(existing, {
    isCorrect: correct,
    mistakeCount: correct ? 0 : 1,
    hintPenaltyScore: 0,
  });
  const next = [...cards];
  next[idx] = updated;
  saveSrsCards(next);
}
