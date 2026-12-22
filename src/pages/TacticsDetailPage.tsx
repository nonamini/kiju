/**
 * Tactics Detail Page (/tactics/:id).
 * Features:
 * 1. Responsive single-screen layout for desktop and mobile.
 * 2. 3-tier view modes:
 *    - Mode 1 (Minimal): Pure Shogi board only (like Kifu DB, no distractions).
 *    - Mode 2 (AI Lens / Broadcast): Board + Eval gauge + AI candidate arrow + 2-3 plies PV.
 *    - Mode 3 (Full Research): Mode 2 + In-place KIF comments + Move history tree + Studio link.
 * 3. Studio linkage button: launches SingleScreenStudioPage pre-loaded with this tactic.
 * 4. Community Share & Import/Export modal.
 * Follows Rule 1: strictly English code, comments, identifiers.
 * Follows Rule 2: strict TypeScript, zero any.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSmartBack } from '../hooks/useSmartBack';
import { PageHeaderShell } from '../components/layout/PageHeaderShell';
import { TacticsNoteBlock, TacticsNoteItem } from '../types/tacticsNote';
import {
  deleteTacticsItem,
  getTacticsItemById,
  saveTacticsItem,
  updateTacticsMoveComment,
} from '../utils/tacticsStorage';
import { auth } from '../services/firebase';
import { useAuth } from '../hooks/useAuth';
import {
  deleteTacticFromFirestore,
  syncTacticsWithCloud,
  uploadTacticToFirestore,
} from '../services/firestoreKifuSync';
import { createStudioGameFromTactic } from '../utils/tacticsJkfConverter';
import { resolveInitialTacticsBlocks } from '../utils/tacticsNoteBlocks';
import { saveStudioGame } from '../utils/studioKifuStorage';
import { loadKifuRecords } from '../utils/kifuRecordStorage';
import type { SfenReverseMatch } from '../utils/sfenReverseSearch';
import {
  DEFAULT_TACTICS_HIERARCHY_GROUPS,
  findMatchingLibraryGamesForTactic,
  inferTacticsHierarchyGroup,
} from '../utils/tacticsHierarchyAndLinks';
import { TacticsFreeSpaceSection } from '../components/tactics/TacticsFreeSpaceSection';
import { TacticsShareModal } from '../components/tactics/TacticsShareModal';

export const TacticsDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const handleGoBack = useSmartBack('/tactics');
  const { t } = useTranslation();
  const { user } = useAuth();
  const activeUid = user?.uid ?? auth?.currentUser?.uid;

  const [searchParams] = useSearchParams();
  const isNewDraftParam = searchParams.get('new') === '1';
  const [item, setItem] = useState<TacticsNoteItem | null>(null);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const initializedIdRef = useRef<string | null>(null);
  const wasNewDraftRef = useRef<boolean>(false);
  const latestItemRef = useRef<TacticsNoteItem | null>(null);

  // Editable metadata state
  const [editTitle, setEditTitle] = useState('');
  const [editHierarchyGroup, setEditHierarchyGroup] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editPros, setEditPros] = useState('');
  const [editCons, setEditCons] = useState('');

  // Auto-linked Kifu Library games reaching this tactic's position
  const [linkedTargetSfen, setLinkedTargetSfen] = useState<string | null>(null);
  const [linkedMatches, setLinkedMatches] = useState<SfenReverseMatch[]>([]);
  const [isLoadingLinked, setIsLoadingLinked] = useState<boolean>(false);

  useEffect(() => {
    latestItemRef.current = item;
  }, [item]);

  useEffect(() => {
    return () => {
      const latest = latestItemRef.current;
      if (!wasNewDraftRef.current || !latest) return;
      const isUntouched =
        latest.title === t('tactics.untitled_note_title') &&
        !latest.summary.trim() &&
        !latest.pros?.trim() &&
        !latest.cons?.trim() &&
        resolveInitialTacticsBlocks(latest).length === 0;
      if (isUntouched) {
        deleteTacticsItem(latest.id);
        const uid = auth?.currentUser?.uid;
        if (uid) {
          void deleteTacticFromFirestore(uid, latest.id);
        }
      }
    };
  }, [t]);

  useEffect(() => {
    if (!id) return;
    const loadLocal = () => {
      let found = getTacticsItemById(id);
      if (found) {
        if (!found.jkfJson && (!found.moves || found.moves.length === 0)) {
          const matchingRec = loadKifuRecords().find(
            (r) =>
              !r.deletedAt &&
              r.jkfJson &&
              r.jkfJson !== '{}' &&
              (r.id === `tactic_game_${found!.id}` ||
                (r.gameKind === 'joseki' && r.title === found!.title))
          );
          if (matchingRec) {
            found = {
              ...found,
              jkfJson: matchingRec.jkfJson,
              updatedAt: new Date().toISOString(),
            };
            saveTacticsItem(found);
          }
        }
        setItem(found);
        latestItemRef.current = found;
        setEditTitle(found.title);
        setEditHierarchyGroup(found.hierarchyGroup || '');
        setEditSummary(found.summary);
        setEditPros(found.pros || '');
        setEditCons(found.cons || '');
        if (initializedIdRef.current !== found.id) {
          initializedIdRef.current = found.id;
          const isBlankNote =
            resolveInitialTacticsBlocks(found).length === 0 &&
            !found.summary.trim() &&
            !found.pros?.trim() &&
            !found.cons?.trim();
          if (isNewDraftParam) {
            wasNewDraftRef.current = true;
            setIsEditMode(true);
            setIsEditingMeta(true);
          } else {
            setIsEditMode(isBlankNote);
            setIsEditingMeta(false);
          }
        }
      }
    };
    loadLocal();
    if (activeUid) {
      void syncTacticsWithCloud(activeUid, { mode: 'auto' })
        .then(({ pulled }) => {
          if (pulled > 0) loadLocal();
        })
        .catch(() => {
          // Best-effort sync
        });
    }
  }, [id, activeUid]);

  useEffect(() => {
    if (!item) {
      setLinkedMatches([]);
      setLinkedTargetSfen(null);
      return;
    }
    let cancelled = false;
    setIsLoadingLinked(true);
    void findMatchingLibraryGamesForTactic(item, loadKifuRecords())
      .then(({ targetSfen, matches }) => {
        if (cancelled) return;
        setLinkedTargetSfen(targetSfen);
        setLinkedMatches(matches);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingLinked(false);
      });
    return () => {
      cancelled = true;
    };
  }, [item]);

  if (!item) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4">
        <h2 className="text-lg font-bold text-slate-300 mb-2">
          {t('tactics.not_found', '指定された定跡ノートが見つかりませんでした')}
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleGoBack}
            className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-sm transition-colors"
          >
            ← {t('common.back')}
          </button>
          <Link
            to="/"
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-sm transition-colors"
          >
            🏠 {t('common.home')}
          </Link>
        </div>
      </div>
    );
  }

  const handleUpdateComment = (ply: number, comment: string) => {
    if (!item) return;
    const updated = updateTacticsMoveComment(item.id, ply, comment);
    if (updated) {
      setItem(updated);
      const uid = auth?.currentUser?.uid;
      if (uid) {
        void uploadTacticToFirestore(uid, updated);
      }
    }
  };

  const handleSaveMeta = () => {
    if (!item) return;
    const updated: TacticsNoteItem = {
      ...item,
      title: editTitle.trim() || item.title,
      hierarchyGroup: editHierarchyGroup.trim() || undefined,
      summary: editSummary.trim(),
      pros: editPros.trim(),
      cons: editCons.trim(),
      isCustom: true,
      updatedAt: new Date().toISOString(),
    };
    saveTacticsItem(updated);
    setItem(updated);
    setIsEditingMeta(false);
    const uid = auth?.currentUser?.uid;
    if (uid) {
      void uploadTacticToFirestore(uid, updated);
    }
  };

  const handleSaveFreeBlocks = (nextBlocks: TacticsNoteBlock[]) => {
    if (!item) return;
    const updated: TacticsNoteItem = {
      ...item,
      freeBlocks: nextBlocks,
      isCustom: true,
      updatedAt: new Date().toISOString(),
    };
    saveTacticsItem(updated);
    setItem(updated);
    const uid = auth?.currentUser?.uid;
    if (uid) {
      void uploadTacticToFirestore(uid, updated);
    }
  };

  const handleOpenInStudio = (tacticItem: TacticsNoteItem) => {
    // Convert tactic note into Studio game record and save to local studio games,
    // but never overwrite an existing non-empty KifuRecord with a 0-move stub.
    const studioGame = createStudioGameFromTactic(tacticItem);
    const existingRec = loadKifuRecords().find((r) => r.id === studioGame.id);
    if (studioGame.totalPlies > 0 || !existingRec || existingRec.totalPlies === 0) {
      saveStudioGame(studioGame);
    }
    // Navigate to studio with target gameId
    navigate(`/studio?gameId=${encodeURIComponent(studioGame.id)}`);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col pb-12">
      <PageHeaderShell
        onBack={handleGoBack}
        title={item.title}
        titleClassName="text-sm sm:text-lg font-bold text-amber-300 max-w-full sm:max-w-md"
        className="bg-slate-900/90 backdrop-blur-md px-3 sm:px-4 py-2.5 sm:py-3"
        innerClassName="gap-2"
        titleBadge={
          <>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-200 border border-slate-700">
              📂 {inferTacticsHierarchyGroup(item)}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-950/80 text-amber-300 border border-amber-800/80">
              {item.tag}
            </span>
            {item.isCustom && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-950/80 text-emerald-300 border border-emerald-800">
                {t('tactics.custom_badge', 'カスタム')}
              </span>
            )}
          </>
        }
        actions={
          <>
            {/* View / Edit Lock Toggle */}
            <button
              type="button"
              onClick={() => {
                setIsEditMode((prev) => {
                  if (prev) setIsEditingMeta(false);
                  return !prev;
                });
              }}
              className={`hidden md:inline-flex px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors items-center gap-1 border ${
                isEditMode
                  ? 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/50'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
              }`}
            >
              <span>{isEditMode ? '✏️' : '🔒'}</span>
              <span>
                {isEditMode
                  ? t('tactics.mode_editing')
                  : t('tactics.mode_view_locked')}
              </span>
            </button>

            {/* Share Modal Trigger */}
            <button
              onClick={() => setIsShareModalOpen(true)}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors flex items-center gap-1"
              title={t('tactics.share_export_title', '共有・書き出し')}
            >
              <span>🌐</span>
              <span className="hidden sm:inline">{t('tactics.share_btn', '共有')}</span>
            </button>

            {/* Guided Sparring Button (Issue #111) */}
            {((item.moves && item.moves.length > 0) || Boolean(item.jkfJson)) && (
              <button
                onClick={() =>
                  navigate(`/studio?mode=match&guidedTacticId=${encodeURIComponent(item.id)}`)
                }
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors flex items-center gap-1.5 shadow cursor-pointer"
              >
                <span>🎯</span>
                <span className="hidden sm:inline">{t('tactics.guided_sparring')}</span>
              </button>
            )}

            {/* Studio Link Button */}
            <button
              onClick={() => handleOpenInStudio(item)}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold transition-colors flex items-center gap-1.5 shadow"
            >
              <span>🔬</span>
              <span className="hidden sm:inline">{t('tactics.open_in_studio', '検討盤面で開く')}</span>
            </button>
          </>
        }
      />

      {/* Main Content Area: Responsive Compact View */}
      <main className="max-w-6xl w-full mx-auto p-2 sm:p-4 flex flex-col gap-3">
        
        {/* Tactics General Overview Card (Compact & Collapsible) */}
        {(isEditMode ||
          Boolean(
            item.summary.trim() || item.sourceGame || item.pros || item.cons
          )) && (
          <section className="bg-slate-900/90 border border-slate-800/80 rounded-xl p-3 shadow-sm flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 className="text-xs sm:text-sm font-bold text-amber-300 flex items-center gap-1.5">
                <span>📖</span> {t('tactics.overview_title', '定跡・手筋の概要')}
              </h2>
              {isEditMode && (
                <button
                  type="button"
                  onClick={() => setIsEditingMeta((prev) => !prev)}
                  className="text-xs text-slate-400 hover:text-amber-400 transition-colors"
                >
                  {isEditingMeta ? t('common.cancel', 'キャンセル') : t('common.edit', '編集')}
                </button>
              )}
            </div>

            {isEditingMeta && isEditMode ? (
            <div className="flex flex-col gap-2 mt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-slate-400">
                    {t('tactics.title_label_short', 'タイトル')}
                  </label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    autoFocus
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-400">
                    {t('tactics.hierarchy_group_label')}
                  </label>
                  <input
                    type="text"
                    list="tactics-detail-hierarchy-datalist"
                    value={editHierarchyGroup}
                    onChange={(e) => setEditHierarchyGroup(e.target.value)}
                    placeholder={t('tactics.hierarchy_group_placeholder')}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-slate-100"
                  />
                  <datalist id="tactics-detail-hierarchy-datalist">
                    {DEFAULT_TACTICS_HIERARCHY_GROUPS.map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                </div>
              </div>
              <div>
                <label className="text-[11px] text-slate-400">
                  {t('tactics.overview_label_short', '概要')}
                </label>
                <textarea
                  rows={2}
                  value={editSummary}
                  onChange={(e) => setEditSummary(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-slate-100 resize-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-emerald-400">
                    {t('tactics.pros', '長所')}
                  </label>
                  <input
                    type="text"
                    value={editPros}
                    onChange={(e) => setEditPros(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-rose-400">
                    {t('tactics.cons', '弱点')}
                  </label>
                  <input
                    type="text"
                    value={editCons}
                    onChange={(e) => setEditCons(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs text-slate-100"
                  />
                </div>
              </div>
              <div className="flex justify-end mt-1">
                <button
                  onClick={handleSaveMeta}
                  className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-semibold transition-colors"
                >
                  {t('common.save', '概要を保存')}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {item.summary.trim() && (
                <p className="text-xs text-slate-300 leading-relaxed">
                  {item.summary}
                </p>
              )}
              {item.sourceGame && (
                <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-bold text-amber-300 flex items-center gap-1">
                    <span>🔗</span>元棋譜:
                  </span>
                  {item.sourceGame.gameTitle && (
                    <span className="text-slate-200"><strong>{item.sourceGame.gameTitle}</strong></span>
                  )}
                  <span className="text-amber-300/90 font-mono">
                    {item.sourceGame.startPly}手目 〜 {item.sourceGame.endPly}手目
                  </span>
                  {item.sourceGame.tournament && (
                    <span className="text-slate-400">({item.sourceGame.tournament})</span>
                  )}
                </div>
              )}
              {(item.pros || item.cons) && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 border-t border-slate-800/80 text-[11px]">
                  {item.pros && (
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-emerald-400 shrink-0">
                        {t('tactics.pros', '長所')}:
                      </span>
                      <span className="text-slate-300">{item.pros}</span>
                    </div>
                  )}
                  {item.cons && (
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-rose-400 shrink-0">
                        {t('tactics.cons', '弱点')}:
                      </span>
                      <span className="text-slate-300">{item.cons}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          </section>
        )}

        {/* Unified Inline-Insertable Block Stream (Legacy Tactic Board, Text, Pros/Cons, Library Kifu, Board Diagrams) */}
        <TacticsFreeSpaceSection
          item={item}
          blocks={resolveInitialTacticsBlocks(item)}
          isEditMode={isEditMode}
          onChangeBlocks={handleSaveFreeBlocks}
          onUpdateLegacyComment={handleUpdateComment}
          onOpenLegacyInStudio={handleOpenInStudio}
        />

        {/* Auto-Linked Library Games Reaching This Tactic's Position (Issue #18) */}
        <section className="bg-slate-900/90 border border-slate-800/80 rounded-xl p-3 sm:p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs sm:text-sm font-bold text-amber-300 flex items-center gap-1.5">
              <span>🔗</span>
              <span>{t('tactics.linked_games_title')}</span>
            </h2>
            {linkedTargetSfen && (
              <span className="px-2 py-0.5 rounded-full bg-slate-800 text-[11px] font-mono text-slate-300 border border-slate-700">
                {t('tactics.linked_games_count', { count: linkedMatches.length })}
              </span>
            )}
          </div>

          {!linkedTargetSfen ? (
            <p className="text-xs text-slate-400">
              {t('tactics.linked_games_no_position')}
            </p>
          ) : isLoadingLinked ? (
            <p className="text-xs text-slate-400">
              {t('tactics.linked_games_loading')}
            </p>
          ) : linkedMatches.length === 0 ? (
            <p className="text-xs text-slate-400">
              {t('tactics.linked_games_empty')}
            </p>
          ) : (
            <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-950/60">
              {linkedMatches.slice(0, 12).map((match) => (
                <div
                  key={match.record.id}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-slate-900/80 transition"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-semibold text-slate-100 truncate">
                      {match.record.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
                      <span>
                        ▲{match.record.senteName} vs △{match.record.goteName}
                      </span>
                      <span className="text-amber-300 font-mono">
                        {t('position_reverse_search.matched_ply', {
                          ply: match.matchedPly,
                        })}
                      </span>
                      {match.nextMoveLabel && (
                        <span className="text-sky-300">
                          {t('position_reverse_search.next_move', {
                            move: match.nextMoveLabel,
                          })}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        `/studio?gameId=${encodeURIComponent(match.record.id)}&ply=${match.matchedPly}`
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-500/40 text-[11px] font-semibold shrink-0 transition"
                  >
                    🔬 {t('tactics.linked_games_open_btn')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Share & Import/Export Modal */}
      <TacticsShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        currentItem={item}
        onImportSuccess={() => {
          if (id) {
            const reloaded = getTacticsItemById(id);
            if (reloaded) setItem(reloaded);
          }
        }}
      />
    </div>
  );
};
