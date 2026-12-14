/**
 * Compact Tactical Quiz Position Preview Component.
 * Reconstructs the board position from the start SFEN and USI move sequence,
 * rendering a perspective-aligned Shogi board without answer clues.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import React, { useMemo } from 'react';
import { TacticalQuizCard } from '../../types/quiz';
import { applyUsiMovesToShogi } from '../../utils/shogiJsHelper';
import { StudioShogiBoardView } from '../board/StudioShogiBoardView';

export interface QuizPositionPreviewProps {
  card: TacticalQuizCard;
  className?: string;
}

export const QuizPositionPreview: React.FC<QuizPositionPreviewProps> = ({
  card,
  className,
}) => {
  const board = useMemo(
    () => applyUsiMovesToShogi(card.startSfen, card.usiMovesToPosition),
    [card.startSfen, card.usiMovesToPosition]
  );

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
