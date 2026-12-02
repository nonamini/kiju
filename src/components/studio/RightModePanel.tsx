/**
 * Right Mode Panel Dispatcher for SingleScreenStudioPage.
 * Dispatches between the six studio operation modes without changing runtime state or behavior.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React from 'react';

export type StudioRightMode =
  | 'STUDY'
  | 'SHOGI_TRACE'
  | 'AI_MATCH'
  | 'QUIZ'
  | 'TSUMEGO'
  | 'RESIGN_MATE';

export interface RightModePanelProps {
  activeMode: StudioRightMode;
  studyContent: React.ReactNode;
  shogiTraceContent: React.ReactNode;
  aiMatchContent: React.ReactNode;
  quizContent: React.ReactNode;
  tsumegoContent: React.ReactNode;
  resignMateContent: React.ReactNode;
}

/** Dispatches the studio right-hand mode panel according to activeMode. */
export const RightModePanel: React.FC<RightModePanelProps> = ({
  activeMode,
  studyContent,
  shogiTraceContent,
  aiMatchContent,
  quizContent,
  tsumegoContent,
  resignMateContent,
}) => {
  switch (activeMode) {
    case 'STUDY':
      return <>{studyContent}</>;
    case 'SHOGI_TRACE':
      return <>{shogiTraceContent}</>;
    case 'AI_MATCH':
      return <>{aiMatchContent}</>;
    case 'QUIZ':
      return <>{quizContent}</>;
    case 'TSUMEGO':
      return <>{tsumegoContent}</>;
    case 'RESIGN_MATE':
      return <>{resignMateContent}</>;
  }
};
