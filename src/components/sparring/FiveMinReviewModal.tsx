/**
 * Five-Minute Post-Game Review Guide Modal (Issue #31).
 * Guides intermediate+ players through a structured 4-step review loop:
 *   1. Auto-extract Top 3 critical turning points
 *   2. Blind-mode candidate & rationale verbalization (AI answer hidden)
 *   3. AI PV reveal & board exploration
 *   4. One-click promotion to Tactics Notebook and SRS Quiz Pool
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Shogi } from 'shogi.js';
import type { MoveEvaluation } from '../../types/shogi';
import { saveQuizCard } from '../../utils/quizPoolStorage';
import { saveTacticsItem } from '../../utils/tacticsStorage';
import { formatUsiToJapanese, parseUsiMove } from '../../utils/usiFormatter';
import {
  buildQuizCardFromTurningPoint,
  buildTacticsNoteFromTurningPoint,
  extractTopTurningPoints,
  ReviewPerspective,
  TurningPointItem,
} from '../../utils/fiveMinReview';

export interface FiveMinReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  evalHistory: Map<number, MoveEvaluation>;
  totalPlies: number;
  senteName: string;
  goteName: string;
  gameTitle?: string;
  sourceGameId?: string;
  getMoveText?: (ply: number) => string;
  getMoveUsiAtPly?: (ply: number) => string | undefined;
  getSfenAtPly: (ply: number) => string | null;
  onJumpToPly: (ply: number, options?: { blindMode?: boolean }) => void;
  isMinimized?: boolean;
  onMinimize?: () => void;
  onRestore?: () => void;
}

interface UserReflectionDraft {
  candidateMove: string;
  note: string;
}

const HIRATE_SFEN = 'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1';

function formatPvSequence(
  positionSfen: string | null,
  initialTurn: 0 | 1,
  pvUsi: string[]
): string[] {
  if (pvUsi.length === 0) return [];
  const moves = pvUsi.slice(0, 6);
  const sim = new Shogi();
  let canSimulate = false;

  if (positionSfen) {
    try {
      sim.initializeFromSFENString(positionSfen);
      canSimulate = true;
    } catch {
      canSimulate = false;
    }
  }

  const formatted: string[] = [];
  let turn: 0 | 1 = canSimulate ? (sim.turn as 0 | 1) : initialTurn;

  for (const usi of moves) {
    if (canSimulate) {
      formatted.push(formatUsiToJapanese(usi, turn, sim));
      const parsed = parseUsiMove(usi, sim);
      if (parsed) {
        try {
          if (parsed.from) {
            sim.move(
              parsed.from.x,
              parsed.from.y,
              parsed.to.x,
              parsed.to.y,
              Boolean(parsed.promote)
            );
          } else {
            sim.drop(parsed.to.x, parsed.to.y, parsed.piece as never);
          }
          turn = sim.turn as 0 | 1;
          continue;
        } catch {
          canSimulate = false;
        }
      } else {
        canSimulate = false;
      }
    } else {
      formatted.push(formatUsiToJapanese(usi, turn));
    }
    turn = turn === 0 ? 1 : 0;
  }

  return formatted;
}

export const FiveMinReviewModal: React.FC<FiveMinReviewModalProps> = (props) => {
  if (!props.isOpen) return null;
  return <FiveMinReviewModalContent {...props} />;
};

const FiveMinReviewModalContent: React.FC<FiveMinReviewModalProps> = ({
  onClose,
  evalHistory,
  totalPlies,
  senteName,
  goteName,
  gameTitle,
  sourceGameId = 'studio_review',
  getMoveText,
  getMoveUsiAtPly,
  getSfenAtPly,
  onJumpToPly,
  isMinimized = false,
  onMinimize,
  onRestore,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [perspective, setPerspective] = useState<ReviewPerspective>('all');
  const [drafts, setDrafts] = useState<Record<string, UserReflectionDraft>>({});
  const [savedTacticsIds, setSavedTacticsIds] = useState<Record<string, boolean>>({});
  const [savedQuizIds, setSavedQuizIds] = useState<Record<string, boolean>>({});
  const [isBlindOnBoard, setIsBlindOnBoard] = useState<boolean>(false);

  const handleJump = (ply: number) => {
    const blind = step === 2;
    setIsBlindOnBoard(blind);
    onJumpToPly(ply, { blindMode: blind });
    onMinimize?.();
  };

  const turningPoints = useMemo(
    () =>
      extractTopTurningPoints({
        evalHistory,
        totalPlies,
        perspective,
        getMoveText,
        limit: 3,
      }),
    [evalHistory, totalPlies, perspective, getMoveText]
  );

  const updateDraft = (pointId: string, patch: Partial<UserReflectionDraft>) => {
    setDrafts((prev) => {
      const curr = prev[pointId] ?? { candidateMove: '', note: '' };
      return {
        ...prev,
        [pointId]: { ...curr, ...patch },
      };
    });
  };

  const getSeverityBadge = (point: TurningPointItem) => {
    if (point.severity === 'blunder') {
      return {
        label: t('five_min_review.severity_blunder'),
        cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
      };
    }
    if (point.severity === 'mistake') {
      return {
        label: t('five_min_review.severity_mistake'),
        cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
      };
    }
    return {
      label: t('five_min_review.severity_missed'),
      cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    };
  };

  const handleSaveToTactics = (point: TurningPointItem) => {
    const draft = drafts[point.id] ?? { candidateMove: '', note: '' };
    const sfen = getSfenAtPly(point.beforePly) ?? HIRATE_SFEN;
    const item = buildTacticsNoteFromTurningPoint({
      point,
      sourceGameId,
      positionSfen: sfen,
      title: `${gameTitle || `${senteName} vs ${goteName}`} (${point.ply})`,
      tag: t('five_min_review.tactics_default_tag'),
      summary: t('five_min_review.tactics_summary_tpl', {
        ply: point.ply,
        move: point.moveText,
        wrDiff: Math.round(point.winRateDiff),
      }),
      userNote: [
        draft.candidateMove ? `${t('five_min_review.my_plan_prefix')}: ${draft.candidateMove}` : '',
        draft.note,
      ]
        .filter(Boolean)
        .join(' / '),
    });
    saveTacticsItem(item);
    setSavedTacticsIds((prev) => ({ ...prev, [point.id]: true }));
  };

  const handleSaveToQuiz = (point: TurningPointItem) => {
    const draft = drafts[point.id] ?? { candidateMove: '', note: '' };
    const sfen = getSfenAtPly(point.beforePly) ?? HIRATE_SFEN;
    const card = buildQuizCardFromTurningPoint({
      point,
      sourceGameId,
      startSfen: sfen,
      title: gameTitle || `${senteName} vs ${goteName}`,
      userCandidateMove: draft.candidateMove,
      userNote: draft.note,
      actualMoveUsi: getMoveUsiAtPly?.(point.ply),
      defaultTag: t('five_min_review.quiz_default_tag'),
    });
    saveQuizCard(card);
    setSavedQuizIds((prev) => ({ ...prev, [point.id]: true }));
  };

  const stepMeta: Array<{ num: 1 | 2 | 3 | 4; labelKey: string }> = [
    { num: 1, labelKey: 'five_min_review.step1_short' },
    { num: 2, labelKey: 'five_min_review.step2_short' },
    { num: 3, labelKey: 'five_min_review.step3_short' },
    { num: 4, labelKey: 'five_min_review.step4_short' },
  ];

  return (
    <>
      {isMinimized && (
        <div className="fixed bottom-16 lg:bottom-4 right-3 z-40 flex items-center gap-2 px-3 py-2 rounded-full bg-slate-900/95 border border-amber-500/50 shadow-2xl backdrop-blur-md text-xs">
          <span className="font-mono font-bold text-amber-300">
            Step {step}/4
          </span>
          {isBlindOnBoard && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
              {t('five_min_review.dock_blind_badge')}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setIsBlindOnBoard(false);
              onRestore?.();
            }}
            className="px-2.5 py-1 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] transition"
          >
            {t('five_min_review.dock_resume_btn')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-1.5 py-0.5 rounded-full text-slate-400 hover:text-slate-200 hover:bg-slate-800"
            aria-label={t('common.close', '閉じる')}
          >
            ✕
          </button>
        </div>
      )}
      <div
        className={
          isMinimized
            ? 'hidden'
            : 'fixed inset-0 z-[75] flex items-center justify-center p-2 sm:p-4 bg-slate-950/85 backdrop-blur-sm animate-fade-in'
        }
      >
      <div className="w-full max-w-3xl max-h-[92vh] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-amber-300 flex items-center gap-2 truncate">
              <span>⏱️</span>
              <span>{t('five_min_review.modal_title')}</span>
            </h2>
            <p className="text-[11px] text-slate-400 truncate mt-0.5">
              {t('five_min_review.modal_subtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate('/guide/ai_guide');
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 text-[11px] font-semibold transition"
            >
              🧭 {t('five_min_review.open_ai_guide')}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-bold transition"
              aria-label={t('common.close')}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Stepper & Perspective Bar */}
        <div className="px-5 py-3 bg-slate-950/60 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {stepMeta.map((s) => (
              <button
                key={s.num}
                type="button"
                onClick={() => setStep(s.num)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                  step === s.num
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'
                }`}
              >
                {s.num}. {t(s.labelKey)}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-800 p-0.5 text-[11px]">
            {(
              [
                { id: 'all', label: t('five_min_review.perspective_all') },
                { id: 'sente', label: `▲ ${senteName}` },
                { id: 'gote', label: `△ ${goteName}` },
              ] as Array<{ id: ReviewPerspective; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPerspective(opt.id)}
                className={`px-2 py-1 rounded-md font-semibold transition max-w-[110px] truncate ${
                  perspective === opt.id
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Active step description banner */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
            <div className="text-xs font-bold text-slate-200">
              {t(`five_min_review.step${step}_title`)}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
              {t(`five_min_review.step${step}_desc`)}
            </p>
          </div>

          {turningPoints.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-6 text-center space-y-2">
              <div className="text-sm font-bold text-slate-200">
                {t('five_min_review.empty_title')}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed max-w-md mx-auto">
                {evalHistory.size < 2
                  ? t('five_min_review.empty_needs_eval')
                  : t('five_min_review.empty_clean_game')}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {turningPoints.map((point, idx) => {
                const badge = getSeverityBadge(point);
                const draft = drafts[point.id] ?? { candidateMove: '', note: '' };
                const sfenAtBefore = step === 3 ? getSfenAtPly(point.beforePly) : null;
                const pvFormatted =
                  step === 3
                    ? formatPvSequence(
                        sfenAtBefore,
                        point.moverColor,
                        point.aiPvUsi.length > 0
                          ? point.aiPvUsi
                          : point.aiBestMoveUsi
                            ? [point.aiBestMoveUsi]
                            : []
                      )
                    : [];

                return (
                  <div
                    key={point.id}
                    className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 space-y-3"
                  >
                    {/* Turning point header */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[11px] font-bold">
                          #{idx + 1}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                        <span className="text-sm font-bold text-slate-100 truncate">
                          {point.ply} {point.moveText}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-mono">
                        <span className="text-slate-400">
                          {Math.round(point.winRateBefore)}% → {Math.round(point.winRateAfter)}%
                        </span>
                        <span className="font-bold text-rose-400">
                          ({Math.round(point.winRateDiff)}pt / {Math.round(point.deltaCp)}cp)
                        </span>
                      </div>
                    </div>

                    {/* Step 1: Jump to position before move */}
                    {step === 1 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/70">
                        <span className="text-[11px] text-slate-400">
                          {t('five_min_review.before_ply_hint', { ply: point.beforePly })}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleJump(point.beforePly)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-semibold transition"
                        >
                          ♟️ {t('five_min_review.jump_board')}
                        </button>
                      </div>
                    )}

                    {/* Step 2: Blind candidate input + 1-line verbalization */}
                    {step === 2 && (
                      <div className="space-y-2 pt-1 border-t border-slate-800/70">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-semibold">
                            🙈 {t('five_min_review.ai_hidden_badge')}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleJump(point.beforePly)}
                            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-[10px] font-semibold transition"
                          >
                            ♟️ {t('five_min_review.jump_board')}
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={draft.candidateMove}
                            onChange={(e) =>
                              updateDraft(point.id, { candidateMove: e.target.value })
                            }
                            placeholder={t('five_min_review.candidate_placeholder')}
                            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                          />
                          <input
                            type="text"
                            value={draft.note}
                            onChange={(e) =>
                              updateDraft(point.id, { note: e.target.value })
                            }
                            placeholder={t('five_min_review.note_placeholder')}
                            className="sm:col-span-2 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                          />
                        </div>
                      </div>
                    )}

                    {/* Step 3: Reveal AI best move + PV comparison + board explore */}
                    {step === 3 && (
                      <div className="space-y-2 pt-2 border-t border-slate-800/70">
                        {(draft.candidateMove || draft.note) && (
                          <div className="rounded-lg bg-slate-900/90 border border-slate-800 px-3 py-2 text-[11px] text-slate-300">
                            <span className="font-bold text-indigo-300">
                              {t('five_min_review.my_plan_prefix')}:
                            </span>{' '}
                            {draft.candidateMove || '-'}{' '}
                            {draft.note && <span className="text-slate-400">({draft.note})</span>}
                          </div>
                        )}
                        <div className="rounded-lg bg-emerald-950/30 border border-emerald-500/30 px-3 py-2 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-emerald-300">
                              🤖 {t('five_min_review.ai_best_label')}:{' '}
                              {pvFormatted[0] || point.aiBestMoveKif || point.aiBestMoveUsi || '-'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleJump(point.beforePly)}
                              className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-[10px] font-bold transition"
                            >
                              ♟️ {t('five_min_review.verify_on_board')}
                            </button>
                          </div>
                          {pvFormatted.length > 0 && (
                            <div className="text-[11px] text-slate-300 font-mono leading-relaxed">
                              <span className="text-slate-400 mr-1.5">
                                {t('five_min_review.pv_label')}:
                              </span>
                              {pvFormatted.join(' → ')}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Step 4: Promote to Tactics Notebook or SRS Quiz */}
                    {step === 4 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
                        <div className="text-[11px] text-slate-400 truncate max-w-[300px]">
                          {draft.note || draft.candidateMove || t('five_min_review.no_memo_fallback')}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveToTactics(point)}
                            disabled={savedTacticsIds[point.id]}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                              savedTacticsIds[point.id]
                                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 cursor-default'
                                : 'bg-cyan-500/20 hover:bg-cyan-500/30 border-cyan-500/40 text-cyan-200'
                            }`}
                          >
                            {savedTacticsIds[point.id]
                              ? `✓ ${t('five_min_review.saved_tactics')}`
                              : `📘 ${t('five_min_review.save_tactics_btn')}`}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveToQuiz(point)}
                            disabled={savedQuizIds[point.id]}
                            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                              savedQuizIds[point.id]
                                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 cursor-default'
                                : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/40 text-amber-200'
                            }`}
                          >
                            {savedQuizIds[point.id]
                              ? `✓ ${t('five_min_review.saved_quiz')}`
                              : `🧩 ${t('five_min_review.save_quiz_btn')}`}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 bg-slate-900 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : 1))}
            disabled={step === 1}
            className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-semibold transition"
          >
            ← {t('five_min_review.prev_step')}
          </button>
          {step < 4 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : 4))}
              className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition shadow"
            >
              {t('five_min_review.next_step')} →
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition shadow"
            >
              ✓ {t('five_min_review.finish_btn')}
            </button>
          )}
        </div>
      </div>
      </div>
    </>
  );
};
