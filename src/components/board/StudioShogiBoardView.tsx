/**
 * Studio-Grade High-Fidelity SVG Shogi Board View.
 * Supports authentic Kaya SVG base + bespoke vector palettes (wood, dark, slate) + custom SVG/image,
 * along with single-kanji wood sprites (default), carved 2-kanji vector pieces, and custom sprite sheets.
 * Driven directly by standard shogi.js board state.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React, { useId } from 'react';
import { Shogi } from 'shogi.js';
import { getPieceSpriteCoords } from './pieceSprites';
import {
  BeginnerAssistConfig,
  computeBoardAssistMap,
} from '../../utils/boardAssistOverlay';
import {
  BOARD_HEIGHT,
  BOARD_RANK_LABELS,
  BOARD_RANK_LABELS_FLIPPED,
  BOARD_WIDTH,
  CELL_H,
  CELL_W,
  GRID_START_X,
  GRID_START_Y,
  VIEW_HEIGHT,
  VIEW_MIN_X,
  VIEW_MIN_Y,
  VIEW_WIDTH,
  useBoardAppearance,
} from '../../hooks/useBoardAppearance';

export interface StudioBoardSquare {
  x: number; // 1-9 (File / 筋)
  y: number; // 1-9 (Rank / 段)
}

export interface StudioCandidateArrow {
  from?: StudioBoardSquare;
  to: StudioBoardSquare;
  /** 1 = best candidate, 2 = second, 3 = third */
  rank: number;
  label: string;
  /** Kanji label rendered inside the cell when the candidate is a drop move (!from). */
  dropPieceLabel?: string;
  /** Side making the drop (0 = Sente, 1 = Gote) so ghost piece orientation matches board turn. */
  dropPieceColor?: 0 | 1;
}

export interface StudioThreatArrow {
  from?: StudioBoardSquare;
  to: StudioBoardSquare;
  label: string;
  dropPieceLabel?: string;
  dropPieceColor?: 0 | 1;
}

export interface StudioShogiBoardViewProps {
  shogi: Shogi;
  isFlipped?: boolean;
  selectedSquare?: StudioBoardSquare | null;
  targetSquares?: StudioBoardSquare[];
  lastMove?: { from?: StudioBoardSquare; to: StudioBoardSquare } | null;
  diffHighlightSquares?: StudioBoardSquare[];
  hintSquares?: StudioBoardSquare[];
  candidateArrows?: StudioCandidateArrow[];
  threatArrow?: StudioThreatArrow | null;
  assistConfig?: BeginnerAssistConfig;
  assistViewerColor?: 0 | 1;
  onSquareClick?: (square: StudioBoardSquare) => void;
  onSquareContextMenu?: (square: StudioBoardSquare, e: React.MouseEvent<SVGRectElement>) => void;
  className?: string;
  blindfoldLevel?: 0 | 1 | 2 | 3;
}

const CANDIDATE_ARROW_COLORS: Record<number, string> = {
  1: '#ef4444',
  2: '#f59e0b',
  3: '#8b5cf6',
};

export const StudioShogiBoardView: React.FC<StudioShogiBoardViewProps> = ({
  shogi,
  isFlipped = false,
  selectedSquare,
  targetSquares = [],
  lastMove,
  diffHighlightSquares,
  hintSquares = [],
  candidateArrows = [],
  threatArrow = null,
  assistConfig,
  assistViewerColor = 0,
  onSquareClick,
  onSquareContextMenu,
  className = '',
  blindfoldLevel = 0,
}) => {
  const rawUid = useId();
  const safeUid = rawUid.replace(/:/g, '_');
  const boardGradId = `board-grad-${safeUid}`;

  const {
    showCoordinates,
    vectorPalette,
    boardImageHref,
    pieceSpriteHref: spriteSheetHref,
  } = useBoardAppearance();

  const getCellX = (file: number): number => {
    const colIndex = isFlipped ? file - 1 : 9 - file;
    return GRID_START_X + colIndex * CELL_W;
  };

  const getCellY = (rank: number): number => {
    const rowIndex = isFlipped ? 9 - rank : rank - 1;
    return GRID_START_Y + rowIndex * CELL_H;
  };

  const assistSquares = assistConfig?.enabled
    ? computeBoardAssistMap(shogi, assistViewerColor)
    : [];

  const renderBoardGrid = (lineStroke: string) => (
    <g>
      <rect
        x={GRID_START_X}
        y={GRID_START_Y}
        width={CELL_W * 9}
        height={CELL_H * 9}
        fill="none"
        stroke={lineStroke}
        strokeWidth="1.8"
      />
      {Array.from({ length: 8 }).map((_, idx) => {
        const step = idx + 1;
        const vx = GRID_START_X + step * CELL_W;
        const hy = GRID_START_Y + step * CELL_H;
        return (
          <React.Fragment key={`grid-${step}`}>
            <line
              x1={vx}
              y1={GRID_START_Y}
              x2={vx}
              y2={GRID_START_Y + CELL_H * 9}
              stroke={lineStroke}
              strokeWidth="1"
            />
            <line
              x1={GRID_START_X}
              y1={hy}
              x2={GRID_START_X + CELL_W * 9}
              y2={hy}
              stroke={lineStroke}
              strokeWidth="1"
            />
          </React.Fragment>
        );
      })}
      {[3, 6].flatMap((col) =>
        [3, 6].map((row) => (
          <circle
            key={`hoshi-${col}-${row}`}
            cx={GRID_START_X + col * CELL_W}
            cy={GRID_START_Y + row * CELL_H}
            r="2.6"
            fill={lineStroke}
          />
        ))
      )}
    </g>
  );

  const spriteDefId = `piece-sprite-${React.useId().replace(/:/g, '')}`;

  return (
    <div className={`relative flex items-center justify-center w-full h-full select-none ${className}`}>
      <svg
        viewBox={`${VIEW_MIN_X} ${VIEW_MIN_Y} ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full max-w-full max-h-full block drop-shadow-2xl rounded-sm"
      >
        <defs>
          <image
            id={spriteDefId}
            href={spriteSheetHref}
            xlinkHref={spriteSheetHref}
            x="0"
            y="0"
            width="280"
            height="148"
          />
        </defs>
        <defs>
          {vectorPalette && (
            <linearGradient id={boardGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={vectorPalette.gradStart} />
              <stop offset="100%" stopColor={vectorPalette.gradEnd} />
            </linearGradient>
          )}
          {([1, 2, 3] as const).map((rank) => (
            <marker
              key={`cand-marker-${rank}`}
              id={`cand-arrow-${safeUid}-${rank}`}
              markerWidth="5"
              markerHeight="5"
              refX="3.6"
              refY="2.5"
              orient="auto"
            >
              <path
                d="M0,0.4 L4.8,2.5 L0,4.6 Z"
                fill={CANDIDATE_ARROW_COLORS[rank] ?? '#ef4444'}
              />
            </marker>
          ))}
          <marker
            id={`threat-arrow-${safeUid}`}
            markerWidth="5.5"
            markerHeight="5.5"
            refX="3.8"
            refY="2.75"
            orient="auto"
          >
            <path d="M0,0.5 L5.2,2.75 L0,5 Z" fill="#f43f5e" />
          </marker>
        </defs>

        {/* Layer 1: Board Surface (Kaya SVG, Custom Image, or Bespoke Vector Theme) */}
        {vectorPalette ? (
          <g>
            <rect
              x="0"
              y="0"
              width={BOARD_WIDTH}
              height={BOARD_HEIGHT}
              rx="2"
              fill={`url(#${boardGradId})`}
              stroke={vectorPalette.outerStroke}
              strokeWidth="2"
            />
            {renderBoardGrid(vectorPalette.lineStroke)}
          </g>
        ) : (
          <g>
            <rect
              x="0"
              y="0"
              width={BOARD_WIDTH}
              height={BOARD_HEIGHT}
              rx="2"
              fill="#e8c87e"
              stroke="#7c5323"
              strokeWidth="2"
            />
            {renderBoardGrid('#4a3519')}
            <image
              href={boardImageHref}
              xlinkHref={boardImageHref}
              x="0"
              y="0"
              width={BOARD_WIDTH}
              height={BOARD_HEIGHT}
              preserveAspectRatio="none"
            />
          </g>
        )}

        {/* Layer 1.5: Beginner Assist Background Tint (Territory Heatmap & Sliding Rays) */}
        {assistConfig?.enabled && (
          <g className="pointer-events-none">
            {assistSquares.map((sq) => {
              const cx = getCellX(sq.x);
              const cy = getCellY(sq.y);
              const diff = sq.senteAttacks - sq.goteAttacks;

              let heatmapFill = '';
              if (assistConfig.overlayMode === 'heatmap') {
                if (diff >= 2) {
                  heatmapFill = 'rgba(239, 68, 68, 0.34)';
                } else if (diff === 1) {
                  heatmapFill = 'rgba(239, 68, 68, 0.17)';
                } else if (diff === -1) {
                  heatmapFill = 'rgba(37, 99, 235, 0.18)';
                } else if (diff <= -2) {
                  heatmapFill = 'rgba(37, 99, 235, 0.36)';
                }
              }

              const showOppSlide =
                assistConfig.showOpponentSlidingLines && sq.enemySliding;
              const showOwnSlide =
                assistConfig.showOwnSlidingLines && sq.ownSliding;

              let slideFill = '';
              if (showOppSlide && showOwnSlide) {
                slideFill = 'rgba(236, 72, 153, 0.24)';
              } else if (showOppSlide) {
                slideFill = 'rgba(168, 85, 247, 0.26)';
              } else if (showOwnSlide) {
                slideFill = 'rgba(16, 185, 129, 0.22)';
              }

              if (!heatmapFill && !slideFill) return null;

              return (
                <React.Fragment key={`assist-bg-${sq.x}-${sq.y}`}>
                  {heatmapFill && (
                    <rect
                      x={cx}
                      y={cy}
                      width={CELL_W}
                      height={CELL_H}
                      fill={heatmapFill}
                    />
                  )}
                  {slideFill && (
                    <rect
                      x={cx}
                      y={cy}
                      width={CELL_W}
                      height={CELL_H}
                      fill={slideFill}
                    />
                  )}
                </React.Fragment>
              );
            })}
          </g>
        )}

        {/* Layer 2: Move Highlights (Last Move, Selection, Target, Hint) */}
        {diffHighlightSquares?.map((sq, idx) => (
          <rect
            key={`diff-${sq.x}-${sq.y}-${idx}`}
            x={getCellX(sq.x)}
            y={getCellY(sq.y)}
            width={CELL_W}
            height={CELL_H}
            fill="rgba(56, 189, 248, 0.24)"
            stroke="rgba(56, 189, 248, 0.85)"
            strokeWidth={2.5}
            pointerEvents="none"
          />
        ))}

        {blindfoldLevel < 3 && lastMove?.from && (
          <rect
            x={getCellX(lastMove.from.x)}
            y={getCellY(lastMove.from.y)}
            width={CELL_W}
            height={CELL_H}
            fill="rgba(245, 158, 11, 0.35)"
            stroke="#d97706"
            strokeWidth="1.2"
          />
        )}

        {blindfoldLevel < 3 && lastMove?.to && (
          <rect
            x={getCellX(lastMove.to.x)}
            y={getCellY(lastMove.to.y)}
            width={CELL_W}
            height={CELL_H}
            fill="rgba(56, 189, 248, 0.38)"
            stroke="#0284c7"
            strokeWidth="1.5"
          />
        )}

        {selectedSquare && (
          <rect
            x={getCellX(selectedSquare.x)}
            y={getCellY(selectedSquare.y)}
            width={CELL_W}
            height={CELL_H}
            fill="rgba(16, 185, 129, 0.45)"
            stroke="#059669"
            strokeWidth="2"
          />
        )}

        {blindfoldLevel < 3 && targetSquares.map((sq, idx) => (
          <circle
            key={`target-${idx}`}
            cx={getCellX(sq.x) + CELL_W / 2}
            cy={getCellY(sq.y) + CELL_H / 2}
            r={CELL_W * 0.16}
            fill="rgba(16, 185, 129, 0.85)"
            stroke="#fff"
            strokeWidth="1.5"
            className="pointer-events-none"
          />
        ))}

        {hintSquares.map((sq, idx) => (
          <rect
            key={`hint-${idx}`}
            x={getCellX(sq.x)}
            y={getCellY(sq.y)}
            width={CELL_W}
            height={CELL_H}
            fill={idx === 0 && hintSquares.length > 1 ? 'rgba(245, 158, 11, 0.45)' : 'rgba(168, 85, 247, 0.45)'}
            stroke={idx === 0 && hintSquares.length > 1 ? '#f59e0b' : '#a855f7'}
            strokeWidth="2"
            strokeDasharray={idx === 0 && hintSquares.length > 1 ? '4 2' : undefined}
          />
        ))}

        {/* Layer 3: Pieces from shogi.js */}
        {Array.from({ length: 9 }).map((_, rankIdx) => {
          const rank = rankIdx + 1;
          return Array.from({ length: 9 }).map((_, fileIdx) => {
            const file = 9 - fileIdx;
            const piece = shogi.get(file, rank);
            if (!piece || blindfoldLevel >= 2) return null;

            const isGote = piece.color === 1;
            const { col, row } = getPieceSpriteCoords(piece.kind, isGote);

            const x = getCellX(file);
            const y = getCellY(rank);

            const pieceRenderW = CELL_W * 0.90;
            const pieceRenderH = pieceRenderW * (37 / 35);
            const offsetX = x + (CELL_W - pieceRenderW) / 2;
            const offsetY = y + (CELL_H - pieceRenderH) / 2;

            const rotateDeg = isFlipped ? 180 : 0;
            const centerX = x + CELL_W / 2;
            const centerY = y + CELL_H / 2;

            return (
              <g
                key={`p-${file}-${rank}`}
                transform={`rotate(${rotateDeg} ${centerX} ${centerY})`}
                className="pointer-events-none"
                style={blindfoldLevel === 1 ? { filter: 'brightness(0)' } : undefined}
              >
                <svg
                  x={offsetX}
                  y={offsetY}
                  width={pieceRenderW}
                  height={pieceRenderH}
                  viewBox={`${col * 35} ${row * 37} 35 37`}
                >
                  <use href={`#${spriteDefId}`} xlinkHref={`#${spriteDefId}`} />
                </svg>
              </g>
            );
          });
        })}

        {/* Layer 3.2: Beginner Assist Foreground Highlights (Clean Tactical Borders & Optional Attack Counts) */}
        {assistConfig?.enabled &&
          (assistConfig.overlayMode === 'tactical' || assistConfig.showAttackCounts) && (
            <g className="pointer-events-none select-none">
              {assistSquares.map((sq) => {
                const cx = getCellX(sq.x);
                const cy = getCellY(sq.y);
                const showDanger =
                  assistConfig.overlayMode === 'tactical' && sq.isDangerPiece;
                const showCapture =
                  assistConfig.overlayMode === 'tactical' && !showDanger && sq.isFreeCapture;
                const showSenteCount = assistConfig.showAttackCounts && sq.senteAttacks > 0;
                const showGoteCount = assistConfig.showAttackCounts && sq.goteAttacks > 0;

                if (!showDanger && !showCapture && !showSenteCount && !showGoteCount) {
                  return null;
                }

                return (
                  <g key={`assist-fg-${sq.x}-${sq.y}`}>
                    {showDanger && (
                      <rect
                        x={cx + 2}
                        y={cy + 2}
                        width={CELL_W - 4}
                        height={CELL_H - 4}
                        rx="3"
                        fill="rgba(239, 68, 68, 0.16)"
                        stroke="#ef4444"
                        strokeWidth="2.6"
                      />
                    )}
                    {showCapture && (
                      <rect
                        x={cx + 2}
                        y={cy + 2}
                        width={CELL_W - 4}
                        height={CELL_H - 4}
                        rx="3"
                        fill="rgba(16, 185, 129, 0.14)"
                        stroke="#10b981"
                        strokeWidth="2.4"
                      />
                    )}
                    {showSenteCount && (
                      <g>
                        <rect
                          x={cx + 2}
                          y={cy + CELL_H - 13}
                          width={17}
                          height={11}
                          rx="2.5"
                          fill="rgba(120, 53, 15, 0.88)"
                        />
                        <text
                          x={cx + 10.5}
                          y={cy + CELL_H - 4.8}
                          textAnchor="middle"
                          fontSize="8"
                          fontWeight="bold"
                          fill="#fde68a"
                        >
                          ▲{sq.senteAttacks}
                        </text>
                      </g>
                    )}
                    {showGoteCount && (
                      <g>
                        <rect
                          x={cx + CELL_W - 19}
                          y={cy + 2}
                          width={17}
                          height={11}
                          rx="2.5"
                          fill="rgba(12, 74, 110, 0.88)"
                        />
                        <text
                          x={cx + CELL_W - 10.5}
                          y={cy + 10.2}
                          textAnchor="middle"
                          fontSize="8"
                          fontWeight="bold"
                          fill="#bae6fd"
                        >
                          △{sq.goteAttacks}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          )}

        {/* Layer 3.5: AI Candidate Move Arrows (Tier 3 Study Mode) */}
        {candidateArrows.length > 0 && (
          <g className="pointer-events-none">
            {[...candidateArrows]
              .sort((a, b) => b.rank - a.rank)
              .map((arrow, idx) => {
                const rankKey = arrow.rank >= 1 && arrow.rank <= 3 ? arrow.rank : 3;
                const strokeColor = CANDIDATE_ARROW_COLORS[rankKey] ?? '#8b5cf6';
                const toCx = getCellX(arrow.to.x) + CELL_W / 2;
                const toCy = getCellY(arrow.to.y) + CELL_H / 2;

                if (!arrow.from) {
                  const rx = getCellX(arrow.to.x);
                  const ry = getCellY(arrow.to.y);
                  const shouldRotateDrop =
                    arrow.dropPieceColor !== undefined &&
                    (isFlipped ? arrow.dropPieceColor !== 1 : arrow.dropPieceColor === 1);
                  return (
                    <g key={`cand-drop-${rankKey}-${arrow.to.x}-${arrow.to.y}-${idx}`}>
                      <rect
                        x={rx + 3}
                        y={ry + 3}
                        width={CELL_W - 6}
                        height={CELL_H - 6}
                        rx="4"
                        fill={strokeColor}
                        fillOpacity={0.14}
                        stroke={strokeColor}
                        strokeWidth={rankKey === 1 ? 3 : 2.2}
                        strokeDasharray="4 2"
                        strokeOpacity={0.9}
                      />
                      {arrow.dropPieceLabel && (
                        <text
                          x={toCx}
                          y={toCy}
                          dominantBaseline="central"
                          textAnchor="middle"
                          fontSize="22"
                          fontWeight="bold"
                          fontFamily="'Yu Mincho', 'Hiragino Mincho ProN', serif"
                          fill={strokeColor}
                          fillOpacity={0.82}
                          stroke="#fffdf7"
                          strokeWidth="0.6"
                          transform={shouldRotateDrop ? `rotate(180 ${toCx} ${toCy})` : undefined}
                        >
                          {arrow.dropPieceLabel}
                        </text>
                      )}
                      <circle cx={rx + 10} cy={ry + 10} r="7.5" fill={strokeColor} />
                      <text
                        x={rx + 10}
                        y={ry + 13.5}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="bold"
                        fill="#ffffff"
                      >
                        {arrow.label}
                      </text>
                    </g>
                  );
                }

                const fromCx = getCellX(arrow.from.x) + CELL_W / 2;
                const fromCy = getCellY(arrow.from.y) + CELL_H / 2;
                const dx = toCx - fromCx;
                const dy = toCy - fromCy;
                const dist = Math.hypot(dx, dy);
                if (dist < 1) return null;
                const ux = dx / dist;
                const uy = dy / dist;
                const startTrim = Math.min(CELL_W * 0.16, dist * 0.18);
                const endTrim = Math.min(CELL_W * 0.24, dist * 0.26);
                const x1 = fromCx + ux * startTrim;
                const y1 = fromCy + uy * startTrim;
                const x2 = toCx - ux * endTrim;
                const y2 = toCy - uy * endTrim;
                const badgeX = fromCx + ux * Math.min(CELL_W * 0.42, dist * 0.42);
                const badgeY = fromCy + uy * Math.min(CELL_W * 0.42, dist * 0.42);

                return (
                  <g key={`cand-move-${rankKey}-${arrow.to.x}-${arrow.to.y}-${idx}`}>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={strokeColor}
                      strokeWidth={rankKey === 1 ? 4.8 : 3.6}
                      strokeOpacity={rankKey === 1 ? 0.88 : 0.78}
                      strokeLinecap="round"
                      markerEnd={`url(#cand-arrow-${safeUid}-${rankKey})`}
                    />
                    <circle
                      cx={badgeX}
                      cy={badgeY}
                      r="7.5"
                      fill={strokeColor}
                      stroke="#ffffff"
                      strokeWidth="1"
                    />
                    <text
                      x={badgeX}
                      y={badgeY + 3.2}
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="bold"
                      fill="#ffffff"
                    >
                      {arrow.label}
                    </text>
                  </g>
                );
              })}
          </g>
        )}

        {/* Layer 3.6: Opponent Threat Arrow Overlay (Issue #21) */}
        {threatArrow && (() => {
          const toCx = getCellX(threatArrow.to.x) + CELL_W / 2;
          const toCy = getCellY(threatArrow.to.y) + CELL_H / 2;

          if (!threatArrow.from) {
            const rx = getCellX(threatArrow.to.x);
            const ry = getCellY(threatArrow.to.y);
            const shouldRotateDrop =
              threatArrow.dropPieceColor !== undefined &&
              (isFlipped ? threatArrow.dropPieceColor !== 1 : threatArrow.dropPieceColor === 1);
            return (
              <g className="pointer-events-none">
                <rect
                  x={rx + 3}
                  y={ry + 3}
                  width={CELL_W - 6}
                  height={CELL_H - 6}
                  rx="4"
                  fill="#f43f5e"
                  fillOpacity={0.14}
                  stroke="#f43f5e"
                  strokeWidth="2.8"
                  strokeDasharray="5 2.5"
                  strokeOpacity={0.92}
                />
                {threatArrow.dropPieceLabel && (
                  <text
                    x={toCx}
                    y={toCy}
                    dominantBaseline="central"
                    textAnchor="middle"
                    fontSize="22"
                    fontWeight="bold"
                    fontFamily="'Yu Mincho', 'Hiragino Mincho ProN', serif"
                    fill="#f43f5e"
                    fillOpacity={0.85}
                    stroke="#fffdf7"
                    strokeWidth="0.6"
                    transform={shouldRotateDrop ? `rotate(180 ${toCx} ${toCy})` : undefined}
                  >
                    {threatArrow.dropPieceLabel}
                  </text>
                )}
                <circle
                  cx={rx + CELL_W - 10}
                  cy={ry + 10}
                  r="7.5"
                  fill="#e11d48"
                  stroke="#ffffff"
                  strokeWidth="1"
                />
                <text
                  x={rx + CELL_W - 10}
                  y={ry + 13.2}
                  textAnchor="middle"
                  fontSize="8.5"
                  fontWeight="bold"
                  fill="#ffffff"
                >
                  {threatArrow.label}
                </text>
              </g>
            );
          }

          const fromCx = getCellX(threatArrow.from.x) + CELL_W / 2;
          const fromCy = getCellY(threatArrow.from.y) + CELL_H / 2;
          const dx = toCx - fromCx;
          const dy = toCy - fromCy;
          const dist = Math.hypot(dx, dy);
          if (dist < 1) return null;
          const ux = dx / dist;
          const uy = dy / dist;
          const startTrim = Math.min(CELL_W * 0.16, dist * 0.18);
          const endTrim = Math.min(CELL_W * 0.24, dist * 0.26);
          const x1 = fromCx + ux * startTrim;
          const y1 = fromCy + uy * startTrim;
          const x2 = toCx - ux * endTrim;
          const y2 = toCy - uy * endTrim;
          const badgeX = fromCx + ux * Math.min(CELL_W * 0.56, dist * 0.56);
          const badgeY = fromCy + uy * Math.min(CELL_W * 0.56, dist * 0.56);

          return (
            <g className="pointer-events-none">
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="#f43f5e"
                strokeWidth="4.2"
                strokeDasharray="6 3"
                strokeOpacity={0.9}
                strokeLinecap="round"
                markerEnd={`url(#threat-arrow-${safeUid})`}
              />
              <circle
                cx={badgeX}
                cy={badgeY}
                r="8"
                fill="#e11d48"
                stroke="#ffffff"
                strokeWidth="1"
              />
              <text
                x={badgeX}
                y={badgeY + 3.2}
                textAnchor="middle"
                fontSize="8.5"
                fontWeight="bold"
                fill="#ffffff"
              >
                {threatArrow.label}
              </text>
            </g>
          );
        })()}

        {/* Layer 4: Transparent Hit-Test Grid for Clicking Squares */}
        {Array.from({ length: 9 }).map((_, rankIdx) => {
          const rank = rankIdx + 1;
          return Array.from({ length: 9 }).map((_, fileIdx) => {
            const file = 9 - fileIdx;
            const x = getCellX(file);
            const y = getCellY(rank);

            return (
              <rect
                key={`hit-${file}-${rank}`}
                x={x}
                y={y}
                width={CELL_W}
                height={CELL_H}
                fill="transparent"
                className="cursor-pointer hover:fill-amber-500/10 transition-colors"
                onClick={() => onSquareClick?.({ x: file, y: rank })}
                onContextMenu={(e) => {
                  if (onSquareContextMenu) {
                    e.preventDefault();
                    onSquareContextMenu({ x: file, y: rank }, e);
                  }
                }}
              />
            );
          });
        })}

        {/* Layer 5: Coordinate Labels (Top File Numbers 9-1 & Right Rank Kanji 一-九) */}
        {showCoordinates && Array.from({ length: 9 }).map((_, i) => {
          const fileNum = isFlipped ? i + 1 : 9 - i;
          const x = GRID_START_X + i * CELL_W + CELL_W / 2;
          return (
            <text
              key={`label-file-${i}`}
              x={x}
              y={VIEW_MIN_Y + 16}
              fontSize="14"
              fontWeight="bold"
              fontFamily="sans-serif"
              textAnchor="middle"
              fill="#94a3b8"
              className="pointer-events-none select-none"
            >
              {fileNum}
            </text>
          );
        })}

        {showCoordinates && Array.from({ length: 9 }).map((_, i) => {
          const rankStr = isFlipped ? BOARD_RANK_LABELS_FLIPPED[i] : BOARD_RANK_LABELS[i];
          const y = GRID_START_Y + i * CELL_H + CELL_H / 2 + 5;
          return (
            <text
              key={`label-rank-${i}`}
              x={BOARD_WIDTH + 12}
              y={y}
              fontSize="14"
              fontWeight="bold"
              fontFamily="sans-serif"
              textAnchor="middle"
              fill="#94a3b8"
              className="pointer-events-none select-none"
            >
              {rankStr}
            </text>
          );
        })}
      </svg>
    </div>
  );
};
