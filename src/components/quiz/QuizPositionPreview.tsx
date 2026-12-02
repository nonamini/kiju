/**
 * Compact Tactical Quiz Position Preview Component.
 * Reconstructs the board position from the start SFEN and USI move sequence,
 * rendering a perspective-aligned Shogi board without answer clues.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import React, { useMemo } from 'react';
import { Shogi } from 'shogi.js';
import { TacticalQuizCard } from '../../types/quiz';
import { Square } from '../../types/shogi';
import { ShogiBoard } from '../../utils/shogiBoard';
import { parseUsiMove } from '../../utils/shogiRules';
import { StudioShogiBoardView } from '../board/StudioShogiBoardView';

export interface QuizPositionPreviewProps {
  card: TacticalQuizCard;
  className?: string;
}

export const QuizPositionPreview: React.FC<QuizPositionPreviewProps> = ({
  card,
  className,
}) => {
  const board = useMemo(() => {
    const b = ShogiBoard.fromSfen(card.startSfen);
    let prevTo: Square | undefined;

    card.usiMovesToPosition.forEach((usi, i) => {
      const move = parseUsiMove(usi, b, i + 1, b.getTurn(), prevTo);
      if (move) {
        b.applyMove(move);
        prevTo = move.to;
      }
    });

    const s = new Shogi();
    try {
      s.initializeFromSFENString(b.toSfen());
    } catch {
      // Fallback to empty/default Shogi state if SFEN is malformed
    }
    return s;
  }, [card.startSfen, card.usiMovesToPosition]);

  return (
    <div className={className ?? 'w-full'}>
      <StudioShogiBoardView
        shogi={board}
        isFlipped={card.sideToMove === 'w'}
        className="w-full"
      />
    </div>
  );
};
