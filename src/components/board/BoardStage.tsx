/**
 * Composite Board Stage Component.
 * Combines the central Studio board view, optional top/bottom piece stands (Komadai),
 * board overlays (e.g., promotion dialog), and optional header/footer slots.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React from 'react';
import {
  StudioShogiBoardView,
  type StudioShogiBoardViewProps,
} from './StudioShogiBoardView';
import {
  StudioKomadaiView,
  type StudioKomadaiViewProps,
} from './StudioKomadaiView';

const DEFAULT_BOARD_WRAPPER_CLASS_NAME =
  'relative flex-1 min-h-[260px] sm:min-h-[300px] w-full flex items-center justify-center overflow-hidden';

export interface BoardStageProps {
  /** Props forwarded to the central StudioShogiBoardView. */
  boardProps: StudioShogiBoardViewProps;
  /** Optional props for the upper piece stand (Komadai). */
  topKomadai?: StudioKomadaiViewProps | null;
  /** Optional props for the lower piece stand (Komadai). */
  bottomKomadai?: StudioKomadaiViewProps | null;
  /** Optional slot rendered above the upper piece stand. */
  headerSlot?: React.ReactNode;
  /** Optional overlay rendered inside the board wrapper above the board. */
  boardOverlay?: React.ReactNode;
  /** Optional slot rendered below the lower piece stand. */
  footerSlot?: React.ReactNode;
  /** Optional click handler on the board wrapper container. */
  onBoardWrapperClick?: React.MouseEventHandler<HTMLDivElement>;
  /** Custom class name for the central board wrapper container. */
  boardWrapperClassName?: string;
  /** Optional outer container class name. Renders a Fragment when omitted. */
  className?: string;
}

/** Composite stage unifying board, top/bottom Komadai stands, overlays, and surrounding slots. */
export const BoardStage: React.FC<BoardStageProps> = ({
  boardProps,
  topKomadai,
  bottomKomadai,
  headerSlot,
  boardOverlay,
  footerSlot,
  onBoardWrapperClick,
  boardWrapperClassName = DEFAULT_BOARD_WRAPPER_CLASS_NAME,
  className,
}) => {
  const content = (
    <>
      {headerSlot}
      {topKomadai && (
        <StudioKomadaiView
          {...topKomadai}
          className={topKomadai.className ?? 'w-full shrink-0'}
        />
      )}
      <div onClick={onBoardWrapperClick} className={boardWrapperClassName}>
        <StudioShogiBoardView {...boardProps} />
        {boardOverlay}
      </div>
      {bottomKomadai && (
        <StudioKomadaiView
          {...bottomKomadai}
          className={bottomKomadai.className ?? 'w-full shrink-0'}
        />
      )}
      {footerSlot}
    </>
  );

  if (className) {
    return <div className={className}>{content}</div>;
  }

  return content;
};
