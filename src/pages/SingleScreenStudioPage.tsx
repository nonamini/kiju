/**
 * Single-Screen Shogi Studio Page (1画面完結型スタジオ).
 * Central high-fidelity Kaya board + Left branch tree + Right contextual mode panel.
 * Connects directly to shogi.js and json-kifu-format.
 * Follows Rule 1: strictly English code, comments, and identifiers.
 * Follows Rule 2: strict TypeScript, zero any, zero hallucinated properties.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AiThinkingBudgetSnapshot,
  MatchClockTimeText,
} from '../components/board/MatchClockTimeText';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { JKFPlayer, ForkPointer, Formats } from 'json-kifu-format';
import { Shogi } from 'shogi.js';
import {
  computeAdaptiveDennoKijuAdjustment,
  consumePendingVirtualPlayerHandoff,
} from '../utils/dennoKijuAppLinkage';
import {
  buildKijuBookFromKifuRecords,
  buildKijuBookFromTacticsNotes,
} from '../utils/kijuBookInjector';
import { loadCustomEngineModelBinary } from '../engine/customEngineModelStore';
import {
  getInMemoryYaneuraBook,
  serializeYaneuraBookDb,
} from '../utils/yaneuraBookDb';
import { detectCastlesFromSfen } from '../utils/castleDetector';
import { BlindfoldControlBar } from '../components/studio/BlindfoldControlBar';
import type { BlindfoldLevel } from '../utils/appSettingsStorage';
import { TraceResultSummaryModal } from '../components/studio/modals/TraceResultSummaryModal';
import { ZenKifuSheetModal } from '../components/studio/modals/ZenKifuSheetModal';
import { recordBranchMatchOutcome } from '../utils/branchMastery';
import { evaluateProcessAwards } from '../utils/processAwards';
import { createJkfPlayerFromTactic } from '../utils/tacticsJkfConverter';
import {
  buildGuidedSparringConfig,
  resolveGuidedAiMove,
  type GuidedSparringConfig,
  type GuidedStopOffset,
} from '../utils/guidedSparring';
import {
  getRivalSignatureBookMoves,
  isRivalAiProfileId,
  loadRivalConquests,
  recordRivalMatchResult,
  type RivalConquestRecord,
} from '../utils/rivalAiTargets';
import {
  BoardStage,
  StudioBoardSquare,
  StudioCandidateArrow,
} from '../components/board';
import { getPieceSpriteCoords } from '../components/board/pieceSprites';
import { useBoardAppearance } from '../hooks/useBoardAppearance';
import {
  buildFullBoardCellsFromShogi,
  copyPngFromSvgToClipboard,
  downloadPngFromSvg,
  downloadSvgString,
  renderFullBoardToSvg,
} from '../utils/boardImageExport';
import { copyKifToClipboard } from '../utils/exportHelpers';
import { formatKifMove } from '../utils/kifSerializer';
import { recordToKifString } from '../utils/kifuZipExport';
import { studioGameToKifuRecord } from '../utils/kifuRecordCodec';
import { playPieceMoveSound } from '../utils/shogiSound';
import { StudioKifuManagementModal, BatchAnalysisProgressInfo } from '../components/kifu/StudioKifuManagementModal';
import { StudioSaveTacticModal } from '../components/kifu/StudioSaveTacticModal';
import { StudioSaveKifuModal } from '../components/kifu/StudioSaveKifuModal';
import { StudioTacticsLibraryModal } from '../components/tactics/StudioTacticsLibraryModal';
import { createStudioGameFromTactic } from '../utils/tacticsJkfConverter';
import { loadTacticsItems, saveTacticsItem } from '../utils/tacticsStorage';
import { auth } from '../services/firebase';
import { recordRevengeAttempt } from '../utils/revengeSimulator';
import { saveFreeBoardDiagram } from '../utils/freeBoardDiagramStorage';
import { sfenToFreeBoardDiagramPatch } from '../utils/bodParser';
import {
  uploadFreeBoardDiagramToFirestore,
  uploadTacticToFirestore,
} from '../services/firestoreKifuSync';
import type { FreeBoardDiagram } from '../types/freeBoardDiagram';
import type { TacticsNoteItem } from '../types/tacticsNote';
import { extractUsiMovesFromJkf } from '../utils/kifuShareLink';
import {
  collectResearchMoveSources,
  detectResearchDivergence,
  enqueueDivergenceToQuizPool,
} from '../utils/researchDivergenceDetector';
import { pickHighlightTraceWindow } from '../utils/highlightTracePicker';
import {
  buildTacticsSfenIndex,
  findMatchingTacticsBySfen,
} from '../utils/tacticsSfenMatcher';
import {
  StudioMatchResultModal,
  StudioMatchOutcome,
} from '../components/kifu/StudioMatchResultModal';
import { KifuShareModal } from '../components/kifu/KifuShareModal';
import { StudyNotesEditorAiModal } from '../components/studio/modals/StudyNotesEditorAiModal';
import { extractStudyNoteMaterials } from '../utils/studyNotesEditorAi';
import { isByokLlmConfigured } from '../services/byokLlmClient';
import { buildSharePayloadFromJkf } from '../utils/kifuShareLink';
import { P2pConnectedSession, P2pMatchModal } from '../components/sparring/P2pMatchModal';
import { P2pMatchMessage } from '../utils/p2pMatchEngine';
import { StudioMatchReviewModal } from '../components/sparring/StudioMatchReviewModal';
import { FiveMinReviewModal } from '../components/sparring/FiveMinReviewModal';
import { ShogiRulebookModal } from '../components/common/ShogiRulebookModal';
import { BodPasteModal } from '../components/board/BodPasteModal';
import { BeginnerAssistMenu } from '../components/board/BeginnerAssistMenu';
import { MaterialImpasseStrip } from '../components/board/MaterialImpasseStrip';
import {
  extractBookMovesFromTactics,
  selectAiSparringMove,
} from '../utils/aiSparringPersonality';
import {
  resolveActiveSideSparringProfile,
  resolveSideTimeControl,
  resolveTickingTurn,
  useMatchClock,
  useMatchSession,
} from '../hooks/useMatchSession';
import { DENNO_KIJU_ENGINE_ID } from '../engine/engineConfig';
import {
  loadKijuTrainingMeta,
  loadTrainedModelBytes,
  saveKijuTrainingMeta,
  saveTrainedNnueBytes,
} from '../engine/kijuTrainingStore';
import { pushKijuTrainingToCloud } from '../services/firestoreKijuTrainingSync';
import { resolveProfileScaledThinkTimeMs } from '../utils/aiSparringPersonality';
import { pickInMemoryYaneuraBookMove } from '../utils/yaneuraBookDb';
import {
  buildDennoKijuStudyResetOptions,
  buildDennoKijuUsiOptions,
  DennoKijuSideConfig,
  loadDennoKijuSideConfig,
  saveDennoKijuSideConfig,
  shouldUseNativeDennoKijuMove,
} from '../utils/dennoKijuMatchConfig';
import {
  BeginnerAssistConfig,
  loadBeginnerAssistConfig,
  resolveAssistViewerColor,
  saveBeginnerAssistConfig,
} from '../utils/boardAssistOverlay';
import {
  buildFlippedTurnSfen,
  formatThreatPvMoves,
  formatThreatUsiMove,
  OpponentThreatInfo,
} from '../utils/opponentThreat';
import {
  buildProgressiveHint,
  classifyBlunder,
  ProgressiveHintStage,
} from '../utils/blunderFeedback';
import { detectEndgameAlerts } from '../utils/endgameAlerts';
import { serializeSfenToBod } from '../utils/bodParser';
import { PositionReverseSearchModal } from '../components/studio/PositionReverseSearchModal';
import { QuizStudioEditView } from '../components/quiz/QuizStudioEditView';
import { JosekiTreeVisualizer } from '../components/tree/JosekiTreeVisualizer';
import { SplitStudyReferencePane } from '../components/studio/SplitStudyReferencePane';
import {
  StudioMenuCategory,
  StudioQuickAccessMenu,
} from '../components/studio/StudioQuickAccessMenu';
import {
  DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE,
  MAX_STUDIO_QUICK_PINS_BY_DEVICE,
  resolveStudioQuickPinsForDevice,
  shouldAutoSaveFinishedMatch,
} from '../utils/appSettingsStorage';
import { useDeviceLayout } from '../hooks/useDeviceLayout';
import {
  clearMatchRecoverySnapshot,
  loadMatchRecoverySnapshot,
  MatchRecoverySnapshot,
  saveMatchRecoverySnapshot,
} from '../utils/matchSessionRecoveryStorage';
import { useStudioKeyboardShortcuts } from '../hooks/useStudioKeyboardShortcuts';
import { TacticalQuizCard, TacticalQuizType } from '../types/quiz';
import { TsumegoProblem } from '../types/tsumego';
import {
  loadImportedTsumegoHashes,
  loadTsumegoProblems,
  recordImportedTsumegoHashes,
  saveTsumegoProblems,
} from '../utils/tsumegoStorage';
import {
  hashTsumegoSfen,
  importKifTsumegoFile,
  importSfenTsumegoFile,
} from '../utils/tsumegoImporter';
import {
  TsumegoPlyFilter,
  filterTsumegoByPly,
  pickNextTsumegoProblem,
} from '../utils/tsumegoSelection';
import { LeftTreePane } from '../components/studio/LeftTreePane';
import { MobileBoardFusionStrip } from '../components/studio/MobileBoardFusionStrip';
import { RightModePanel } from '../components/studio/RightModePanel';
import { StudyModePanel } from '../components/studio/modes/StudyModePanel';
import { ShogiTraceModePanel } from '../components/studio/modes/ShogiTraceModePanel';
import { AiMatchModePanel } from '../components/studio/modes/AiMatchModePanel';
import { QuizModePanel } from '../components/studio/modes/QuizModePanel';
import { TsumegoModePanel } from '../components/studio/modes/TsumegoModePanel';
import { ResignMateModePanel } from '../components/studio/modes/ResignMateModePanel';
import { TsumegoSolvePanel } from '../components/tsumego/TsumegoSolvePanel';
import { TsumegoSetupModal } from '../components/board/TsumegoSetupModal';
import {
  EditBoardPreviewState,
  PositionEditAnalysisPanel,
} from '../components/board/PositionEditAnalysisPanel';
import {
  PositionSaveCategory,
  PositionSaveInitialTarget,
  PositionSaveModal,
} from '../components/board/PositionSaveModal';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { LONG_PRESS_EXIT_ZEN_MS, LongPressButton } from '../components/common/LongPressButton';
import {
  ALL_TO_BOX_SFEN,
  EditSelection,
  HIRATE_SFEN,
  KIND_TO_SFEN_BASE,
  PIECE_ORDER,
  PieceBase,
  SFEN_BASE_TO_KIND,
  TSUMEGO_BOX_SFEN,
  TSUMEGO_INITIAL_SFEN,
  applyEditBoxClick,
  applyEditHandClick,
  applyEditSquareClick,
  applyEditSquareRightClick,
  canPlaceInHand,
  createJkfPlayerFromSfen,
  extractStartSfenFromJkfJson,
  getPieceBoxCounts,
  isCustomPositionRecord,
  parsePositionSfen,
  serializePositionSfen,
} from '../utils/positionEditor';
import { loadQuizPool } from '../utils/quizPoolStorage';
import { checkSanyataRepetition, calculateImpassePoints } from '../utils/shogiEndgameJudger';
import { useShogiEngine } from '../hooks/useShogiEngine';
import { useBoardSession } from '../hooks/useBoardSession';
import { useSettings } from '../contexts/SettingsContext';
import { useAuth } from '../contexts/AuthContext';
import {
  ensureKifuRecordPayload,
  syncTsumegoImportHistoryWithCloud,
  uploadTsumegoBatchToFirestore,
} from '../services/firestoreKifuSync';
import {
  fetchUserSpotAnalyses,
  queueSpotAnalysis,
  SpotAnalysisKind,
  SpotAnalysisRecord,
} from '../services/spotAnalysisSync';
import { kifuRecordToStudioGame } from '../utils/kifuRecordCodec';
import { KifuRecord } from '../types/kifuRecord';
import { resolveGameKind } from '../utils/gameKindClassifier';
import { getKifuRecord, loadKifuRecords, updateKifuRecord } from '../utils/kifuRecordStorage';
import { isCloudAnalyzedRecord } from '../services/firestoreKifuSync';
import { loadKifuMyFilters } from '../utils/myFilterStorage';
import {
  collectQuizAvailableTags,
  DEFAULT_QUIZ_POOL_FILTER,
  filterQuizCards,
  isQuizFilterActive,
  QuizPoolFilterState,
} from '../utils/quizFilter';
import { extractMainlineMoveSignature, isProtectedMatchRecord } from '../utils/mainlineProtection';
import { EngineId, resolveEngineDisplayName } from '../engine/engineConfig';
import { MoveEvaluation } from '../types/shogi';
import {
  SavedStudioGame,
  detectGameWinner,
  loadSavedStudioGames,
  saveStudioGame,
  updateStudioGameEvaluations,
  generateGameTitle,
  getTreeBranchStats,
  saveLastStudioSession,
  saveDualStudioPaneState,
  loadLastStudioSession,
  recordRecentlyOpenedGame,
  saveStudioDraft,
  loadStudioDraft,
  clearStudioDraft,
  StudioDraftBackup,
  updateStudioGameTags,
} from '../utils/studioKifuStorage';
import { TagCategoryGroup, loadStructuredTagGroups, addCustomTagToCategory } from '../utils/studioKifuStorage';
import { CategorizedTagCombobox } from '../components/kifu/CategorizedTagCombobox';
import { loadPlayerProfiles, findMatchingPlayer } from '../utils/playerStorage';
import { formatUsiToJapanese, parseUsiMove, cleanJkfFalsyPromotions } from '../utils/usiFormatter';
import { hasAnyLegalMoves } from '../utils/shogiEndgameJudger';
import { autoRegisterStudioQuizzes, jkfMoveToUsi, JkfMoveData } from '../utils/studioQuizExtractor';
import {
  RAW_PROMOTABLE_KINDS,
  PROMOTED_KINDS,
  getStrictLegalMovesForSquare,
  getStrictLegalDropsForPiece,
} from '../utils/shogiRules';
import { ShogiBoard } from '../utils/shogiJsHelper';
import { saveTraceSession, TraceSessionStats } from '../utils/traceHistoryStorage';
import {
  TraceAiBestLine,
  TraceComparisonPanel,
  TraceProMoveItem,
  TraceReviewRoute,
} from '../components/trace/TraceComparisonPanel';
import { trackEvent } from '../utils/analytics';
import {
  evaluateStudioRouteSync,
  hasStudioNavigationIntent,
} from '../utils/studioRouteSync';

const PROMOTABLE_KINDS = RAW_PROMOTABLE_KINDS;

interface PendingPromotionMove {
  from: StudioBoardSquare;
  to: StudioBoardSquare;
  pieceKind: string;
}

interface StudyAutoReplyCandidate {
  rank: number;
  usi: string;
  label: string;
  scoreCp: number;
}

interface StudyAutoReplyState {
  parentPly: number;
  parentForkPointers: ForkPointer[];
  parentSfen: string;
  appliedUsi: string;
  candidates: StudyAutoReplyCandidate[];
}

interface TraceDeviationMove {
  usi: string;
  label: string;
  by: 'user' | 'ai';
  scoreCp: number | null;
  sfenAfter: string;
}

interface TraceDeviationState {
  anchorPly: number;
  anchorForkPointers: ForkPointer[];
  anchorSfen: string;
  anchorEvalCp: number | null;
  currentSfen: string;
  userMoves: TraceDeviationMove[];
  aiBestLine: TraceAiBestLine;
  isAiThinking: boolean;
  savedMyLine: boolean;
  savedAiLine: boolean;
  isComparisonRevealed: boolean;
  reviewRoute: TraceReviewRoute;
  reviewStepIndex: number;
}

export type StudioMode = 'STUDY' | 'SHOGI_TRACE' | 'AI_MATCH' | 'QUIZ' | 'TSUMEGO' | 'RESIGN_MATE';

const HIRATE_INITIAL_KIF = `
手合割：平手
先手：先手
後手：後手
手数----指手---------消費時間--
`.trim();

export interface SingleScreenStudioPageProps {
  isRouteActive?: boolean;
}

export const SingleScreenStudioPage: React.FC<SingleScreenStudioPageProps> = ({
  isRouteActive = true,
}) => {
  const { t } = useTranslation();
  const { settings, updateSettings, openSettings } = useSettings();
  const [isBlindfoldPeeking, setIsBlindfoldPeeking] = useState(false);
  const [isEditorAiModalOpen, setIsEditorAiModalOpen] = useState(false);
  const blindfoldPeekTimerRef = useRef<number | null>(null);
  const blindfoldLevel: BlindfoldLevel = settings.blindfoldLevel ?? 0;

  useEffect(() => {
    return () => {
      if (blindfoldPeekTimerRef.current !== null) {
        window.clearTimeout(blindfoldPeekTimerRef.current);
      }
    };
  }, []);

  const handleBlindfoldPeek = () => {
    if (blindfoldPeekTimerRef.current !== null) {
      window.clearTimeout(blindfoldPeekTimerRef.current);
    }
    setIsBlindfoldPeeking(true);
    blindfoldPeekTimerRef.current = window.setTimeout(() => {
      setIsBlindfoldPeeking(false);
      blindfoldPeekTimerRef.current = null;
    }, 3000);
  };
  const { device } = useDeviceLayout();
  const { pieceSpriteHref, showCoordinates } = useBoardAppearance();
  const isCompactLayout = (settings.studioLayoutDensity ?? 'comfortable') === 'compact';
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const embeddedPaneId =
    window.name === 'dual-studio-left'
      ? 'left'
      : window.name === 'dual-studio-right'
        ? 'right'
        : searchParams.get('pane');
  const isEmbeddedPane =
    embeddedPaneId === 'left' || embeddedPaneId === 'right';
  const prevEmbeddedPlyRef = useRef<number>(0);
  const [dualDiffSquares, setDualDiffSquares] = useState<
    Array<{ x: number; y: number }>
  >([]);
  const suppressSyncEmitRef = useRef<boolean>(false);
  const lastStudioLocationKeyRef = useRef<string | null>(null);
  const wasRouteActiveRef = useRef<boolean>(isRouteActive);
  const pendingQuizDeepLinkIdRef = useRef<string | null>(null);

  // Current active mode
  const [activeMode, setActiveMode] = useState<StudioMode>(() => {
    const modeParam = searchParams.get('mode')?.toLowerCase();
    if (modeParam === 'match') return 'AI_MATCH';
    if (modeParam === 'trace') return 'SHOGI_TRACE';
    if (modeParam === 'quiz' || searchParams.get('quiz') === 'true') return 'QUIZ';
    if (modeParam === 'tsumego' || searchParams.get('tsumego') === 'true') return 'TSUMEGO';
    return 'STUDY';
  });

  // Input KIF text and parsed JKF player (Default to clean Hirate board instead of demo game)
  const boardSession = useBoardSession({
    initialKif: HIRATE_INITIAL_KIF,
    initialGameId: searchParams.get('gameId') || null,
  });
  const {
    kifText,
    setKifText,
    player,
    setPlayer,
    currentPly,
    setCurrentPly,
    activeGameId,
    setActiveGameId,
    version,
    bumpVersion,
    isFlipped,
    setIsFlipped,
  } = boardSession;

  useEffect(() => {
    if (!isEmbeddedPane) return;
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data.type !== 'string') return;
      if (data.type === 'DUAL_STUDIO_GET_STATE') {
        window.parent.postMessage(
          {
            type: 'DUAL_STUDIO_STATE',
            pane: embeddedPaneId,
            jkfJson: JSON.stringify(boardSession.player.kifu),
            activeGameId: boardSession.activeGameId,
            currentPly: boardSession.currentPly,
          },
          window.location.origin
        );
      } else if (data.type === 'DUAL_STUDIO_LOAD_JKF') {
        suppressSyncEmitRef.current = true;
        boardSession.loadJkfJson(
          String(data.jkfJson ?? ''),
          typeof data.activeGameId === 'string' ? data.activeGameId : null,
          typeof data.currentPly === 'number' ? data.currentPly : 0
        );
      } else if (data.type === 'DUAL_STUDIO_STEP_PLY') {
        if (typeof data.delta === 'number' && data.delta !== 0) {
          suppressSyncEmitRef.current = true;
          boardSession.gotoPly(boardSession.player.tesuu + data.delta);
        }
      } else if (
        data.type === 'DUAL_STUDIO_DIFF_SQUARES' &&
        Array.isArray(data.squares)
      ) {
        setDualDiffSquares(
          data.squares.filter(
            (s): s is { x: number; y: number } =>
              Boolean(s) &&
              typeof (s as { x?: unknown }).x === 'number' &&
              typeof (s as { y?: unknown }).y === 'number'
          )
        );
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [isEmbeddedPane, embeddedPaneId, boardSession]);

  useEffect(() => {
    if (!isEmbeddedPane || window.parent === window) return;
    window.parent.postMessage(
      {
        type: 'DUAL_STUDIO_SFEN_CHANGED',
        pane: embeddedPaneId,
        sfen: player.shogi.toSFENString(),
      },
      window.location.origin
    );
  }, [isEmbeddedPane, embeddedPaneId, currentPly, version, player]);

  useEffect(() => {
    const delta = currentPly - prevEmbeddedPlyRef.current;
    prevEmbeddedPlyRef.current = currentPly;
    if (suppressSyncEmitRef.current) {
      suppressSyncEmitRef.current = false;
      return;
    }
    if (isEmbeddedPane && delta !== 0 && window.parent !== window) {
      window.parent.postMessage(
        {
          type: 'DUAL_STUDIO_PLY_CHANGED',
          pane: embeddedPaneId,
          delta,
        },
        window.location.origin
      );
    }
  }, [isEmbeddedPane, embeddedPaneId, currentPly]);
  const [isManagementModalOpen, setIsManagementModalOpen] = useState(() => searchParams.get('library') === 'true');
  const [activeGameTags, setActiveGameTags] = useState<string[]>(['研究']);
  const [isTagPopoverOpen, setIsTagPopoverOpen] = useState(false);
  const [tagGroups, setTagGroups] = useState<TagCategoryGroup[]>(() => loadStructuredTagGroups());

  const [guidedTacticId, setGuidedTacticId] = useState<string>(
    () => searchParams.get('guidedTacticId') ?? ''
  );
  const [guidedStopOffset, setGuidedStopOffset] = useState<GuidedStopOffset>(0);
  const [activeGuidedConfig, setActiveGuidedConfig] =
    useState<GuidedSparringConfig | null>(null);
  const [rivalConquests, setRivalConquests] = useState<
    Record<string, RivalConquestRecord>
  >(() => loadRivalConquests());

  const guidedTacticOptions = useMemo(() => {
    return loadTacticsItems()
      .map((item) => {
        const cfg = buildGuidedSparringConfig(item, 0);
        return cfg
          ? { id: item.id, title: item.title, moveCount: cfg.moves.length }
          : null;
      })
      .filter((x): x is { id: string; title: string; moveCount: number } => x !== null);
  }, []);

  // Board settings & interactions
  const [selectedSquare, setSelectedSquare] = useState<StudioBoardSquare | null>(null);
  const [selectedPieceFromHand, setSelectedPieceFromHand] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotionMove | null>(null);

  // Mobile active tab ('board' | 'tree' | 'action' | 'practice' | 'fulltree')
  const [mobileActiveTab, setMobileActiveTab] = useState<'board' | 'tree' | 'action' | 'practice' | 'fulltree'>(() => {
    const mode = searchParams.get('mode')?.toLowerCase();
    return mode === 'trace' || mode === 'match' ? 'practice' : 'board';
  });
  const [isTrainingMenuOpen, setIsTrainingMenuOpen] = useState<boolean>(false);

  // Trace Drill State
  const [traceFeedback, setTraceFeedback] = useState<string | null>(null);
  const [traceStartMode, setTraceStartMode] = useState<'initial' | 'custom' | 'random'>('initial');
  const [traceCustomPly, setTraceCustomPly] = useState<number>(0);
  const [traceSideMode, setTraceSideMode] = useState<'both' | 'sente' | 'gote'>('both');
  const [isTraceActive, setIsTraceActive] = useState<boolean>(false);
  const [traceStats, setTraceStats] = useState<TraceSessionStats>({
    exact: 0,
    near: 0,
    aiBest: 0,
    wrong: 0,
    skipped: 0,
  });
  const [traceStartPlyActual, setTraceStartPlyActual] = useState<number>(0);
  const [traceDeviation, setTraceDeviation] = useState<TraceDeviationState | null>(null);
  const [traceExploredCount, setTraceExploredCount] = useState<number>(0);
  const [traceBranchesAddedCount, setTraceBranchesAddedCount] = useState<number>(0);
  const traceAiReqIdRef = useRef<number>(0);
  const [traceSummaryModal, setTraceSummaryModal] = useState<{
    stats: TraceSessionStats;
    title: string;
    pliesCovered: number;
    exploredCount: number;
    branchesAddedCount: number;
  } | null>(null);
  const activePlyRef = useRef<HTMLButtonElement | null>(null);

  const PIECE_KIND_LABEL: Record<string, string> = {
    FU: '歩', KY: '香', KE: '桂', GI: '銀', KI: '金', KA: '角', HI: '飛', OU: '玉',
    TO: 'と', NY: '成香', NK: '成桂', NG: '成銀', UM: '馬', RY: '龍',
  };

  // AI Match / Sparring Mode State (Managed by useMatchSession reducer hook)
  const matchSession = useMatchSession();
  const {
    isMatchActive,
    setIsMatchActive,
    matchSentePlayer,
    setMatchSentePlayer,
    matchGotePlayer,
    setMatchGotePlayer,
    customSenteName,
    setCustomSenteName,
    customGoteName,
    setCustomGoteName,
    matchPlayerSide,
    setMatchPlayerSide,
    matchAiThinkTime,
    setMatchAiThinkTime,
    sparringProfiles,
    setSelectedSparringProfileId,
    activeSparringProfile,
    goteSparringProfile,
    setGoteSparringProfileId,
    aiCooldownRef,
    goteAiCooldownRef,
    isHandicapTime,
    setIsHandicapTime,
    baseTimeMin,
    setBaseTimeMin,
    byoyomiSec,
    setByoyomiSec,
    fischerSec,
    setFischerSec,
    goteBaseTimeMin,
    setGoteBaseTimeMin,
    goteByoyomiSec,
    setGoteByoyomiSec,
    goteFischerSec,
    setGoteFischerSec,
    senteRemainingSec,
    setSenteRemainingSec,
    senteByoyomiRemaining,
    setSenteByoyomiRemaining,
    goteRemainingSec,
    setGoteRemainingSec,
    goteByoyomiRemaining,
    setGoteByoyomiRemaining,
    isZenMode,
    setIsZenMode,
    startWithZenMode,
    setStartWithZenMode,
    clockSwitchMode,
    setClockSwitchMode,
    isWaitingClockPress,
    setIsWaitingClockPress,
    showLiveEvalBar,
    setShowLiveEvalBar,
    hintHighlightMove,
    setHintHighlightMove,
    hintLimit,
    setHintLimit,
    hintsUsedCount,
    setHintsUsedCount,
    activeHintMove,
    setActiveHintMove,
    matchResult,
    setMatchResult,
    isResultModalOpen,
    setIsResultModalOpen,
    isP2pModalOpen,
    setIsP2pModalOpen,
    p2pSession,
    setP2pSession,
    p2pPendingUndoPly,
    setP2pPendingUndoPly,
    p2pSessionRef,
    p2pOnMessageRef,
    matchStartOrigin,
    setMatchStartOrigin,
    matchMovesList,
    setMatchMovesList,
    matchSfenHistory,
    setMatchSfenHistory,
    applyFischerIncrement,
  } = matchSession;

  const [isSplitRefOpen, setIsSplitRefOpen] = useState<boolean>(false);
  const [isLeftPaneCollapsed, setIsLeftPaneCollapsed] = useState<boolean>(false);
  const [isRightPaneCollapsed, setIsRightPaneCollapsed] = useState<boolean>(false);
  const [isZenMenuOpen, setIsZenMenuOpen] = useState<boolean>(false);
  const [isDiscardMatchConfirmOpen, setIsDiscardMatchConfirmOpen] = useState<boolean>(false);
  const [pendingMatchRecovery, setPendingMatchRecovery] = useState<MatchRecoverySnapshot | null>(
    () => loadMatchRecoverySnapshot()
  );
  const leftPaneBeforeTrainingRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (activeMode === 'QUIZ' || activeMode === 'TSUMEGO') {
      if (leftPaneBeforeTrainingRef.current === null) {
        leftPaneBeforeTrainingRef.current = isLeftPaneCollapsed;
      }
      setIsLeftPaneCollapsed(true);
    } else if (leftPaneBeforeTrainingRef.current !== null) {
      setIsLeftPaneCollapsed(leftPaneBeforeTrainingRef.current);
      leftPaneBeforeTrainingRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode]);
  const [showKifuSheet, setShowKifuSheet] = useState<boolean>(false);
  const [kifuSheetViewerSide, setKifuSheetViewerSide] = useState<0 | 1>(0); // 0: Sente, 1: Gote
  const [isReviewModalOpen, setIsReviewModalOpen] = useState<boolean>(false);
  const [isFiveMinReviewOpen, setIsFiveMinReviewOpen] = useState<boolean>(false);
  const [isFiveMinReviewMinimized, setIsFiveMinReviewMinimized] = useState<boolean>(false);
  const studyVisibilityBeforeBlindRef = useRef<{
    eval: boolean;
    bestMove: boolean;
    candidates: boolean;
  } | null>(null);
  const [isShareKifuModalOpen, setIsShareKifuModalOpen] = useState<boolean>(false);
  const [isRulebookModalOpen, setIsRulebookModalOpen] = useState<boolean>(false);
  const [rulebookInitialTab] = useState<'sanyata' | 'impasse' | 'fouls' | 'promotion'>('sanyata');
  const [isSaveTacticModalOpen, setIsSaveTacticModalOpen] = useState<boolean>(false);
  const [isSaveKifuModalOpen, setIsSaveKifuModalOpen] = useState<boolean>(false);
  const [saveKifuModalPreferredMode, setSaveKifuModalPreferredMode] = useState<
    'overwrite' | 'new' | null
  >(null);
  const [activeGameTitle, setActiveGameTitle] = useState<string>('');
  const [isKifuSavedFeedback, setIsKifuSavedFeedback] = useState<boolean>(false);
  const lastCleanJkfRef = useRef<string | null>(null);

  const handleKifuModalSaved = (savedRecord: KifuRecord) => {
    player.kifu.header['棋戦'] = savedRecord.title;
    player.kifu.header['先手'] = savedRecord.senteName;
    player.kifu.header['後手'] = savedRecord.goteName;
    setActiveGameId(savedRecord.id);
    setActiveGameTitle(savedRecord.title);
    setActiveGameTags(savedRecord.tags);
    recordRecentlyOpenedGame(savedRecord.id);
    lastCleanJkfRef.current = JSON.stringify(player.kifu);
    clearStudioDraft();
    setDetectedDraft(null);
    setIsKifuSavedFeedback(true);
    const resolvedKind = resolveGameKind(savedRecord);
    setPositionSaveToast(
      t('studio_kifu_save.saved_toast', {
        title: savedRecord.title,
        kind: t(`studio_kifu_save.kind_${resolvedKind}`),
      })
    );
    bumpVersion();
    window.setTimeout(() => setIsKifuSavedFeedback(false), 2500);
    window.setTimeout(() => setPositionSaveToast(null), 3000);
  };
  const [isTacticsLibraryOpen, setIsTacticsLibraryOpen] = useState<boolean>(false);
  const [isTreeEditMode, setIsTreeEditMode] = useState<boolean>(false);
  const [tacticRangeStart, setTacticRangeStart] = useState<number | null>(null);
  const [tacticRangeEnd, setTacticRangeEnd] = useState<number | null>(null);
  const [isTacticClipBarOpen, setIsTacticClipBarOpen] = useState<boolean>(false);
  const [studyAutoReplySide, setStudyAutoReplySide] = useState<'off' | 'sente' | 'gote'>('off');
  const [isStudyAutoReplying, setIsStudyAutoReplying] = useState<boolean>(false);
  const isStudyAutoReplyingRef = useRef<boolean>(false);
  const [lastStudyAutoReply, setLastStudyAutoReply] = useState<StudyAutoReplyState | null>(null);
  const studyAutoReplyReqIdRef = useRef<number>(0);
  const [studioViewTier, setStudioViewTier] = useState<1 | 2 | 3>(
    () => settings.defaultStudioViewTier ?? 3
  ); // 1: Minimal Board, 2: Broadcast AI Bar, 3: Research + Candidate Arrows
  const [studyMultiPv, setStudyMultiPv] = useState<1 | 3>(3);
  const [detectedDraft, setDetectedDraft] = useState<StudioDraftBackup | null>(() => {
    // Only detect draft if not opening a specific gameId
    const targetGameId = searchParams.get('gameId');
    if (targetGameId) return null;
    const draft = loadStudioDraft();
    if (draft && draft.totalPlies > 0) return draft;
    return null;
  });
  const [studioConfirmDialog, setStudioConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    isDestructive?: boolean;
    onConfirm: () => void;
  } | null>(null);

  // Tsumego state
  const [tsumegoList, setTsumegoList] = useState<TsumegoProblem[]>(() => loadTsumegoProblems());
  const [selectedTsumegoId, setSelectedTsumegoId] = useState<string>(() => {
    const paramId = searchParams.get('tsumegoId');
    if (paramId) return paramId;
    const list = loadTsumegoProblems();
    return list[0]?.id || '';
  });
  const [tsumegoFilterPly, setTsumegoFilterPly] = useState<TsumegoPlyFilter>('all');
  const [isTsumegoRandom, setIsTsumegoRandom] = useState<boolean>(true);
  const [isTsumegoMasked, setIsTsumegoMasked] = useState<boolean>(false);
  const [isStudioMenuOpen, setIsStudioMenuOpen] = useState<boolean>(false);
  const [isAssistPopupOpen, setIsAssistPopupOpen] = useState<boolean>(false);
  const [isPositionReverseSearchOpen, setIsPositionReverseSearchOpen] =
    useState<boolean>(false);
  const [isBodPasteOpen, setIsBodPasteOpen] = useState<boolean>(false);
  const [assistConfig, setAssistConfig] = useState<BeginnerAssistConfig>(() =>
    loadBeginnerAssistConfig()
  );
  const [isPositionEditMode, setIsPositionEditMode] = useState<boolean>(false);
  const [showTsumegoSetupModal, setShowTsumegoSetupModal] = useState<boolean>(false);
  const [showSavePositionModal, setShowSavePositionModal] = useState<boolean>(false);
  const [editSaveTarget, setEditSaveTarget] = useState<PositionSaveInitialTarget | null>(null);
  const [editDefaultCategory, setEditDefaultCategory] = useState<PositionSaveCategory | undefined>(undefined);
  const [editSelection, setEditSelection] = useState<EditSelection | null>(null);
  const [editPreviewState, setEditPreviewState] = useState<EditBoardPreviewState | null>(null);
  const [positionSaveToast, setPositionSaveToast] = useState<string | null>(null);
  const editBackupRef = useRef<{
    kifuJson: string;
    ply: number;
    forkPointers: ForkPointer[];
  } | null>(null);

  const handleImportTsumegoFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const nowIso = new Date().toISOString();
    const excludeSfenHashes = new Set<string>([
      ...loadImportedTsumegoHashes(),
      ...tsumegoList.map((p) => hashTsumegoSfen(p.startSfen)),
    ]);
    const imported: TsumegoProblem[] = [];
    for (const file of Array.from(files)) {
      const lower = file.name.toLowerCase();
      const loadedItems =
        lower.endsWith('.kif') || lower.endsWith('.kifu')
          ? await importKifTsumegoFile(file)
          : await importSfenTsumegoFile(file, {
              maxProblems: 50,
              excludeSfenHashes,
            });
      for (const item of loadedItems) {
        excludeSfenHashes.add(hashTsumegoSfen(item.startSfen));
        imported.push({ ...item, updatedAt: nowIso });
      }
    }
    if (imported.length > 0) {
      const next = [...imported, ...tsumegoList];
      setTsumegoList(next);
      saveTsumegoProblems(next);
      recordImportedTsumegoHashes(imported.map((p) => p.startSfen));
      setSelectedTsumegoId(imported[0]!.id);
      if (user?.uid) {
        void uploadTsumegoBatchToFirestore(user.uid, imported);
        void syncTsumegoImportHistoryWithCloud(user.uid);
      }
    }
  };

  const activeTsumego = useMemo(() => {
    return tsumegoList.find((p) => p.id === selectedTsumegoId) || tsumegoList[0] || null;
  }, [tsumegoList, selectedTsumegoId]);

  const filteredTsumegoList = useMemo(
    () => filterTsumegoByPly(tsumegoList, tsumegoFilterPly),
    [tsumegoList, tsumegoFilterPly]
  );

  const handleSelectNextTsumego = () => {
    const next = pickNextTsumegoProblem(
      filteredTsumegoList,
      activeTsumego?.id ?? selectedTsumegoId,
      isTsumegoRandom
    );
    if (next) {
      setSelectedTsumegoId(next.id);
    }
  };

  // Wasm AI Engine Integration
  const engine = useShogiEngine({ autoInit: true });
  const [evalHistory, setEvalHistory] = useState<Map<number, MoveEvaluation>>(() => new Map());
  const [localEvalHistory, setLocalEvalHistory] = useState<Map<number, MoveEvaluation>>(() => new Map());
  const [localEvalSfens, setLocalEvalSfens] = useState<Map<number, string>>(() => new Map());
  const [threatCache, setThreatCache] = useState<Map<string, OpponentThreatInfo>>(() => new Map());
  const [dismissedBlunderSfen, setDismissedBlunderSfen] = useState<string | null>(null);
  const [savedBlunderBranchSfen, setSavedBlunderBranchSfen] = useState<string | null>(null);
  const [dismissedTacticOverlaySfen, setDismissedTacticOverlaySfen] = useState<string | null>(null);
  const tacticsSfenIndex = useMemo(
    () => buildTacticsSfenIndex(loadTacticsItems()),
    []
  );
  const [traceEndPlyLimit, setTraceEndPlyLimit] = useState<number | null>(null);
  const highlightTraceWindow = useMemo(
    () => pickHighlightTraceWindow(evalHistory, player.getMaxTesuu(), 3),
    [evalHistory, player, version]
  );

  useEffect(() => {
    if (isTraceActive && traceEndPlyLimit !== null && currentPly >= traceEndPlyLimit) {
      setTraceFeedback(t('studio.trace.highlight_3move_done'));
      setIsTraceActive(false);
      setTraceEndPlyLimit(null);
    }
  }, [isTraceActive, traceEndPlyLimit, currentPly, t]);
  const [progressiveHintStage, setProgressiveHintStage] = useState<ProgressiveHintStage>(0);
  const [revealedEndgameSpoilerSfen, setRevealedEndgameSpoilerSfen] = useState<string | null>(null);
  const [evalSourceView, setEvalSourceView] = useState<'cloud' | 'local'>('cloud');

  const recordLocalEval = (ply: number, evalObj: MoveEvaluation, sfen: string) => {
    setLocalEvalHistory((prev) => {
      const next = new Map(prev);
      next.set(ply, evalObj);
      return next;
    });
    setLocalEvalSfens((prev) => {
      const next = new Map(prev);
      next.set(ply, sfen);
      return next;
    });
  };

  const getLocalEvalForSfen = (ply: number, sfen: string): MoveEvaluation | undefined => {
    const cached = localEvalHistory.get(ply);
    if (!cached) return undefined;
    const cachedSfen = localEvalSfens.get(ply);
    if (cachedSfen && cachedSfen !== sfen) return undefined;
    return cached;
  };
  const [spotAnalyses, setSpotAnalyses] = useState<SpotAnalysisRecord[]>([]);
  const [isQueuingSpot, setIsQueuingSpot] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<BatchAnalysisProgressInfo | null>(null);
  const cancelBatchAnalysisRef = useRef<boolean>(false);

  // Auto-save last active studio session whenever current state changes (skip empty initial board)
  useEffect(() => {
    try {
      const maxPly = player.getMaxTesuu();
      // If there are no moves made and no active game id, do not save as an active session to resume
      if (maxPly === 0 && currentPly === 0 && !activeGameId) {
        return;
      }

      const savedRecTitle = activeGameId ? getKifuRecord(activeGameId)?.title : undefined;
      const gTitle =
        activeGameTitle ||
        savedRecTitle ||
        player.kifu.header['棋戦'] ||
        (player.kifu.header['先手'] && player.kifu.header['後手']
          ? `${player.kifu.header['先手']} vs ${player.kifu.header['後手']}`
          : player.kifu.header['戦型'] || t('studio.free_study'));

      if (isEmbeddedPane && (embeddedPaneId === 'left' || embeddedPaneId === 'right')) {
        const dualSession = saveDualStudioPaneState(embeddedPaneId, {
          gameId: activeGameId,
          gameTitle: gTitle,
          currentPly,
          totalPlies: maxPly,
        });
        const dualTitle = `${dualSession.left?.gameTitle || t('studio.free_study')} / ${dualSession.right?.gameTitle || t('studio.free_study')}`;
        saveLastStudioSession({
          gameId: activeGameId,
          gameTitle: dualTitle,
          currentPly,
          totalPlies: maxPly,
          activeMode,
          isDualStudio: true,
          updatedAt: new Date().toISOString(),
        });
      } else {
        saveLastStudioSession({
          gameId: activeGameId,
          gameTitle: gTitle,
          currentPly,
          totalPlies: maxPly,
          activeMode,
          senteName: player.kifu.header['先手'],
          goteName: player.kifu.header['後手'],
          updatedAt: new Date().toISOString(),
        });
      }

      // Backup current working board & full tree only when modified from initial/saved state
      if (maxPly > 0) {
        const currentJkf = JSON.stringify(player.kifu);
        if (lastCleanJkfRef.current === null) {
          lastCleanJkfRef.current = currentJkf;
        } else if (currentJkf !== lastCleanJkfRef.current) {
          saveStudioDraft({
            jkfJson: currentJkf,
            currentPly,
            totalPlies: maxPly,
            updatedAt: new Date().toISOString(),
            title: gTitle,
            gameId: activeGameId,
            activeForkPointers: player.forkPointers ? [...player.forkPointers] : [],
          });
        }
      }
    } catch (err) {
      console.warn('Failed to auto-save studio session:', err);
    }
  }, [currentPly, activeMode, activeGameId, player, version, t]);

  // Guard against accidental tab closure / refresh during active match or AI batch analysis
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (batchProgress !== null || isMatchActive) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [batchProgress, isMatchActive]);

  // Auto-scroll left kifu list to current ply
  useEffect(() => {
    activePlyRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [currentPly]);

  // Auto-mark active game as 'read' (通し確認済) when reaching the final ply in STUDY or SHOGI_TRACE
  useEffect(() => {
    if (!activeGameId || (activeMode !== 'STUDY' && activeMode !== 'SHOGI_TRACE')) return;
    const maxP = player.getMaxTesuu();
    if (maxP > 0 && currentPly === maxP) {
      const rec = getKifuRecord(activeGameId);
      if (rec && rec.reviewStatus !== 'read') {
        updateKifuRecord(activeGameId, { reviewStatus: 'read' });
      }
    }
  }, [activeGameId, activeMode, currentPly, player]);

  // Sync pre-start custom ply bidirectionally with board & kifu tree
  useEffect(() => {
    if (isTraceActive) return;
    setTraceCustomPly(currentPly);
    if (activeMode === 'SHOGI_TRACE' && currentPly > 0 && traceStartMode === 'initial') {
      setTraceStartMode('custom');
    }
  }, [currentPly, isTraceActive, activeMode, traceStartMode]);

  // Auto-select custom start ply when entering SHOGI_TRACE from a non-zero position in Study mode
  useEffect(() => {
    if (activeMode === 'SHOGI_TRACE' && !isTraceActive && currentPly > 0) {
      setTraceStartMode('custom');
      setTraceCustomPly(currentPly);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode]);

  // Clear active Trace deviation when leaving SHOGI_TRACE or switching games
  useEffect(() => {
    if (activeMode !== 'SHOGI_TRACE') {
      traceAiReqIdRef.current += 1;
      setTraceDeviation(null);
    }
  }, [activeMode]);

  useEffect(() => {
    traceAiReqIdRef.current += 1;
    setTraceDeviation(null);
    studyAutoReplyReqIdRef.current += 1;
    setIsStudyAutoReplying(false);
    setLastStudyAutoReply(null);
  }, [player]);

  useEffect(() => {
    if (activeMode !== 'STUDY' || studyAutoReplySide === 'off') {
      studyAutoReplyReqIdRef.current += 1;
      setIsStudyAutoReplying(false);
      setLastStudyAutoReply(null);
    }
  }, [activeMode, studyAutoReplySide]);

  // Auto-advance opponent move in Shogi Trace when playing single-side (pseudo-match)
  useEffect(() => {
    if (!isRouteActive) return;
    if (!isTraceActive || activeMode !== 'SHOGI_TRACE' || traceSideMode === 'both') return;
    if (traceDeviation !== null) return;
    if (currentPly >= player.getMaxTesuu()) return;
    const isOpponentTurn =
      (traceSideMode === 'sente' && player.shogi.turn === 1) ||
      (traceSideMode === 'gote' && player.shogi.turn === 0);
    if (!isOpponentTurn) return;

    const timer = setTimeout(() => {
      goToPly(currentPly + 1);
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRouteActive, isTraceActive, activeMode, traceSideMode, traceDeviation, currentPly, player, version]);

  // Trigger AI move during match when it is AI's turn
  const isVariation = Boolean(player.forkPointers && player.forkPointers.length > 0);
  const currentSfen = player.shogi.toSFENString();

  // Load user's spot cloud analyses when signed in
  useEffect(() => {
    if (!user?.uid) {
      setSpotAnalyses([]);
      return;
    }
    void fetchUserSpotAnalyses(user.uid).then(setSpotAnalyses);
  }, [user?.uid]);

  const activeSpotPosition = useMemo(
    () => spotAnalyses.find((s) => s.sfen === currentSfen && s.kind === 'position') ?? null,
    [spotAnalyses, currentSfen]
  );

  const activeSpotMate = useMemo(
    () => spotAnalyses.find((s) => s.sfen === currentSfen && s.kind === 'mate') ?? null,
    [spotAnalyses, currentSfen]
  );

  const handleQueueSpotAnalysis = async (kind: SpotAnalysisKind) => {
    if (!user?.uid || isQueuingSpot) return;
    setIsQueuingSpot(true);
    try {
      const created = await queueSpotAnalysis(user.uid, {
        sfen: currentSfen,
        kind,
        gameId: activeGameId ?? undefined,
        ply: currentPly,
      });
      if (created) {
        setSpotAnalyses((prev) => [created, ...prev]);
      }
    } finally {
      setIsQueuingSpot(false);
    }
  };
  const aiMatchInFlightKeyRef = useRef<string | null>(null);
  const [aiThinkingBudget, setAiThinkingBudget] =
    useState<AiThinkingBudgetSnapshot | null>(null);
  const [senteDennoKijuConfig, setSenteDennoKijuConfig] =
    useState<DennoKijuSideConfig>(() => loadDennoKijuSideConfig(0));
  const [goteDennoKijuConfig, setGoteDennoKijuConfig] =
    useState<DennoKijuSideConfig>(() => loadDennoKijuSideConfig(1));
  const [customNnueFileName, setCustomNnueFileName] = useState<string | null>(() => {
    try {
      return window.localStorage?.getItem('joseki_denno_kiju_custom_nnue_name') ?? null;
    } catch {
      return null;
    }
  });
  const loadedCustomNnueRef = useRef<boolean>(false);

  useEffect(() => {
    if (
      !engine.isReady ||
      engine.activeEngineId !== DENNO_KIJU_ENGINE_ID ||
      loadedCustomNnueRef.current ||
      !customNnueFileName
    ) {
      return;
    }
    loadedCustomNnueRef.current = true;
    void loadCustomEngineModelBinary('denno-kiju-custom-nnue').then((stored) => {
      if (stored?.nnBuffer) {
        engine.loadNnueWeights(stored.nnBuffer);
      }
    });
  }, [engine.isReady, engine.activeEngineId, customNnueFileName, engine]);

  const trainedModelBuffersRef = useRef<Map<string, ArrayBuffer>>(new Map());
  const appliedEngineNnueKeyRef = useRef<string | null>(null);
  const [trainedModelsReloadTick, setTrainedModelsReloadTick] = useState(0);

  useEffect(() => {
    const onUpdated = () => {
      appliedEngineNnueKeyRef.current = null;
      setTrainedModelsReloadTick((v) => v + 1);
    };
    window.addEventListener('kiju-trained-model-updated', onUpdated);
    return () => window.removeEventListener('kiju-trained-model-updated', onUpdated);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const meta = loadKijuTrainingMeta();
    const ids = new Set<string>(['base']);
    if (meta.activeModelId) ids.add(meta.activeModelId);
    if (senteDennoKijuConfig.trainedModelId) ids.add(senteDennoKijuConfig.trainedModelId);
    if (goteDennoKijuConfig.trainedModelId) ids.add(goteDennoKijuConfig.trainedModelId);

    void Promise.all(
      Array.from(ids).map(async (id) => {
        if (id === 'builtin' || id === 'active') return;
        const buf = await loadTrainedModelBytes(id);
        if (!cancelled && buf) {
          trainedModelBuffersRef.current.set(id, buf);
        }
      })
    );
    return () => {
      cancelled = true;
    };
  }, [
    trainedModelsReloadTick,
    senteDennoKijuConfig.trainedModelId,
    goteDennoKijuConfig.trainedModelId,
  ]);

  const trainedMatchKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      matchResult === null ||
      (matchSentePlayer !== DENNO_KIJU_ENGINE_ID &&
        matchGotePlayer !== DENNO_KIJU_ENGINE_ID)
    ) {
      return;
    }
    const meta = loadKijuTrainingMeta();
    if (!meta.enabled) return;

    const usiMoves = player.kifu.moves
      .slice(1)
      .map((entry) => {
        const mv = entry.move;
        if (!mv) return '';
        const to = `${mv.to.x}${String.fromCharCode(96 + mv.to.y)}`;
        if (!mv.from) return `${mv.piece}*${to}`;
        const from = `${mv.from.x}${String.fromCharCode(96 + mv.from.y)}`;
        return `${from}${to}${mv.promote ? '+' : ''}`;
      })
      .filter(Boolean);
    if (usiMoves.length < 6) return;
    const matchKey = `${matchResult}:${usiMoves.length}:${usiMoves[usiMoves.length - 1]}`;
    if (trainedMatchKeyRef.current === matchKey) return;
    trainedMatchKeyRef.current = matchKey;

    let outcomeBlack = 0.5;
    if (
      matchResult === 'win' ||
      matchResult === 'resign_win' ||
      matchResult === 'mate_win' ||
      matchResult === 'timeout_win' ||
      matchResult === 'impasse_win'
    ) {
      outcomeBlack = matchPlayerSide === 0 ? 1.0 : 0.0;
    } else if (
      matchResult === 'loss' ||
      matchResult === 'resign_lose' ||
      matchResult === 'mate_lose' ||
      matchResult === 'timeout_loss' ||
      matchResult === 'impasse_lose'
    ) {
      outcomeBlack = matchPlayerSide === 0 ? 0.0 : 1.0;
    }

    void engine.trainOnGame('startpos', usiMoves, outcomeBlack).then(async (res) => {
      if (!res || res.positionsLearned <= 0) return;
      await saveTrainedNnueBytes(res.nnueBuffer);
      const latest = loadKijuTrainingMeta();
      const nextGen = latest.generation + 1;
      const nowIso = new Date().toISOString();
      const kijuIsSente = matchSentePlayer === DENNO_KIJU_ENGINE_ID;
      const kijuOutcome: 'win' | 'loss' | 'draw' =
        outcomeBlack === 0.5
          ? 'draw'
          : (outcomeBlack === 1.0) === kijuIsSente
            ? 'win'
            : 'loss';
      const nextMeta = {
        ...latest,
        gamesLearned: latest.gamesLearned + 1,
        positionsLearned: latest.positionsLearned + res.positionsLearned,
        generation: nextGen,
        lastTrainedAt: nowIso,
        history: [
          ...latest.history.slice(-29),
          {
            generation: nextGen,
            positionsLearned: res.positionsLearned,
            outcome: kijuOutcome,
            trainedAt: nowIso,
          },
        ],
      };
      saveKijuTrainingMeta(nextMeta);
      trainedModelBuffersRef.current.set('base', res.nnueBuffer);
      appliedEngineNnueKeyRef.current = 'model:base';
      const uid = auth?.currentUser?.uid;
      if (uid) {
        void pushKijuTrainingToCloud(uid, nextMeta, res.nnueBuffer);
      }
    });
  }, [matchResult, matchSentePlayer, matchGotePlayer, matchPlayerSide, player, engine]);

  useEffect(() => {
    if (!isRouteActive || !isMatchActive || matchResult || p2pSession !== null || !engine.isReady) return;

    // Check who is on turn
    const turn = player.shogi.turn;
    const isSente = turn === 0;
    const activeParticipant = isSente ? matchSentePlayer : matchGotePlayer;

    // If human is on turn, no AI action
    if (activeParticipant === 'human') return;

    // If manual clock switch is enabled and player hasn't pressed clock yet, don't start AI search
    if (clockSwitchMode === 'manual' && isWaitingClockPress) return;

    // Switch engine if active participant differs, and wait for the next render once ready
    if (activeParticipant !== engine.activeEngineId) {
      aiMatchInFlightKeyRef.current = null;
      void engine.switchEngine(activeParticipant);
      return;
    }

    const turnSearchKey = `${currentPly}:${turn}:${activeParticipant}`;
    if (aiMatchInFlightKeyRef.current === turnSearchKey) return;
    aiMatchInFlightKeyRef.current = turnSearchKey;

    // Dynamic AI Think Time (per-preset phase scaling + clock safety):
    const activeSide: 0 | 1 = turn === 1 ? 1 : 0;
    const isAiVsAi =
      matchSentePlayer !== 'human' && matchGotePlayer !== 'human';
    const sideProfile = resolveActiveSideSparringProfile(
      matchSentePlayer,
      matchGotePlayer,
      activeSide,
      activeSparringProfile,
      goteSparringProfile
    );
    const sideCooldownRef =
      isAiVsAi && activeSide === 1 ? goteAiCooldownRef : aiCooldownRef;
    const sideDennoCfg =
      activeSide === 0 ? senteDennoKijuConfig : goteDennoKijuConfig;

    const aiRemainingSec = isSente ? senteRemainingSec : goteRemainingSec;
    const aiByoyomiSec = isSente ? senteByoyomiRemaining : goteByoyomiRemaining;
    const sideTc = resolveSideTimeControl(matchSession, activeSide);

    let dynamicMovetime = resolveProfileScaledThinkTimeMs(
      matchAiThinkTime,
      currentPly,
      sideProfile
    );

    if (aiRemainingSec <= 0 && sideTc.byoyomiSec > 0 && aiByoyomiSec > 0) {
      // In byoyomi or 1-move N sec, think for at most byoyomi - 1 second (min 400ms)
      dynamicMovetime = Math.min(
        dynamicMovetime,
        Math.max(400, (aiByoyomiSec - 1) * 1000)
      );
    } else if (sideTc.baseTimeMin > 0 && aiRemainingSec < 30) {
      // Time trouble in main clock: fast moves
      dynamicMovetime = Math.min(dynamicMovetime, 500);
    }

    const displayBudgetMs =
      sideTc.baseTimeMin === 0 && sideTc.byoyomiSec === 0
        ? Math.max(matchAiThinkTime, dynamicMovetime)
        : dynamicMovetime;

    // Guided Sparring (Issue #111): follow tactic note line before free play
    const guidedResolution = resolveGuidedAiMove(
      activeGuidedConfig,
      extractUsiMovesFromJkf(player.kifu).slice(0, currentPly),
      currentPly
    );
    if (guidedResolution.isGuidedActive && guidedResolution.moveUsi) {
      let isSubscribed = true;
      const guidedUsi = guidedResolution.moveUsi;
      const activeSide: 0 | 1 = turn === 1 ? 1 : 0;
      setAiThinkingBudget({
        side: activeSide,
        startedAtMs: performance.now(),
        budgetMs: displayBudgetMs,
      });
      const timer = window.setTimeout(() => {
        if (!isSubscribed || !isMatchActive) return;
        const parsed = parseUsiMove(guidedUsi, player.shogi);
        if (parsed) {
          executeStudyMove(parsed.from, parsed.to, parsed.piece, parsed.promote);
        }
      }, 350);
      return () => {
        isSubscribed = false;
        window.clearTimeout(timer);
        setAiThinkingBudget((prev) =>
          prev && prev.side === activeSide ? null : prev
        );
      };
    }

    const sfen = player.shogi.toSFENString();

    let isSubscribed = true;
    setAiThinkingBudget({
      side: activeSide,
      startedAtMs: performance.now(),
      budgetMs: displayBudgetMs,
    });
    if (activeParticipant === DENNO_KIJU_ENGINE_ID) {
      if (!customNnueFileName) {
        const rawChoice = sideDennoCfg.trainedModelId || 'active';
        const meta = loadKijuTrainingMeta();
        const targetModelId =
          rawChoice === 'builtin'
            ? 'builtin'
            : rawChoice === 'active'
              ? meta.enabled
                ? meta.activeModelId || 'base'
                : 'builtin'
              : rawChoice;
        if (targetModelId === 'builtin') {
          if (appliedEngineNnueKeyRef.current !== 'builtin') {
            engine.resetNnueDefault();
            appliedEngineNnueKeyRef.current = 'builtin';
          }
        } else {
          const buf = trainedModelBuffersRef.current.get(targetModelId);
          if (buf && appliedEngineNnueKeyRef.current !== `model:${targetModelId}`) {
            engine.loadNnueWeights(buf);
            appliedEngineNnueKeyRef.current = `model:${targetModelId}`;
          } else if (!buf && appliedEngineNnueKeyRef.current !== 'builtin') {
            engine.resetNnueDefault();
            appliedEngineNnueKeyRef.current = 'builtin';
          }
        }
      }
      if (sideDennoCfg.customProfileJson) {
        engine.loadProfileJson(sideDennoCfg.customProfileJson);
      } else if (sideDennoCfg.bookSource === 'tree_weak') {
        const res = buildKijuBookFromKifuRecords(loadKifuRecords(), {
          preferWeakSelfBranches: true,
        });
        engine.loadBookData(res.bookText);
      } else if (sideDennoCfg.bookSource === 'tactics_drill') {
        const tactics = loadTacticsItems();
        const assigned =
          sideProfile.assignedTacticIds.length > 0
            ? tactics.filter((it) => sideProfile.assignedTacticIds.includes(it.id))
            : tactics;
        engine.loadBookData(buildKijuBookFromTacticsNotes(assigned));
      } else if (
        sideDennoCfg.bookSource === 'trend_pro' ||
        sideDennoCfg.bookSource === 'trend_ladies' ||
        sideDennoCfg.bookSource === 'trend_amateur'
      ) {
        const kind =
          sideDennoCfg.bookSource === 'trend_pro'
            ? 'pro'
            : sideDennoCfg.bookSource === 'trend_ladies'
              ? 'ladies'
              : 'amateur';
        const res = buildKijuBookFromKifuRecords(loadKifuRecords(), {
          gameKinds: [kind],
        });
        engine.loadBookData(res.bookText);
      } else {
        const memBook = getInMemoryYaneuraBook();
        engine.loadBookData(
          memBook && memBook.book.size > 0 ? serializeYaneuraBookDb(memBook.book) : ''
        );
      }

      const adaptive = sideDennoCfg.adaptiveDifficulty
        ? computeAdaptiveDennoKijuAdjustment(loadKifuRecords(), sideDennoCfg.skillLevel)
        : null;

      for (const opt of buildDennoKijuUsiOptions(
        sideDennoCfg,
        sideProfile.multiPvCount,
        {
          effectiveSkillLevel: adaptive?.effectiveSkillLevel,
          evalNoise: adaptive?.evalNoise,
          bookNarrow: sideDennoCfg.bookSource === 'tactics_drill',
        }
      )) {
        engine.setOption(opt.name, opt.value);
      }
    } else {
      engine.setOption('MultiPV', sideProfile.multiPvCount);
    }
    engine
      .searchPosition(sfen, undefined, { movetime: dynamicMovetime })
      .then((res) => {
        if (!isSubscribed || !isMatchActive) return;
        if (!res.bestMove) return;

        // Update live evaluation history for the current position so the Eval Bar reflects it immediately!
        if (res.evaluation) {
          const evalObj = res.evaluation;
          setEvalHistory((prev) => {
            const next = new Map(prev);
            next.set(currentPly, evalObj);
            return next;
          });
        }

        const turnColor: 0 | 1 = player.shogi.turn === 1 ? 1 : 0;
        let selectedUsi = res.bestMove;
        if (shouldUseNativeDennoKijuMove(activeParticipant, sideDennoCfg)) {
          const inMemoryBookEntry = pickInMemoryYaneuraBookMove(sfen);
          if (inMemoryBookEntry) {
            selectedUsi = inMemoryBookEntry.bestMove;
          }
        } else {
          const candidates = res.evaluation?.candidates ?? [];
          const tacticBookMoves = extractBookMovesFromTactics(
            sfen,
            sideProfile.assignedTacticIds
          );
          const rivalBookMoves = getRivalSignatureBookMoves(
            sideProfile.id,
            player.shogi,
            currentPly
          );
          const bookMoves = Array.from(
            new Set([...rivalBookMoves, ...tacticBookMoves])
          );
          const selection = selectAiSparringMove({
            shogi: player.shogi,
            sfen,
            ply: currentPly,
            turnColor,
            profile: sideProfile,
            candidates,
            fallbackBestMove: res.bestMove,
            cooldownRemaining: sideCooldownRef.current,
            bookMoves,
          });
          sideCooldownRef.current = selection.nextCooldown;
          selectedUsi = selection.selectedUsi;
        }

        if (
          selectedUsi &&
          selectedUsi !== 'resign' &&
          selectedUsi !== '(none)'
        ) {
          const parsed = parseUsiMove(selectedUsi, player.shogi);
          if (parsed) {
            executeStudyMove(parsed.from, parsed.to, parsed.piece, parsed.promote);
          }
        } else if (selectedUsi === 'resign') {
          // AI resigned -> Human victory (or opposite AI victory in AI-vs-AI)
          handleFinishMatch(turnColor === matchPlayerSide ? 'resign_lose' : 'resign_win');
        } else if (selectedUsi === 'win') {
          handleFinishMatch(turnColor === matchPlayerSide ? 'win' : 'mate_lose');
        }
      })
      .catch((err) => {
        console.warn('AI match move search error:', err);
      })
      .finally(() => {
        if (aiMatchInFlightKeyRef.current === turnSearchKey) {
          aiMatchInFlightKeyRef.current = null;
        }
        setAiThinkingBudget((prev) =>
          prev && prev.side === activeSide ? null : prev
        );
      });

    return () => {
      isSubscribed = false;
      if (aiMatchInFlightKeyRef.current === turnSearchKey) {
        aiMatchInFlightKeyRef.current = null;
      }
      setAiThinkingBudget((prev) =>
        prev && prev.side === activeSide ? null : prev
      );
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRouteActive, isMatchActive, player.shogi.turn, currentPly, matchResult, engine.isReady, engine.activeEngineId, version, matchAiThinkTime, matchSentePlayer, matchGotePlayer, clockSwitchMode, isWaitingClockPress]);

  // Request hint during AI Match
  const handleRequestMatchHint = () => {
    if (!isMatchActive || engine.isSearching || (hintLimit < 999 && hintsUsedCount >= hintLimit)) {
      return;
    }

    const sfen = player.shogi.toSFENString();
    engine
      .searchPosition(sfen, undefined, { depth: 10, movetime: 800 })
      .then((res) => {
        if (res.bestMove && res.bestMove !== 'resign' && res.bestMove !== '(none)') {
          const moveJp = formatUsiToJapanese(res.bestMove, player.shogi.turn, player.shogi);
          setActiveHintMove(moveJp);
          setHintsUsedCount((c) => c + 1);

          // Parse coordinates to highlight hint square on board
          const parsed = parseUsiMove(res.bestMove, player.shogi);
          if (parsed) {
            setHintHighlightMove({ from: parsed.from, to: parsed.to });
          }

          // Record in position comment that a hint was used
          const existingComments = player.getComments(currentPly) || [];
          const logLine = t('studio.match.hint_used_log', { move: moveJp });
          if (!existingComments.includes(logLine)) {
            const moveFormat = player.getMoveFormat(currentPly);
            if (moveFormat) {
              moveFormat.comments = [...existingComments, logLine];
              bumpVersion();
            }
          }
        }
      })
      .catch((err) => {
        console.warn('Match hint search error:', err);
      });
  };

  const [isResignConfirmOpen, setIsResignConfirmOpen] = useState<boolean>(false);

  // Resign match
  const handleResignMatch = () => {
    if (!isMatchActive) return;
    setIsResignConfirmOpen(true);
  };

  const confirmResignMatch = () => {
    setIsResignConfirmOpen(false);
    if (!isMatchActive) return;
    if (p2pSessionRef.current) {
      p2pSessionRef.current.connection.send({ kind: 'resign' });
    }
    handleFinishMatch('resign_lose');
  };

  // Start P2P 2-device match from connected WebRTC session (#33)
  const startFreshP2pGame = (session: P2pConnectedSession) => {
    const mySide: 0 | 1 =
      session.role === 'host'
        ? session.rules.hostSide
        : session.rules.hostSide === 0
          ? 1
          : 0;
    const sName = mySide === 0 ? session.myName : session.opponentName;
    const gName = mySide === 1 ? session.myName : session.opponentName;
    const emptyKif = `手合割：平手\n先手：${sName}\n後手：${gName}\n手数----指手---------消費時間--\n`;
    const freshPlayer = JKFPlayer.parseKIF(emptyKif);
    setPlayer(freshPlayer);
    setCurrentPly(0);
    setKifText(emptyKif);
    setActiveGameId(null);
    setActiveGameTitle('');
    setActiveGameTags(['実戦対局', t('p2p_match.kifu_tag')]);
    setEvalHistory(new Map());
    setLocalEvalHistory(new Map());
    setLocalEvalSfens(new Map());
    setThreatCache(new Map());
    setDismissedBlunderSfen(null);
    setRevealedEndgameSpoilerSfen(null);

    const tc = session.rules.timeControl;
    setMatchSentePlayer('human');
    setMatchGotePlayer('human');
    setMatchPlayerSide(mySide);
    setIsFlipped(mySide === 1);
    setIsHandicapTime(false);
    setBaseTimeMin(tc.baseTimeMin);
    setByoyomiSec(tc.byoyomiSec);
    setFischerSec(tc.fischerSec);
    setSenteRemainingSec(tc.baseTimeMin * 60);
    setSenteByoyomiRemaining(tc.byoyomiSec);
    setGoteRemainingSec(tc.baseTimeMin * 60);
    setGoteByoyomiRemaining(tc.byoyomiSec);
    setHintLimit(session.rules.hintLimit);
    setIsWaitingClockPress(false);
    setHintsUsedCount(0);
    setActiveHintMove(null);
    setMatchResult(null);
    setIsResultModalOpen(false);
    setMatchMovesList([]);
    setMatchSfenHistory([freshPlayer.shogi.toSFENString()]);
    setP2pPendingUndoPly(null);
    setActiveMode('AI_MATCH');
    aiMatchInFlightKeyRef.current = null;
    engine.stop();
    setIsMatchActive(true);
    if (origin === 'new' && guidedTacticId) {
      const targetTactic = loadTacticsItems().find((tItem) => tItem.id === guidedTacticId);
      setActiveGuidedConfig(
        targetTactic ? buildGuidedSparringConfig(targetTactic, guidedStopOffset) : null
      );
    } else {
      setActiveGuidedConfig(null);
    }
    setMobileActiveTab('board');
    bumpVersion();
  };

  const handleP2pConnected = (session: P2pConnectedSession) => {
    session.connection.setCallbacks({
      onMessage: (msg) => p2pOnMessageRef.current(msg),
      onStateChange: (st) => {
        if (st === 'closed' || st === 'error') {
          setP2pPendingUndoPly(null);
        }
      },
    });
    setP2pSession(session);
    startFreshP2pGame(session);
  };

  // Start or restart match
  const handleStartMatch = (origin: 'new' | 'resume') => {
    trackEvent('ai_match_start', { origin });
    const isBothHuman = matchSentePlayer === 'human' && matchGotePlayer === 'human';
    const getParticipantName = (p: 'human' | EngineId, isSenteSide: boolean) => {
      if (p === 'human') {
        const customName = isSenteSide ? customSenteName.trim() : customGoteName.trim();
        if (customName) return customName;
        if (isBothHuman) {
          return isSenteSide ? t('studio.match.player_human_1') : t('studio.match.player_human_2');
        }
        return t('studio.match.player_you');
      }
      if (p === DENNO_KIJU_ENGINE_ID) {
        const sideCfg = isSenteSide ? senteDennoKijuConfig : goteDennoKijuConfig;
        if (sideCfg.customProfileName) {
          return sideCfg.customProfileName;
        }
      }
      const found = engine.availableEngines.find((e) => e.id === p);
      return found ? resolveEngineDisplayName(found, t) : resolveEngineDisplayName(p, t);
    };

    const sName = getParticipantName(matchSentePlayer, true);
    const gName = getParticipantName(matchGotePlayer, false);

    if (origin === 'new') {
      // Initialize a clean, empty 平手 board and clear any previously opened game's state
      const emptyKif = `手合割：平手\n先手：${sName}\n後手：${gName}\n手数----指手---------消費時間--\n`;
      const freshPlayer = JKFPlayer.parseKIF(emptyKif);
      setPlayer(freshPlayer);
      setCurrentPly(0);
      setKifText(emptyKif);
      setActiveGameId(null);
      setActiveGameTitle('');
      setActiveGameTags(['実戦対局']);
      setEvalHistory(new Map());
      setLocalEvalHistory(new Map());
      setLocalEvalSfens(new Map());
      setThreatCache(new Map());
      setDismissedBlunderSfen(null);
      setRevealedEndgameSpoilerSfen(null);
    } else {
      // Resume from current study ply: keep separate match identity when branching off a pro/cloud game
      if (!activeGameId?.startsWith('studio-game-')) {
        setActiveGameId(null);
        setActiveGameTitle('');
        setActiveGameTags(['実戦対局']);
        setEvalHistory(new Map());
      }
      player.kifu.header['先手'] = sName;
      player.kifu.header['後手'] = gName;
    }

    // Set flip: if Gote is human and Sente is AI, flip board
    if (matchGotePlayer === 'human' && matchSentePlayer !== 'human') {
      setIsFlipped(true);
      setMatchPlayerSide(1);
    } else {
      setIsFlipped(false);
      setMatchPlayerSide(0);
    }

    aiMatchInFlightKeyRef.current = null;
    engine.stop();
    setIsMatchActive(true);
    if (origin === 'new' && guidedTacticId) {
      const targetTactic = loadTacticsItems().find((tItem) => tItem.id === guidedTacticId);
      setActiveGuidedConfig(
        targetTactic ? buildGuidedSparringConfig(targetTactic, guidedStopOffset) : null
      );
    } else {
      setActiveGuidedConfig(null);
    }
    aiCooldownRef.current = 0;
    goteAiCooldownRef.current = 0;
    setHintsUsedCount(0);
    setActiveHintMove(null);
    setMatchResult(null);
    setMatchMovesList([]);
    setMatchSfenHistory([player.shogi.toSFENString()]);
    setIsWaitingClockPress(false);

    // Initialize clock values for both players (using separate handicap time if enabled)
    const effectiveGoteBaseMin = isHandicapTime ? goteBaseTimeMin : baseTimeMin;
    const effectiveGoteByoyomiSec = isHandicapTime ? goteByoyomiSec : byoyomiSec;

    setSenteRemainingSec(baseTimeMin * 60);
    setSenteByoyomiRemaining(byoyomiSec);
    setGoteRemainingSec(effectiveGoteBaseMin * 60);
    setGoteByoyomiRemaining(effectiveGoteByoyomiSec);

    if (startWithZenMode) {
      setIsZenMode(true);
    }
    setMobileActiveTab('board');

    bumpVersion();
  };

  // Reset DennoKiju-Type0 back to full-strength Normal mode for Study / Batch Analysis
  const resetDennoKijuForStudy = () => {
    if (engine.activeEngineId === DENNO_KIJU_ENGINE_ID) {
      const memBook = getInMemoryYaneuraBook();
      engine.loadBookData(
        memBook && memBook.book.size > 0 ? serializeYaneuraBookDb(memBook.book) : ''
      );
      for (const opt of buildDennoKijuStudyResetOptions(studyMultiPv)) {
        engine.setOption(opt.name, opt.value);
      }
    }
  };

  // Exit match mode
  const handleExitMatch = () => {
    aiMatchInFlightKeyRef.current = null;
    setAiThinkingBudget(null);
    resetDennoKijuForStudy();
    if (p2pSessionRef.current) {
      p2pSessionRef.current.connection.close();
      setP2pSession(null);
      setP2pPendingUndoPly(null);
    }
    setIsMatchActive(false);
    setActiveHintMove(null);
    setMatchResult(null);
    setMatchMovesList([]);
    setIsWaitingClockPress(false);
  };

  // Auto-save completed match to Kifu Library and open result modal
  const handleFinishMatch = (outcome: StudioMatchOutcome) => {
    setAiThinkingBudget(null);
    resetDennoKijuForStudy();
    setMatchResult(outcome);
    setIsResultModalOpen(true);

    try {
      const sName = player.kifu.header['先手'] || '先手';
      const gName = player.kifu.header['後手'] || '後手';
      const profiles = loadPlayerProfiles();
      const sMatch = findMatchingPlayer(sName, profiles);
      const gMatch = findMatchingPlayer(gName, profiles);

      const isVictory =
        outcome === 'win' ||
        outcome === 'resign_win' ||
        outcome === 'mate_win' ||
        outcome === 'timeout_win';

      const hasHumanParticipant =
        matchSentePlayer === 'human' || matchGotePlayer === 'human';
      if (
        hasHumanParticipant &&
        outcome !== 'sanyata_draw' &&
        outcome !== 'impasse_draw' &&
        isRivalAiProfileId(activeSparringProfile.id)
      ) {
        recordRivalMatchResult(activeSparringProfile.id, isVictory);
        setRivalConquests(loadRivalConquests());
      }
      const revengeId = searchParams.get('revengeId');
      if (revengeId) {
        recordRevengeAttempt(revengeId, isVictory);
      }

      if (activeGuidedConfig) {
        const div = detectResearchDivergence(
          extractUsiMovesFromJkf(player.kifu),
          collectResearchMoveSources(loadTacticsItems(), loadKifuRecords()),
          matchPlayerSide === 0
        );
        recordBranchMatchOutcome({
          tacticId: activeGuidedConfig.tacticId,
          tacticTitle: activeGuidedConfig.tacticTitle,
          reproductionRatePct: div ? div.reproductionRatePct : 100,
          didSurviveEvenOrWin:
            isVictory || outcome === 'sanyata_draw' || outcome === 'impasse_draw',
        });
      }

      const isPlayerSente = matchPlayerSide === 0;
      let winner: 'sente' | 'gote' | 'draw' | 'unknown' = 'unknown';
      if (outcome === 'sanyata_draw' || outcome === 'impasse_draw') {
        winner = 'draw';
      } else if (isVictory) {
        winner = isPlayerSente ? 'sente' : 'gote';
      } else {
        winner = isPlayerSente ? 'gote' : 'sente';
      }

      const title = generateGameTitle({
        senteName: sName,
        goteName: gName,
        openingName: player.kifu.header['戦型'] || '実戦対局',
        date: new Date().toLocaleDateString('ja-JP'),
      });

      const outcomeTag =
        outcome === 'resign_win' || outcome === 'resign_lose'
          ? '投了'
          : outcome === 'mate_win' || outcome === 'mate_lose'
          ? '詰み'
          : outcome === 'timeout_win' || outcome === 'timeout_loss'
          ? '切れ負け'
          : outcome === 'sanyata_draw'
          ? '千日手'
          : outcome === 'impasse_draw' || outcome === 'impasse_win' || outcome === 'impasse_lose'
          ? '持将棋'
          : '終局';

      const isRevengeSession = Boolean(searchParams.get('revengeId'));
      const targetId =
        !isRevengeSession && activeGameId && activeGameId.startsWith('studio-game-')
          ? activeGameId
          : `studio-game-${Date.now()}`;
      const kifuForSave = isRevengeSession
        ? (() => {
            // Walk active fork pointers to preserve exact played moves
            const activeMoves: typeof player.kifu.moves = [
              { ...(player.kifu.moves[0] ?? {}), forks: undefined },
            ];
            let stream = player.kifu.moves;
            let forkIdx = 0;
            const fps = player.forkPointers ?? [];
            for (let p = 1; p <= player.tesuu; p++) {
              const fp = fps[forkIdx];
              let moveObj = stream[p];
              if (fp && fp.te === p && stream[p]?.forks?.[fp.forkIndex]) {
                const branch = stream[p]!.forks![fp.forkIndex]!;
                moveObj = branch[0];
                stream = [
                  ...stream.slice(0, p),
                  ...branch.map((m) => ({ ...m, forks: undefined })),
                ];
                forkIdx++;
              }
              if (moveObj) {
                const { forks: _f, ...rest } = moveObj;
                activeMoves.push(rest);
              }
            }
            return { ...player.kifu, moves: activeMoves };
          })()
        : player.kifu;
      const matchJkfJson = JSON.stringify(kifuForSave);
      const isAiVsAiSave =
        matchSentePlayer !== 'human' && matchGotePlayer !== 'human';
      const matchPayload: SavedStudioGame = {
        id: targetId,
        title,
        senteName: sName,
        goteName: gName,
        sentePlayerId: sMatch.profile?.id,
        gotePlayerId: gMatch.profile?.id,
        winner,
        gameKind: isAiVsAiSave ? 'ai' : 'self',
        openingId: 'match',
        openingName: player.kifu.header['戦型'] || '実戦対局',
        tournament: player.kifu.header['棋戦'] || player.kifu.header['棋戦名'],
        matchDate: new Date().toLocaleDateString('ja-JP'),
        totalPlies: player.getMaxTesuu(),
        forkCount: 0,
        jkfJson: matchJkfJson,
        tags: p2pSessionRef.current
          ? ['実戦対局', outcomeTag, t('p2p_match.kifu_tag')]
          : isAiVsAiSave
            ? ['AI対局', '実戦対局', outcomeTag]
            : ['実戦対局', outcomeTag],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const serializedMatchKif =
        recordToKifString(studioGameToKifuRecord(matchPayload)) ?? undefined;
      const savedMatch: SavedStudioGame = {
        ...matchPayload,
        rawKif: serializedMatchKif,
      };

      if (
        shouldAutoSaveFinishedMatch(
          player.getMaxTesuu(),
          settings.matchAutoSaveMode ?? 'always',
          settings.matchAutoSaveMinPlies ?? 4
        )
      ) {
        saveStudioGame(savedMatch);
        const isAiVsAiMatch =
          matchSentePlayer !== 'human' && matchGotePlayer !== 'human';
        updateKifuRecord(targetId, {
          aiMatchMeta: {
            sparringProfileId: activeSparringProfile.id,
            sparringProfileName: activeSparringProfile.isBuiltin
              ? t(`ai_sparring.preset_${activeSparringProfile.id}`, activeSparringProfile.name)
              : activeSparringProfile.name,
            ...(isAiVsAiMatch
              ? {
                  goteSparringProfileId: goteSparringProfile.id,
                  goteSparringProfileName: goteSparringProfile.isBuiltin
                    ? t(`ai_sparring.preset_${goteSparringProfile.id}`, goteSparringProfile.name)
                    : goteSparringProfile.name,
                }
              : {}),
            isRivalTarget: isRivalAiProfileId(activeSparringProfile.id),
          },
        });
        setActiveGameId(targetId);
        setActiveGameTitle(title);
        if (serializedMatchKif) {
          setKifText(serializedMatchKif);
        }
      }
    } catch (err) {
      console.warn('Failed to auto-save match result:', err);
    }
  };
  useEffect(() => {
    const paramProfileId = searchParams.get('sparringProfileId');
    if (paramProfileId) {
      setSelectedSparringProfileId(paramProfileId);
    }
    if (searchParams.get('flip') === '1') {
      setIsFlipped(true);
    }
    if (searchParams.get('mode')?.toLowerCase() === 'match') {
      setActiveMode('AI_MATCH');
      setMatchStartOrigin('resume');
      const side = searchParams.get('side');
      const aiEngineId = engine.activeEngineId || 'fairy-stockfish';
      if (side === 'w') {
        setMatchSentePlayer(aiEngineId);
        setMatchGotePlayer('human');
        setIsFlipped(true);
      } else if (side === 'b') {
        setMatchSentePlayer('human');
        setMatchGotePlayer(aiEngineId);
        setIsFlipped(false);
      }
      if (!paramProfileId) {
        const gId = searchParams.get('gameId');
        if (gId) {
          const rec = getKifuRecord(gId);
          if (rec?.aiMatchMeta?.sparringProfileId) {
            setSelectedSparringProfileId(rec.aiMatchMeta.sparringProfileId);
          }
        }
      }
    }
  }, [searchParams, setSelectedSparringProfileId, engine.activeEngineId]);

  const [suspendToast, setSuspendToast] = useState<boolean>(false);
  const [quizCreatedToast, setQuizCreatedToast] = useState<{ count: number } | null>(null);
  const [editingQuizCard, setEditingQuizCard] = useState<TacticalQuizCard | null>(null);
  const [quizEditReturnTarget, setQuizEditReturnTarget] = useState<'library' | 'studio'>('library');
  const [showStudyFutureMoves, setShowStudyFutureMoves] = useState<boolean>(
    () => settings.defaultShowStudyFutureMoves ?? true
  );
  const [showStudyEval, setShowStudyEval] = useState<boolean>(
    () => settings.defaultShowStudyEval ?? true
  );
  const [showStudyBestMove, setShowStudyBestMove] = useState<boolean>(
    () => settings.defaultShowStudyBestMove ?? true
  );
  const [showStudyCandidates, setShowStudyCandidates] = useState<boolean>(
    () => settings.defaultShowStudyCandidates ?? true
  );

  // Sync Studio defaults immediately when changed from SettingsModal
  useEffect(() => {
    setStudioViewTier(settings.defaultStudioViewTier ?? 3);
  }, [settings.defaultStudioViewTier]);

  useEffect(() => {
    setShowStudyFutureMoves(settings.defaultShowStudyFutureMoves ?? true);
  }, [settings.defaultShowStudyFutureMoves]);

  useEffect(() => {
    setShowStudyEval(settings.defaultShowStudyEval ?? true);
  }, [settings.defaultShowStudyEval]);

  useEffect(() => {
    setShowStudyBestMove(settings.defaultShowStudyBestMove ?? true);
  }, [settings.defaultShowStudyBestMove]);

  useEffect(() => {
    setShowStudyCandidates(settings.defaultShowStudyCandidates ?? true);
  }, [settings.defaultShowStudyCandidates]);

  const [quizPool, setQuizPool] = useState<TacticalQuizCard[]>(() =>
    loadQuizPool().filter((c) => c.isEnabled)
  );
  const [activeQuizIndex, setActiveQuizIndex] = useState<number>(0);
  const [quizVerdict, setQuizVerdict] = useState<'best' | 'acceptable' | 'wrong' | null>(null);
  const [quizEvalLossCp, setQuizEvalLossCp] = useState<number | null>(null);
  const [quizLastPlayedMove, setQuizLastPlayedMove] = useState<string | null>(null);
  const [_quizActivePv, setQuizActivePv] = useState<string[] | null>(null);
  const [isAnswerRevealed, setIsAnswerRevealed] = useState<boolean>(false);
  const [quizReplayState, setQuizReplayState] = useState<{
    isActive: boolean;
    moves: string[];
    currentIndex: number;
    isPlaying: boolean;
    currentScoreCp?: number | null;
    isAnalyzing?: boolean;
    stepScores: number[];
  } | null>(null);
  const [isQuizShuffled, setIsQuizShuffled] = useState<boolean>(true);
  const [quizShuffledOrder, setQuizShuffledOrder] = useState<number[]>([]);
  const [quizFilter, setQuizFilter] = useState<QuizPoolFilterState>(DEFAULT_QUIZ_POOL_FILTER);
  const [isQuizFilterOpen, setIsQuizFilterOpen] = useState<boolean>(false);
  const [mobileChoicesVisible, setMobileChoicesVisible] = useState<boolean>(false);
  const [isQuizDeepThinking] = useState<boolean>(false);
  const quizPoolCount = quizPool.length;

  const quizSourceRecords = useMemo(() => {
    if (activeMode !== 'QUIZ') return [];
    return loadKifuRecords();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode, quizPool.length]);

  const quizMyFilterPresets = useMemo(() => {
    if (activeMode !== 'QUIZ') return [];
    return loadKifuMyFilters();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode, isQuizFilterOpen]);

  const availableQuizTags = useMemo(
    () => collectQuizAvailableTags(quizPool, quizSourceRecords),
    [quizPool, quizSourceRecords]
  );

  const filteredQuizPool = useMemo(
    () => filterQuizCards(quizPool, quizFilter, quizSourceRecords, quizMyFilterPresets),
    [quizPool, quizFilter, quizSourceRecords, quizMyFilterPresets]
  );

  const hasActiveQuizFilter = isQuizFilterActive(quizFilter);

  // Resignation Mate Analysis State (Mode 5: RESIGN_MATE)
  const [isResignMateAnalyzing, setIsResignMateAnalyzing] = useState<boolean>(false);
  const [resignMateResult, setResignMateResult] = useState<{
    sfen: string;
    isMate: boolean;
    matePly?: number;
    scoreCp: number;
    pv: string[];
    depth: number;
  } | null>(null);

  // Active quiz card helper (uses shuffled index permutation when isQuizShuffled is true)
  const resolvedCardIndex = useMemo(() => {
    if (filteredQuizPool.length === 0) return 0;
    if (isQuizShuffled && quizShuffledOrder.length === filteredQuizPool.length) {
      return quizShuffledOrder[activeQuizIndex % quizShuffledOrder.length] ?? 0;
    }
    return activeQuizIndex % filteredQuizPool.length;
  }, [filteredQuizPool.length, isQuizShuffled, quizShuffledOrder, activeQuizIndex]);

  const currentQuizCard: TacticalQuizCard | null =
    filteredQuizPool.length > 0 && resolvedCardIndex < filteredQuizPool.length
      ? filteredQuizPool[resolvedCardIndex] ?? null
      : null;

  // Load quiz card position onto the board
  const loadQuizPosition = (card: TacticalQuizCard) => {
    try {
      const games = loadSavedStudioGames();
      const targetGame = games.find((g) => g.id === card.sourceGameId);
      if (targetGame && targetGame.jkfJson && targetGame.jkfJson !== '{}') {
        handleOpenGame(targetGame, card.ply, true);
        const parsedJkf = JSON.parse(targetGame.jkfJson);
        const qPlayer = new JKFPlayer(parsedJkf);
        if (targetGame.activeForkPointers && targetGame.activeForkPointers.length > 0) {
          qPlayer.goto(card.ply, targetGame.activeForkPointers);
        } else {
          qPlayer.goto(card.ply);
        }

        // Authoritative Board Sync: If card has a verified startSfen, initialize the board state directly from it
        // to prevent shogi.js goto/promotion bugs from dropping promotions (e.g. 馬 -> 角)
        if (card.startSfen) {
          qPlayer.shogi.initializeFromSFENString(card.startSfen);
        }

        setPlayer(qPlayer);
        setCurrentPly(card.ply);
        bumpVersion();
      } else if (card.startSfen) {
        const fallbackPlayer = new JKFPlayer({
          header: {
            ...(targetGame?.senteName ? { 先手: targetGame.senteName } : {}),
            ...(targetGame?.goteName ? { 後手: targetGame.goteName } : {}),
          },
          moves: [{}],
        });
        fallbackPlayer.shogi.initializeFromSFENString(card.startSfen);
        setPlayer(fallbackPlayer);
        setCurrentPly(card.ply);
        bumpVersion();
      }
      setQuizVerdict(null);
      setQuizEvalLossCp(null);
      setQuizLastPlayedMove(null);
      setQuizActivePv(null);
      setIsAnswerRevealed(false);
      setQuizReplayState(null);
      setHintHighlightMove(null);
      setMobileChoicesVisible(false);
      // Ensure player faces their own side to move
      setIsFlipped(card.sideToMove === 'w');
    } catch (err) {
      console.warn('Failed to load quiz position:', err);
    }
  };

  // Helper to convert board/drop coords to valid USI notation (e.g., "1g1f", "S*6c")
  const RANK_CHARS = ['', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
  const toUsi = (from?: { x: number; y: number }, to?: { x: number; y: number }, pieceKind?: string, promote?: boolean): string => {
    if (!to) return '';
    if (!from) {
      // Piece drop: map pieceKind to USI single letter (FU->P, KY->L, etc.)
      const dropMap: Record<string, string> = {
        FU: 'P', KY: 'L', KE: 'N', GI: 'S', KI: 'G', KA: 'B', HI: 'R',
        fu: 'P', ky: 'L', ke: 'N', gi: 'S', ki: 'G', ka: 'B', hi: 'R',
        P: 'P', L: 'L', N: 'N', S: 'S', G: 'G', B: 'B', R: 'R',
      };
      const p = dropMap[pieceKind || ''] || (pieceKind ? pieceKind[0]?.toUpperCase() : 'P');
      return `${p}*${to.x}${RANK_CHARS[to.y]}`;
    }
    return `${from.x}${RANK_CHARS[from.y]}${to.x}${RANK_CHARS[to.y]}${promote ? '+' : ''}`;
  };

  // Helper to synchronously instantiate a JKFPlayer at the quiz starting position
  const createQuizBasePlayer = (card: TacticalQuizCard): JKFPlayer => {
    let qp: JKFPlayer;
    const games = loadSavedStudioGames();
    const targetGame = games.find((g) => g.id === card.sourceGameId);
    const fallbackHeader = {
      ...(targetGame?.senteName ? { 先手: targetGame.senteName } : {}),
      ...(targetGame?.goteName ? { 後手: targetGame.goteName } : {}),
    };
    try {
      if (targetGame && targetGame.jkfJson && targetGame.jkfJson !== '{}') {
        const parsedJkf = JSON.parse(targetGame.jkfJson);
        qp = new JKFPlayer(parsedJkf);
        if (targetGame.activeForkPointers && targetGame.activeForkPointers.length > 0) {
          qp.goto(card.ply, targetGame.activeForkPointers);
        } else {
          qp.goto(card.ply);
        }
      } else {
        qp = new JKFPlayer({ header: fallbackHeader, moves: [{}] });
      }
      if (card.startSfen) {
        qp.shogi.initializeFromSFENString(card.startSfen);
      }
    } catch {
      qp = new JKFPlayer({ header: fallbackHeader, moves: [{}] });
      if (card.startSfen) {
        qp.shogi.initializeFromSFENString(card.startSfen);
      }
    }
    return qp;
  };

  // Synchronously step quiz board to a specific replay move index (0 to moves.length)
  const applyQuizReplayIndex = (moves: string[], targetIndex: number) => {
    if (!currentQuizCard) return;
    const replayPlayer = createQuizBasePlayer(currentQuizCard);
    for (let i = 0; i < targetIndex; i++) {
      const usi = moves[i];
      if (usi) {
        const parsed = parseUsiMove(usi, replayPlayer.shogi);
        if (parsed) {
          try {
            if (parsed.from) {
              replayPlayer.shogi.move(
                parsed.from.x,
                parsed.from.y,
                parsed.to.x,
                parsed.to.y,
                Boolean(parsed.promote)
              );
            } else {
              replayPlayer.shogi.drop(
                parsed.to.x,
                parsed.to.y,
                parsed.piece as Formats.Kind,
                replayPlayer.shogi.turn
              );
            }
          } catch {
            break;
          }
        }
      }
    }
    setPlayer(replayPlayer);
    setCurrentPly(currentQuizCard.ply + targetIndex);
    bumpVersion();
  };

  // Play continuation PV onto the board step-by-step with live AI search & stepper
  const handlePlayPvContinuation = async (pv: string[], choiceUsi?: string) => {
    if (!currentQuizCard) return;

    let fullMoves = [...pv];
    const matchedChoice = choiceUsi
      ? currentQuizCard.choices?.find((c) => c.usi.toLowerCase() === choiceUsi.toLowerCase())
      : undefined;

    // Calculate accurate target Sente-normalized score along this line
    // Note: scoreCpBefore is Sente-normalized (+ = Sente advantage, - = Gote advantage)
    // choice.scoreDelta is Mover-normalized (0 for best move, negative for blunders)
    const moverDelta = matchedChoice?.scoreDelta ?? 0;
    const targetLineScoreCp =
      currentQuizCard.sideToMove === 'b'
        ? currentQuizCard.scoreCpBefore + moverDelta
        : currentQuizCard.scoreCpBefore - moverDelta;

    const buildStepScores = (len: number, endScore: number): number[] => {
      const scores: number[] = [currentQuizCard.scoreCpBefore];
      for (let i = 1; i <= len; i++) {
        scores.push(endScore);
      }
      return scores;
    };

    // If choiceUsi is not the best move and pv has only 1 move (e.g. [choiceUsi]),
    // query active engine for real-time refutation PV!
    const isSingleMoveNonBest = fullMoves.length <= 1 && choiceUsi && choiceUsi !== currentQuizCard.bestMove;

    // Immediately step to move 1 (1 / N) so the user sees the chosen move and its resulting evaluation right away
    const initialIdx = fullMoves.length >= 1 ? 1 : 0;
    const initialStepScores = buildStepScores(fullMoves.length, targetLineScoreCp);

    setQuizReplayState({
      isActive: true,
      moves: fullMoves,
      currentIndex: initialIdx,
      isPlaying: false,
      currentScoreCp: initialStepScores[initialIdx] ?? targetLineScoreCp,
      isAnalyzing: Boolean(isSingleMoveNonBest),
      stepScores: initialStepScores,
    });

    applyQuizReplayIndex(fullMoves, initialIdx);

    if (isSingleMoveNonBest) {
      try {
        const startSfen = currentQuizCard.startSfen;
        const res = await engine.searchPosition(startSfen, [choiceUsi], { depth: 10 });
        if (res && res.evaluation) {
          const evalRes = res.evaluation;
          const enginePv = evalRes.pv && evalRes.pv.length > 0 ? evalRes.pv : [];
          // Complete line: [choiceUsi, ...opponentRefutations]
          fullMoves = [choiceUsi, ...enginePv.slice(0, 5)];
          const lossScore = evalRes.scoreCp;
          const updatedStepScores = buildStepScores(fullMoves.length, lossScore);

          setQuizReplayState((prev) => {
            const idx = prev ? Math.min(prev.currentIndex, fullMoves.length) : 1;
            return {
              isActive: true,
              moves: fullMoves,
              currentIndex: idx,
              isPlaying: false,
              currentScoreCp: updatedStepScores[idx] ?? lossScore,
              isAnalyzing: false,
              stepScores: updatedStepScores,
            };
          });
        } else {
          setQuizReplayState((prev) => (prev ? { ...prev, isAnalyzing: false } : null));
        }
      } catch (err) {
        console.warn('Realtime refutation search failed:', err);
        setQuizReplayState((prev) => (prev ? { ...prev, isAnalyzing: false } : null));
      }
    }
  };

  // Manual step navigation for Quiz replay
  const handleQuizReplayStep = (direction: 'prev' | 'next' | 'first' | 'last') => {
    if (!quizReplayState) return;
    const { moves, currentIndex, stepScores } = quizReplayState;
    let nextIdx = currentIndex;

    if (direction === 'first') nextIdx = 0;
    else if (direction === 'last') nextIdx = moves.length;
    else if (direction === 'prev') nextIdx = Math.max(0, currentIndex - 1);
    else if (direction === 'next') nextIdx = Math.min(moves.length, currentIndex + 1);

    if (nextIdx === currentIndex) return;

    applyQuizReplayIndex(moves, nextIdx);
    const fallbackScore = stepScores[stepScores.length - 1] ?? currentQuizCard?.scoreCpBefore ?? 0;
    const score = stepScores[nextIdx] ?? (nextIdx === 0 ? (currentQuizCard?.scoreCpBefore ?? 0) : fallbackScore);

    setQuizReplayState((prev) =>
      prev ? { ...prev, currentIndex: nextIdx, isPlaying: false, currentScoreCp: score } : null
    );
  };

  // Toggle Auto Play / Pause
  const handleToggleQuizReplayPlay = () => {
    setQuizReplayState((prev) => (prev ? { ...prev, isPlaying: !prev.isPlaying } : null));
  };

  // Auto-play timer effect for Quiz replay
  useEffect(() => {
    if (!isRouteActive || !quizReplayState || !quizReplayState.isPlaying) return;

    if (quizReplayState.currentIndex >= quizReplayState.moves.length) {
      setQuizReplayState((prev) => (prev ? { ...prev, isPlaying: false } : null));
      return;
    }

    const timer = setTimeout(() => {
      const nextIdx = quizReplayState.currentIndex + 1;
      applyQuizReplayIndex(quizReplayState.moves, nextIdx);
      const score = quizReplayState.stepScores[nextIdx] ?? quizReplayState.currentScoreCp;
      setQuizReplayState((prev) =>
        prev
          ? {
              ...prev,
              currentIndex: nextIdx,
              currentScoreCp: score,
              isPlaying: nextIdx < prev.moves.length,
            }
          : null
      );
    }, 850);

    return () => clearTimeout(timer);
  }, [isRouteActive, quizReplayState]);

  const quizReplayEvalCacheRef = useRef<Map<string, number>>(new Map());

  // Real-time auto-evaluation for stepped Quiz variation replay positions
  useEffect(() => {
    if (
      !isRouteActive ||
      activeMode !== 'QUIZ' ||
      !quizReplayState?.isActive ||
      quizReplayState.isAnalyzing ||
      quizReplayState.isPlaying ||
      engine.isSearching
    ) {
      return;
    }
    const idx = quizReplayState.currentIndex;
    const targetSfen = player.shogi.toSFENString();
    const cacheKey = `${engine.activeEngineId}:${targetSfen}`;

    const cachedCp = quizReplayEvalCacheRef.current.get(cacheKey);
    if (cachedCp !== undefined) {
      if (quizReplayState.currentScoreCp !== cachedCp || quizReplayState.stepScores[idx] !== cachedCp) {
        setQuizReplayState((prev) => {
          if (!prev || !prev.isActive || prev.currentIndex !== idx) return prev;
          const nextScores = [...prev.stepScores];
          nextScores[idx] = cachedCp;
          return {
            ...prev,
            currentScoreCp: cachedCp,
            stepScores: nextScores,
          };
        });
      }
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        if (!engine.isReady) {
          await engine.init();
        }
        if (cancelled) return;
        engine.setOption('MultiPV', 1);
        const res = await engine.searchPosition(targetSfen, undefined, {
          depth: 8,
          movetime: 600,
        });
        if (!cancelled && res.evaluation) {
          const cp = res.evaluation.scoreCp;
          quizReplayEvalCacheRef.current.set(cacheKey, cp);
          setQuizReplayState((prev) => {
            if (!prev || !prev.isActive || prev.currentIndex !== idx) return prev;
            const nextScores = [...prev.stepScores];
            nextScores[idx] = cp;
            return {
              ...prev,
              currentScoreCp: cp,
              stepScores: nextScores,
            };
          });
        }
      } catch (err) {
        console.warn('Quiz replay auto-eval error:', err);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isRouteActive,
    activeMode,
    quizReplayState?.isActive,
    quizReplayState?.currentIndex,
    quizReplayState?.isAnalyzing,
    quizReplayState?.isPlaying,
    engine.isReady,
    engine.activeEngineId,
  ]);

  // Exit replay and reset board to quiz position
  const handleExitQuizReplay = () => {
    setQuizReplayState(null);
    if (currentQuizCard) {
      loadQuizPosition(currentQuizCard);
    }
  };

  // Adopt current replay variation as an official study fork and enter STUDY mode
  const handleAdoptVariationAsStudy = () => {
    if (!currentQuizCard || !quizReplayState) return;

    try {
      const games = loadSavedStudioGames();
      const targetGame = games.find((g) => g.id === currentQuizCard.sourceGameId);
      if (targetGame) {
        // Instantiate target game player at the quiz position
        const parsedJkf = JSON.parse(targetGame.jkfJson);
        const forkPlayer = new JKFPlayer(parsedJkf);
        if (targetGame.activeForkPointers && targetGame.activeForkPointers.length > 0) {
          forkPlayer.goto(currentQuizCard.ply, targetGame.activeForkPointers);
        } else {
          forkPlayer.goto(currentQuizCard.ply);
        }

        // Apply all replay moves up to currentIndex (or full moves if at beginning)
        const movesToApplyCount =
          quizReplayState.currentIndex > 0
            ? quizReplayState.currentIndex
            : quizReplayState.moves.length;

        for (let i = 0; i < movesToApplyCount; i++) {
          const usi = quizReplayState.moves[i];
          if (usi) {
            const parsed = parseUsiMove(usi, forkPlayer.shogi);
            if (parsed) {
              forkPlayer.inputMove({
                from: parsed.from ? { x: parsed.from.x, y: parsed.from.y } : undefined,
                to: { x: parsed.to.x, y: parsed.to.y },
                piece: parsed.piece,
                promote: parsed.promote,
              });
            }
          }
        }

        // Save updated game with new branch fork
        const updatedJkf = forkPlayer.kifu;
        const updatedGame: SavedStudioGame = {
          ...targetGame,
          jkfJson: JSON.stringify(updatedJkf),
          totalPlies: Math.max(targetGame.totalPlies, forkPlayer.getMaxTesuu()),
          forkCount: (targetGame.forkCount || 0) + 1,
          updatedAt: new Date().toISOString(),
        };
        saveStudioGame(updatedGame);

        // Set as active studio player and switch to STUDY mode
        setPlayer(forkPlayer);
        setActiveGameId(updatedGame.id);
        setCurrentPly(forkPlayer.tesuu);
        setQuizReplayState(null);
        setActiveMode('STUDY');
        bumpVersion();
      }
    } catch (err) {
      console.warn('Failed to adopt variation as study fork:', err);
    }
  };

  // Launch AI deep mate search on resignation position (Mode 5: RESIGN_MATE)
  const handleAnalyzeResignMate = async () => {
    try {
      // 1. Jump to totalPlies (final resignation position) if not already there
      const lastPly = player.getMaxTesuu();
      if (currentPly !== lastPly) {
        goToPly(lastPly);
      }

      setIsResignMateAnalyzing(true);
      setResignMateResult(null);

      const targetSfen = player.shogi.toSFENString();
      const res = await engine.searchPosition(targetSfen, undefined, { depth: 18, movetime: 5000 });

      if (res && res.evaluation) {
        const ev = res.evaluation;
        const mateFound = Boolean(ev.isMate || (ev.matePly && ev.matePly > 0));
        setResignMateResult({
          sfen: targetSfen,
          isMate: mateFound,
          matePly: ev.matePly,
          scoreCp: ev.scoreCp,
          pv: ev.pv && ev.pv.length > 0 ? ev.pv : (res.bestMove && res.bestMove !== 'resign' ? [res.bestMove] : []),
          depth: ev.depth || 18,
        });
      }
    } catch (err) {
      console.warn('Resignation mate analysis failed:', err);
    } finally {
      setIsResignMateAnalyzing(false);
    }
  };

  // Replay resignation mate/defense PV step-by-step
  const handleReplayResignMatePv = (pv: string[]) => {
    if (!pv || pv.length === 0) return;
    const lastPly = player.getMaxTesuu();
    if (currentPly !== lastPly) {
      goToPly(lastPly);
    }

    const initialIdx = 1;
    const stepScores = [resignMateResult?.scoreCp ?? 0];
    for (let i = 1; i <= pv.length; i++) {
      stepScores.push(resignMateResult?.scoreCp ?? 0);
    }

    setQuizReplayState({
      isActive: true,
      moves: pv,
      currentIndex: initialIdx,
      isPlaying: false,
      currentScoreCp: resignMateResult?.scoreCp ?? 0,
      isAnalyzing: false,
      stepScores,
    });

    // Step to 1st move of PV
    applyQuizReplayIndex(pv, initialIdx);
    setMobileActiveTab('board');
  };

  // Adopt resignation mate PV variation into the game study tree
  const handleAdoptResignMateAsStudy = () => {
    if (!resignMateResult || resignMateResult.pv.length === 0) return;

    try {
      const lastPly = player.getMaxTesuu();
      const clonePlayer = new JKFPlayer(JSON.parse(JSON.stringify(player.kifu)));
      clonePlayer.goto(lastPly);

      for (const usi of resignMateResult.pv) {
        const parsed = parseUsiMove(usi, clonePlayer.shogi);
        if (parsed) {
          clonePlayer.inputMove({
            from: parsed.from ? { x: parsed.from.x, y: parsed.from.y } : undefined,
            to: { x: parsed.to.x, y: parsed.to.y },
            piece: parsed.piece,
            promote: parsed.promote,
          });
        }
      }

      const updatedJkf = clonePlayer.kifu;
      if (activeGameId) {
        const games = loadSavedStudioGames();
        const targetGame = games.find((g) => g.id === activeGameId);
        if (targetGame) {
          const updatedGame: SavedStudioGame = {
            ...targetGame,
            jkfJson: JSON.stringify(updatedJkf),
            totalPlies: Math.max(targetGame.totalPlies, clonePlayer.getMaxTesuu()),
            forkCount: (targetGame.forkCount || 0) + 1,
            updatedAt: new Date().toISOString(),
          };
          saveStudioGame(updatedGame);
        }
      }

      setPlayer(clonePlayer);
      setCurrentPly(clonePlayer.tesuu);
      setQuizReplayState(null);
      setActiveMode('STUDY');
      bumpVersion();
    } catch (err) {
      console.warn('Failed to adopt resign mate variation:', err);
    }
  };

  // Jump to specific quiz index
  const handleNextQuizCard = () => {
    if (filteredQuizPool.length === 0) return;
    const nextIdx = (activeQuizIndex + 1) % filteredQuizPool.length;
    setActiveQuizIndex(nextIdx);
    const targetIdx =
      isQuizShuffled && quizShuffledOrder.length === filteredQuizPool.length
        ? quizShuffledOrder[nextIdx] ?? nextIdx
        : nextIdx;
    const nextCard = filteredQuizPool[targetIdx];
    if (nextCard) {
      loadQuizPosition(nextCard);
    }
  };

  // Update active quiz filter and jump immediately to first matching card
  const handleUpdateQuizFilter = (nextFilter: QuizPoolFilterState) => {
    setQuizFilter(nextFilter);
    const freshRecords = loadKifuRecords();
    const freshPresets = loadKifuMyFilters();
    const nextFiltered = filterQuizCards(quizPool, nextFilter, freshRecords, freshPresets);
    const indices = nextFiltered.map((_, i) => i);
    if (isQuizShuffled) {
      for (let i = indices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const temp = indices[i]!;
        indices[i] = indices[j]!;
        indices[j] = temp;
      }
    }
    setQuizShuffledOrder(indices);
    setActiveQuizIndex(0);
    if (nextFiltered.length > 0) {
      const firstIdx = isQuizShuffled && indices.length > 0 ? indices[0]! : 0;
      const targetCard = nextFiltered[firstIdx];
      if (targetCard) {
        loadQuizPosition(targetCard);
      }
    }
  };

  // Switch or initialize quiz when entering QUIZ mode
  useEffect(() => {
    if (activeMode === 'QUIZ') {
      if (pendingQuizDeepLinkIdRef.current) {
        pendingQuizDeepLinkIdRef.current = null;
        return;
      }
      const activeCards = loadQuizPool().filter((c) => c.isEnabled);
      setQuizPool(activeCards);
      const initialFiltered = filterQuizCards(
        activeCards,
        quizFilter,
        loadKifuRecords(),
        loadKifuMyFilters()
      );

      // Generate randomized index array if shuffle is enabled
      const indices = initialFiltered.map((_, i) => i);
      if (isQuizShuffled) {
        for (let i = indices.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const temp = indices[i]!;
          indices[i] = indices[j]!;
          indices[j] = temp;
        }
      }
      setQuizShuffledOrder(indices);
      setActiveQuizIndex(0);

      if (initialFiltered.length > 0) {
        const firstIdx = isQuizShuffled && indices.length > 0 ? indices[0]! : 0;
        const targetCard = initialFiltered[firstIdx];
        if (targetCard) {
          loadQuizPosition(targetCard);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode]);

  const handleSuspendMatch = () => {
    // 1. Resolve players and title
    const sName = player.kifu.header['先手'] || '先手';
    const gName = player.kifu.header['後手'] || '後手';
    const profiles = loadPlayerProfiles();
    const sMatch = findMatchingPlayer(sName, profiles);
    const gMatch = findMatchingPlayer(gName, profiles);

    const title = generateGameTitle({
      senteName: sName,
      goteName: gName,
      openingName: '中断局',
      date: new Date().toLocaleDateString('ja-JP'),
    });

    const targetId =
      activeGameId && activeGameId.startsWith('studio-game-')
        ? activeGameId
        : `studio-game-${Date.now()}`;
    const suspendedJkfJson = JSON.stringify(player.kifu);
    const isAiVsAiSuspend =
      matchSentePlayer !== 'human' && matchGotePlayer !== 'human';
    const suspendedPayload: SavedStudioGame = {
      id: targetId,
      title: `${title} (中断)`,
      senteName: sName,
      goteName: gName,
      sentePlayerId: sMatch.profile?.id,
      gotePlayerId: gMatch.profile?.id,
      winner: 'unknown',
      gameKind: isAiVsAiSuspend ? 'ai' : 'self',
      openingId: 'suspended',
      openingName: '中断局',
      matchDate: new Date().toLocaleDateString('ja-JP'),
      totalPlies: player.getMaxTesuu(),
      forkCount: 0,
      jkfJson: suspendedJkfJson,
      tags: isAiVsAiSuspend
        ? ['AI対局', '実戦対局', '中断局']
        : ['実戦対局', '中断局'],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const serializedSuspendKif =
      recordToKifString(studioGameToKifuRecord(suspendedPayload)) ?? undefined;
    const suspendedGame: SavedStudioGame = {
      ...suspendedPayload,
      rawKif: serializedSuspendKif,
    };

    saveStudioGame(suspendedGame);
    setActiveGameId(targetId);
    setActiveGameTitle(suspendedGame.title);
    if (serializedSuspendKif) {
      setKifText(serializedSuspendKif);
    }

    // Stop active match and restore normal view
    setAiThinkingBudget(null);
    resetDennoKijuForStudy();
    setIsMatchActive(false);
    setIsZenMode(false);
    setActiveHintMove(null);
    setMatchResult(null);
    setMatchMovesList([]);
    setIsWaitingClockPress(false);

    setSuspendToast(true);
    setTimeout(() => {
      setSuspendToast(false);
    }, 3500);
  };

  // Match Clock Countdown Effect (delegated to useMatchClock in useMatchSession.ts)
  useMatchClock(matchSession, {
    isRouteActive,
    currentTurn: player.shogi.turn,
    onTimeout: handleFinishMatch,
  });

  useEffect(() => {
    if (!isRouteActive || !isPositionEditMode) return;
    engine.stop();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditSelection(null);
        setEditPreviewState(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRouteActive, isPositionEditMode]);

  const currentSfenRef = useRef<string>(currentSfen);
  currentSfenRef.current = currentSfen;
  const threatProbeInFlightRef = useRef<string | null>(null);
  const threatAttemptedSfensRef = useRef<Set<string>>(new Set());

  // Clear cached local evaluations whenever the selected local engine changes
  useEffect(() => {
    setLocalEvalHistory(new Map());
    setLocalEvalSfens(new Map());
    setThreatCache(new Map());
    threatAttemptedSfensRef.current.clear();
    threatProbeInFlightRef.current = null;
  }, [engine.activeEngineId]);

  useEffect(() => {
    if (localEvalHistory.size === 0 && localEvalSfens.size > 0) {
      setLocalEvalSfens(new Map());
    }
  }, [localEvalHistory, localEvalSfens.size]);

  useEffect(() => {
    // Pause background auto-evaluation completely while hidden or while Position Edit Mode or Quiz Edit is active
    if (!isRouteActive || isPositionEditMode || editingQuizCard !== null) return;
    // Do not run background auto-evaluation during training modes (protects cloud-analyzed records)
    if (activeMode === 'SHOGI_TRACE' || activeMode === 'QUIZ' || activeMode === 'TSUMEGO') return;
    // If batch analyzing or auto-replying in Study, skip; rapid move stepping supersedes previous background search cleanly
    if (!engine.isReady || batchProgress || isStudyAutoReplying) return;

    // Check if we already have sufficient evaluation (including MultiPV=3 candidates when selected)
    const existingLocal = getLocalEvalForSfen(currentPly, currentSfen);
    const hasEnoughLocal =
      studyMultiPv === 1
        ? Boolean(existingLocal)
        : Boolean(existingLocal?.candidates && existingLocal.candidates.length >= 2);
    if (hasEnoughLocal) return;

    const hasCloudCandidates = Boolean(evalHistory.get(currentPly)?.candidates?.length);
    if (evalSourceView !== 'local' && !isVariation && evalHistory.has(currentPly) && (studyMultiPv === 1 || hasCloudCandidates)) {
      return;
    }

    // In AI Match: only calculate evaluation when it is HUMAN's turn to prevent engine contention with AI's thinking!
    if (isMatchActive) {
      const isHumanTurn =
        (player.shogi.turn === 0 && matchSentePlayer === 'human') ||
        (player.shogi.turn === 1 && matchGotePlayer === 'human');
      if (!isHumanTurn) return;
    }

    // Terminal checkmate check
    const currentTurn = player.shogi.turn as 0 | 1;
    const isCurrentCheck = player.shogi.isCheck(currentTurn);
    const hasMoves = hasAnyLegalMoves(player.shogi);
    if (isCurrentCheck && !hasMoves) {
      const mateEval: MoveEvaluation = {
        scoreCp: currentTurn === 1 ? 30000 : -30000,
        isMate: true,
        matePly: 0,
        depth: 8,
        evaluatedAt: new Date().toISOString(),
      };
      recordLocalEval(currentPly, mateEval, currentSfen);
      return;
    }

    let cancelled = false;
    let startedSearch = false;
    const targetPly = currentPly;
    const targetSfen = currentSfen;
    const debounceTimer = window.setTimeout(() => {
      if (cancelled) return;
      startedSearch = true;
      engine.setOption('MultiPV', studyMultiPv);
      engine
        .searchPosition(targetSfen, undefined, { depth: 8, movetime: 500 })
        .then((res) => {
          if (cancelled) return;
          if (res.evaluation) {
            recordLocalEval(targetPly, res.evaluation, targetSfen);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          console.warn('Position search error:', err);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(debounceTimer);
      if (startedSearch && !isStudyAutoReplyingRef.current) {
        engine.stop();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRouteActive, currentPly, currentSfen, isVariation, engine.isReady, engine.activeEngineId, version, batchProgress, activeGameId, isMatchActive, isPositionEditMode, isStudyAutoReplying, player.shogi.turn, matchSentePlayer, matchGotePlayer, studyMultiPv, evalSourceView]);

  // Background Opponent Threat / Tsumero Probe (Issue #21 & #23): runs only when idle and enabled
  useEffect(() => {
    if (
      !isRouteActive ||
      isPositionEditMode ||
      isZenMode ||
      editingQuizCard !== null ||
      !assistConfig.enabled ||
      (!assistConfig.showOpponentThreat && !assistConfig.showEndgameAlerts)
    ) {
      return;
    }
    if (activeMode === 'SHOGI_TRACE' || activeMode === 'QUIZ' || activeMode === 'TSUMEGO') return;
    if (!engine.isReady || engine.isSearching || batchProgress || isStudyAutoReplying) return;
    if (isMatchActive) {
      const isHumanTurn =
        (player.shogi.turn === 0 && matchSentePlayer === 'human') ||
        (player.shogi.turn === 1 && matchGotePlayer === 'human');
      if (!isHumanTurn) return;
    }
    if (
      threatCache.has(currentSfen) ||
      threatAttemptedSfensRef.current.has(currentSfen) ||
      threatProbeInFlightRef.current === currentSfen
    ) {
      return;
    }

    const flippedSfen = buildFlippedTurnSfen(player.shogi, currentSfen);
    if (!flippedSfen) return;

    const targetSfen = currentSfen;
    const oppColor: 0 | 1 = player.shogi.turn === 1 ? 0 : 1;
    threatProbeInFlightRef.current = targetSfen;
    threatAttemptedSfensRef.current.add(targetSfen);
    engine
      .searchPosition(flippedSfen, undefined, { depth: 8, movetime: 300, silent: true })
      .then((res) => {
        if (currentSfenRef.current !== targetSfen) return;
        const best = res.bestMove;
        if (!best || best === 'resign' || best === 'win') return;
        const jpMove = formatThreatUsiMove(best, player.shogi, oppColor);
        const pvJp = formatThreatPvMoves(res.evaluation?.pv, flippedSfen, 6);
        setThreatCache((prev) => {
          const next = new Map(prev);
          next.set(targetSfen, {
            sfen: targetSfen,
            usi: best,
            japaneseMove: jpMove,
            opponentColor: oppColor,
            pv: res.evaluation?.pv,
            pvJapanese: pvJp.length > 0 ? pvJp : undefined,
            evaluation: res.evaluation,
          });
          return next;
        });
      })
      .catch((err) => {
        console.warn('Opponent threat search error:', err);
      })
      .finally(() => {
        if (threatProbeInFlightRef.current === targetSfen) {
          threatProbeInFlightRef.current = null;
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRouteActive, isPositionEditMode, isZenMode, editingQuizCard, assistConfig.enabled, assistConfig.showOpponentThreat, assistConfig.showEndgameAlerts, activeMode, engine.isReady, engine.isSearching, engine.activeEngineId, batchProgress, isStudyAutoReplying, isMatchActive, player.shogi.turn, matchSentePlayer, matchGotePlayer, currentSfen, threatCache]);

  // Reset progressive hint stage and spoiler reveal whenever the board position changes
  useEffect(() => {
    setProgressiveHintStage(0);
    setRevealedEndgameSpoilerSfen(null);
  }, [currentSfen]);

  const handleAnalyzeCurrentPosition = (depth = 12) => {
    if (isPositionEditMode || !engine.isReady || batchProgress) return;

    const currentTurn = player.shogi.turn as 0 | 1;
    const isCurrentCheck = player.shogi.isCheck(currentTurn);
    const hasMoves = hasAnyLegalMoves(player.shogi);
    if (isCurrentCheck && !hasMoves) {
      const mateEval: MoveEvaluation = {
        scoreCp: currentTurn === 1 ? 30000 : -30000,
        isMate: true,
        matePly: 0,
        depth,
        evaluatedAt: new Date().toISOString(),
      };
      recordLocalEval(currentPly, mateEval, player.shogi.toSFENString());
      return;
    }

    const sfen = player.shogi.toSFENString();
    const targetPly = currentPly;
    const movetime = depth <= 8 ? 500 : depth <= 12 ? 1200 : 2500;
    engine.setOption('MultiPV', studyMultiPv);
    engine
      .searchPosition(sfen, undefined, { depth, movetime })
      .then((res) => {
        if (res.evaluation) {
          recordLocalEval(targetPly, res.evaluation, sfen);
        }
      })
      .catch((err) => {
        console.warn('Manual position search error:', err);
      });
  };

  // Helper to format engine name for display
  const getEngineDisplayName = (engId?: string): string => {
    return resolveEngineDisplayName(engId, t);
  };

  // Full-game batch analysis (１局全体解析)
  const handleBatchAnalyzeGame = async (forceRestart = false, depth = 10) => {
    if (isPositionEditMode || !engine.isReady || engine.isSearching || batchProgress) return;
    cancelBatchAnalysisRef.current = false;

    const maxPly = player.getMaxTesuu();
    const gameTitle = player.kifu.header['棋戦'] || player.kifu.header['戦型'] || t('studio.free_study');
    const engineDisplayName = getEngineDisplayName(engine.activeEngineId);

    setBatchProgress({
      gameIndex: 0,
      totalGames: 1,
      gameTitle,
      currentPly: 0,
      totalPlies: maxPly,
      engineName: engineDisplayName,
    });

    // Save current ply location
    const origPly = currentPly;
    const currentForks = player.forkPointers;

    const activeRecord = activeGameId ? getKifuRecord(activeGameId) : null;
    const isCloudAnalyzed = Boolean(activeRecord && isCloudAnalyzedRecord(activeRecord));
    if (isCloudAnalyzed) {
      setEvalSourceView('local');
    }

    const currentEvalHistory = isCloudAnalyzed
      ? (forceRestart ? new Map<number, MoveEvaluation>() : new Map(localEvalHistory))
      : (forceRestart ? new Map<number, MoveEvaluation>() : new Map(evalHistory));
    if (forceRestart) {
      if (isCloudAnalyzed) {
        setLocalEvalHistory(new Map());
        setLocalEvalSfens(new Map());
      } else {
        setEvalHistory(new Map());
      }
    }

    const movetime = depth <= 8 ? 300 : depth <= 12 ? 600 : 1200;

    for (let p = 0; p <= maxPly; p++) {
      if (cancelBatchAnalysisRef.current) break;

      if (!forceRestart && currentEvalHistory.has(p)) {
        setBatchProgress({
          gameIndex: 0,
          totalGames: 1,
          gameTitle,
          currentPly: p + 1,
          totalPlies: maxPly,
          engineName: engineDisplayName,
        });
        continue;
      }

      try {
        // Move to target ply
        player.goto(p, currentForks);
        setCurrentPly(p);

        // Check if the side to move is already in checkmate (no legal moves and in check)
        const currentTurn = player.shogi.turn as 0 | 1;
        const isCurrentCheck = player.shogi.isCheck(currentTurn);
        const hasMoves = hasAnyLegalMoves(player.shogi);

        if (isCurrentCheck && !hasMoves) {
          // Terminal checkmate reached!
          const mateEval: MoveEvaluation = {
            scoreCp: currentTurn === 1 ? 30000 : -30000,
            isMate: true,
            matePly: 0,
            depth,
            evaluatedAt: new Date().toISOString(),
          };
          currentEvalHistory.set(p, mateEval);
          if (isCloudAnalyzed) {
            recordLocalEval(p, mateEval, player.shogi.toSFENString());
          } else {
            setEvalHistory(new Map(currentEvalHistory));
            if (activeGameId) {
              updateStudioGameEvaluations(activeGameId, { [p]: mateEval }, { engineId: engine.activeEngineId, depth });
            }
          }
        } else {
          const sfen = player.shogi.toSFENString();
          const res = await engine.searchPosition(sfen, undefined, { depth, movetime });
          if (res.evaluation) {
            const evalObj = res.evaluation;
            currentEvalHistory.set(p, evalObj);
            if (isCloudAnalyzed) {
              recordLocalEval(p, evalObj, sfen);
            } else {
              setEvalHistory(new Map(currentEvalHistory));

              // Persist to storage if activeGameId exists
              if (activeGameId) {
                updateStudioGameEvaluations(activeGameId, { [p]: evalObj }, { engineId: engine.activeEngineId, depth });
              }
            }
          }
        }
      } catch (err) {
        console.warn(`Batch analysis failed at ply ${p}:`, err);
      }
      setBatchProgress({
        gameIndex: 0,
        totalGames: 1,
        gameTitle,
        currentPly: p + 1,
        totalPlies: maxPly,
        engineName: engineDisplayName,
      });
    }

    // Restore original position
    player.goto(origPly, currentForks);
    setCurrentPly(player.tesuu);
    setBatchProgress(null);
    bumpVersion();

    // Auto-extract and register Tactical Quiz Cards from turning points
    try {
      const targetGameId = activeGameId || `studio-game-${Date.now()}`;
      const openingId = player.kifu.header['戦型'] || 'other';
      const addedCount = autoRegisterStudioQuizzes({
        gameId: targetGameId,
        openingId,
        totalPlies: maxPly,
        evaluations: currentEvalHistory,
        getMoveAtPly: (ply: number) => {
          const m = player.getMove(ply);
          return m as JkfMoveData | null | undefined;
        },
      });

      if (addedCount > 0) {
        setQuizCreatedToast({ count: addedCount });
        setQuizPool(loadQuizPool().filter((c) => c.isEnabled));
        setTimeout(() => {
          setQuizCreatedToast(null);
        }, 4000);
      }
    } catch (qErr) {
      console.warn('Auto quiz extraction skipped or failed:', qErr);
    }
  };

  // Batch analyze multiple games sequentially from Library Management Modal
  const handleBatchAnalyzeMultipleGames = async (
    gameIds: string[],
    depth = 10,
    engineId?: EngineId,
    forceRestart = false
  ) => {
    if (!engine.isReady || engine.isSearching) return;
    trackEvent('ai_analysis_run', { scope: 'batch', count: gameIds.length });
    cancelBatchAnalysisRef.current = false;

    const chosenEngineId = engineId || engine.activeEngineId;

    // Switch engine if a specific engine was selected
    if (chosenEngineId !== engine.activeEngineId) {
      await engine.switchEngine(chosenEngineId);
    }

    // Enable MultiPV=3 for batch analysis to capture top candidate moves for high-quality quiz choices (Spec §3.2)
    engine.setOption('USI_MultiPV', 3);

    const savedGames = loadSavedStudioGames();
    const movetime = depth <= 8 ? 300 : depth <= 12 ? 600 : 1200;
    const activeEngineName = getEngineDisplayName(chosenEngineId);

    for (let gIdx = 0; gIdx < gameIds.length; gIdx++) {
      if (cancelBatchAnalysisRef.current) break;

      const gid = gameIds[gIdx];
      if (!gid) continue;
      let targetGame = savedGames.find((g) => g.id === gid);
      if (!targetGame) continue;
      if (!targetGame.jkfJson || targetGame.jkfJson === '{}') {
        const hydrated = await ensureKifuRecordPayload(user?.uid, gid);
        if (hydrated) {
          targetGame = kifuRecordToStudioGame(hydrated);
        }
      }

      try {
        const parsedJkf = JSON.parse(targetGame.jkfJson);
        const gamePlayer = new JKFPlayer(parsedJkf);

        // Find the deepest playable stream across the tree or active branch
        const treeStats = parsedJkf.moves ? getTreeBranchStats(parsedJkf.moves) : { longestStreamPlies: gamePlayer.getMaxTesuu(), longestStreamForkPointers: [] };
        const targetForkPointers = targetGame.activeForkPointers && targetGame.activeForkPointers.length > 0
          ? targetGame.activeForkPointers
          : treeStats.longestStreamForkPointers;

        // Apply fork pointers to navigate into the deepest branch stream
        if (targetForkPointers && targetForkPointers.length > 0) {
          gamePlayer.goto(0, targetForkPointers);
        }
        const maxP = Math.max(gamePlayer.getMaxTesuu(), treeStats.longestStreamPlies);

        const existingEvals = !forceRestart && targetGame.evaluations ? new Map<number, MoveEvaluation>(
          Object.entries(targetGame.evaluations).map(([k, v]) => [Number(k), v])
        ) : new Map<number, MoveEvaluation>();

        setBatchProgress({
          gameIndex: gIdx,
          totalGames: gameIds.length,
          gameTitle: targetGame.title,
          currentPly: 0,
          totalPlies: maxP,
          engineName: activeEngineName,
        });

        for (let p = 0; p <= maxP; p++) {
          if (cancelBatchAnalysisRef.current) break;

          if (!forceRestart && existingEvals.has(p)) {
            setBatchProgress({
              gameIndex: gIdx,
              totalGames: gameIds.length,
              gameTitle: targetGame.title,
              currentPly: p + 1,
              totalPlies: maxP,
              engineName: activeEngineName,
            });
            continue;
          }

          try {
            gamePlayer.goto(p, targetForkPointers);
          } catch (gotoErr) {
            console.warn(`Failed to goto ply ${p} with fork pointers:`, gotoErr);
            try {
              gamePlayer.goto(p);
            } catch (fallbackErr) {
              console.warn(`Failed fallback goto ply ${p}:`, fallbackErr);
              continue;
            }
          }
          const currentTurn = gamePlayer.shogi.turn as 0 | 1;
          const isCheck = gamePlayer.shogi.isCheck(currentTurn);
          const hasMoves = hasAnyLegalMoves(gamePlayer.shogi);

          if (isCheck && !hasMoves) {
            const mateEval: MoveEvaluation = {
              scoreCp: currentTurn === 1 ? 30000 : -30000,
              isMate: true,
              matePly: 0,
              depth,
              evaluatedAt: new Date().toISOString(),
            };
            existingEvals.set(p, mateEval);
            updateStudioGameEvaluations(targetGame.id, { [p]: mateEval }, { engineId: chosenEngineId, depth });
          } else {
            const sfen = gamePlayer.shogi.toSFENString();
            const res = await engine.searchPosition(sfen, undefined, { depth, movetime });
            if (res.evaluation) {
              const evalObj = res.evaluation;
              existingEvals.set(p, evalObj);
              updateStudioGameEvaluations(targetGame.id, { [p]: evalObj }, { engineId: chosenEngineId, depth });
            }
          }
          setBatchProgress({
            gameIndex: gIdx,
            totalGames: gameIds.length,
            gameTitle: targetGame.title,
            currentPly: p + 1,
            totalPlies: maxP,
            engineName: activeEngineName,
          });
        }

        // Auto-extract quizzes for this analyzed game
        autoRegisterStudioQuizzes({
          gameId: targetGame.id,
          openingId: targetGame.openingId || 'other',
          totalPlies: maxP,
          evaluations: existingEvals,
          getMoveAtPly: (ply: number) => {
            const m = gamePlayer.getMove(ply);
            return m as JkfMoveData | null | undefined;
          },
        });
        setQuizPool(loadQuizPool().filter((c) => c.isEnabled));

        // If this is currently active game, update in-memory state
        if (gid === activeGameId) {
          setEvalHistory(new Map(existingEvals));
        }
      } catch (err) {
        console.warn(`Failed batch analysis for game ${gid}:`, err);
      }
    }

    // Reset MultiPV back to 1 for standard match play
    engine.setOption('USI_MultiPV', 1);

    setBatchProgress(null);
    bumpVersion();
  };

  const handleCancelBatchAnalysis = () => {
    cancelBatchAnalysisRef.current = true;
    setBatchProgress(null);
  };

  // Extract Sente and Gote player names from JKF header
  const senteName = player.kifu.header['先手'] || t('board.sente');
  const goteName = player.kifu.header['後手'] || t('board.gote');
  const totalPlies = player.getMaxTesuu();

  // Compute hands (captured pieces) for Sente (0) and Gote (1)
  const senteHands = useMemo(() => {
    const rawHands = player.shogi.hands[0];
    const counts: Record<string, number> = {};
    if (rawHands) {
      for (const p of rawHands) {
        counts[p.kind] = (counts[p.kind] ?? 0) + 1;
      }
    }
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.shogi.hands, currentPly, version]);

  const goteHands = useMemo(() => {
    const rawHands = player.shogi.hands[1];
    const counts: Record<string, number> = {};
    if (rawHands) {
      for (const p of rawHands) {
        counts[p.kind] = (counts[p.kind] ?? 0) + 1;
      }
    }
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.shogi.hands, currentPly, version]);

  // Optional read-only Shogi snapshot when stepping through Mate/PV sequences in Edit Mode
  const editPreviewShogi = useMemo(() => {
    if (!isPositionEditMode || !editPreviewState) return null;
    try {
      const shogi = new Shogi();
      shogi.initializeFromSFENString(editPreviewState.sfen);
      return shogi;
    } catch {
      return null;
    }
  }, [isPositionEditMode, editPreviewState]);

  // Compute upcoming pro mainline moves (with post-move SFENs) for 3-route comparison & playback
  const traceProMoves: TraceProMoveItem[] = useMemo(() => {
    if (!traceDeviation) return [];
    const items: TraceProMoveItem[] = [];
    const maxP = player.getMaxTesuu();
    const limit = Math.min(maxP, traceDeviation.anchorPly + 8);
    const proShogi = new Shogi();
    try {
      proShogi.initializeFromSFENString(traceDeviation.anchorSfen);
    } catch {
      return items;
    }
    for (let p = traceDeviation.anchorPly + 1; p <= limit; p++) {
      let label = '';
      try {
        label = player.getReadableKifu(p) || '';
      } catch {
        label = '';
      }
      if (!label) break;
      const mv = player.getMove(p);
      let usi: string | undefined;
      let sfenAfter: string | undefined;
      if (mv && mv.to) {
        try {
          const turn = proShogi.turn as 0 | 1;
          usi = toUsi(
            mv.from ? { x: mv.from.x, y: mv.from.y } : undefined,
            { x: mv.to.x, y: mv.to.y },
            mv.piece,
            Boolean(mv.promote)
          );
          if (mv.from) {
            proShogi.move(mv.from.x, mv.from.y, mv.to.x, mv.to.y, Boolean(mv.promote));
          } else {
            proShogi.drop(mv.to.x, mv.to.y, mv.piece as Formats.Kind, turn);
          }
          sfenAfter = proShogi.toSFENString();
        } catch {
          usi = undefined;
          sfenAfter = undefined;
        }
      }
      const ev = evalHistory.get(p) ?? localEvalHistory.get(p);
      items.push({
        ply: p,
        label,
        scoreCp: ev?.scoreCp ?? null,
        usi,
        sfenAfter,
      });
    }
    return items;
  }, [traceDeviation, player, evalHistory, localEvalHistory, version]);

  // Compute step-by-step SFENs for AI best line playback
  const traceAiBestSfens: string[] = useMemo(() => {
    if (!traceDeviation || traceDeviation.aiBestLine.moves.length === 0) return [];
    const sfens: string[] = [];
    try {
      const aiShogi = new Shogi();
      aiShogi.initializeFromSFENString(traceDeviation.anchorSfen);
      for (const usi of traceDeviation.aiBestLine.moves) {
        const parsed = parseUsiMove(usi, aiShogi);
        if (!parsed) break;
        const turn = aiShogi.turn as 0 | 1;
        if (parsed.from) {
          aiShogi.move(parsed.from.x, parsed.from.y, parsed.to.x, parsed.to.y, parsed.promote);
        } else {
          aiShogi.drop(parsed.to.x, parsed.to.y, parsed.piece as Formats.Kind, turn);
        }
        sfens.push(aiShogi.toSFENString());
      }
    } catch {
      // Stop cleanly if a move cannot be replayed
    }
    return sfens;
  }, [traceDeviation]);

  const traceDeviationShogi = useMemo(() => {
    if (activeMode !== 'SHOGI_TRACE' || !traceDeviation) return null;
    try {
      let targetSfen = traceDeviation.currentSfen;
      if (traceDeviation.isComparisonRevealed) {
        if (traceDeviation.reviewStepIndex <= 0) {
          targetSfen = traceDeviation.anchorSfen;
        } else if (traceDeviation.reviewRoute === 'pro') {
          targetSfen =
            traceProMoves[traceDeviation.reviewStepIndex - 1]?.sfenAfter ??
            traceDeviation.anchorSfen;
        } else if (traceDeviation.reviewRoute === 'ai') {
          targetSfen =
            traceAiBestSfens[traceDeviation.reviewStepIndex - 1] ?? traceDeviation.anchorSfen;
        } else {
          targetSfen =
            traceDeviation.userMoves[traceDeviation.reviewStepIndex - 1]?.sfenAfter ??
            traceDeviation.currentSfen;
        }
      }
      const shogi = new Shogi();
      shogi.initializeFromSFENString(targetSfen);
      return shogi;
    } catch {
      return null;
    }
  }, [activeMode, traceDeviation, traceProMoves, traceAiBestSfens]);

  const displayShogi = editPreviewShogi ?? traceDeviationShogi ?? player.shogi;
  const displaySenteHands: Record<string, number> = editPreviewShogi
    ? editPreviewShogi.getHandsSummary(0)
    : traceDeviationShogi
      ? traceDeviationShogi.getHandsSummary(0)
      : senteHands;
  const displayGoteHands: Record<string, number> = editPreviewShogi
    ? editPreviewShogi.getHandsSummary(1)
    : traceDeviationShogi
      ? traceDeviationShogi.getHandsSummary(1)
      : goteHands;

  // Position Edit Mode lifecycle & interaction helpers
  const applyEditedSfenInPlace = (nextSfen: string) => {
    setEditPreviewState(null);
    player.shogi.initializeFromSFENString(nextSfen);
    bumpVersion();
  };

  const enterPositionEditMode = (options?: {
    startSfen?: string;
    target?: PositionSaveInitialTarget | null;
    defaultCategory?: PositionSaveCategory;
    force?: boolean;
  }) => {
    if (!options?.force && (isMatchActive || (activeMode === 'AI_MATCH' && !options?.startSfen))) {
      return;
    }
    engine.stop();
    if (options?.force) {
      setIsMatchActive(false);
      setMatchResult(null);
    }
    editBackupRef.current = {
      kifuJson: JSON.stringify(player.kifu),
      ply: currentPly,
      forkPointers: player.forkPointers ? [...player.forkPointers] : [],
    };
    if (options?.startSfen) {
      setPlayer(createJkfPlayerFromSfen(options.startSfen));
      setCurrentPly(0);
    }
    setActiveMode('STUDY');
    setIsStudioMenuOpen(false);
    setSelectedSquare(null);
    setSelectedPieceFromHand(null);
    setEditSelection(null);
    setEditPreviewState(null);
    setEditSaveTarget(options?.target ?? null);
    setEditDefaultCategory(options?.defaultCategory);
    setIsPositionEditMode(true);
    bumpVersion();
  };

  const commitAndExitPositionEditMode = () => {
    const editedSfen = player.shogi.toSFENString();
    const committed = createJkfPlayerFromSfen(editedSfen, {
      '先手': senteName,
      '後手': goteName,
    });
    setPlayer(committed);
    setCurrentPly(0);
    setEvalHistory(new Map());
    setLocalEvalHistory(new Map());
    setMatchStartOrigin('resume');
    setIsPositionEditMode(false);
    setEditSelection(null);
    setEditPreviewState(null);
    setEditSaveTarget(null);
    setEditDefaultCategory(undefined);
    editBackupRef.current = null;
    bumpVersion();
  };

  const cancelPositionEditMode = () => {
    if (editBackupRef.current) {
      try {
        const parsed = JSON.parse(editBackupRef.current.kifuJson);
        const restored = new JKFPlayer(parsed);
        restored.goto(editBackupRef.current.ply, editBackupRef.current.forkPointers);
        setPlayer(restored);
        setCurrentPly(editBackupRef.current.ply);
      } catch (err) {
        console.warn('Failed to restore pre-edit board state:', err);
      }
    }
    setIsPositionEditMode(false);
    setEditSelection(null);
    setEditPreviewState(null);
    setEditSaveTarget(null);
    setEditDefaultCategory(undefined);
    editBackupRef.current = null;
    bumpVersion();
  };

  const handleEditSquareClick = (square: StudioBoardSquare) => {
    if (editPreviewState !== null) {
      setEditPreviewState(null);
      return;
    }
    const pos = parsePositionSfen(player.shogi.toSFENString());
    const res = applyEditSquareClick(pos, editSelection, square.x, square.y);
    setEditSelection(res.nextSelection);
    if (res.changed) {
      applyEditedSfenInPlace(serializePositionSfen(res.pos));
    }
  };

  const handleEditSquareRightClick = (square: StudioBoardSquare) => {
    if (editPreviewState !== null) {
      setEditPreviewState(null);
      return;
    }
    const pos = parsePositionSfen(player.shogi.toSFENString());
    const res = applyEditSquareRightClick(pos, square.x, square.y);
    if (res.changed) {
      applyEditedSfenInPlace(serializePositionSfen(res.pos));
      if (
        editSelection?.source === 'board' &&
        editSelection.x === square.x &&
        editSelection.y === square.y
      ) {
        setEditSelection(null);
      }
    }
  };

  const handleEditHandClick = (color: 0 | 1, clickedKind?: string) => {
    if (editPreviewState !== null) {
      setEditPreviewState(null);
      return;
    }
    const pos = parsePositionSfen(player.shogi.toSFENString());
    const res = applyEditHandClick(pos, editSelection, color, clickedKind);
    setEditSelection(res.nextSelection);
    if (res.changed) {
      applyEditedSfenInPlace(serializePositionSfen(res.pos));
    }
  };

  const handleEditBoxClick = (clickedBase?: PieceBase) => {
    if (editPreviewState !== null) {
      setEditPreviewState(null);
      return;
    }
    const pos = parsePositionSfen(player.shogi.toSFENString());
    const res = applyEditBoxClick(pos, editSelection, clickedBase);
    setEditSelection(res.nextSelection);
    if (res.changed) {
      applyEditedSfenInPlace(serializePositionSfen(res.pos));
    }
  };

  const handleEditMarginClick = (e: React.MouseEvent<HTMLElement>) => {
    if (isPositionEditMode && e.target === e.currentTarget) {
      setEditSelection(null);
    }
  };

  // Navigate to target ply in game
  const goToPly = (target: number, forkPointers?: ForkPointer[]) => {
    const prevPly = player.tesuu;
    const safeTarget = Math.max(0, Math.min(totalPlies, target));
    if (forkPointers) {
      player.goto(safeTarget, forkPointers);
    } else {
      player.goto(safeTarget);
    }
    setCurrentPly(player.tesuu);
    if (player.tesuu !== prevPly) {
      playPieceMoveSound();
    }
    setSelectedSquare(null);
    setSelectedPieceFromHand(null);
    setPendingPromotion(null);
    traceAiReqIdRef.current += 1;
    setTraceDeviation(null);
    studyAutoReplyReqIdRef.current += 1;
    setIsStudyAutoReplying(false);
    setLastStudyAutoReply(null);
    setTraceFeedback(null);
    setMobileActiveTab('board');
    bumpVersion();
  };

  const activeProtectedMatchInfo = useMemo(() => {
    if (!activeGameId) {
      return { isProtected: false, originalMainlineLength: 0 };
    }
    const rec = getKifuRecord(activeGameId);
    if (!rec || !isProtectedMatchRecord(rec)) {
      return { isProtected: false, originalMainlineLength: 0 };
    }
    return {
      isProtected: true,
      originalMainlineLength: extractMainlineMoveSignature(rec.jkfJson).length,
    };
  }, [activeGameId, version]);

  // Re-check saved study draft when returning to Studio or reopening a kifu
  useEffect(() => {
    if (!isRouteActive || isMatchActive || isPositionEditMode) return;
    const draft = loadStudioDraft();
    if (!draft || draft.totalPlies <= 0) return;
    const currentJkf = JSON.stringify(player.kifu);
    const matchesCurrentContext =
      (!activeGameId && !draft.gameId) ||
      (Boolean(activeGameId) && draft.gameId === activeGameId);
    if (matchesCurrentContext && draft.jkfJson !== currentJkf) {
      setDetectedDraft(draft);
    }
  }, [isRouteActive, activeGameId, isMatchActive, isPositionEditMode, player]);

  // Explicitly prune (delete) all moves occurring after the given ply on the current branch
  const handlePruneSubsequentMoves = (ply: number) => {
    if (ply >= totalPlies) return;
    const isProtectedMainlineEdit = activeProtectedMatchInfo.isProtected && !isVariation;
    const confirmKey = isProtectedMainlineEdit
      ? 'studio.tree.prune_mainline_protected_confirm'
      : 'studio.tree.prune_subsequent_confirm';
    const confirmMsg = t(confirmKey, { ply });

    const executePrune = () => {
      try {
        player.goto(ply);
        const currentForkStream = player.forks[player.forks.length - 1];
        if (!currentForkStream) return;
        const indexInStream = player.tesuu - currentForkStream.te;
        currentForkStream.moves.splice(indexInStream + 1);

        // Reset cursor cleanly to update JKFPlayer internal maxTesuu and board state
        const activeForks = player.forkPointers ? [...player.forkPointers] : [];
        player.goto(0, activeForks);
        player.goto(ply, activeForks);

        // Also clean up evaluations after pruned ply
        setEvalHistory((prev) => {
          const next = new Map(prev);
          for (const k of next.keys()) {
            if (k > ply) {
              next.delete(k);
            }
          }
          return next;
        });

        setCurrentPly(player.tesuu);
        bumpVersion();
      } catch (err) {
        console.error('Failed to prune subsequent moves:', err);
      }
    };

    setStudioConfirmDialog({
      title: isProtectedMainlineEdit
        ? t('studio.tree.mainline_protected_badge')
        : t('studio.tree.prune_subsequent'),
      message: confirmMsg,
      isDestructive: true,
      onConfirm: () => {
        setStudioConfirmDialog(null);
        executePrune();
      },
    });
  };

  // Explicitly delete a specific branch/fork at the given ply
  const handleDeleteFork = (ply: number, forkIdx: number, forkMoveStr: string) => {
    const confirmMsg = t('studio.tree.delete_fork_confirm', { ply, move: forkMoveStr });
    const executeDelete = () => {
      try {
        const parentForkIndex = player.forks.length - 1;
        const currentForkStream = player.forks[parentForkIndex];
        if (!currentForkStream) return;
        const indexInParent = ply - currentForkStream.te;
        const moveObj = currentForkStream.moves[indexInParent];

        if (moveObj && moveObj.forks && moveObj.forks[forkIdx]) {
          moveObj.forks.splice(forkIdx, 1);
          if (moveObj.forks.length === 0) {
            delete moveObj.forks;
          }

          // Reset cursors to refresh tree
          const activeForks = player.forkPointers ? [...player.forkPointers] : [];
          const safePly = Math.min(ply - 1, player.tesuu);
          player.goto(0, activeForks);
          player.goto(safePly, activeForks);

          setCurrentPly(player.tesuu);
          bumpVersion();
        }
      } catch (err) {
        console.error('Failed to delete fork:', err);
      }
    };

    setStudioConfirmDialog({
      title: t('studio.tree.delete_fork'),
      message: confirmMsg,
      isDestructive: true,
      onConfirm: () => {
        setStudioConfirmDialog(null);
        executeDelete();
      },
    });
  };

  const canUndoLastMove =
    currentPly > 0 &&
    currentPly === totalPlies &&
    !isMatchActive &&
    !isPositionEditMode &&
    activeMode !== 'SHOGI_TRACE' &&
    activeMode !== 'QUIZ' &&
    activeMode !== 'TSUMEGO';

  // Undo only the last played move at the tip of the current study branch (warns if modifying protected mainline)
  const handleUndoLastMove = () => {
    if (!canUndoLastMove) return;

    const executeUndo = () => {
      const targetPly = currentPly - 1;
      try {
        const lastStream = player.forks[player.forks.length - 1];
        if (!lastStream) return;

        if (player.forks.length > 1 && player.tesuu === lastStream.te && lastStream.moves.length <= 1) {
          // Current move is the sole move starting a sub-fork: remove that empty fork cleanly from its parent
          const activeForks = player.forkPointers ? [...player.forkPointers] : [];
          const lastPointer = activeForks.pop();
          const parentStream = player.forks[player.forks.length - 2];

          player.goto(0, activeForks);
          player.goto(targetPly, activeForks);

          if (parentStream && lastPointer) {
            const indexInParent = lastPointer.te - parentStream.te;
            const parentMove = parentStream.moves[indexInParent];
            if (parentMove?.forks && parentMove.forks[lastPointer.forkIndex]) {
              parentMove.forks.splice(lastPointer.forkIndex, 1);
              if (parentMove.forks.length === 0) {
                delete parentMove.forks;
              }
            }
          }

          player.goto(0, activeForks);
          player.goto(targetPly, activeForks);
        } else {
          player.goto(targetPly);
          const currentForkStream = player.forks[player.forks.length - 1];
          if (!currentForkStream) return;
          const indexInStream = player.tesuu - currentForkStream.te;
          currentForkStream.moves.splice(indexInStream + 1);

          const activeForks = player.forkPointers ? [...player.forkPointers] : [];
          player.goto(0, activeForks);
          player.goto(targetPly, activeForks);
        }

        setEvalHistory((prev) => {
          const next = new Map(prev);
          for (const k of next.keys()) {
            if (k > targetPly) {
              next.delete(k);
            }
          }
          return next;
        });

        setCurrentPly(player.tesuu);
        bumpVersion();
      } catch (err) {
        console.error('Failed to undo last move:', err);
      }
    };

    if (
      activeProtectedMatchInfo.isProtected &&
      !isVariation &&
      currentPly <= activeProtectedMatchInfo.originalMainlineLength
    ) {
      setStudioConfirmDialog({
        title: t('studio.tree.mainline_protected_badge'),
        message: t('studio.tree.undo_mainline_protected_confirm', { ply: currentPly }),
        isDestructive: true,
        onConfirm: () => {
          setStudioConfirmDialog(null);
          executeUndo();
        },
      });
      return;
    }

    executeUndo();
  };

  useEffect(() => {
    if (!isRouteActive || !canUndoLastMove) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndoLastMove();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRouteActive, canUndoLastMove, currentPly, totalPlies, version]);

  // PC keyboard shortcuts: Ctrl+S (Overwrite / protected check) & Ctrl+Shift+S (Save as New)
  useEffect(() => {
    if (!isRouteActive || isPositionEditMode) return;
    const handleSaveShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (isSaveKifuModalOpen) return;
        setSaveKifuModalPreferredMode(e.shiftKey ? 'new' : 'overwrite');
        setIsSaveKifuModalOpen(true);
      }
    };
    window.addEventListener('keydown', handleSaveShortcut);
    return () => {
      window.removeEventListener('keydown', handleSaveShortcut);
    };
  }, [isRouteActive, isPositionEditMode, isSaveKifuModalOpen]);

  useEffect(() => {
    if (!isMatchActive) return;
    if (matchResult !== null) {
      clearMatchRecoverySnapshot();
      return;
    }

    const buildSnapshot = (): MatchRecoverySnapshot => ({
      version: 1,
      savedAt: new Date().toISOString(),
      jkfJson: JSON.stringify(player.kifu),
      currentPly,
      wasP2pMatch: Boolean(p2pSession),
      senteRemainingSec,
      senteByoyomiRemaining,
      goteRemainingSec,
      goteByoyomiRemaining,
      matchSentePlayer,
      matchGotePlayer,
      customSenteName,
      customGoteName,
      matchPlayerSide,
      matchAiThinkTime,
      baseTimeMin,
      byoyomiSec,
      fischerSec,
      isHandicapTime,
      goteBaseTimeMin,
      goteByoyomiSec,
      goteFischerSec,
      clockSwitchMode,
      hintLimit,
      hintsUsedCount,
      matchMovesList,
      matchSfenHistory,
    });

    saveMatchRecoverySnapshot(buildSnapshot());

    const handleBeforeUnload = () => {
      saveMatchRecoverySnapshot(buildSnapshot());
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMatchActive, matchResult, currentPly, matchMovesList.length]);

  const handleResumeMatchRecovery = () => {
    if (!pendingMatchRecovery) return;
    const snap = pendingMatchRecovery;
    try {
      const parsed = JSON.parse(snap.jkfJson);
      setPlayer(new JKFPlayer(parsed));
      goToPly(snap.currentPly);
    } catch {
      // Ignore corrupt JKF
    }
    matchSession.dispatch({
      type: 'PATCH_STATE',
      patch: {
      isMatchActive: !snap.wasP2pMatch,
      senteRemainingSec: snap.senteRemainingSec,
      senteByoyomiRemaining: snap.senteByoyomiRemaining,
      goteRemainingSec: snap.goteRemainingSec,
      goteByoyomiRemaining: snap.goteByoyomiRemaining,
      matchSentePlayer: snap.matchSentePlayer,
      matchGotePlayer: snap.matchGotePlayer,
      customSenteName: snap.customSenteName,
      customGoteName: snap.customGoteName,
      matchPlayerSide: snap.matchPlayerSide,
      matchAiThinkTime: snap.matchAiThinkTime,
      baseTimeMin: snap.baseTimeMin,
      byoyomiSec: snap.byoyomiSec,
      fischerSec: snap.fischerSec,
      isHandicapTime: snap.isHandicapTime,
      goteBaseTimeMin: snap.goteBaseTimeMin,
      goteByoyomiSec: snap.goteByoyomiSec,
      goteFischerSec: snap.goteFischerSec,
      clockSwitchMode: snap.clockSwitchMode,
      hintLimit: snap.hintLimit,
      hintsUsedCount: snap.hintsUsedCount,
      matchMovesList: snap.matchMovesList,
      matchSfenHistory: snap.matchSfenHistory,
      matchResult: null,
      },
    });
    setActiveMode(snap.wasP2pMatch ? 'STUDY' : 'AI_MATCH');
    setIsTrainingMenuOpen(false);
    setPendingMatchRecovery(null);
    if (snap.wasP2pMatch) {
      clearMatchRecoverySnapshot();
    }
  };

  useStudioKeyboardShortcuts({
    isMatchActive,
    isPositionEditMode,
    isStudyMode: activeMode === 'STUDY',
    onPrevMove: () => {
      if (currentPly > 0) goToPly(currentPly - 1);
    },
    onNextMove: () => {
      if (currentPly < totalPlies) goToPly(currentPly + 1);
    },
    onFirstMove: () => goToPly(0),
    onLastMove: () => goToPly(totalPlies),
    onPrevBranch: () => {
      const forks = kifuSteps[currentPly]?.forks;
      if (!forks || forks.length === 0) return;
      const currentPtr = player.forkPointers?.find((fp) => fp.te === currentPly);
      const nextIdx = currentPtr ? currentPtr.forkIndex - 1 : forks.length - 1;
      if (nextIdx < 0) {
        goToPly(currentPly, []);
      } else {
        goToPly(currentPly, [{ te: currentPly, forkIndex: nextIdx }]);
      }
    },
    onNextBranch: () => {
      const forks = kifuSteps[currentPly]?.forks;
      if (!forks || forks.length === 0) return;
      const currentPtr = player.forkPointers?.find((fp) => fp.te === currentPly);
      const nextIdx = currentPtr ? currentPtr.forkIndex + 1 : 0;
      if (nextIdx >= forks.length) {
        goToPly(currentPly, []);
      } else {
        goToPly(currentPly, [{ te: currentPly, forkIndex: nextIdx }]);
      }
    },
    onToggleStudyEval: () => {
      if (engine.isSearching) {
        engine.stop();
      } else if (engine.isReady) {
        engine.searchPosition(currentSfen, []);
      }
    },
    onEscape: () => {
      if (isZenMode) {
        setIsZenMode(false);
        return;
      }
      if (selectedSquare || selectedPieceFromHand) {
        setSelectedSquare(null);
        setSelectedPieceFromHand(null);
        return;
      }
      setIsTrainingMenuOpen((prev) => !prev);
    },
  });

  const [boardExportStatus, setBoardExportStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [copiedActionId, setCopiedActionId] = useState<string | null>(null);

  const maxQuickPins = MAX_STUDIO_QUICK_PINS_BY_DEVICE[device];
  const studioQuickPins = resolveStudioQuickPinsForDevice(settings, device);

  const saveDeviceQuickPins = (nextPins: string[]) => {
    const prevByDevice = settings.studioQuickPinsByDevice ?? {
      mobile: resolveStudioQuickPinsForDevice(settings, 'mobile'),
      tablet: resolveStudioQuickPinsForDevice(settings, 'tablet'),
      desktop: resolveStudioQuickPinsForDevice(settings, 'desktop'),
    };
    updateSettings({
      ...(device === 'desktop' ? { studioQuickPins: nextPins } : {}),
      studioQuickPinsByDevice: {
        ...prevByDevice,
        [device]: nextPins,
      },
    });
  };

  const handleToggleQuickPin = (pinId: string) => {
    const exists = studioQuickPins.includes(pinId);
    const nextPins = exists
      ? studioQuickPins.filter((p) => p !== pinId)
      : studioQuickPins.length < maxQuickPins
        ? [...studioQuickPins, pinId]
        : studioQuickPins;
    saveDeviceQuickPins(nextPins);
  };

  const handleReorderQuickPins = (nextPins: string[]) => {
    saveDeviceQuickPins(nextPins);
  };

  const handleResetQuickPins = () => {
    saveDeviceQuickPins([...DEFAULT_STUDIO_QUICK_PINS_BY_DEVICE[device]]);
  };

  const showCopyFeedback = (ok: boolean, actionId?: string) => {
    setBoardExportStatus(ok ? 'copied' : 'error');
    setCopiedActionId(ok && actionId ? actionId : null);
    window.setTimeout(() => {
      setBoardExportStatus('idle');
      setCopiedActionId(null);
    }, 1800);
  };

  const buildStudioExportSvg = (): string => {
    const activeLastMove = isPositionEditMode ? editPreviewState?.lastMove : lastMoveObj;
    return renderFullBoardToSvg({
      cells: buildFullBoardCellsFromShogi(displayShogi),
      senteHands: displaySenteHands,
      goteHands: displayGoteHands,
      isFlipped,
      showCoordinates,
      lastMove: activeLastMove?.to ?? null,
      caption: `${senteName} vs ${goteName} (${currentPly})`,
    });
  };

  const SPECIAL_KIF_LABELS: Record<string, string> = {
    TORYO: '投了',
    CHUDAN: '中断',
    SENNICHITE: '千日手',
    TIME_UP: '切れ負け',
    ILLEGAL_MOVE: '反則負け',
    JISHOGI: '持将棋',
    KACHI: '入玉勝ち',
    HIKIWAKE: '引き分け',
    TSUMI: '詰み',
    FUZUMI: '不詰',
    MAX_MOVES: '持将棋',
    ERROR: 'エラー',
  };

  const buildKifHeaderLines = (): string[] => {
    const lines: string[] = ['#KIF version=2.0'];
    const header = player.kifu.header ?? {};
    if (!header['手合割']) {
      lines.push('手合割：平手');
    }
    for (const [k, v] of Object.entries(header)) {
      if (v) {
        lines.push(`${k}：${v}`);
      }
    }
    lines.push('手数----指手---------消費時間--');
    return lines;
  };

  const buildCurrentBranchKifText = (maxPly: number): string => {
    const lines = buildKifHeaderLines();
    const state = player.getReadableKifuState();
    const limit = Math.min(maxPly, state.length - 1);
    let prevDest: { file: number; rank: number } | undefined;

    for (let i = 1; i <= limit; i += 1) {
      const step = state[i];
      const m = step?.moveFormat?.move;
      if (m) {
        const moveStr = formatKifMove(
          {
            ply: i,
            color: m.color === 0 ? 'b' : 'w',
            from: m.from ? { file: m.from.x, rank: m.from.y } : undefined,
            to: { file: m.to.x, rank: m.to.y },
            piece: m.piece,
            promote: Boolean(m.promote),
            isDrop: !m.from,
            kifString: step?.kifu ?? '',
            sfenMove: '',
          },
          prevDest
        );
        prevDest = { file: m.to.x, rank: m.to.y };
        lines.push(`${i} ${moveStr}`);
      } else if (step?.moveFormat?.special) {
        const rawSpecial = step.moveFormat.special;
        const localizedSpecial = SPECIAL_KIF_LABELS[rawSpecial.toUpperCase()] ?? rawSpecial;
        lines.push(`${i} ${localizedSpecial}`);
      }
    }

    return lines.join('\n');
  };

  // Serialize entire kifu tree including all variation branches (変化：〇手 blocks)
  const buildFullTreeKifText = (): string => {
    const lines = buildKifHeaderLines();
    const rootMoves = player.kifu.moves ?? [];
    const branchQueue: Array<{
      startPly: number;
      stream: Formats.MoveFormat[];
      prevDest?: { file: number; rank: number };
    }> = [];

    const appendStreamLines = (
      stream: Formats.MoveFormat[],
      startIndex: number,
      basePly: number,
      initialPrevDest?: { file: number; rank: number }
    ) => {
      let prevDest = initialPrevDest;
      for (let idx = startIndex; idx < stream.length; idx += 1) {
        const entry = stream[idx];
        if (!entry) continue;
        const ply = basePly + (idx - startIndex);

        if (entry.forks && entry.forks.length > 0) {
          for (const forkStream of entry.forks) {
            if (Array.isArray(forkStream) && forkStream.length > 0) {
              branchQueue.push({
                startPly: ply,
                stream: forkStream,
                prevDest,
              });
            }
          }
        }

        const m = entry.move;
        if (m) {
          const destX = m.to?.x ?? (m.same ? prevDest?.file : undefined);
          const destY = m.to?.y ?? (m.same ? prevDest?.rank : undefined);
          if (typeof destX === 'number' && typeof destY === 'number') {
            const moveStr = formatKifMove(
              {
                ply,
                color: m.color === 0 ? 'b' : 'w',
                from: m.from ? { file: m.from.x, rank: m.from.y } : undefined,
                to: { file: destX, rank: destY },
                piece: m.piece ?? 'FU',
                promote: Boolean(m.promote),
                isDrop: !m.from,
                kifString: '',
                sfenMove: '',
              },
              prevDest
            );
            prevDest = { file: destX, rank: destY };
            lines.push(`${ply} ${moveStr}`);
          }
        } else if (entry.special) {
          const localizedSpecial =
            SPECIAL_KIF_LABELS[entry.special.toUpperCase()] ?? entry.special;
          lines.push(`${ply} ${localizedSpecial}`);
        }
      }
    };

    appendStreamLines(rootMoves, 1, 1, undefined);

    while (branchQueue.length > 0) {
      const nextBranch = branchQueue.shift();
      if (!nextBranch) break;
      lines.push('');
      lines.push(`変化：${nextBranch.startPly}手`);
      appendStreamLines(nextBranch.stream, 0, nextBranch.startPly, nextBranch.prevDest);
    }

    return lines.join('\n');
  };

  // Last move from game sequence (or quiz opponentLastMove / replay move)
  const currentMove = currentPly >= 0 && currentPly <= player.getMaxTesuu() ? player.getMove(currentPly) : null;
  const lastMoveObj = useMemo(() => {
    if (activeMode === 'SHOGI_TRACE' && traceDeviation) {
      let targetUsi: string | undefined;
      if (!traceDeviation.isComparisonRevealed) {
        targetUsi = traceDeviation.userMoves[traceDeviation.userMoves.length - 1]?.usi;
      } else if (traceDeviation.reviewStepIndex > 0) {
        const idx = traceDeviation.reviewStepIndex - 1;
        if (traceDeviation.reviewRoute === 'pro') {
          targetUsi = traceProMoves[idx]?.usi;
        } else if (traceDeviation.reviewRoute === 'ai') {
          targetUsi = traceDeviation.aiBestLine.moves[idx];
        } else {
          targetUsi = traceDeviation.userMoves[idx]?.usi;
        }
      }
      if (targetUsi) {
        const parsed = parseUsiMove(targetUsi);
        if (parsed) {
          return {
            from: parsed.from ? { x: parsed.from.x, y: parsed.from.y } : undefined,
            to: { x: parsed.to.x, y: parsed.to.y },
          };
        }
      }
    }
    if (activeMode === 'QUIZ' && currentQuizCard) {
      if (quizReplayState?.isActive && quizReplayState.currentIndex > 0) {
        const usi = quizReplayState.moves[quizReplayState.currentIndex - 1];
        if (usi) {
          const parsed = parseUsiMove(usi);
          if (parsed) {
            return {
              from: parsed.from ? { x: parsed.from.x, y: parsed.from.y } : undefined,
              to: { x: parsed.to.x, y: parsed.to.y },
            };
          }
        }
      }
      if (currentQuizCard.opponentLastMove) {
        const om = currentQuizCard.opponentLastMove;
        return {
          from: om.from ? { x: om.from.file, y: om.from.rank } : undefined,
          to: { x: om.to.file, y: om.to.rank },
        };
      }
    }
    if (!currentMove) return null;
    return {
      from: currentMove.from ? { x: currentMove.from.x, y: currentMove.from.y } : undefined,
      to: { x: currentMove.to.x, y: currentMove.to.y },
    };
  }, [currentMove, activeMode, traceDeviation, traceProMoves, currentQuizCard, quizReplayState]);

  // Compute legal target squares for highlighted dots using immutable ShogiBoard logic
  // (Zero mutation on player.shogi - prevents shogi.js unmove from reverting promoted pieces like 馬 to 角)
  const targetSquares: StudioBoardSquare[] = useMemo(() => {
    try {
      const activeBoardShogi =
        activeMode === 'SHOGI_TRACE' && traceDeviationShogi ? traceDeviationShogi : player.shogi;
      const sfen = activeBoardShogi.toSFENString();
      const board = ShogiBoard.fromSfen(sfen);
      const color = activeBoardShogi.turn === 0 ? 'b' : 'w';

      if (selectedSquare) {
        const strictMoves = getStrictLegalMovesForSquare(board, {
          file: selectedSquare.x,
          rank: selectedSquare.y,
        });
        return strictMoves.map((m) => ({ x: m.to.file, y: m.to.rank }));
      }

      if (selectedPieceFromHand) {
        const pieceUpper = KIND_TO_SFEN_BASE[selectedPieceFromHand] ?? selectedPieceFromHand;
        const strictDrops = getStrictLegalDropsForPiece(board, pieceUpper, color);
        return strictDrops.map((d) => ({ x: d.file, y: d.rank }));
      }
    } catch (err) {
      console.warn('Failed computing legal target squares via immutable board:', err);
    }

    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSquare, selectedPieceFromHand, activeMode, traceDeviationShogi, player.shogi, currentPly, version]);

  const assistTurnSource =
    activeMode === 'SHOGI_TRACE' && traceDeviationShogi ? traceDeviationShogi : player.shogi;
  const effectiveAssistViewerColor = resolveAssistViewerColor(assistConfig.perspective, {
    turn: assistTurnSource.turn === 1 ? 1 : 0,
    isMatchActive,
    matchSenteIsHuman: matchSentePlayer === 'human',
    matchGoteIsHuman: matchGotePlayer === 'human',
  });

  const activeThreat =
    !isPositionEditMode && assistConfig.enabled && assistConfig.showOpponentThreat
      ? (threatCache.get(currentSfen) ?? null)
      : null;

  const matchedTacticNotes = useMemo(
    () =>
      activeMode === 'STUDY' &&
      !isMatchActive &&
      !isPositionEditMode &&
      dismissedTacticOverlaySfen !== currentSfen
        ? findMatchingTacticsBySfen(tacticsSfenIndex, currentSfen)
        : [],
    [
      activeMode,
      isMatchActive,
      isPositionEditMode,
      dismissedTacticOverlaySfen,
      tacticsSfenIndex,
      currentSfen,
    ]
  );

  const activeBlunderWarning = (() => {
    if (
      isPositionEditMode ||
      !assistConfig.enabled ||
      !assistConfig.showBlunderWarning ||
      currentPly <= 0 ||
      isVariation ||
      dismissedBlunderSfen === currentSfen ||
      (activeMode !== 'STUDY' && activeMode !== 'AI_MATCH')
    ) {
      return null;
    }
    const prevEval =
      evalHistory.get(currentPly - 1) ?? localEvalHistory.get(currentPly - 1);
    const curEval =
      evalHistory.get(currentPly) ??
      getLocalEvalForSfen(currentPly, currentSfen) ??
      (engine.candidatesSfen === currentSfen ? engine.evaluation : null);
    if (!prevEval || !curEval) return null;
    const moverColor: 0 | 1 = assistTurnSource.turn === 1 ? 0 : 1;
    return classifyBlunder({
      shogi: assistTurnSource,
      sfen: currentSfen,
      ply: currentPly,
      moverColor,
      prevEval,
      curEval,
    });
  })();

  const progressiveBestUsi = (() => {
    if (isPositionEditMode || activeMode !== 'STUDY') return undefined;
    const localEv = getLocalEvalForSfen(currentPly, currentSfen);
    const curEv =
      evalSourceView === 'local'
        ? (localEv ??
            (engine.candidatesSfen === currentSfen ? engine.evaluation : null))
        : (evalHistory.get(currentPly) ??
            localEv ??
            (engine.candidatesSfen === currentSfen ? engine.evaluation : null));
    const candUsi =
      engine.candidatesSfen === currentSfen
        ? (engine.candidates[0]?.usi ??
            engine.currentInfo?.bestMove ??
            engine.currentInfo?.pv?.[0])
        : undefined;
    return curEv?.candidates?.[0]?.usi ?? curEv?.bestMove ?? curEv?.pv?.[0] ?? candUsi;
  })();

  const activeProgressiveHint =
    !isPositionEditMode &&
    activeMode === 'STUDY' &&
    progressiveHintStage > 0 &&
    progressiveBestUsi
      ? buildProgressiveHint(
          progressiveBestUsi,
          assistTurnSource,
          progressiveHintStage as 1 | 2 | 3
        )
      : null;

  const activeEndgameAlerts = (() => {
    if (
      isPositionEditMode ||
      !assistConfig.enabled ||
      !assistConfig.showEndgameAlerts ||
      (activeMode !== 'STUDY' && activeMode !== 'AI_MATCH')
    ) {
      return [];
    }
    const curEval =
      evalHistory.get(currentPly) ??
      getLocalEvalForSfen(currentPly, currentSfen) ??
      (engine.candidatesSfen === currentSfen ? engine.evaluation : null);
    const turnColor: 0 | 1 = assistTurnSource.turn === 1 ? 1 : 0;
    return detectEndgameAlerts({
      turnColor,
      curEval,
      nullMoveEval: threatCache.get(currentSfen)?.evaluation ?? null,
    });
  })();

  // Check if a move forces promotion (pawn/lance at rank 1, knight at ranks 1-2)
  const isMandatoryPromotion = (pieceKind: string, toY: number, color: number): boolean => {
    if (color === 0) {
      if ((pieceKind === 'FU' || pieceKind === 'KY') && toY === 1) return true;
      if (pieceKind === 'KE' && toY <= 2) return true;
    } else {
      if ((pieceKind === 'FU' || pieceKind === 'KY') && toY === 9) return true;
      if (pieceKind === 'KE' && toY >= 8) return true;
    }
    return false;
  };

  // Check if a move is eligible for promotion (only unpromoted pieces can promote)
  const isPromotionEligible = (pieceKind: string, fromY: number, toY: number, color: number): boolean => {
    if (!PROMOTABLE_KINDS.has(pieceKind) || PROMOTED_KINDS.has(pieceKind)) return false;
    if (color === 0) {
      return fromY <= 3 || toY <= 3;
    }
    return fromY >= 7 || toY >= 7;
  };

  // Execute a verified move or fork in Study mode
  const executeStudyMove = (
    from: StudioBoardSquare | undefined,
    to: StudioBoardSquare,
    pieceKind: string,
    promote?: boolean,
    options?: { skipAutoReply?: boolean; fromRemoteP2p?: boolean }
  ) => {
    try {
      const turn = player.shogi.turn;

      // Only keep promote boolean if move was actually promotion-eligible
      // If piece cannot promote or move wasn't in/out of enemy zone, promote MUST be undefined
      // to prevent kifu format from falsely marking "不成" on normal moves
      let finalPromote: boolean | undefined = undefined;
      if (from && isPromotionEligible(pieceKind, from.y, to.y, turn)) {
        finalPromote = Boolean(promote);
      }

      // Validate legality against check (do not allow moves that leave or place King in check)
      if (from) {
        const destPiece = player.shogi.get(to.x, to.y);
        const originalMovingPiece = player.shogi.get(from.x, from.y);
        const originalKind = (originalMovingPiece ? originalMovingPiece.kind : pieceKind) as Formats.Kind;
        player.shogi.move(from.x, from.y, to.x, to.y, finalPromote);
        const stillChecked = player.shogi.isCheck(turn);
        const movedPiece = player.shogi.get(to.x, to.y);
        const wasAutoPromoted = movedPiece ? movedPiece.kind !== originalKind : false;
        player.shogi.unmove(
          from.x,
          from.y,
          to.x,
          to.y,
          Boolean(finalPromote || wasAutoPromoted),
          destPiece ? destPiece.kind : undefined
        );
        // Strictly restore original piece kind to prevent shogi.js unmove side-effects on live board
        const restoredPiece = player.shogi.get(from.x, from.y);
        if (restoredPiece && restoredPiece.kind !== originalKind) {
          restoredPiece.kind = originalKind;
        }
        if (stillChecked) {
          // Illegal: King would remain or end up in check (王手放置 / 自殺手)
          setSelectedSquare(null);
          setSelectedPieceFromHand(null);
          setPendingPromotion(null);
          return;
        }
      } else {
        // Drop validation
        player.shogi.drop(to.x, to.y, pieceKind as Formats.Kind, turn);
        const stillChecked = player.shogi.isCheck(turn);
        player.shogi.undrop(to.x, to.y);
        if (stillChecked) {
          // Illegal drop: King would remain in check
          setSelectedSquare(null);
          setSelectedPieceFromHand(null);
          setPendingPromotion(null);
          return;
        }
      }

      // If current move is a special termination (TORYO, CHUDAN, etc.), step back to the actual last playable position before branching
      const currentMoveFormat = player.getMoveFormat();
      if (currentMoveFormat && currentMoveFormat.special && player.tesuu > 0) {
        player.goto(player.tesuu - 1);
      }

      // If we are creating a new branch/variation, invalidate current ply eval from cache
      const isAlreadyVariation = Boolean(player.forkPointers && player.forkPointers.length > 0);
      if (!isAlreadyVariation) {
        setEvalHistory((prev) => {
          const next = new Map(prev);
          // Remove plies from the branch point onward so they are re-analyzed for the new branch
          for (const k of next.keys()) {
            if (k >= player.tesuu) {
              next.delete(k);
            }
          }
          return next;
        });
      }

      player.inputMove({
        from: from ? { x: from.x, y: from.y } : undefined,
        to: { x: to.x, y: to.y },
        piece: pieceKind,
        promote: finalPromote,
      });
      setCurrentPly(player.tesuu);
      playPieceMoveSound();
      setSelectedSquare(null);
      setSelectedPieceFromHand(null);
      setPendingPromotion(null);
      setHintHighlightMove(null); // Clear hint highlight on move

      // If in active match, track played moves for the match record
      if (isMatchActive) {
        if (p2pSessionRef.current && !options?.fromRemoteP2p) {
          const playedRaw = player.kifu.moves[player.tesuu]?.move as JkfMoveData | undefined;
          const playedUsi = playedRaw ? jkfMoveToUsi(playedRaw) : undefined;
          if (playedUsi) {
            p2pSessionRef.current.connection.send({
              kind: 'move',
              usi: playedUsi,
              ply: player.tesuu,
            });
          }
        }
        const readableMove = player.getReadableKifu(player.tesuu);
        setMatchMovesList((prev) => [...prev, { ply: player.tesuu, moveText: readableMove }]);
        
        applyFischerIncrement(turn as 0 | 1);
        if (clockSwitchMode === 'manual') {
          const moverParticipant = turn === 0 ? matchSentePlayer : matchGotePlayer;
          if (moverParticipant === 'human') {
            // Human just moved -> human must press clock to pass turn
            setIsWaitingClockPress(true);
          } else {
            // AI just moved -> AI automatically hits the clock switch instantly!
            setIsWaitingClockPress(false);
          }
        } else {
          setIsWaitingClockPress(false);
        }

        // Append current SFEN to match history and check Sanyata (千日手) / Impasse (持将棋)
        const newSfen = player.shogi.toSFENString();
        const updatedSfenList = [...matchSfenHistory, newSfen];
        setMatchSfenHistory(updatedSfenList);

        // 1. Check 千日手 (Sanyata - 4 repetitions)
        const sanyataResult = checkSanyataRepetition(updatedSfenList);
        if (sanyataResult.isSanyata) {
          handleFinishMatch('sanyata_draw');
          return;
        }

        // 2. Check 入玉 & 持将棋 (Impasse & King Entering)
        const impasseResult = calculateImpassePoints(player.shogi, senteHands, goteHands);
        if (impasseResult.isImpasseReached) {
          if (impasseResult.impasseWinner === 'draw') {
            handleFinishMatch('impasse_draw');
            return;
          } else if (impasseResult.impasseWinner === 'sente') {
            handleFinishMatch(matchPlayerSide === 0 ? 'impasse_win' : 'impasse_lose');
            return;
          } else if (impasseResult.impasseWinner === 'gote') {
            handleFinishMatch(matchPlayerSide === 1 ? 'impasse_win' : 'impasse_lose');
            return;
          }
        }

        // Check if next turn player is in checkmate
        const nextTurn = player.shogi.turn;
        if (player.shogi.isCheck(nextTurn)) {
          const canEscape = hasAnyLegalMoves(player.shogi);
          if (!canEscape) {
            // Next turn has no legal moves -> Checkmate!
            if (nextTurn === matchPlayerSide) {
              // Player got mated -> Loss!
              handleFinishMatch('mate_lose');
            } else {
              // AI got mated -> Player Win!
              handleFinishMatch('mate_win');
            }
          }
        }
      }

      bumpVersion();

      if (
        !options?.skipAutoReply &&
        activeMode === 'STUDY' &&
        !isMatchActive &&
        !isPositionEditMode &&
        studyAutoReplySide !== 'off'
      ) {
        const aiTurn = studyAutoReplySide === 'sente' ? 0 : 1;
        if (player.shogi.turn === aiTurn && hasAnyLegalMoves(player.shogi)) {
          void triggerStudyAutoReply(
            player.tesuu,
            player.forkPointers ? [...player.forkPointers] : []
          );
        }
      }
    } catch (err) {
      console.warn('executeStudyMove failed:', err);
      // Resync live board state with player.tesuu so board and LeftTreePane never drift
      try {
        if (player.forkPointers && player.forkPointers.length > 0) {
          player.goto(player.tesuu, player.forkPointers);
        } else {
          player.goto(player.tesuu);
        }
        bumpVersion();
      } catch {
        // Ignore resync error
      }
      setSelectedSquare(null);
      setSelectedPieceFromHand(null);
      setPendingPromotion(null);
    }
  };

  // Sync latest handlers into the P2P DataChannel message ref (#33)
  p2pOnMessageRef.current = (msg: P2pMatchMessage) => {
    const activeSess = p2pSessionRef.current;
    if (!activeSess) return;

    if (msg.kind === 'move') {
      if (!isMatchActive || matchResult !== null) return;
      if (player.shogi.turn === activeSess.mySide) return;
      const parsed = parseUsiMove(msg.usi, player.shogi);
      if (!parsed) return;
      executeStudyMove(parsed.from, parsed.to, parsed.piece, parsed.promote, {
        skipAutoReply: true,
        fromRemoteP2p: true,
      });
      return;
    }

    if (msg.kind === 'resign') {
      if (isMatchActive && matchResult === null) {
        handleFinishMatch('resign_win');
      }
      return;
    }

    if (msg.kind === 'undo_request') {
      if (isMatchActive && matchResult === null && activeSess.rules.allowUndo) {
        setP2pPendingUndoPly(msg.ply);
      }
      return;
    }

    if (msg.kind === 'undo_response') {
      if (msg.accepted && player.tesuu > 0) {
        player.backward();
        setCurrentPly(player.tesuu);
        bumpVersion();
      }
      return;
    }

    if (msg.kind === 'rematch_request') {
      activeSess.connection.send({ kind: 'rematch_accept' });
      startFreshP2pGame(activeSess);
      return;
    }

    if (msg.kind === 'rematch_accept') {
      startFreshP2pGame(activeSess);
    }
  };

  // Trigger automatic AI opponent reply in Study mode (builds opening branches cleanly)
  const triggerStudyAutoReply = async (
    parentPly: number,
    parentForkPointers: ForkPointer[]
  ) => {
    if (
      activeMode !== 'STUDY' ||
      isPositionEditMode ||
      isMatchActive ||
      batchProgress ||
      studyAutoReplySide === 'off'
    ) {
      return;
    }

    const expectedTurn = studyAutoReplySide === 'sente' ? 0 : 1;
    if (player.shogi.turn !== expectedTurn || !hasAnyLegalMoves(player.shogi)) {
      return;
    }

    const reqId = ++studyAutoReplyReqIdRef.current;
    const parentSfen = player.shogi.toSFENString();
    const preReplyShogi = new Shogi();
    try {
      preReplyShogi.initializeFromSFENString(parentSfen);
    } catch {
      return;
    }

    isStudyAutoReplyingRef.current = true;
    setIsStudyAutoReplying(true);
    try {
      if (engine.isSearching) {
        engine.stop();
      }
      engine.setOption('MultiPV', 3);
      const replyDepth = Math.min(Math.max(8, settings.defaultAnalysisDepth), 12);
      const res = await engine.searchPosition(parentSfen, undefined, {
        depth: replyDepth,
        movetime: 1000,
      });
      if (studyAutoReplyReqIdRef.current !== reqId) return;

      const rawCandidates =
        res.evaluation?.candidates && res.evaluation.candidates.length > 0
          ? res.evaluation.candidates
          : res.bestMove && res.bestMove !== 'resign' && res.bestMove !== 'win'
            ? [
                {
                  multipv: 1,
                  usi: res.bestMove,
                  scoreCp: res.evaluation?.scoreCp ?? 0,
                },
              ]
            : [];

      const candidates: StudyAutoReplyCandidate[] = [];
      for (const c of rawCandidates.slice(0, 3)) {
        if (!c.usi || c.usi === 'resign' || c.usi === 'win') continue;
        candidates.push({
          rank: c.multipv || candidates.length + 1,
          usi: c.usi,
          label: formatUsiToJapanese(c.usi, expectedTurn, preReplyShogi),
          scoreCp: c.scoreCp,
        });
      }

      const topCandidate = candidates[0];
      if (!topCandidate) return;

      const topUsi = topCandidate.usi;
      if (parentForkPointers.length > 0) {
        player.goto(parentPly, parentForkPointers);
      } else {
        player.goto(parentPly);
      }
      const parsed = parseUsiMove(topUsi, player.shogi);
      if (!parsed) return;

      executeStudyMove(parsed.from, parsed.to, parsed.piece, parsed.promote, {
        skipAutoReply: true,
      });
      setLastStudyAutoReply({
        parentPly,
        parentForkPointers,
        parentSfen,
        appliedUsi: topUsi,
        candidates,
      });
    } catch (err) {
      console.warn('Study AI auto-reply failed:', err);
    } finally {
      if (studyAutoReplyReqIdRef.current === reqId) {
        isStudyAutoReplyingRef.current = false;
        setIsStudyAutoReplying(false);
      }
    }
  };

  // Switch/add an alternative MultiPV candidate branch at the last AI auto-reply ply
  const handleBranchStudyAutoReplyCandidate = (usi: string) => {
    if (!lastStudyAutoReply || isStudyAutoReplying) return;
    try {
      const { parentPly, parentForkPointers } = lastStudyAutoReply;
      if (parentForkPointers.length > 0) {
        player.goto(parentPly, parentForkPointers);
      } else {
        player.goto(parentPly);
      }
      const parsed = parseUsiMove(usi, player.shogi);
      if (!parsed) return;
      executeStudyMove(parsed.from, parsed.to, parsed.piece, parsed.promote, {
        skipAutoReply: true,
      });
      setLastStudyAutoReply((prev) => (prev ? { ...prev, appliedUsi: usi } : null));
    } catch (err) {
      console.warn('Failed to branch alternative AI candidate in Study:', err);
    }
  };

  // Execute quiz attempt (from board interaction or choice button)
  const executeQuizAttempt = (
    usi: string,
    from?: StudioBoardSquare,
    to?: StudioBoardSquare,
    pieceKind?: string,
    promote?: boolean
  ) => {
    if (!currentQuizCard) return;

    const normalizedUsi = usi.trim().toLowerCase();
    const isBest =
      normalizedUsi === currentQuizCard.bestMove.toLowerCase() ||
      (currentQuizCard.choices &&
        currentQuizCard.choices.some((c) => c.isCorrect && c.usi.toLowerCase() === normalizedUsi));

    const choiceMatch = currentQuizCard.choices?.find(
      (c) => c.usi.toLowerCase() === normalizedUsi
    );

    const turnColor: 0 | 1 = currentQuizCard.sideToMove === 'w' ? 1 : 0;
    // Format move against base player before executing move
    const basePlayer = createQuizBasePlayer(currentQuizCard);
    const formattedPlayed = formatUsiToJapanese(usi, turnColor, basePlayer.shogi);
    setQuizLastPlayedMove(formattedPlayed);

    if (isBest) {
      setQuizVerdict('best');
      setQuizEvalLossCp(0);
      setIsAnswerRevealed(true);
      trackEvent('quiz_answer', { verdict: 'best' });
    } else if (choiceMatch && choiceMatch.scoreDelta !== undefined) {
      const matchLoss = Math.abs(choiceMatch.scoreDelta);
      if (matchLoss <= 150) {
        setQuizVerdict('acceptable');
        setIsAnswerRevealed(true);
        trackEvent('quiz_answer', { verdict: 'acceptable' });
      } else {
        setQuizVerdict('wrong');
        trackEvent('quiz_answer', { verdict: 'wrong' });
        // Do NOT reveal answer yet for wrong moves to allow user to retry!
      }
      setQuizEvalLossCp(matchLoss);
    } else {
      // Dynamic engine evaluation for custom/unknown board moves
      setQuizVerdict('wrong');
      setQuizEvalLossCp(300);
      trackEvent('quiz_answer', { verdict: 'wrong' });

      // Async: query active engine for dynamic real-time evaluation of custom move
      const baseSfen = currentQuizCard.startSfen || player.shogi.toSFENString();
      engine.searchPosition(baseSfen, [usi], { depth: 10 }).then((res) => {
        if (res && res.evaluation && res.evaluation.scoreCp !== undefined) {
          const evalDiff = currentQuizCard.sideToMove === 'b'
            ? currentQuizCard.scoreCpBefore - res.evaluation.scoreCp
            : res.evaluation.scoreCp - currentQuizCard.scoreCpBefore;
          const dynamicLoss = Math.round(Math.max(0, evalDiff));
          setQuizEvalLossCp(dynamicLoss);
          if (dynamicLoss === 0) {
            setQuizVerdict('best');
            setIsAnswerRevealed(true);
          } else if (dynamicLoss <= 150) {
            setQuizVerdict('acceptable');
            setIsAnswerRevealed(true);
          }
        }
      }).catch((err) => {
        console.warn('Dynamic quiz move eval error:', err);
      });
    }

    // Play move onto board if coordinates provided

    // Play move onto board if coordinates provided
    if (to && pieceKind) {
      executeStudyMove(from, to, pieceKind, promote);
    } else {
      // Parse USI and play onto board
      const parsed = parseUsiMove(usi, player.shogi);
      if (parsed) {
        executeStudyMove(parsed.from, parsed.to, parsed.piece, parsed.promote);
      }
    }
  };

  // Format a sequence of USI moves starting from an arbitrary SFEN into readable Japanese labels
  const formatUsiSequenceToLabels = (
    startSfen: string,
    usiMoves: string[],
    maxMoves = 6
  ): string[] => {
    const labels: string[] = [];
    try {
      const tempShogi = new Shogi();
      tempShogi.initializeFromSFENString(startSfen);
      for (const usi of usiMoves.slice(0, maxMoves)) {
        const parsed = parseUsiMove(usi, tempShogi);
        if (!parsed) break;
        const turn = tempShogi.turn as 0 | 1;
        labels.push(formatUsiToJapanese(usi, turn, tempShogi));
        if (parsed.from) {
          tempShogi.move(parsed.from.x, parsed.from.y, parsed.to.x, parsed.to.y, parsed.promote);
        } else {
          tempShogi.drop(parsed.to.x, parsed.to.y, parsed.piece as Formats.Kind, turn);
        }
      }
    } catch {
      // Stop cleanly on parse/move edge cases
    }
    return labels;
  };

  // Validate legality (not leaving King in check) and apply a move on a standalone Shogi instance
  const tryApplyMoveOnShogi = (
    shogiInstance: Shogi,
    from: StudioBoardSquare | undefined,
    to: StudioBoardSquare,
    pieceKind: string,
    promote?: boolean
  ): { usi: string; label: string; finalPromote: boolean | undefined; sfenAfter: string } | null => {
    const turn = shogiInstance.turn as 0 | 1;
    let finalPromote: boolean | undefined = undefined;
    if (from && isPromotionEligible(pieceKind, from.y, to.y, turn)) {
      finalPromote = Boolean(promote);
    }
    const usi = toUsi(from, to, pieceKind, Boolean(finalPromote));
    const label = formatUsiToJapanese(usi, turn, shogiInstance);
    try {
      if (from) {
        shogiInstance.move(from.x, from.y, to.x, to.y, finalPromote);
      } else {
        shogiInstance.drop(to.x, to.y, pieceKind as Formats.Kind, turn);
      }
      if (shogiInstance.isCheck(turn)) {
        return null;
      }
      return {
        usi,
        label,
        finalPromote,
        sfenAfter: shogiInstance.toSFENString(),
      };
    } catch {
      return null;
    }
  };

  // Run AI opponent reply and optional anchor AI best line sequentially for Interactive Trace
  const runTraceAiReply = async (
    reqId: number,
    anchorSfen: string,
    sfenAfterUserMove: string,
    needsAnchorBestLine: boolean
  ) => {
    const replyDepth = Math.min(Math.max(6, settings.defaultAnalysisDepth), 10);
    try {
      const afterUserShogi = new Shogi();
      afterUserShogi.initializeFromSFENString(sfenAfterUserMove);
      const afterUserHasMoves = hasAnyLegalMoves(afterUserShogi);

      if (!afterUserHasMoves) {
        const terminalCp = afterUserShogi.turn === 1 ? 30000 : -30000;
        if (traceAiReqIdRef.current !== reqId) return;
        setTraceDeviation((prev) => {
          if (!prev) return null;
          const updatedMoves = prev.userMoves.map((m, idx) =>
            idx === prev.userMoves.length - 1 ? { ...m, scoreCp: terminalCp } : m
          );
          return { ...prev, userMoves: updatedMoves, isAiThinking: false };
        });
      } else {
        engine.setOption('MultiPV', 1);
        const userPosRes = await engine.searchPosition(sfenAfterUserMove, undefined, {
          depth: replyDepth,
          movetime: 900,
        });
        if (traceAiReqIdRef.current !== reqId) return;

        const userEvalCp = userPosRes.evaluation?.scoreCp ?? null;
        let aiReplyItem: TraceDeviationMove | null = null;
        let sfenAfterAi = sfenAfterUserMove;

        if (
          userPosRes.bestMove &&
          userPosRes.bestMove !== 'resign' &&
          userPosRes.bestMove !== 'win'
        ) {
          const parsedAi = parseUsiMove(userPosRes.bestMove, afterUserShogi);
          if (parsedAi) {
            const appliedAi = tryApplyMoveOnShogi(
              afterUserShogi,
              parsedAi.from ? { x: parsedAi.from.x, y: parsedAi.from.y } : undefined,
              parsedAi.to,
              parsedAi.piece,
              parsedAi.promote
            );
            if (appliedAi) {
              sfenAfterAi = appliedAi.sfenAfter;
              let aiEvalCp: number | null = userEvalCp;
              if (hasAnyLegalMoves(afterUserShogi)) {
                const afterAiRes = await engine.searchPosition(sfenAfterAi, undefined, {
                  depth: Math.min(8, replyDepth),
                  movetime: 550,
                });
                if (traceAiReqIdRef.current !== reqId) return;
                if (afterAiRes.evaluation?.scoreCp !== undefined) {
                  aiEvalCp = afterAiRes.evaluation.scoreCp;
                }
              } else {
                aiEvalCp = afterUserShogi.turn === 1 ? 30000 : -30000;
              }
              aiReplyItem = {
                usi: appliedAi.usi,
                label: appliedAi.label,
                by: 'ai',
                scoreCp: aiEvalCp,
                sfenAfter: sfenAfterAi,
              };
            }
          }
        }

        if (traceAiReqIdRef.current !== reqId) return;
        setTraceDeviation((prev) => {
          if (!prev) return null;
          const updatedMoves = prev.userMoves.map((m, idx) =>
            idx === prev.userMoves.length - 1 ? { ...m, scoreCp: userEvalCp } : m
          );
          if (aiReplyItem) {
            updatedMoves.push(aiReplyItem);
          }
          return {
            ...prev,
            currentSfen: sfenAfterAi,
            userMoves: updatedMoves,
            reviewStepIndex: prev.isComparisonRevealed ? prev.reviewStepIndex : updatedMoves.length,
            isAiThinking: false,
          };
        });
        if (aiReplyItem) {
          playPieceMoveSound();
        }
      }

      if (needsAnchorBestLine && traceAiReqIdRef.current === reqId) {
        engine.setOption('MultiPV', 1);
        const anchorRes = await engine.searchPosition(anchorSfen, undefined, {
          depth: replyDepth,
          movetime: 900,
        });
        if (traceAiReqIdRef.current !== reqId) return;
        const pvMoves =
          anchorRes.evaluation?.pv && anchorRes.evaluation.pv.length > 0
            ? anchorRes.evaluation.pv.slice(0, 6)
            : anchorRes.bestMove &&
                anchorRes.bestMove !== 'resign' &&
                anchorRes.bestMove !== 'win'
              ? [anchorRes.bestMove]
              : [];
        const pvLabels = formatUsiSequenceToLabels(anchorSfen, pvMoves, 6);
        const anchorCp = anchorRes.evaluation?.scoreCp ?? null;
        setTraceDeviation((prev) =>
          prev
            ? {
                ...prev,
                anchorEvalCp: prev.anchorEvalCp ?? anchorCp,
                aiBestLine: {
                  moves: pvMoves,
                  labels: pvLabels,
                  scoreCp: anchorCp,
                  isLoading: false,
                },
              }
            : null
        );
      }
    } catch (err) {
      console.warn('Interactive Trace AI search error:', err);
      if (traceAiReqIdRef.current !== reqId) return;
      setTraceDeviation((prev) =>
        prev
          ? {
              ...prev,
              isAiThinking: false,
              aiBestLine: { ...prev.aiBestLine, isLoading: false },
            }
          : null
      );
      setTraceFeedback(t('studio.trace.ai_error_toast'));
    }
  };

  // Reveal 3-route comparison on demand after playing variation moves (extending AI Best Line to ~7 moves)
  const handleRevealTraceComparison = async () => {
    if (!traceDeviation || traceDeviation.isAiThinking) return;
    const TARGET_AI_LINE_PLIES = 7;
    const needsAiLineRollout =
      traceDeviation.aiBestLine.moves.length < 6 && !traceDeviation.aiBestLine.isLoading;
    const anchorSfen = traceDeviation.anchorSfen;
    const reqId = ++traceAiReqIdRef.current;

    setTraceDeviation((prev) =>
      prev
        ? {
            ...prev,
            isComparisonRevealed: true,
            reviewRoute: 'user',
            reviewStepIndex: 0,
            aiBestLine: needsAiLineRollout
              ? { ...prev.aiBestLine, isLoading: true }
              : prev.aiBestLine,
          }
        : null
    );

    if (!needsAiLineRollout) return;

    const replyDepth = Math.min(Math.max(6, settings.defaultAnalysisDepth), 10);
    try {
      engine.setOption('MultiPV', 1);
      let seedMoves = [...traceDeviation.aiBestLine.moves];
      let anchorCp: number | null =
        traceDeviation.anchorEvalCp ?? traceDeviation.aiBestLine.scoreCp;

      if (seedMoves.length === 0) {
        const anchorRes = await engine.searchPosition(anchorSfen, undefined, {
          depth: replyDepth,
          movetime: 900,
        });
        if (traceAiReqIdRef.current !== reqId) return;
        seedMoves =
          anchorRes.evaluation?.pv && anchorRes.evaluation.pv.length > 0
            ? anchorRes.evaluation.pv.slice(0, TARGET_AI_LINE_PLIES)
            : anchorRes.bestMove &&
                anchorRes.bestMove !== 'resign' &&
                anchorRes.bestMove !== 'win'
              ? [anchorRes.bestMove]
              : [];
        if (anchorRes.evaluation?.scoreCp !== undefined) {
          anchorCp = anchorRes.evaluation.scoreCp;
        }
      }

      // Replay seed moves on a standalone Shogi instance and roll out up to TARGET_AI_LINE_PLIES
      const rolloutShogi = new Shogi();
      rolloutShogi.initializeFromSFENString(anchorSfen);
      const collectedMoves: string[] = [];

      const applyUsiStep = (usi: string): boolean => {
        if (!usi || usi === 'resign' || usi === 'win') return false;
        const parsed = parseUsiMove(usi, rolloutShogi);
        if (!parsed) return false;
        const applied = tryApplyMoveOnShogi(
          rolloutShogi,
          parsed.from ? { x: parsed.from.x, y: parsed.from.y } : undefined,
          parsed.to,
          parsed.piece,
          parsed.promote
        );
        if (!applied) return false;
        collectedMoves.push(applied.usi);
        return true;
      };

      for (const usi of seedMoves) {
        if (collectedMoves.length >= TARGET_AI_LINE_PLIES) break;
        if (!applyUsiStep(usi)) break;
      }

      while (
        collectedMoves.length < TARGET_AI_LINE_PLIES &&
        traceAiReqIdRef.current === reqId &&
        hasAnyLegalMoves(rolloutShogi)
      ) {
        const stepRes = await engine.searchPosition(rolloutShogi.toSFENString(), undefined, {
          depth: Math.min(8, replyDepth),
          movetime: 400,
        });
        if (traceAiReqIdRef.current !== reqId) return;
        const stepCandidates =
          stepRes.evaluation?.pv && stepRes.evaluation.pv.length > 0
            ? stepRes.evaluation.pv
            : stepRes.bestMove
              ? [stepRes.bestMove]
              : [];
        let advanced = 0;
        for (const cand of stepCandidates) {
          if (collectedMoves.length >= TARGET_AI_LINE_PLIES) break;
          if (!applyUsiStep(cand)) break;
          advanced += 1;
        }
        if (advanced === 0) break;
      }

      if (traceAiReqIdRef.current !== reqId) return;
      const pvLabels = formatUsiSequenceToLabels(anchorSfen, collectedMoves, TARGET_AI_LINE_PLIES);
      setTraceDeviation((prev) =>
        prev
          ? {
              ...prev,
              anchorEvalCp: prev.anchorEvalCp ?? anchorCp,
              aiBestLine: {
                moves: collectedMoves,
                labels: pvLabels,
                scoreCp: anchorCp,
                isLoading: false,
              },
            }
          : null
      );
    } catch (err) {
      console.warn('Failed to analyze anchor AI best line:', err);
      if (traceAiReqIdRef.current !== reqId) return;
      setTraceDeviation((prev) =>
        prev
          ? {
              ...prev,
              aiBestLine: { ...prev.aiBestLine, isLoading: false },
            }
          : null
      );
    }
  };

  // Save either the user's variation or AI's recommended line as a branch at the anchor ply
  const handleSaveTraceLineAsBranch = (usiMoves: string[], kind: 'user' | 'ai') => {
    if (!traceDeviation || usiMoves.length === 0) return;
    try {
      const { anchorPly, anchorForkPointers } = traceDeviation;
      if (anchorForkPointers.length > 0) {
        player.goto(anchorPly, anchorForkPointers);
      } else {
        player.goto(anchorPly);
      }

      let appliedCount = 0;
      for (const usi of usiMoves) {
        const parsed = parseUsiMove(usi, player.shogi);
        if (!parsed) break;
        player.inputMove({
          from: parsed.from ? { x: parsed.from.x, y: parsed.from.y } : undefined,
          to: parsed.to,
          piece: parsed.piece,
          promote: parsed.promote,
        });
        appliedCount += 1;
      }

      // Return player pointer to the anchor position while keeping the newly added fork in tree
      if (anchorForkPointers.length > 0) {
        player.goto(anchorPly, anchorForkPointers);
      } else {
        player.goto(anchorPly);
      }
      setCurrentPly(player.tesuu);
      setTraceBranchesAddedCount((c) => c + 1);
      setTraceDeviation((prev) =>
        prev
          ? {
              ...prev,
              savedMyLine: kind === 'user' ? true : prev.savedMyLine,
              savedAiLine: kind === 'ai' ? true : prev.savedAiLine,
            }
          : null
      );
      setPositionSaveToast(t('studio.trace.branch_added_toast', { count: appliedCount }));
      window.setTimeout(() => setPositionSaveToast(null), 3000);
      bumpVersion();
    } catch (err) {
      console.warn('Failed to save trace variation branch:', err);
    }
  };

  // Save AI refutation line from blunder warning banner as a new branch at current ply
  const handleSaveBlunderRefutationAsBranch = (usiMoves: string[]) => {
    if (usiMoves.length === 0) return;
    try {
      const anchorPly = player.tesuu;
      const anchorForkPointers = player.forkPointers ? [...player.forkPointers] : [];
      for (const usi of usiMoves) {
        const parsed = parseUsiMove(usi, player.shogi);
        if (!parsed) break;
        player.inputMove({
          from: parsed.from ? { x: parsed.from.x, y: parsed.from.y } : undefined,
          to: parsed.to,
          piece: parsed.piece,
          promote: parsed.promote,
        });
      }
      if (anchorForkPointers.length > 0) {
        player.goto(anchorPly, anchorForkPointers);
      } else {
        player.goto(anchorPly);
      }
      setCurrentPly(player.tesuu);
      bumpVersion();
      setSavedBlunderBranchSfen(currentSfen);
    } catch (err) {
      console.warn('Failed to save blunder refutation as branch:', err);
    }
  };

  // Execute a legal move in SHOGI_TRACE (mainline match OR start/continue interactive variation with AI reply)
  const executeTraceMove = (
    from: StudioBoardSquare | undefined,
    to: StudioBoardSquare,
    pieceKind: string,
    promote?: boolean
  ) => {
    if (traceDeviation) {
      if (traceDeviation.isAiThinking) return;
      if (
        traceDeviation.isComparisonRevealed &&
        (traceDeviation.reviewRoute !== 'user' ||
          traceDeviation.reviewStepIndex < traceDeviation.userMoves.length)
      ) {
        return;
      }
      const workingShogi = new Shogi();
      workingShogi.initializeFromSFENString(traceDeviation.currentSfen);
      const applied = tryApplyMoveOnShogi(workingShogi, from, to, pieceKind, promote);
      setSelectedSquare(null);
      setSelectedPieceFromHand(null);
      setPendingPromotion(null);
      if (!applied) return;

      const reqId = ++traceAiReqIdRef.current;
      const needsAnchorBestLine =
        traceDeviation.isComparisonRevealed &&
        traceDeviation.aiBestLine.moves.length === 0 &&
        !traceDeviation.aiBestLine.isLoading;
      setTraceDeviation((prev) => {
        if (!prev) return null;
        const nextMoves = [
          ...prev.userMoves,
          {
            usi: applied.usi,
            label: applied.label,
            by: 'user' as const,
            scoreCp: null,
            sfenAfter: applied.sfenAfter,
          },
        ];
        return {
          ...prev,
          currentSfen: applied.sfenAfter,
          userMoves: nextMoves,
          reviewStepIndex: nextMoves.length,
          isAiThinking: true,
          savedMyLine: false,
        };
      });
      playPieceMoveSound();
      void runTraceAiReply(
        reqId,
        traceDeviation.anchorSfen,
        applied.sfenAfter,
        needsAnchorBestLine
      );
      return;
    }

    // At mainline anchor: check if move matches next pro mainline move
    const nextMove = player.getMove(currentPly + 1);
    const matchesMainline = Boolean(
      nextMove &&
        (from
          ? nextMove.from &&
            nextMove.from.x === from.x &&
            nextMove.from.y === from.y &&
            nextMove.to.x === to.x &&
            nextMove.to.y === to.y &&
            Boolean(nextMove.promote) === Boolean(promote)
          : !nextMove.from &&
            nextMove.piece === pieceKind &&
            nextMove.to.x === to.x &&
            nextMove.to.y === to.y)
    );

    if (matchesMainline) {
      setTraceStats((prev) => ({ ...prev, exact: prev.exact + 1 }));
      goToPly(currentPly + 1);
      setTraceFeedback(t('studio.trace.correct'));
      return;
    }

    // Legal non-mainline move: launch variation exploration + AI opponent reply
    const anchorSfen = player.shogi.toSFENString();
    const anchorShogi = new Shogi();
    anchorShogi.initializeFromSFENString(anchorSfen);
    const applied = tryApplyMoveOnShogi(anchorShogi, from, to, pieceKind, promote);
    setSelectedSquare(null);
    setSelectedPieceFromHand(null);
    setPendingPromotion(null);
    if (!applied) return;

    const existingAnchorEval = evalHistory.get(currentPly) ?? localEvalHistory.get(currentPly);
    const cachedBestMoves =
      existingAnchorEval?.pv && existingAnchorEval.pv.length > 0
        ? existingAnchorEval.pv.slice(0, 8)
        : existingAnchorEval?.bestMove &&
            existingAnchorEval.bestMove !== 'resign' &&
            existingAnchorEval.bestMove !== 'win'
          ? [existingAnchorEval.bestMove]
          : [];
    const cachedBestLabels =
      cachedBestMoves.length > 0
        ? formatUsiSequenceToLabels(anchorSfen, cachedBestMoves, 8)
        : [];

    const reqId = ++traceAiReqIdRef.current;
    setTraceExploredCount((c) => c + 1);
    setTraceStats((prev) => ({ ...prev, near: prev.near + 1 }));
    setTraceFeedback(null);
    setTraceDeviation({
      anchorPly: currentPly,
      anchorForkPointers: player.forkPointers ? [...player.forkPointers] : [],
      anchorSfen,
      anchorEvalCp: existingAnchorEval?.scoreCp ?? null,
      currentSfen: applied.sfenAfter,
      userMoves: [
        {
          usi: applied.usi,
          label: applied.label,
          by: 'user',
          scoreCp: null,
          sfenAfter: applied.sfenAfter,
        },
      ],
      aiBestLine: {
        moves: cachedBestMoves,
        labels: cachedBestLabels,
        scoreCp: existingAnchorEval?.scoreCp ?? null,
        isLoading: false,
      },
      isAiThinking: true,
      savedMyLine: false,
      savedAiLine: false,
      isComparisonRevealed: false,
      reviewRoute: 'user',
      reviewStepIndex: 1,
    });
    playPieceMoveSound();
    void runTraceAiReply(reqId, anchorSfen, applied.sfenAfter, false);
  };

  // Handle square clicks for board interaction (Study / Trace / Quiz / Match)
  const handleSquareClick = (square: StudioBoardSquare) => {
    if (isPositionEditMode) {
      handleEditSquareClick(square);
      return;
    }

    if (pendingPromotion) return; // Wait for promotion confirmation

    // In AI Match mode, strictly disable clicking when it is AI's turn or match ended
    if (isMatchActive) {
      if (matchResult !== null) return;
      const turn = player.shogi.turn;
      const participant = turn === 0 ? matchSentePlayer : matchGotePlayer;
      if (participant !== 'human') return; // Locked while AI is thinking!
      if (p2pSession && turn !== p2pSession.mySide) return; // Wait for remote peer move!
      // In manual clock switch mode, player cannot make next move until the clock has been pressed
      if (clockSwitchMode === 'manual' && isWaitingClockPress) return;
    }

    // MODE: Interactive Shogi Trace (Mainline match OR variation with AI reply)
    if (activeMode === 'SHOGI_TRACE') {
      if (traceDeviation?.isAiThinking) return;
      const activeBoardShogi = traceDeviationShogi ?? player.shogi;

      if (selectedPieceFromHand) {
        const isLegal = targetSquares.some((sq) => sq.x === square.x && sq.y === square.y);
        if (isLegal) {
          executeTraceMove(undefined, square, selectedPieceFromHand, false);
        } else {
          setSelectedPieceFromHand(null);
        }
        return;
      }

      if (selectedSquare) {
        if (selectedSquare.x === square.x && selectedSquare.y === square.y) {
          setSelectedSquare(null);
          return;
        }

        const isLegal = targetSquares.some((sq) => sq.x === square.x && sq.y === square.y);
        if (!isLegal) {
          const nextPiece = activeBoardShogi.get(square.x, square.y);
          if (nextPiece && nextPiece.color === activeBoardShogi.turn) {
            setSelectedSquare(square);
          } else {
            setSelectedSquare(null);
          }
          return;
        }

        const movingPiece = activeBoardShogi.get(selectedSquare.x, selectedSquare.y);
        if (!movingPiece) {
          setSelectedSquare(null);
          return;
        }

        if (isMandatoryPromotion(movingPiece.kind, square.y, movingPiece.color)) {
          executeTraceMove(selectedSquare, square, movingPiece.kind, true);
          return;
        }

        if (isPromotionEligible(movingPiece.kind, selectedSquare.y, square.y, movingPiece.color)) {
          setPendingPromotion({
            from: selectedSquare,
            to: square,
            pieceKind: movingPiece.kind,
          });
          return;
        }

        executeTraceMove(selectedSquare, square, movingPiece.kind, undefined);
        return;
      }

      const piece = activeBoardShogi.get(square.x, square.y);
      if (piece && piece.color === activeBoardShogi.turn) {
        setSelectedSquare(square);
        setSelectedPieceFromHand(null);
      }
      return;
    }

    // MODE: In-Studio Tactical Quiz Solving
    if (activeMode === 'QUIZ') {
      if (!currentQuizCard) return;

      // Handle drop from hand in Quiz mode
      if (selectedPieceFromHand) {
        const isLegal = targetSquares.some((sq) => sq.x === square.x && sq.y === square.y);
        if (isLegal) {
          const moveUsi = toUsi(undefined, square, selectedPieceFromHand, false);
          executeQuizAttempt(moveUsi, undefined, square, selectedPieceFromHand, false);
        }
        setSelectedPieceFromHand(null);
        return;
      }

      // Handle piece move from board in Quiz mode
      if (selectedSquare) {
        if (selectedSquare.x === square.x && selectedSquare.y === square.y) {
          setSelectedSquare(null);
          return;
        }

        const isLegal = targetSquares.some((sq) => sq.x === square.x && sq.y === square.y);
        if (!isLegal) {
          const nextPiece = player.shogi.get(square.x, square.y);
          if (nextPiece && nextPiece.color === player.shogi.turn) {
            setSelectedSquare(square);
          } else {
            setSelectedSquare(null);
          }
          return;
        }

        const movingPiece = player.shogi.get(selectedSquare.x, selectedSquare.y);
        if (!movingPiece) {
          setSelectedSquare(null);
          return;
        }

        // Check promotion prompt or mandatory promotion
        if (isMandatoryPromotion(movingPiece.kind, square.y, movingPiece.color)) {
          const moveUsi = toUsi(selectedSquare, square, movingPiece.kind, true);
          executeQuizAttempt(moveUsi, selectedSquare, square, movingPiece.kind, true);
          return;
        }

        if (isPromotionEligible(movingPiece.kind, selectedSquare.y, square.y, movingPiece.color)) {
          setPendingPromotion({
            from: selectedSquare,
            to: square,
            pieceKind: movingPiece.kind,
          });
          return;
        }

        const moveUsi = toUsi(selectedSquare, square, movingPiece.kind, false);
        executeQuizAttempt(moveUsi, selectedSquare, square, movingPiece.kind, undefined);
        return;
      }

      // First click: select friendly piece
      const piece = player.shogi.get(square.x, square.y);
      if (piece && piece.color === player.shogi.turn) {
        setSelectedSquare(square);
        setSelectedPieceFromHand(null);
      }
      return;
    }

    // MODE: Study / Free Exploration
    if (isStudyAutoReplying) return;
    // If a piece from hand was selected for drop
    if (selectedPieceFromHand) {
      const isLegal = targetSquares.some((sq) => sq.x === square.x && sq.y === square.y);
      if (isLegal) {
        executeStudyMove(undefined, square, selectedPieceFromHand, false);
      } else {
        setSelectedPieceFromHand(null);
      }
      return;
    }

    // If a board piece was previously selected
    if (selectedSquare) {
      if (selectedSquare.x === square.x && selectedSquare.y === square.y) {
        setSelectedSquare(null);
        return;
      }

      const isLegal = targetSquares.some((sq) => sq.x === square.x && sq.y === square.y);
      if (!isLegal) {
        // Maybe selected a different friendly piece
        const nextPiece = player.shogi.get(square.x, square.y);
        if (nextPiece && nextPiece.color === player.shogi.turn) {
          setSelectedSquare(square);
        } else {
          setSelectedSquare(null);
        }
        return;
      }

      const movingPiece = player.shogi.get(selectedSquare.x, selectedSquare.y);
      if (!movingPiece) {
        setSelectedSquare(null);
        return;
      }

      // Check promotion rules
      if (isMandatoryPromotion(movingPiece.kind, square.y, movingPiece.color)) {
        executeStudyMove(selectedSquare, square, movingPiece.kind, true);
        return;
      }

      if (isPromotionEligible(movingPiece.kind, selectedSquare.y, square.y, movingPiece.color)) {
        setPendingPromotion({
          from: selectedSquare,
          to: square,
          pieceKind: movingPiece.kind,
        });
        return;
      }

      // Normal unpromoted move (not eligible for promotion, promote should be undefined)
      executeStudyMove(selectedSquare, square, movingPiece.kind, undefined);
      return;
    }

    // First click: select friendly piece on board
    const piece = player.shogi.get(square.x, square.y);
    if (piece && piece.color === player.shogi.turn) {
      setSelectedSquare(square);
      setSelectedPieceFromHand(null);
    }
  };

  // Play recommended move directly from AI panel
  const handlePlayRecommendedMove = (usi: string) => {
    const parsed = parseUsiMove(usi, player.shogi);
    if (!parsed) return;
    executeStudyMove(parsed.from, parsed.to, parsed.piece, parsed.promote);
  };

  // Update comment for current position
  const [commentDraft, setCommentDraft] = useState<string>('');
  const [isCommentEditing, setIsCommentEditing] = useState<boolean>(false);

  // Sync commentDraft when ply or position changes
  useEffect(() => {
    try {
      const comments = player.getComments(currentPly);
      setCommentDraft(comments ? comments.join('\n') : '');
    } catch {
      setCommentDraft('');
    }
  }, [currentPly, player, version]);

  const handleSaveComment = (newComment: string) => {
    try {
      const moveFormat = player.getMoveFormat(currentPly);
      if (moveFormat) {
        const lines = newComment.split('\n').filter((line) => line.trim().length > 0);
        moveFormat.comments = lines.length > 0 ? lines : undefined;

        // Auto-save into library if activeGameId is present
        if (activeGameId) {
          const games = loadSavedStudioGames();
          const target = games.find((g) => g.id === activeGameId);
          if (target) {
            target.jkfJson = JSON.stringify(player.kifu);
            saveStudioGame(target);
          }
        }
        bumpVersion();
        setIsCommentEditing(false);
      }
    } catch (err) {
      console.warn('Failed to save comment:', err);
    }
  };

  // Restore working draft backup
  const handleRestoreDraft = () => {
    if (!detectedDraft) return;
    try {
      const parsedKifu = JSON.parse(detectedDraft.jkfJson);
      if (parsedKifu && parsedKifu.moves) {
        cleanJkfFalsyPromotions(parsedKifu.moves);
      }
      const newPlayer = new JKFPlayer(parsedKifu);
      setPlayer(newPlayer);
      if (detectedDraft.activeForkPointers && detectedDraft.activeForkPointers.length > 0) {
        newPlayer.goto(detectedDraft.currentPly || 0, detectedDraft.activeForkPointers);
      } else if (detectedDraft.currentPly > 0) {
        newPlayer.goto(detectedDraft.currentPly);
      }
      setCurrentPly(newPlayer.tesuu);
      setActiveGameId(detectedDraft.gameId || null);
      setDetectedDraft(null);
      bumpVersion();
    } catch (err) {
      console.error('Failed to restore draft:', err);
    }
  };

  const handleDismissDraft = () => {
    lastCleanJkfRef.current = JSON.stringify(player.kifu);
    clearStudioDraft();
    setDetectedDraft(null);
  };

  // Open a game from library (optionally jumping directly to initialPly)
  const handleOpenGame = async (
    game: SavedStudioGame,
    initialPly: number = 0,
    skipRecentHistory: boolean = false
  ) => {
    try {
      let targetGame = game;
      if (!targetGame.jkfJson || targetGame.jkfJson === '{}') {
        const hydrated = await ensureKifuRecordPayload(user?.uid, game.id);
        if (hydrated) {
          targetGame = kifuRecordToStudioGame(hydrated);
        }
      }
      if (!skipRecentHistory && targetGame.id) {
        recordRecentlyOpenedGame(targetGame.id);
      }

      let newPlayer: JKFPlayer | null = null;
      if (targetGame.jkfJson && targetGame.jkfJson !== '{}') {
        try {
          const parsedJkf = JSON.parse(targetGame.jkfJson);
          if (parsedJkf && parsedJkf.moves) {
            cleanJkfFalsyPromotions(parsedJkf.moves);
          }
          newPlayer = new JKFPlayer(parsedJkf);
        } catch (parseErr) {
          console.warn('Failed to parse jkfJson, attempting rawKif fallback:', parseErr);
        }
      }

      if (!newPlayer && targetGame.rawKif) {
        newPlayer = JKFPlayer.parseKIF(targetGame.rawKif);
      }
      if ((!newPlayer || newPlayer.getMaxTesuu() === 0) && targetGame.id.startsWith('tactic_game_')) {
        const tacticId = targetGame.id.replace(/^tactic_game_/, '');
        const tactic = loadTacticsItems().find((tItem) => tItem.id === tacticId);
        if (tactic) {
          const fallbackPlayer = createJkfPlayerFromTactic(tactic);
          if (!newPlayer || fallbackPlayer.getMaxTesuu() > 0) {
            newPlayer = fallbackPlayer;
          }
        }
      }
      if (!newPlayer) {
        throw new Error(`Unable to build JKFPlayer for game ${targetGame.id}`);
      }

      const maxTesuu = newPlayer.getMaxTesuu();
      const safeInitialPly = Math.max(0, Math.min(maxTesuu, initialPly));

      // Restore active fork pointers or deepest branch path safely without aborting load on stale pointers
      try {
        if (targetGame.activeForkPointers && targetGame.activeForkPointers.length > 0) {
          newPlayer.goto(safeInitialPly, targetGame.activeForkPointers);
        } else if (newPlayer.kifu.moves) {
          const stats = getTreeBranchStats(newPlayer.kifu.moves);
          if (stats.longestStreamForkPointers.length > 0 && safeInitialPly > 0) {
            newPlayer.goto(safeInitialPly, stats.longestStreamForkPointers);
          } else if (safeInitialPly > 0) {
            newPlayer.goto(safeInitialPly);
          }
        } else if (safeInitialPly > 0) {
          newPlayer.goto(safeInitialPly);
        }
      } catch (gotoErr) {
        console.warn('Branch pointer restoration failed, falling back to mainline:', gotoErr);
        newPlayer.goto(safeInitialPly);
      }

      setPlayer(newPlayer);
      setActiveGameId(targetGame.id);
      setActiveGameTitle(targetGame.title || '');
      setActiveGameTags(targetGame.tags && targetGame.tags.length > 0 ? targetGame.tags : ['研究']);
      setCurrentPly(newPlayer.tesuu);
      lastCleanJkfRef.current = JSON.stringify(newPlayer.kifu);
      setDetectedDraft(null);
      setSelectedSquare(null);
      setSelectedPieceFromHand(null);
      setPendingPromotion(null);
      if (targetGame.rawKif) setKifText(targetGame.rawKif);
      setTraceFeedback(null);

      // Restore saved evaluations or initialize fresh
      const restored = new Map<number, MoveEvaluation>();
      if (targetGame.evaluations) {
        Object.entries(targetGame.evaluations).forEach(([plyStr, ev]) => {
          restored.set(Number(plyStr), ev);
        });
      }
      setEvalHistory(restored);
      setLocalEvalHistory(new Map());

      bumpVersion();
    } catch (err) {
      console.error('Failed to load game into JKFPlayer:', err);
    }
  };

  // Pause active engine searches when Studio is hidden; lightly refresh Library-editable lists on resume
  useEffect(() => {
    if (!isRouteActive) {
      wasRouteActiveRef.current = false;
      engine.stop();
      return;
    }

    if (!wasRouteActiveRef.current) {
      wasRouteActiveRef.current = true;
      setTsumegoList(loadTsumegoProblems());
      setTagGroups(loadStructuredTagGroups());

      const allCards = loadQuizPool();
      const enabledCards = allCards.filter((c) => c.isEnabled);
      if (activeMode === 'QUIZ') {
        const cardMap = new Map(allCards.map((c) => [c.id, c]));
        setQuizPool((prev) => {
          const seen = new Set<string>();
          const updated: TacticalQuizCard[] = [];
          for (const existing of prev) {
            const latest = cardMap.get(existing.id);
            if (latest) {
              updated.push(latest);
              seen.add(latest.id);
            }
          }
          for (const card of enabledCards) {
            if (!seen.has(card.id)) {
              updated.push(card);
              seen.add(card.id);
            }
          }
          return updated;
        });
      } else {
        setQuizPool(enabledCards);
      }

      if (activeGameId) {
        const latestRecord = getKifuRecord(activeGameId);
        if (latestRecord) {
          setActiveGameTitle(latestRecord.title);
          setActiveGameTags(
            latestRecord.tags.length > 0 ? latestRecord.tags : ['研究']
          );
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRouteActive]);

  // Unified route-sync: apply URL query intents on initial/new visits, preserve live state on history Back
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const isInitialVisit = lastStudioLocationKeyRef.current === null;
    const decision = evaluateStudioRouteSync({
      isRouteActive,
      locationKey: location.key,
      lastStudioLocationKey: lastStudioLocationKeyRef.current,
      hasIntent: hasStudioNavigationIntent(params),
    });
    lastStudioLocationKeyRef.current = decision.nextLastStudioLocationKey;

    if (!decision.shouldApply) return;

    const resetTransientOverlays = () => {
      engine.stop();
      setIsPositionEditMode(false);
      setEditingQuizCard(null);
      setEditSelection(null);
      setEditPreviewState(null);
      setEditSaveTarget(null);
      setEditDefaultCategory(undefined);
      editBackupRef.current = null;
      setIsManagementModalOpen(false);
      setIsTacticsLibraryOpen(false);
      setIsStudioMenuOpen(false);
      setIsMatchActive(false);
      setMatchResult(null);
    };

    const isNew = params.get('new') === 'true';
    const isResume = params.get('resume') === 'true';
    const targetGameId = params.get('gameId');
    const tacticIdParam = params.get('tacticId');
    const editPositionParam = params.get('editPosition');
    const sfenParam = params.get('sfen');
    const tsumegoIdParam = params.get('tsumegoId');
    const quizIdParam = params.get('quizId');
    const defaultCategoryParam = params.get('defaultCategory');
    const startFromCurrent = params.get('startFromCurrent') === '1';
    const modeParam = params.get('mode');
    const isLibraryParam = params.get('library') === 'true';
    const isTreeParam = params.get('tree') === 'true';
    const isQuizFlag = params.get('quiz') === 'true';
    const isTsumegoFlag = params.get('tsumego') === 'true';

    const validDefaultCategory: PositionSaveCategory | undefined =
      defaultCategoryParam === 'joseki' ||
      defaultCategoryParam === 'study' ||
      defaultCategoryParam === 'tsumego' ||
      defaultCategoryParam === 'quiz'
        ? defaultCategoryParam
        : undefined;

    const editQuizIdParam = params.get('editQuizId');
    if (editQuizIdParam === 'new') {
      const nowIso = new Date().toISOString();
      const newCard: TacticalQuizCard = {
        id: `manual_quiz_${Date.now()}`,
        source: 'manual',
        sourceGameId: 'manual',
        openingId: 'custom',
        type: 'attack',
        ply: 0,
        startSfen: HIRATE_SFEN,
        usiMovesToPosition: [],
        sideToMove: 'b',
        bestMove: '',
        pv: [],
        scoreCpBefore: 0,
        isEnabled: true,
        createdAt: nowIso,
      };
      resetTransientOverlays();
      setQuizEditReturnTarget('library');
      setEditingQuizCard(newCard);
      return;
    }
    if (editQuizIdParam) {
      const card = loadQuizPool().find((c) => c.id === editQuizIdParam);
      if (card) {
        resetTransientOverlays();
        setQuizEditReturnTarget('library');
        setEditingQuizCard(card);
        return;
      }
    }

    if (editPositionParam === 'new') {
      setIsManagementModalOpen(false);
      enterPositionEditMode({
        startSfen: HIRATE_SFEN,
        target: null,
        defaultCategory: validDefaultCategory,
        force: true,
      });
      return;
    }

    if (editPositionParam === '1') {
      if (quizIdParam) {
        const card = loadQuizPool().find((c) => c.id === quizIdParam);
        if (card) {
          setIsManagementModalOpen(false);
          enterPositionEditMode({
            startSfen: card.startSfen,
            target: {
              category: 'quiz',
              id: card.id,
              title: card.title || card.id,
              quizCard: card,
            },
            force: true,
          });
          return;
        }
      }

      if (tsumegoIdParam) {
        const prob = loadTsumegoProblems().find((p) => p.id === tsumegoIdParam);
        if (prob) {
          setIsManagementModalOpen(false);
          enterPositionEditMode({
            startSfen: prob.startSfen,
            target: {
              category: 'tsumego',
              id: prob.id,
              title: prob.title ?? prob.id,
              moveLimit: prob.moveLimit,
            },
            force: true,
          });
          return;
        }
      }

      if (targetGameId) {
        const rec = getKifuRecord(targetGameId);
        if (rec) {
          const sfen = extractStartSfenFromJkfJson(rec.jkfJson) ?? HIRATE_SFEN;
          setIsManagementModalOpen(false);
          setActiveGameId(rec.id);
          enterPositionEditMode({
            startSfen: sfen,
            target: {
              category: resolveGameKind(rec) === 'joseki' ? 'joseki' : 'study',
              id: rec.id,
              title: rec.title,
            },
            force: true,
          });
          return;
        }
      }

      if (tacticIdParam) {
        const tactic = loadTacticsItems().find((item) => item.id === tacticIdParam);
        if (tactic) {
          const startSfen =
            tactic.sfen ||
            (tactic.jkfJson ? extractStartSfenFromJkfJson(tactic.jkfJson) : null) ||
            HIRATE_SFEN;
          setIsManagementModalOpen(false);
          enterPositionEditMode({
            startSfen,
            target: { category: 'joseki', id: tactic.id, title: tactic.title },
            force: true,
          });
          return;
        }
      }
    }

    if (isNew) {
      resetTransientOverlays();
      setPlayer(JKFPlayer.parseKIF(HIRATE_INITIAL_KIF));
      setKifText(HIRATE_INITIAL_KIF);
      setActiveGameId(null);
      setActiveGameTitle('');
      setActiveGameTags(['研究']);
      setCurrentPly(0);
      setSelectedSquare(null);
      setSelectedPieceFromHand(null);
      setPendingPromotion(null);
      setTraceFeedback(null);
      setEvalHistory(new Map());
      setLocalEvalHistory(new Map());
      setActiveMode('STUDY');
      bumpVersion();
      return;
    }

    if (isLibraryParam) {
      resetTransientOverlays();
      setIsManagementModalOpen(true);
      return;
    }

    if (isTreeParam) {
      resetTransientOverlays();
      navigate('/tree', { replace: true });
      return;
    }

    if (quizIdParam) {
      resetTransientOverlays();
      const allCards = loadQuizPool();
      const targetCard = allCards.find((c) => c.id === quizIdParam);
      if (targetCard) {
        const enabledCards = allCards.filter((c) => c.isEnabled);
        const nextPool = targetCard.isEnabled
          ? enabledCards
          : [targetCard, ...enabledCards];
        const targetIdx = Math.max(
          0,
          nextPool.findIndex((c) => c.id === targetCard.id)
        );
        pendingQuizDeepLinkIdRef.current =
          activeMode !== 'QUIZ' ? targetCard.id : null;
        setIsQuizShuffled(false);
        setQuizPool(nextPool);
        setActiveQuizIndex(targetIdx);
        loadQuizPosition(targetCard);
        setActiveMode('QUIZ');
      }
      return;
    }

    if (tsumegoIdParam) {
      resetTransientOverlays();
      setTsumegoList(loadTsumegoProblems());
      setSelectedTsumegoId(tsumegoIdParam);
      setActiveMode('TSUMEGO');
      return;
    }

    if (sfenParam) {
      resetTransientOverlays();
      const freshPlayer = createJkfPlayerFromSfen(sfenParam);
      setPlayer(freshPlayer);
      setActiveGameId(null);
      setActiveGameTitle('');
      setCurrentPly(0);
      setEvalHistory(new Map());
      setLocalEvalHistory(new Map());
      if (modeParam === 'match' || startFromCurrent) {
        setActiveMode('AI_MATCH');
        setMatchStartOrigin('resume');
      } else {
        setActiveMode('STUDY');
      }
      bumpVersion();
      return;
    }

    if (isResume) {
      if (!isInitialVisit && (player.getMaxTesuu() > 0 || activeGameId !== null)) {
        setIsManagementModalOpen(false);
        return;
      }
      const lastSession = loadLastStudioSession();
      if (lastSession) {
        resetTransientOverlays();
        if (lastSession.gameId) {
          const games = loadSavedStudioGames();
          const target = games.find((g) => g.id === lastSession.gameId);
          if (target) {
            void handleOpenGame(target, lastSession.currentPly || 0);
            if (lastSession.activeMode) {
              setActiveMode(lastSession.activeMode);
            }
            return;
          }
        }
        if (lastSession.currentPly > 0) {
          goToPly(lastSession.currentPly);
        }
        if (lastSession.activeMode) {
          setActiveMode(lastSession.activeMode);
        }
      }
      return;
    }

    if (targetGameId) {
      resetTransientOverlays();
      if (modeParam === 'trace') {
        setActiveMode('SHOGI_TRACE');
        setMobileActiveTab('practice');
      } else if (modeParam === 'match') {
        setActiveMode('AI_MATCH');
        setMobileActiveTab('practice');
      } else {
        setActiveMode('STUDY');
      }
      const rawPly = params.get('ply');
      const targetPly = rawPly !== null ? Math.max(0, Number.parseInt(rawPly, 10) || 0) : 0;
      const rec = getKifuRecord(targetGameId);
      if (rec) {
        void handleOpenGame(kifuRecordToStudioGame(rec), targetPly);
      } else {
        const games = loadSavedStudioGames();
        const target = games.find((g) => g.id === targetGameId);
        if (target) {
          void handleOpenGame(target, targetPly);
        }
      }
      if (modeParam === 'match' || startFromCurrent) {
        setMatchStartOrigin('resume');
      }
      return;
    }

    if (modeParam || isQuizFlag || isTsumegoFlag) {
      resetTransientOverlays();
      if (modeParam === 'match') {
        if (params.get('virtualPlayer') === '1') {
          const handoff = consumePendingVirtualPlayerHandoff();
          if (handoff) {
            setMatchStartOrigin('new');
            setMatchSentePlayer('human');
            setMatchGotePlayer(DENNO_KIJU_ENGINE_ID);
            setIsFlipped(false);
            setGoteDennoKijuConfig((prev) => ({
              ...prev,
              styleArchetype: handoff.archetype,
              playMode: 'HumanPractical',
              customProfileName: handoff.displayName,
              customProfileJson: handoff.profileJson,
            }));
          }
        } else if (goteDennoKijuConfig.customProfileJson || goteDennoKijuConfig.customProfileName) {
          setGoteDennoKijuConfig((prev) =>
            saveDennoKijuSideConfig(1, {
              ...prev,
              customProfileName: undefined,
              customProfileJson: undefined,
            })
          );
        }
        setActiveMode('AI_MATCH');
        setMobileActiveTab('practice');
      } else if (modeParam === 'trace') {
        setActiveMode('SHOGI_TRACE');
        setMobileActiveTab('practice');
      } else if (modeParam === 'quiz' || isQuizFlag) {
        setActiveMode('QUIZ');
      } else if (modeParam === 'tsumego' || isTsumegoFlag) {
        setTsumegoList(loadTsumegoProblems());
        setActiveMode('TSUMEGO');
      } else {
        setActiveMode('STUDY');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRouteActive, location.key, location.search]);

  // Open import management modal when navigated with ?modal=import and clear query param
  useEffect(() => {
    if (!isRouteActive || searchParams.get('modal') !== 'import') return;
    setIsManagementModalOpen(true);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('modal');
    setSearchParams(nextParams, { replace: true });
  }, [isRouteActive, searchParams, setSearchParams]);

  // Get readable kifu steps with fork variation info
  const kifuSteps = useMemo(() => {
    try {
      return player.getReadableKifuState();
    } catch {
      return [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, version]);

  const handleCreateQuizFromCurrentPosition = () => {
    const curSfen = player.shogi.toSFENString();
    const sideToMove = player.shogi.turn === 1 ? 'w' : 'b';
    const curEval =
      evalHistory.get(currentPly) ??
      localEvalHistory.get(currentPly) ??
      (engine.candidatesSfen === curSfen ? engine.evaluation : null);
    const initialBest = curEval?.bestMove ?? curEval?.pv?.[0] ?? '';
    const initialPv =
      curEval?.pv && curEval.pv.length > 0
        ? curEval.pv.slice(0, 6)
        : initialBest
          ? [initialBest]
          : [];
    const solverScoreCp = curEval
      ? sideToMove === 'w'
        ? -curEval.scoreCp
        : curEval.scoreCp
      : 0;
    const baseTitle = activeGameTitle || player.kifu.header['棋戦'] || '';
    const defaultQuizTitle = baseTitle
      ? currentPly > 0
        ? `${baseTitle} (${t('quiz.card.ply', { ply: currentPly })})`
        : baseTitle
      : '';

    const newCard: TacticalQuizCard = {
      id: `manual_quiz_${Date.now()}`,
      title: defaultQuizTitle || undefined,
      source: 'manual',
      sourceGameId: activeGameId || 'manual',
      openingId: 'custom',
      type: 'attack',
      ply: currentPly,
      startSfen: curSfen,
      usiMovesToPosition: [],
      sideToMove,
      bestMove: initialBest,
      pv: initialPv,
      scoreCpBefore: solverScoreCp,
      isEnabled: true,
      createdAt: new Date().toISOString(),
    };

    engine.stop();
    setIsStudioMenuOpen(false);
    setQuizEditReturnTarget('studio');
    setEditingQuizCard(newCard);
  };

  if (editingQuizCard !== null) {
    return (
      <QuizStudioEditView
        card={editingQuizCard}
        onSaved={() => {
          setEditingQuizCard(null);
          setQuizPool(loadQuizPool().filter((c) => c.isEnabled));
          if (quizEditReturnTarget === 'library') {
            navigate('/library?tab=quiz');
          } else {
            setPositionSaveToast(t('quiz_editor.saved_toast'));
            window.setTimeout(() => setPositionSaveToast(null), 2500);
          }
        }}
        onCancel={() => {
          setEditingQuizCard(null);
          if (quizEditReturnTarget === 'library') {
            navigate('/library?tab=quiz');
          }
        }}
      />
    );
  }

  const handleCreateQuickTacticNoteFromPosition = () => {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const currentSfen = player.shogi.toSFENString();
    const patch = sfenToFreeBoardDiagramPatch(currentSfen);
    const caption = t('studio_menu.quick_tactic_note_diagram_caption', {
      ply: currentPly,
    });
    const diagram: FreeBoardDiagram = {
      id: `diag_${now}`,
      title: caption,
      description: '',
      cols: patch.cols,
      rows: patch.rows,
      showCoords: true,
      startFile: patch.startFile,
      startRank: patch.startRank,
      pieces: patch.pieces,
      highlights: [],
      markers: [],
      arrows: [],
      tags: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    saveFreeBoardDiagram(diagram);
    const newItem: TacticsNoteItem = {
      id: `tactic_${now}`,
      category: 'custom',
      title: t('tactics.untitled_note_title'),
      tag: t('tactics.save_modal.default_custom_tag'),
      summary: '',
      freeBlocks: [
        {
          id: `blk_${now}`,
          type: 'diagram',
          diagramId: diagram.id,
          caption,
        },
      ],
      isCustom: true,
      updatedAt: nowIso,
    };
    saveTacticsItem(newItem);
    const uid = auth?.currentUser?.uid;
    if (uid) {
      void uploadFreeBoardDiagramToFirestore(uid, diagram);
      void uploadTacticToFirestore(uid, newItem);
    }
    navigate(`/tactics/${newItem.id}?new=1`);
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-slate-950 text-slate-100 overflow-hidden font-sans relative">
      {/* Toast Notification for Suspended Game */}
      {suspendToast && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs shadow-2xl border border-amber-300 animate-bounce flex items-center gap-2">
          <span>⏸️</span>
          <span>{t('studio.match.suspend_toast')}</span>
        </div>
      )}

      {/* Toast Notification for Position Save */}
      {positionSaveToast && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs shadow-2xl border border-emerald-400 flex items-center gap-2">
          <span>✓</span>
          <span>{positionSaveToast}</span>
        </div>
      )}

      {/* Position Edit Mode Top Banner (Complete visual separation from normal mode) */}
      {isPositionEditMode ? (
        <div className="flex items-center justify-between px-3 sm:px-5 py-2 bg-amber-500 text-slate-950 border-b border-amber-400 shrink-0 z-30 shadow-md">
          <div className="flex items-center gap-2 font-extrabold text-xs sm:text-sm">
            <span>🛠️</span>
            <span>{t('position_editor.banner_title')}</span>
            {editPreviewState !== null && (
              <button
                type="button"
                onClick={() => setEditPreviewState(null)}
                className="px-2.5 py-0.5 rounded-full bg-slate-900/90 hover:bg-slate-800 text-emerald-300 text-[11px] font-bold border border-emerald-400/50 transition"
              >
                👁️ {t('position_editor.preview_banner_badge', { step: editPreviewState.stepIndex })}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs font-bold">
            <button
              type="button"
              onClick={commitAndExitPositionEditMode}
              className="px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-300 shadow transition"
            >
              {t('position_editor.exit_and_return')}
            </button>
            <button
              type="button"
              onClick={cancelPositionEditMode}
              className="px-3 py-1 rounded-lg bg-amber-950/20 hover:bg-amber-950/35 text-slate-950 border border-slate-950/25 transition"
            >
              {t('position_editor.cancel_discard')}
            </button>
          </div>
        </div>
      ) : !isZenMode ? (
        <header className="flex items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-4 py-2 bg-slate-900 border-b border-amber-950/40 shrink-0">
          <div className="flex items-center gap-1 sm:gap-3 min-w-0 flex-1">
            <Link
              to="/"
              className="text-xs px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition shrink-0"
              title={t('common.home')}
            >
              ← <span className="hidden sm:inline">{t('common.home')}</span>
            </Link>
            <span className="text-lg sm:text-xl shrink-0">🌳</span>
            <h1 className="hidden sm:block text-sm sm:text-base font-bold bg-gradient-to-r from-amber-200 to-amber-500 bg-clip-text text-transparent truncate max-w-[120px] sm:max-w-none shrink-0">
              {t('studio.title')}
            </h1>
            {(() => {
              const displayHeaderTitle =
                activeGameTitle || player.kifu.header['戦型'] || t('studio.free_study');
              return (
                <span
                  className="text-xs px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/30 min-w-0 truncate max-w-[120px] sm:max-w-[240px] md:max-w-[360px]"
                  title={displayHeaderTitle}
                >
                  {displayHeaderTitle}
                </span>
              );
            })()}

            {/* Quick Tagging Popover */}
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setIsTagPopoverOpen((prev) => !prev)}
                className="px-2 py-0.5 rounded-full bg-slate-800 hover:bg-slate-750 text-amber-300 border border-slate-700 text-xs font-medium flex items-center gap-1 transition"
                title={t('studio.kifu_mgmt.tag_edit_title', 'タグを編集')}
              >
                <span>🏷️</span>
                <span className="max-w-[120px] truncate hidden sm:inline">
                  {activeGameTags.length > 0 ? activeGameTags.map((t) => `#${t}`).join(' ') : '#タグ追加'}
                </span>
                <span className="text-[10px] text-slate-400">▼</span>
              </button>

              {isTagPopoverOpen && (
                <div className="absolute left-0 top-full mt-1.5 z-50 w-[92vw] max-w-xl sm:w-[540px] bg-slate-900/95 border border-slate-700 rounded-xl shadow-2xl p-3.5 space-y-2.5 backdrop-blur-md">
                  <div className="flex items-center justify-between pb-1.5 border-b border-slate-800 text-xs">
                    <span className="font-bold text-slate-200 flex items-center gap-1.5">
                      <span>🏷️</span>
                      <span>{t('studio.kifu_mgmt.select_save_tags', '保存タグの選択:')}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsTagPopoverOpen(false)}
                      className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 text-xs transition"
                    >
                      ✕
                    </button>
                  </div>
                  <CategorizedTagCombobox
                    tagGroups={tagGroups}
                    selectedTags={activeGameTags}
                    onChange={(nextTags) => {
                      setActiveGameTags(nextTags);
                      if (activeGameId) {
                        updateStudioGameTags(activeGameId, nextTags);
                      }
                    }}
                    onAddCustomTag={(cat, tag) => {
                      const updated = addCustomTagToCategory(cat, tag);
                      setTagGroups(updated);
                    }}
                    placeholder={t('studio.kifu_mgmt.tag_combobox_placeholder', '保存タグを選択または新規追加...')}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {(() => {
              const currentViewTierLabel =
                studioViewTier === 1
                  ? t('studio.view_tier.tier1', '1. 盤面')
                  : studioViewTier === 2
                    ? t('studio.view_tier.tier2', '2. AI分析')
                    : t('studio.view_tier.tier3', '3. 研究');
              const isTacticClipActive =
                isTacticClipBarOpen ||
                tacticRangeStart !== null ||
                tacticRangeEnd !== null;

              const quickMenuCategories: StudioMenuCategory[] = [
                {
                  id: 'kifu',
                  icon: '🗂️',
                  label: t('studio_menu.cat_kifu'),
                  actions: [
                    {
                      id: 'import',
                      icon: '📥',
                      label: t('library_page.import_kifu_btn'),
                      tooltip: t('library_page.import_kifu_btn'),
                      onClick: () => setIsManagementModalOpen(true),
                    },
                    {
                      id: 'library',
                      icon: '📚',
                      label: t('studio.manage_kifu_btn'),
                      tooltip: t('library_page.open_page_btn'),
                      onClick: () => navigate('/library'),
                    },
                    {
                      id: 'save_kifu',
                      icon: '💾',
                      label: isKifuSavedFeedback
                        ? t('studio.view_tier.save_kifu_done')
                        : t('studio.view_tier.save_kifu_btn'),
                      tooltip: t('studio.view_tier.save_kifu_btn'),
                      onClick: () => setIsSaveKifuModalOpen(true),
                    },
                    {
                      id: 'share_kifu',
                      icon: '📱',
                      label: t('kifu_share.open_btn'),
                      tooltip: t('kifu_share.open_btn'),
                      disabled: (player.kifu.moves?.length ?? 0) <= 1,
                      onClick: () => setIsShareKifuModalOpen(true),
                    },
                    ...(isByokLlmConfigured()
                      ? [
                          {
                            id: 'editor_ai',
                            icon: '✍️',
                            label: t('studio.editor_ai.menu_label'),
                            onClick: () => setIsEditorAiModalOpen(true),
                          },
                        ]
                      : []),
                    {
                      id: 'tactics',
                      icon: '📁',
                      label: t('studio.header.tactics_library'),
                      tooltip: t('studio.header.tactics_library_tooltip'),
                      onClick: () => setIsTacticsLibraryOpen(true),
                    },
                    {
                      id: 'tactic_clip',
                      icon: '✂️',
                      label: t('studio_menu.action_tactic_clip'),
                      tooltip: t('studio_menu.action_tactic_clip'),
                      active: isTacticClipActive,
                      disabled: activeMode !== 'STUDY' || isPositionEditMode,
                      onClick: () => {
                        if (isTacticClipActive) {
                          setIsTacticClipBarOpen(false);
                          setTacticRangeStart(null);
                          setTacticRangeEnd(null);
                        } else {
                          setIsTacticClipBarOpen(true);
                        }
                      },
                    },
                    {
                      id: 'quick_tactic_note',
                      icon: '📝',
                      label: t('studio_menu.action_quick_tactic_note'),
                      tooltip: t('studio_menu.action_quick_tactic_note'),
                      onClick: handleCreateQuickTacticNoteFromPosition,
                    },
                  ],
                },
                {
                  id: 'board',
                  icon: '♟️',
                  label: t('studio_menu.cat_board'),
                  actions: [
                    {
                      id: 'flip',
                      icon: '🔄',
                      label: t('studio.flip_board'),
                      tooltip: t('studio.flip_board'),
                      active: isFlipped,
                      onClick: () => setIsFlipped((prev) => !prev),
                    },
                    {
                      id: 'split',
                      icon: '🪟',
                      label: t('studio.header.split_ref'),
                      tooltip: t('studio.split_ref.title'),
                      active: isSplitRefOpen,
                      onClick: () => setIsSplitRefOpen((prev) => !prev),
                    },
                    {
                      id: 'assist',
                      icon: '🔰',
                      label: t('beginner_assist.btn_label'),
                      tooltip: t('beginner_assist.title'),
                      active: assistConfig.enabled,
                      onClick: () => setIsAssistPopupOpen(true),
                    },
                    {
                      id: 'view_tier',
                      icon: '👁️',
                      label: t('studio_menu.action_view_tier', {
                        mode: currentViewTierLabel,
                      }),
                      tooltip: t('studio_menu.action_view_tier', {
                        mode: currentViewTierLabel,
                      }),
                      active: studioViewTier !== 3,
                      keepOpenOnClick: true,
                      disabled: activeMode !== 'STUDY' || isPositionEditMode,
                      onClick: () =>
                        setStudioViewTier((prev) => (prev === 1 ? 2 : prev === 2 ? 3 : 1)),
                    },
                    {
                      id: 'edit_pos',
                      icon: '🛠️',
                      label: t('position_editor.edit_from_current'),
                      disabled: isMatchActive || activeMode === 'AI_MATCH',
                      onClick: () => {
                        const rec = activeGameId ? getKifuRecord(activeGameId) : null;
                        if (rec && !rec.deletedAt && isCustomPositionRecord(rec)) {
                          enterPositionEditMode({
                            target: { category: 'study', id: rec.id, title: rec.title },
                          });
                        } else {
                          enterPositionEditMode();
                        }
                      },
                    },
                    {
                      id: 'create_quiz_from_pos',
                      icon: '🎯',
                      label: t('studio_menu.create_quiz_from_pos'),
                      tooltip: t('studio_menu.create_quiz_from_pos_desc'),
                      disabled: isMatchActive || activeMode === 'AI_MATCH',
                      onClick: handleCreateQuizFromCurrentPosition,
                    },
                    {
                      id: 'search_by_pos',
                      icon: '🔍',
                      label: t('studio_menu.search_by_pos'),
                      tooltip: t('studio_menu.search_by_pos_desc'),
                      disabled: isMatchActive || activeMode === 'AI_MATCH',
                      onClick: () => setIsPositionReverseSearchOpen(true),
                    },
                    {
                      id: 'paste_bod_position',
                      icon: '📋',
                      label: t('studio_menu.paste_bod'),
                      tooltip: t('studio_menu.paste_bod_desc'),
                      disabled: isMatchActive || activeMode === 'AI_MATCH',
                      onClick: () => setIsBodPasteOpen(true),
                    },
                  ],
                },
                {
                  id: 'export',
                  icon: '📤',
                  label: t('studio_menu.cat_export'),
                  actions: [
                    {
                      id: 'export_png',
                      icon: '🖼️',
                      label: t('board_export.download_png'),
                      onClick: () => {
                        const svg = buildStudioExportSvg();
                        void downloadPngFromSvg(svg, `shogi-ply-${currentPly}.png`);
                      },
                    },
                    {
                      id: 'export_svg',
                      icon: '📐',
                      label: t('board_export.download_svg'),
                      onClick: () => {
                        const svg = buildStudioExportSvg();
                        downloadSvgString(svg, `shogi-ply-${currentPly}.svg`);
                      },
                    },
                    {
                      id: 'copy_png',
                      icon: copiedActionId === 'copy_png' ? '✅' : '📋',
                      label: t('board_export.copy_png'),
                      onClick: () => {
                        const svg = buildStudioExportSvg();
                        void copyPngFromSvgToClipboard(svg).then((ok) =>
                          showCopyFeedback(ok, 'copy_png')
                        );
                      },
                    },
                    {
                      id: 'copy_bod',
                      icon: copiedActionId === 'copy_bod' ? '✅' : '📝',
                      label: t('bod_paste.copy_bod_btn'),
                      onClick: () => {
                        const bod = serializeSfenToBod(currentSfen, {
                          ply: currentPly,
                        });
                        void copyKifToClipboard(bod).then((ok) =>
                          showCopyFeedback(ok, 'copy_bod')
                        );
                      },
                    },
                    {
                      id: 'copy_kif_all',
                      icon: copiedActionId === 'copy_kif_all' ? '✅' : '📄',
                      label: t('board_export.copy_kif_all'),
                      disabled: totalPlies === 0,
                      onClick: () => {
                        const kif = buildCurrentBranchKifText(totalPlies);
                        void copyKifToClipboard(kif).then((ok) =>
                          showCopyFeedback(ok, 'copy_kif_all')
                        );
                      },
                    },
                    {
                      id: 'copy_kif_with_forks',
                      icon: copiedActionId === 'copy_kif_with_forks' ? '✅' : '🌿',
                      label: t('board_export.copy_kif_with_forks'),
                      disabled: (player.kifu.moves?.length ?? 0) <= 1,
                      onClick: () => {
                        const kif = buildFullTreeKifText();
                        void copyKifToClipboard(kif).then((ok) =>
                          showCopyFeedback(ok, 'copy_kif_with_forks')
                        );
                      },
                    },
                    {
                      id: 'copy_kif_ply',
                      icon: copiedActionId === 'copy_kif_ply' ? '✅' : '✂️',
                      label: t('board_export.copy_kif_to_ply', { ply: currentPly }),
                      disabled: currentPly === 0,
                      onClick: () => {
                        const kif = buildCurrentBranchKifText(currentPly);
                        void copyKifToClipboard(kif).then((ok) =>
                          showCopyFeedback(ok, 'copy_kif_ply')
                        );
                      },
                    },
                  ],
                },
                {
                  id: 'nav',
                  icon: '🧭',
                  label: t('studio_menu.cat_nav'),
                  actions: [
                    {
                      id: 'tree',
                      icon: '🌳',
                      label: t('studio.header.view_tree'),
                      tooltip: t('studio.header.view_tree_tooltip'),
                      onClick: () => navigate('/tree'),
                    },
                    {
                      id: 'dual-studio',
                      icon: '🪞',
                      label: t('dual_studio.title'),
                      onClick: () => navigate('/dual-studio'),
                    },
                    {
                      id: 'players',
                      icon: '🏯',
                      label: t('players_page.nav_label'),
                      onClick: () => navigate('/players'),
                    },
                    {
                      id: 'rulebook',
                      icon: '📖',
                      label: t('studio.header.rulebook'),
                      tooltip: t('studio.header.rulebook_tooltip'),
                      onClick: () => navigate('/rulebook'),
                    },
                    {
                      id: 'guide',
                      icon: '❓',
                      label: t('guide.title'),
                      tooltip: t('studio.header.guide_tooltip'),
                      onClick: () => {
                        const isTrainingMode =
                          activeMode === 'AI_MATCH' ||
                          activeMode === 'QUIZ' ||
                          activeMode === 'TSUMEGO' ||
                          activeMode === 'SHOGI_TRACE';
                        navigate(isTrainingMode ? '/guide/training' : '/guide/study');
                      },
                    },
                    {
                      id: 'settings',
                      icon: '⚙️',
                      label: t('settings.title'),
                      tooltip: t('settings.title'),
                      onClick: () => openSettings(),
                    },
                  ],
                },
              ];

              return (
                <StudioQuickAccessMenu
                  categories={quickMenuCategories}
                  pins={studioQuickPins}
                  maxPins={maxQuickPins}
                  onTogglePin={handleToggleQuickPin}
                  onReorderPins={handleReorderQuickPins}
                  onResetPins={handleResetQuickPins}
                  isOpen={isStudioMenuOpen}
                  onOpenChange={setIsStudioMenuOpen}
                />
              );
            })()}
          </div>
        </header>
      ) : null}

      <BeginnerAssistMenu
        hideTrigger
        open={isAssistPopupOpen}
        onOpenChange={setIsAssistPopupOpen}
        config={assistConfig}
        activeViewerColor={effectiveAssistViewerColor}
        onChange={(next) => {
          setAssistConfig(next);
          saveBeginnerAssistConfig(next);
        }}
      />

      {/* Studio Mobile View Tabs (Global MobileBottomNav is hidden while on Studio route) */}
      {!isZenMode && (
        <div className="lg:hidden shrink-0 bg-slate-900/90 border-b border-slate-800 px-1.5 py-1 flex items-center justify-around gap-1 z-20 select-none">
          <button
            type="button"
            onClick={() => setMobileActiveTab('board')}
            className={`flex flex-1 items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-semibold transition whitespace-nowrap ${
              mobileActiveTab === 'board' && activeMode !== 'QUIZ'
                ? 'text-amber-300 bg-amber-500/15 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="leading-none">☗</span>
            <span>{t('studio.mobile.tab_board')}</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileActiveTab('tree')}
            className={`flex flex-1 items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-semibold transition whitespace-nowrap ${
              mobileActiveTab === 'tree'
                ? 'text-amber-300 bg-amber-500/15 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="leading-none">📜</span>
            <span>{t('studio.mobile.tab_kifu')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeMode !== 'STUDY' && activeMode !== 'RESIGN_MATE') {
                setActiveMode('STUDY');
              }
              setMobileActiveTab('action');
            }}
            className={`flex flex-1 items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-semibold transition whitespace-nowrap ${
              mobileActiveTab === 'action'
                ? 'text-amber-300 bg-amber-500/15 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="leading-none">📊</span>
            <span>{t('studio.mobile.tab_analysis')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (isMatchActive) {
                setIsTrainingMenuOpen(false);
                setActiveMode('AI_MATCH');
                setMobileActiveTab('practice');
                return;
              }
              const defaultTrainingMode = settings.mobileTrainingDefaultMode ?? 'menu';
              if (defaultTrainingMode === 'menu') {
                setIsTrainingMenuOpen(true);
                setMobileActiveTab('practice');
              } else {
                setIsTrainingMenuOpen(false);
                setActiveMode(defaultTrainingMode);
                setMobileActiveTab(defaultTrainingMode === 'QUIZ' ? 'board' : 'practice');
              }
            }}
            className={`flex flex-1 items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-semibold transition relative whitespace-nowrap ${
              mobileActiveTab === 'practice'
                ? 'text-amber-300 bg-amber-500/15 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="leading-none">🔥</span>
            <span>{t('studio.mobile.tab_training')}</span>
            {quizPoolCount > 0 && (
              <span className="px-1 py-0.2 rounded-full text-[9px] leading-tight bg-amber-500 text-slate-950 font-mono font-bold">
                {quizPoolCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobileActiveTab('fulltree')}
            className={`hidden md:flex flex-1 items-center justify-center gap-1 py-1 px-1.5 rounded-md text-[11px] font-semibold transition whitespace-nowrap ${
              mobileActiveTab === 'fulltree'
                ? 'text-amber-300 bg-amber-500/15 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span className="leading-none">🌳</span>
            <span>{t('studio.mobile.tab_tree')}</span>
          </button>
        </div>
      )}

      {/* Recover Draft Notification Banner */}
      {detectedDraft && !isMatchActive && !isPositionEditMode && (
        <div className="bg-amber-950/80 border-b border-amber-500/50 px-4 py-2 flex items-center justify-between gap-3 text-xs z-20 shrink-0">
          <div className="flex items-center gap-2 text-amber-200 font-medium truncate">
            <span>💾</span>
            <span className="truncate">
              {t('studio.draft_banner.message', {
                title: detectedDraft.title || t('studio.free_study', '研究譜'),
                totalPlies: detectedDraft.totalPlies,
              })}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRestoreDraft}
              className="px-3 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold transition text-xs shadow"
            >
              {t('studio.draft_banner.restore_btn', '下書きを復元')}
            </button>
            <button
              type="button"
              onClick={handleDismissDraft}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-750 border border-slate-700 text-slate-400 hover:text-slate-200 transition text-xs"
            >
              {t('studio.draft_banner.dismiss_btn', '破棄')}
            </button>
          </div>
        </div>
      )}

      {/* Main Studio Body: Responsive Multi-Device 3-Pane Layout */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Split-Screen Reference Workspace (#144) */}
        {!isZenMode && !isPositionEditMode && isSplitRefOpen && (
          <SplitStudyReferencePane
            onClose={() => setIsSplitRefOpen(false)}
            currentSfen={player.shogi.toSFENString()}
            onPlayUsiMove={handlePlayRecommendedMove}
          />
        )}

        {/* Left Pane: Tree & Move List (280px on desktop, full overlay on mobile when tree tab active) */}
        {!isZenMode && (
          <LeftTreePane
            isMobileVisible={mobileActiveTab === 'tree'}
            isDesktopCollapsed={isLeftPaneCollapsed}
            isPositionEditMode={isPositionEditMode}
            isMatchActive={isMatchActive}
            activeMode={activeMode}
            showStudyFutureMoves={showStudyFutureMoves}
            isTreeEditMode={isTreeEditMode}
            currentPly={currentPly}
            totalPlies={totalPlies}
            forkPointers={player.forkPointers ?? []}
            isMainlineProtected={activeProtectedMatchInfo.isProtected}
            matchMovesList={matchMovesList}
            kifuSteps={kifuSteps}
            activePlyRef={activePlyRef}
            onToggleTreeEditMode={() => setIsTreeEditMode((prev) => !prev)}
            onReturnToMainline={() => {
              goToPly(currentPly, []);
              if (activeGameId) {
                const games = loadSavedStudioGames();
                const target = games.find((g) => g.id === activeGameId);
                if (target) {
                  target.activeForkPointers = [];
                  saveStudioGame(target);
                }
              }
            }}
            onSelectPly={(ply) => goToPly(ply)}
            onSelectFork={(ply, forkIdx) => {
              // forkAndForward forks the NEXT move (this.tesuu + 1), so go to ply - 1 first
              player.goto(ply - 1);
              player.forkAndForward(forkIdx);
              setCurrentPly(player.tesuu);

              // Persist active fork pointers to game record
              if (activeGameId) {
                const games = loadSavedStudioGames();
                const target = games.find((g) => g.id === activeGameId);
                if (target) {
                  target.activeForkPointers = player.forkPointers ? [...player.forkPointers] : [];
                  saveStudioGame(target);
                }
              }

              bumpVersion();
            }}
            onDeleteFork={handleDeleteFork}
            onPruneSubsequentMoves={handlePruneSubsequentMoves}
          />
        )}

        {/* Left Pane Boundary Collapse Toggle (Desktop) (#97) */}
        {!isZenMode && (
          <button
            type="button"
            onClick={() => setIsLeftPaneCollapsed((prev) => !prev)}
            title={
              isLeftPaneCollapsed
                ? t('studio.panes.expand_left')
                : t('studio.panes.collapse_left')
            }
            aria-label={
              isLeftPaneCollapsed
                ? t('studio.panes.expand_left')
                : t('studio.panes.collapse_left')
            }
            className="hidden lg:flex items-center justify-center w-4 shrink-0 bg-slate-900/60 hover:bg-slate-800 border-r border-slate-800 text-slate-400 hover:text-amber-300 text-[10px] transition cursor-pointer"
          >
            {isLeftPaneCollapsed ? '▶' : '◀'}
          </button>
        )}

        {/* Center Pane: Studio Board View */}
        <main
          onClick={handleEditMarginClick}
          className={`flex-1 min-h-0 flex flex-col items-center overflow-y-auto lg:overflow-hidden bg-slate-950/90 relative ${
            mobileActiveTab === 'board' ? 'flex' : 'hidden lg:flex'
          } ${
            isZenMode
              ? 'pt-11 sm:pt-2 px-0 pb-0 w-full h-full justify-start sm:justify-center'
              : isCompactLayout
                ? 'px-0.5 py-0.5 md:p-1.5 justify-start lg:justify-between'
                : 'px-0.5 py-0.5 md:p-3 justify-start lg:justify-between'
          }`}
        >
          {isZenMode && (
            <div className="absolute top-2.5 right-2.5 z-30">
              <button
                type="button"
                onClick={() => setIsZenMenuOpen((prev) => !prev)}
                className="px-2.5 py-1 rounded-lg bg-slate-900/75 hover:bg-slate-800/90 backdrop-blur-sm border border-slate-700/80 text-slate-200 hover:text-amber-300 text-xs font-bold shadow-lg transition"
                title={t('studio.match.zen_menu_btn')}
                aria-label={t('studio.match.zen_menu_btn')}
              >
                ≡ {t('studio.match.zen_menu_btn')}
              </button>
              {isZenMenuOpen && (
                <div className="mt-1.5 w-56 rounded-xl bg-slate-900/95 border border-slate-700 shadow-2xl p-1.5 space-y-1 text-xs font-semibold">
                  {isMatchActive && matchSentePlayer === 'human' && matchGotePlayer === 'human' && !p2pSession ? (
                    <LongPressButton
                      durationMs={LONG_PRESS_EXIT_ZEN_MS}
                      hintLabel={t('studio.match.long_press_exit_hint')}
                      onComplete={() => {
                        setIsZenMode(false);
                        setIsZenMenuOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 transition"
                    >
                      <span>🧘</span>
                      <span>{t('studio.match.zen_mode_exit')}</span>
                    </LongPressButton>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setIsZenMode(false);
                        setIsZenMenuOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800 text-slate-200 flex items-center gap-2 transition"
                    >
                      <span>🧘</span>
                      <span>{t('studio.match.zen_mode_exit')}</span>
                    </button>
                  )}
                  {isMatchActive && matchResult === null && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsZenMenuOpen(false);
                        setIsZenMode(false);
                        handleSuspendMatch();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-amber-950/50 text-amber-200 flex items-center gap-2 transition"
                    >
                      <span>{t('studio.match.suspend_btn')}</span>
                    </button>
                  )}
                  {isMatchActive && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsZenMenuOpen(false);
                        if (matchResult === null) {
                          setIsDiscardMatchConfirmOpen(true);
                          return;
                        }
                        setIsZenMode(false);
                        handleExitMatch();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-rose-950/50 text-rose-300 flex items-center gap-2 transition"
                    >
                      <span>{t('studio.match.discard_and_exit_btn')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {activeMode === 'TSUMEGO' && !isPositionEditMode && activeTsumego ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-2 sm:p-4">
              <TsumegoSolvePanel
                problem={activeTsumego}
                isMasked={isTsumegoMasked}
                onNextProblem={
                  filteredTsumegoList.length > 0 ? handleSelectNextTsumego : undefined
                }
              />
            </div>
          ) : activeMode === 'TSUMEGO' ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center">
              <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl space-y-4">
                <div className="text-3xl">🧩</div>
                <h3 className="text-base font-bold text-slate-100">{t('studio.tsumego.empty_title')}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {t('studio.tsumego.empty_desc')}
                </p>
                <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer transition-colors">
                  <span>{t('studio.tsumego.import_btn')}</span>
                  <input
                    type="file"
                    accept=".sfen,.txt,.kif,.kifu"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleImportTsumegoFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>
          ) : (
            <>
          {/* Main Content Area: Board + Side Clock Layout */}
          <div
            onClick={handleEditMarginClick}
            className={`flex items-center justify-center w-full ${
              isZenMode ? 'h-full gap-4 sm:gap-8 px-2 lg:px-4 py-2' : 'h-full lg:h-full gap-3 sm:gap-6 max-w-[760px]'
            }`}
          >
            {/* Shogi Board Area: In Zen mode, scale up dynamically to fill viewport height/width */}
            <div
              onClick={handleEditMarginClick}
              className={`flex flex-col items-center ${isCompactLayout ? 'gap-0.5' : 'gap-1 sm:gap-1.5'} ${
                isZenMode
                  ? 'h-[96vh] w-[min(calc(100vw-16px),calc((100vh-135px)*0.92))] lg:w-[min(calc(100vw-160px),calc((100vh-135px)*0.92))] max-w-[min(calc(100vw-16px),calc((100vh-135px)*0.92))] lg:max-w-[min(calc(100vw-160px),calc((100vh-135px)*0.92))] justify-center lg:justify-between'
                  : isEmbeddedPane
                    ? 'w-full max-w-[min(480px,calc((100vh-320px)*0.92))] h-full justify-center'
                    : activeMode === 'AI_MATCH'
                      ? 'w-full md:max-w-[min(600px,calc((100vh-210px)*0.92))] h-full justify-start lg:justify-between'
                      : 'w-full md:max-w-[min(540px,calc((100vh-295px)*0.92))] h-full justify-start lg:justify-between'
              }`}
            >
              {!isZenMode &&
                (activeMode === 'QUIZ' || activeMode === 'RESIGN_MATE' || activeMode === 'SHOGI_TRACE') && (
                  <BlindfoldControlBar
                    level={blindfoldLevel}
                    isPeeking={isBlindfoldPeeking}
                    onChangeLevel={(lv) => updateSettings({ blindfoldLevel: lv })}
                    onPeek={handleBlindfoldPeek}
                  />
                )}
              {/* Real-time Sente / Gote Castle Detection Badges (#237) */}
              {!isZenMode && (() => {
                const castles = detectCastlesFromSfen(player.shogi.toSFENString());
                if (!castles.sente && !castles.gote) return null;
                return (
                  <div className="flex w-full items-center justify-center gap-1.5 flex-wrap mb-0.5">
                    {castles.sente && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-[10px] font-bold text-amber-200">
                        <span>{castles.sente.icon}</span>
                        <span>{t('studio.castle_badge_sente', { name: t(castles.sente.nameKey) })}</span>
                      </span>
                    )}
                    {castles.gote && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/40 text-[10px] font-bold text-sky-200">
                        <span>{castles.gote.icon}</span>
                        <span>{t('studio.castle_badge_gote', { name: t(castles.gote.nameKey) })}</span>
                      </span>
                    )}
                  </div>
                );
              })()}
              {/* Compact On-Demand Tactic Clipping Bar (Hidden unless activated) */}
              {!isZenMode &&
                !isPositionEditMode &&
                activeMode === 'STUDY' &&
                (isTacticClipBarOpen ||
                  tacticRangeStart !== null ||
                  tacticRangeEnd !== null) && (
                  <div className="flex w-full flex-wrap items-center justify-between gap-1.5 px-2 py-1 bg-slate-900/90 border border-amber-500/40 rounded-xl mb-1">
                    <span className="text-[11px] font-bold text-amber-300 flex items-center gap-1">
                      <span>✂️</span>
                      <span>{t('studio_menu.tactic_clip_bar_label')}</span>
                    </span>
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          setTacticRangeStart(currentPly);
                          if (tacticRangeEnd !== null && tacticRangeEnd < currentPly) {
                            setTacticRangeEnd(null);
                          }
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
                          tacticRangeStart === currentPly
                            ? 'bg-amber-500 text-slate-950 ring-1 ring-amber-300'
                            : 'bg-slate-800 text-slate-300 hover:text-amber-300'
                        }`}
                        title={t('studio.view_tier.range_start_tooltip', {
                          defaultValue: `現在の手数(${currentPly}手目)を定跡開始地点に設定`,
                          ply: currentPly,
                        })}
                      >
                        {tacticRangeStart !== null
                          ? t('studio.view_tier.range_start_set', {
                              defaultValue: `始:${tacticRangeStart}`,
                              ply: tacticRangeStart,
                            })
                          : t('studio.view_tier.range_start', '定跡開始')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTacticRangeEnd(currentPly);
                          if (tacticRangeStart !== null && tacticRangeStart > currentPly) {
                            setTacticRangeStart(null);
                          }
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
                          tacticRangeEnd === currentPly
                            ? 'bg-amber-500 text-slate-950 ring-1 ring-amber-300'
                            : 'bg-slate-800 text-slate-300 hover:text-amber-300'
                        }`}
                        title={t('studio.view_tier.range_end_tooltip', {
                          defaultValue: `現在の手数(${currentPly}手目)を定跡終了地点に設定`,
                          ply: currentPly,
                        })}
                      >
                        {tacticRangeEnd !== null
                          ? t('studio.view_tier.range_end_set', {
                              defaultValue: `終:${tacticRangeEnd}`,
                              ply: tacticRangeEnd,
                            })
                          : t('studio.view_tier.range_end', '定跡終了')}
                      </button>
                      {(tacticRangeStart !== null || tacticRangeEnd !== null) && (
                        <button
                          type="button"
                          onClick={() => {
                            setTacticRangeStart(null);
                            setTacticRangeEnd(null);
                          }}
                          className="px-1.5 py-0.5 text-[10px] text-slate-400 hover:text-slate-200"
                          title={t('studio.view_tier.range_reset', '範囲リセット')}
                        >
                          ↺
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsSaveTacticModalOpen(true)}
                        className="px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[10px] font-bold flex items-center gap-1 transition"
                      >
                        <span>✂️</span>
                        <span>{t('studio.view_tier.save_tactic_btn', '定跡保存')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsTacticClipBarOpen(false);
                          setTacticRangeStart(null);
                          setTacticRangeEnd(null);
                        }}
                        className="px-1.5 py-0.5 rounded text-[10px] text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition"
                        title={t('studio_menu.tactic_clip_close')}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                )}

              {/* Tier 2 & 3: Inline Broadcast Level AI Evaluation Bar (Hidden during Position Edit Mode) */}
              {!isZenMode && !isPositionEditMode && activeMode === 'STUDY' && (settings.showEvalBar ?? true) && (studioViewTier === 2 || studioViewTier === 3) && (showStudyEval || showStudyBestMove) && (() => {
                const validLocalEval = getLocalEvalForSfen(currentPly, currentSfen);
                const curEval =
                  evalSourceView === 'local'
                    ? (validLocalEval ??
                        (engine.candidatesSfen === currentSfen ? engine.evaluation : null))
                    : (evalHistory.get(currentPly) ??
                        validLocalEval ??
                        (engine.candidatesSfen === currentSfen ? engine.evaluation : null));
                const score =
                  curEval?.scoreCp ??
                  (engine.candidatesSfen === currentSfen ? engine.currentInfo?.scoreCp : undefined) ??
                  0;
                const isMate = curEval?.isMate ?? false;
                const clamped = Math.max(-2000, Math.min(2000, score));
                const senteWinPct = Math.round(50 + (clamped / 2000) * 50);
                const bestMoveUsi =
                  curEval?.bestMove ??
                  (engine.candidatesSfen === currentSfen ? engine.currentInfo?.bestMove : undefined);
                const bestMoveJp = bestMoveUsi ? formatUsiToJapanese(bestMoveUsi, player.shogi.turn, player.shogi) : null;
                const rawPv =
                  curEval?.pv ??
                  (engine.candidatesSfen === currentSfen && engine.currentInfo?.pv
                    ? Array.isArray(engine.currentInfo.pv)
                      ? engine.currentInfo.pv
                      : [engine.currentInfo.pv]
                    : []);

                return (
                  <>
                    {/* Mobile Compact 1-Line AI Strip (Quick Analyze & Tappable Recommended Move) */}
                    <div className="flex md:hidden w-full items-center justify-between gap-1.5 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-[11px] shrink-0">
                      {showStudyEval ? (
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-slate-200 font-mono font-semibold whitespace-nowrap">
                            {isMate
                              ? t('studio.view_tier.eval_mate', '詰み')
                              : `${score > 0 ? '+' : ''}${score} cp`}
                          </span>
                          <div className="w-10 h-1.5 bg-slate-800 rounded-full overflow-hidden flex shrink-0">
                            <div
                              className="h-full bg-gradient-to-r from-amber-600 to-amber-400 transition-all duration-300"
                              style={{ width: `${senteWinPct}%` }}
                            />
                            <div
                              className="h-full bg-gradient-to-r from-sky-400 to-sky-600 transition-all duration-300"
                              style={{ width: `${100 - senteWinPct}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <span />
                      )}

                      {showStudyBestMove && bestMoveUsi && bestMoveUsi !== 'resign' && bestMoveJp && (
                        <button
                          type="button"
                          onClick={() => handlePlayRecommendedMove(bestMoveUsi)}
                          className="px-2 py-0.5 rounded-full bg-amber-500/20 hover:bg-amber-500/30 active:scale-95 border border-amber-500/40 text-amber-300 font-bold text-[11px] flex items-center gap-1 whitespace-nowrap transition truncate"
                          title={bestMoveJp}
                        >
                          <span>🤖</span>
                          <span>{bestMoveJp}</span>
                          <span className="text-[9px]">▶</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          engine.isSearching ? engine.stop() : handleAnalyzeCurrentPosition()
                        }
                        disabled={!engine.isReady && !engine.isSearching}
                        aria-label={
                          engine.isSearching ? t('engine.stop_btn') : t('engine.search_btn')
                        }
                        title={
                          engine.isSearching ? t('engine.stop_btn') : t('engine.search_btn')
                        }
                        className={`px-2 py-0.5 rounded-lg border text-xs font-semibold shrink-0 transition active:scale-95 disabled:opacity-40 ${
                          engine.isSearching
                            ? 'bg-rose-950/70 border-rose-500/50 text-rose-300 animate-pulse'
                            : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                        }`}
                      >
                        {engine.isSearching ? '⏹' : '🔍'}
                      </button>
                    </div>

                    {/* Desktop Broadcast Level AI Evaluation Card */}
                    <div className="hidden md:flex w-full bg-slate-900 border border-slate-800 rounded-xl p-2 flex-col gap-1.5 shadow-sm mb-1 text-xs">
                      {showStudyEval && (
                        <>
                          <div className="flex items-center justify-between text-[11px] font-semibold">
                            <span className="text-amber-400">
                              {t('studio.view_tier.eval_sente', {
                                defaultValue: `▲ 先手 ${senteWinPct}%`,
                                pct: senteWinPct,
                              })}
                            </span>
                            <span className="text-slate-300 font-mono">
                              {isMate ? t('studio.view_tier.eval_mate', '詰み') : `${score > 0 ? '+' : ''}${score} cp`}
                            </span>
                            <span className="text-sky-400">
                              {t('studio.view_tier.eval_gote', {
                                defaultValue: `△ 後手 ${100 - senteWinPct}%`,
                                pct: 100 - senteWinPct,
                              })}
                            </span>
                          </div>
                          <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden flex">
                            <div
                              className="h-full bg-gradient-to-r from-amber-600 to-amber-400 transition-all duration-300"
                              style={{ width: `${senteWinPct}%` }}
                            />
                            <div
                              className="h-full bg-gradient-to-r from-sky-400 to-sky-600 transition-all duration-300"
                              style={{ width: `${100 - senteWinPct}%` }}
                            />
                          </div>
                        </>
                      )}
                      {showStudyBestMove && bestMoveJp && (
                        <div className="flex items-center justify-between text-[10px] text-slate-300 pt-0.5">
                          <span className="flex items-center gap-1">
                            <span>🤖 {t('studio.view_tier.ai_recommend', '推奨:')}</span>
                            <strong className="text-amber-400">{bestMoveJp}</strong>
                          </span>
                          {rawPv && rawPv.length > 0 && (
                            <span className="text-slate-400 truncate max-w-[200px]">
                              {t('studio.view_tier.ai_pv', '筋:')} {rawPv.slice(0, 3).map((mStr, i) => {
                                const s = (player.shogi.turn + i) % 2 === 0 ? 0 : 1;
                                return formatUsiToJapanese(mStr, s as 0 | 1, player.shogi);
                              }).join(' ')}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}

              {/* Fixed 5-Button Position Editor Toolbar (Zero Layout Shift) */}
              {isPositionEditMode && (
                <div className="w-full flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/95 px-2 py-1.5 text-[11px] shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      applyEditedSfenInPlace(HIRATE_SFEN);
                      setEditSelection(null);
                    }}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold transition"
                  >
                    {t('position_editor.btn_hirate')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTsumegoSetupModal(true)}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-bold transition"
                  >
                    {t('position_editor.btn_tsumego')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const pos = parsePositionSfen(player.shogi.toSFENString());
                      applyEditedSfenInPlace(
                        serializePositionSfen({ ...pos, turn: pos.turn === 'b' ? 'w' : 'b' })
                      );
                    }}
                    className="px-2.5 py-1 rounded bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-indigo-200 font-bold transition"
                  >
                    {player.shogi.turn === 0
                      ? t('position_editor.btn_turn_sente')
                      : t('position_editor.btn_turn_gote')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      applyEditedSfenInPlace(ALL_TO_BOX_SFEN);
                      setEditSelection(null);
                    }}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-bold transition"
                  >
                    {t('position_editor.btn_all_to_box')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsBodPasteOpen(true)}
                    className="px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 font-bold transition"
                  >
                    📋 {t('bod_paste.btn_label')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSavePositionModal(true)}
                    className="ml-auto px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold shadow transition"
                  >
                    {t('position_editor.btn_save_library')}
                  </button>
                </div>
              )}

              {/* Board Stage: Top Komadai + Central SVG Board + Promotion Modal + Bottom Komadai */}
              {(() => {
                const isDrill =
                  activeMode === 'QUIZ' || activeMode === 'RESIGN_MATE' || activeMode === 'SHOGI_TRACE';
                const effLv: BlindfoldLevel =
                  isDrill && !isBlindfoldPeeking ? blindfoldLevel : 0;
                return (
                  <div className="relative w-full">
                    <BoardStage
                topKomadai={(() => {
                  const topColor: 0 | 1 = isFlipped ? 0 : 1;
                  const canNormalSelect =
                    (!isMatchActive ||
                      ((displayShogi.turn === 0 ? matchSentePlayer : matchGotePlayer) === 'human' &&
                        (!p2pSession || displayShogi.turn === p2pSession.mySide))) &&
                    !(activeMode === 'SHOGI_TRACE' && traceDeviation?.isAiThinking) &&
                    displayShogi.turn === topColor;
                  return {
                    color: topColor,
                    playerName: isFlipped ? senteName : goteName,
                    isTurn: displayShogi.turn === topColor,
                    hands: isFlipped ? displaySenteHands : displayGoteHands,
                    selectable: isPositionEditMode ? true : canNormalSelect,
                    selectedPiece: isPositionEditMode
                      ? editPreviewState === null &&
                        editSelection?.source === 'hand' &&
                        editSelection.color === topColor
                        ? SFEN_BASE_TO_KIND[editSelection.base]
                        : null
                      : displayShogi.turn === topColor
                        ? selectedPieceFromHand
                        : null,
                    clockNode:
                      !isPositionEditMode && isMatchActive
                        ? (() => {
                            const sideTc = resolveSideTimeControl(
                              matchSession,
                              topColor
                            );
                            const tickingTurn = resolveTickingTurn(
                              player.shogi.turn === 1 ? 1 : 0,
                              clockSwitchMode,
                              isWaitingClockPress
                            );
                            return (
                              <MatchClockTimeText
                                variant="komadai"
                                side={topColor}
                                isActiveTickingSide={tickingTurn === topColor}
                                isMatchEnded={matchResult !== null}
                                baseTimeMin={sideTc.baseTimeMin}
                                byoyomiSec={sideTc.byoyomiSec}
                                remainingSec={
                                  isFlipped
                                    ? senteRemainingSec
                                    : goteRemainingSec
                                }
                                byoyomiRemainingSec={
                                  isFlipped
                                    ? senteByoyomiRemaining
                                    : goteByoyomiRemaining
                                }
                                aiThinking={aiThinkingBudget}
                              />
                            );
                          })()
                        : undefined,
                    onPieceSelect: isPositionEditMode
                      ? (kind) => handleEditHandClick(topColor, kind)
                      : canNormalSelect
                        ? (kind) => {
                            setSelectedPieceFromHand(kind === selectedPieceFromHand ? null : kind);
                            setSelectedSquare(null);
                          }
                        : undefined,
                    onStandClick: isPositionEditMode ? () => handleEditHandClick(topColor) : undefined,
                    isDropTarget:
                      isPositionEditMode &&
                      editPreviewState === null &&
                      canPlaceInHand(editSelection) &&
                      !(editSelection?.source === 'hand' && editSelection.color === topColor),
                    isHumanPlayer:
                      !isPositionEditMode &&
                      isMatchActive &&
                      (isFlipped ? matchSentePlayer : matchGotePlayer) === 'human',
                    isFlippedPlayer:
                      !isPositionEditMode &&
                      isMatchActive &&
                      matchSentePlayer === 'human' &&
                      matchGotePlayer === 'human',
                    isFlippedBoard: isFlipped,
                    onViewKifuSheet: () => {
                      setKifuSheetViewerSide(topColor);
                      setShowKifuSheet(true);
                    },
                    onHint: handleRequestMatchHint,
                    onResign: handleResignMatch,
                    className: `w-full shrink-0${effLv === 1 ? ' [&_svg]:brightness-0' : effLv === 3 ? ' [&_svg]:opacity-0' : ''}`,
                  };
                })()}
                onBoardWrapperClick={handleEditMarginClick}
                boardProps={{
                  diffHighlightSquares: isEmbeddedPane
                    ? dualDiffSquares
                    : undefined,
                  shogi: displayShogi,
                  isFlipped,
                  blindfoldLevel: effLv,
                  selectedSquare: isPositionEditMode
                    ? editPreviewState === null && editSelection?.source === 'board'
                      ? { x: editSelection.x, y: editSelection.y }
                      : null
                    : selectedSquare,
                  targetSquares: isPositionEditMode ? [] : targetSquares,
                  lastMove: isPositionEditMode ? (editPreviewState?.lastMove ?? null) : lastMoveObj,
                  hintSquares: isPositionEditMode
                    ? []
                    : hintHighlightMove
                      ? hintHighlightMove.from
                        ? [hintHighlightMove.from, hintHighlightMove.to]
                        : [hintHighlightMove.to]
                      : (activeProgressiveHint?.highlightSquares ?? []),
                  assistConfig,
                  assistViewerColor: effectiveAssistViewerColor,
                  threatArrow: (() => {
                    if (isZenMode) return null;
                    const arrowUsi = activeBlunderWarning?.refutationUsi ?? activeThreat?.usi;
                    if (!arrowUsi) return null;
                    const parsed = parseUsiMove(arrowUsi, displayShogi);
                    if (!parsed) return null;
                    const dropCharMap: Record<string, string> = {
                      P: '歩',
                      L: '香',
                      N: '桂',
                      S: '銀',
                      G: '金',
                      B: '角',
                      R: '飛',
                    };
                    const dropPrefix =
                      !parsed.from && arrowUsi.length >= 2 && arrowUsi[1] === '*'
                        ? dropCharMap[arrowUsi[0]?.toUpperCase() ?? '']
                        : undefined;
                    const refutationColor: 0 | 1 =
                      activeBlunderWarning
                        ? (displayShogi.turn === 1 ? 1 : 0)
                        : activeThreat!.opponentColor;
                    return {
                      from: parsed.from,
                      to: parsed.to,
                      label: activeBlunderWarning
                        ? t('blunder_warning.arrow_badge')
                        : t('opponent_threat.arrow_badge'),
                      dropPieceLabel: dropPrefix,
                      dropPieceColor: refutationColor,
                    };
                  })(),
                  candidateArrows: (() => {
                    if (
                      isZenMode ||
                      isPositionEditMode ||
                      activeMode !== 'STUDY' ||
                      studioViewTier !== 3 ||
                      !showStudyCandidates
                    ) {
                      return [];
                    }
                    const localEval = getLocalEvalForSfen(currentPly, currentSfen);
                    const curEval =
                      evalSourceView === 'local'
                        ? (localEval ??
                            (engine.candidatesSfen === currentSfen ? engine.evaluation : null))
                        : (evalHistory.get(currentPly) ??
                            localEval ??
                            (engine.candidatesSfen === currentSfen ? engine.evaluation : null));
                    const liveCandidates =
                      engine.candidatesSfen === currentSfen && engine.candidates.length > 0
                        ? engine.candidates
                        : null;
                    const multiCandidates =
                      evalSourceView === 'local'
                        ? (curEval?.candidates && curEval.candidates.length > 0
                            ? curEval.candidates
                            : liveCandidates)
                        : (curEval?.candidates && curEval.candidates.length > 0
                            ? curEval.candidates
                            : localEval?.candidates && localEval.candidates.length > 0
                              ? localEval.candidates
                              : activeSpotPosition?.result?.candidates &&
                                  activeSpotPosition.result.candidates.length > 0
                                ? activeSpotPosition.result.candidates
                                : liveCandidates);
                    const usiEntries: Array<{ rank: number; usi: string }> = [];
                    if (multiCandidates && multiCandidates.length > 0) {
                      const sorted = [...multiCandidates]
                        .sort((a, b) => a.multipv - b.multipv)
                        .slice(0, studyMultiPv);
                      sorted.forEach((c, idx) => {
                        if (c.usi) {
                          usiEntries.push({
                            rank: c.multipv >= 1 ? c.multipv : idx + 1,
                            usi: c.usi,
                          });
                        }
                      });
                    } else {
                      const liveBest =
                        engine.candidatesSfen === currentSfen
                          ? (engine.currentInfo?.bestMove ?? engine.currentInfo?.pv?.[0])
                          : undefined;
                      const singleUsi = curEval?.bestMove ?? liveBest;
                      if (singleUsi) {
                        usiEntries.push({ rank: 1, usi: singleUsi });
                      }
                    }
                    const dropCharMap: Record<string, string> = {
                      P: '歩',
                      L: '香',
                      N: '桂',
                      S: '銀',
                      G: '金',
                      B: '角',
                      R: '飛',
                    };
                    const arrows: StudioCandidateArrow[] = [];
                    for (const entry of usiEntries) {
                      const parsed = parseUsiMove(entry.usi, displayShogi);
                      if (!parsed) continue;
                      const label =
                        entry.rank === 1
                          ? t('studio.view_tier.arrow_best', '最')
                          : entry.rank === 2
                            ? t('studio.view_tier.arrow_second', '次')
                            : String(entry.rank);
                      const dropPrefix =
                        !parsed.from && entry.usi.length >= 2 && entry.usi[1] === '*'
                          ? dropCharMap[entry.usi[0]?.toUpperCase() ?? '']
                          : undefined;
                      arrows.push({
                        from: parsed.from,
                        to: parsed.to,
                        rank: entry.rank,
                        label,
                        dropPieceLabel: dropPrefix,
                        dropPieceColor: displayShogi.turn === 1 ? 1 : 0,
                      });
                    }
                    return arrows;
                  })(),
                  onSquareClick: handleSquareClick,
                  onSquareContextMenu: isPositionEditMode
                    ? (sq) => handleEditSquareRightClick(sq)
                    : undefined,
                  className: 'h-full w-auto max-w-full',
                }}
                boardOverlay={
                  !isPositionEditMode &&
                  pendingPromotion && (
                    <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center z-20 rounded animate-fade-in">
                      <div className="bg-slate-900 border border-amber-500/60 rounded-xl p-5 shadow-2xl text-center space-y-4 max-w-xs">
                        <h4 className="text-sm font-bold text-amber-300">
                          {t('studio.promote_dialog.title', '駒を成りますか？')}
                        </h4>
                        <div className="flex items-center justify-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              if (activeMode === 'QUIZ') {
                                const moveUsi = toUsi(pendingPromotion.from, pendingPromotion.to, pendingPromotion.pieceKind, true);
                                executeQuizAttempt(moveUsi, pendingPromotion.from, pendingPromotion.to, pendingPromotion.pieceKind, true);
                              } else if (activeMode === 'SHOGI_TRACE') {
                                executeTraceMove(pendingPromotion.from, pendingPromotion.to, pendingPromotion.pieceKind, true);
                              } else {
                                executeStudyMove(pendingPromotion.from, pendingPromotion.to, pendingPromotion.pieceKind, true);
                              }
                            }}
                            className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-sm shadow transition active:scale-95"
                          >
                            {t('studio.promote_dialog.promote', '成る (Promote)')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (activeMode === 'QUIZ') {
                                const moveUsi = toUsi(pendingPromotion.from, pendingPromotion.to, pendingPromotion.pieceKind, false);
                                executeQuizAttempt(moveUsi, pendingPromotion.from, pendingPromotion.to, pendingPromotion.pieceKind, false);
                              } else if (activeMode === 'SHOGI_TRACE') {
                                executeTraceMove(pendingPromotion.from, pendingPromotion.to, pendingPromotion.pieceKind, false);
                              } else {
                                executeStudyMove(pendingPromotion.from, pendingPromotion.to, pendingPromotion.pieceKind, false);
                              }
                            }}
                            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold text-sm transition active:scale-95"
                          >
                            {t('studio.promote_dialog.stay', '不成 (Stay)')}
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                }
                bottomKomadai={(() => {
                  const bottomColor: 0 | 1 = isFlipped ? 1 : 0;
                  const canNormalSelect =
                    (!isMatchActive ||
                      ((displayShogi.turn === 0 ? matchSentePlayer : matchGotePlayer) === 'human' &&
                        (!p2pSession || displayShogi.turn === p2pSession.mySide))) &&
                    !(activeMode === 'SHOGI_TRACE' && traceDeviation?.isAiThinking) &&
                    displayShogi.turn === bottomColor;
                  return {
                    color: bottomColor,
                    playerName: isFlipped ? goteName : senteName,
                    isTurn: displayShogi.turn === bottomColor,
                    hands: isFlipped ? displayGoteHands : displaySenteHands,
                    selectable: isPositionEditMode ? true : canNormalSelect,
                    selectedPiece: isPositionEditMode
                      ? editPreviewState === null &&
                        editSelection?.source === 'hand' &&
                        editSelection.color === bottomColor
                        ? SFEN_BASE_TO_KIND[editSelection.base]
                        : null
                      : displayShogi.turn === bottomColor
                        ? selectedPieceFromHand
                        : null,
                    clockNode:
                      !isPositionEditMode && isMatchActive
                        ? (() => {
                            const sideTc = resolveSideTimeControl(
                              matchSession,
                              bottomColor
                            );
                            const tickingTurn = resolveTickingTurn(
                              player.shogi.turn === 1 ? 1 : 0,
                              clockSwitchMode,
                              isWaitingClockPress
                            );
                            return (
                              <MatchClockTimeText
                                variant="komadai"
                                side={bottomColor}
                                isActiveTickingSide={tickingTurn === bottomColor}
                                isMatchEnded={matchResult !== null}
                                baseTimeMin={sideTc.baseTimeMin}
                                byoyomiSec={sideTc.byoyomiSec}
                                remainingSec={
                                  isFlipped
                                    ? goteRemainingSec
                                    : senteRemainingSec
                                }
                                byoyomiRemainingSec={
                                  isFlipped
                                    ? goteByoyomiRemaining
                                    : senteByoyomiRemaining
                                }
                                aiThinking={aiThinkingBudget}
                              />
                            );
                          })()
                        : undefined,
                    onPieceSelect: isPositionEditMode
                      ? (kind) => handleEditHandClick(bottomColor, kind)
                      : canNormalSelect
                        ? (kind) => {
                            setSelectedPieceFromHand(kind === selectedPieceFromHand ? null : kind);
                            setSelectedSquare(null);
                          }
                        : undefined,
                    onStandClick: isPositionEditMode ? () => handleEditHandClick(bottomColor) : undefined,
                    isDropTarget:
                      isPositionEditMode &&
                      editPreviewState === null &&
                      canPlaceInHand(editSelection) &&
                      !(editSelection?.source === 'hand' && editSelection.color === bottomColor),
                    isHumanPlayer:
                      !isPositionEditMode &&
                      isMatchActive &&
                      (isFlipped ? matchGotePlayer : matchSentePlayer) === 'human',
                    isFlippedPlayer: false,
                    isFlippedBoard: isFlipped,
                    onViewKifuSheet: () => {
                      setKifuSheetViewerSide(bottomColor);
                      setShowKifuSheet(true);
                    },
                    onHint: handleRequestMatchHint,
                    onResign: handleResignMatch,
                    className: `w-full shrink-0${effLv === 1 ? ' [&_svg]:brightness-0' : effLv === 3 ? ' [&_svg]:opacity-0' : ''}`,
                  };
                })()}
              />
                  </div>
                );
              })()}

              {/* Mobile Board-Bottom 3-Way Fusion Strip & Half-Sheet (#99) */}
              {!isZenMode && !isPositionEditMode && activeMode === 'STUDY' && (() => {
                const activeEval =
                  evalSourceView === 'local'
                    ? (getLocalEvalForSfen(currentPly, currentSfen) ??
                        (engine.candidatesSfen === currentSfen ? engine.evaluation : null))
                    : (evalHistory.get(currentPly) ??
                        getLocalEvalForSfen(currentPly, currentSfen) ??
                        (engine.candidatesSfen === currentSfen ? engine.evaluation : null));
                const activeCands =
                  getLocalEvalForSfen(currentPly, currentSfen)?.candidates ??
                  (engine.candidatesSfen === currentSfen ? engine.candidates : []);
                const topCand = activeCands[0];
                const topUsi = topCand?.pv?.[0];
                const bestMoveLabel = topUsi
                  ? formatUsiToJapanese(topUsi, displayShogi.turn as 0 | 1, displayShogi)
                  : null;
                const evalScoreLabel = activeEval
                  ? activeEval.scoreCp > 0
                    ? `+${activeEval.scoreCp}`
                    : `${activeEval.scoreCp}`
                  : null;

                return (
                  <MobileBoardFusionStrip
                    studioViewTier={studioViewTier}
                    currentPly={currentPly}
                    totalPlies={totalPlies}
                    lastMoveText={
                      (currentPly <= player.getMaxTesuu()
                        ? player.getReadableKifu(currentPly)
                        : '') || t('studio.position_summary.start_pos')
                    }
                    hasForks={(player.forkPointers?.length ?? 0) > 0}
                    canGoBack={currentPly > 0}
                    canGoForward={currentPly < totalPlies}
                    kifuSteps={kifuSteps.map((s) => ({
                      kifu: s.kifu,
                      hasForks: (s.forks?.length ?? 0) > 0,
                    }))}
                    bestMoveLabel={bestMoveLabel}
                    evalScoreLabel={evalScoreLabel}
                    hasThreatAlert={Boolean(
                      assistConfig.enabled && assistConfig.showOpponentThreat && activeThreat
                    )}
                    hasBlunderAlert={Boolean(activeBlunderWarning)}
                    hasEndgameAlert={activeEndgameAlerts.length > 0}
                    canUndo={canUndoLastMove}
                    candidates={activeCands.slice(0, 3).map((c, idx) => {
                      const usi = c.pv?.[0] ?? '';
                      const pvText =
                        c.pv && c.pv.length > 0
                          ? formatThreatPvMoves(c.pv, currentSfen, 5).join(' ')
                          : undefined;
                      return {
                        rank: idx + 1,
                        usi,
                        japaneseMove: usi ? formatUsiToJapanese(usi, displayShogi.turn as 0 | 1, displayShogi) : '',
                        scoreLabel: c.scoreCp > 0 ? `+${c.scoreCp}` : `${c.scoreCp}`,
                        pvText,
                      };
                    })}
                    assistSummaryNode={
                      assistConfig.enabled && assistConfig.showMaterialImpasse ? (
                        <MaterialImpasseStrip shogi={displayShogi} className="w-full shrink-0" />
                      ) : null
                    }
                    onGoStart={() => goToPly(0)}
                    onGoPrev={() => goToPly(currentPly - 1)}
                    onGoNext={() => goToPly(currentPly + 1)}
                    onGoEnd={() => goToPly(totalPlies)}
                    onUndo={handleUndoLastMove}
                    onSelectPly={(ply) => goToPly(ply)}
                    onPlayCandidate={handlePlayRecommendedMove}
                  />
                );
              })()}

              {/* Mobile Embedded Shogi Trace Bar (Directly visible beneath the board on smartphone screens) */}
              {!isZenMode && activeMode === 'SHOGI_TRACE' && (
                <div className="lg:hidden w-full max-w-sm px-1.5 py-1 space-y-1.5 shrink-0">
                  {traceFeedback && (
                    <div
                      className={`p-2 rounded-lg border text-xs font-bold ${
                        traceFeedback.includes('正解') || traceFeedback.includes('Correct')
                          ? 'bg-emerald-950/60 border-emerald-500/70 text-emerald-200'
                          : traceFeedback.includes('ヒント') || traceFeedback.includes('Hint')
                          ? 'bg-amber-950/60 border-amber-500/70 text-amber-200'
                          : 'bg-rose-950/60 border-rose-500/70 text-rose-200'
                      }`}
                    >
                      {traceFeedback}
                    </div>
                  )}
                  <div className="bg-slate-900/90 border border-slate-800 rounded-lg px-2.5 py-2 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-amber-300">✍️ {t('studio.tabs.trace')}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const next = player.getMove(currentPly + 1);
                            if (next) {
                              const pieceLabel = PIECE_KIND_LABEL[next.piece] || next.piece;
                              setTraceFeedback(t('studio.trace.hint_msg', { piece: pieceLabel }));
                            }
                          }}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-semibold text-[11px] transition"
                        >
                          {t('studio.trace.hint_btn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (currentPly >= totalPlies) return;
                            setTraceStats((prev) => ({ ...prev, skipped: prev.skipped + 1 }));
                            goToPly(currentPly + 1);
                            setTraceFeedback(t('studio.trace.skipped_feedback', '⏭️ スキップして次の手へ進みました'));
                          }}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-semibold text-[11px] transition"
                        >
                          {t('studio.trace.skip_btn', '⏭️ スキップ')}
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-1 text-[10px] font-mono text-center pt-1 border-t border-slate-800/80">
                      <span className="text-emerald-300">✨ {traceStats.exact}</span>
                      <span className="text-sky-300">🔍 {traceExploredCount}</span>
                      <span className="text-amber-300">🌿 {traceBranchesAddedCount}</span>
                    </div>
                  </div>
                  {traceDeviation && (
                    <TraceComparisonPanel
                      anchorPly={traceDeviation.anchorPly}
                      anchorEvalCp={traceDeviation.anchorEvalCp}
                      proMoves={traceProMoves}
                      userMoves={traceDeviation.userMoves}
                      aiBestLine={traceDeviation.aiBestLine}
                      isAiThinking={traceDeviation.isAiThinking}
                      savedMyLine={traceDeviation.savedMyLine}
                      savedAiLine={traceDeviation.savedAiLine}
                      isComparisonRevealed={traceDeviation.isComparisonRevealed}
                      reviewRoute={traceDeviation.reviewRoute}
                      reviewStepIndex={traceDeviation.reviewStepIndex}
                      onSelectReview={(route, step) =>
                        setTraceDeviation((prev) =>
                          prev ? { ...prev, reviewRoute: route, reviewStepIndex: step } : null
                        )
                      }
                      onRevealComparison={handleRevealTraceComparison}
                      onSaveMyLineAsBranch={() =>
                        handleSaveTraceLineAsBranch(
                          traceDeviation.userMoves.map((m) => m.usi),
                          'user'
                        )
                      }
                      onSaveAiLineAsBranch={() =>
                        handleSaveTraceLineAsBranch(traceDeviation.aiBestLine.moves, 'ai')
                      }
                      onReturnToAnchor={() => {
                        const anchor = traceDeviation.anchorPly;
                        const anchorFork = traceDeviation.anchorForkPointers;
                        goToPly(anchor, anchorFork.length > 0 ? anchorFork : undefined);
                      }}
                      onAdvanceMainline={() => {
                        const anchor = traceDeviation.anchorPly;
                        const anchorFork = traceDeviation.anchorForkPointers;
                        if (anchor < totalPlies) {
                          goToPly(anchor + 1, anchorFork.length > 0 ? anchorFork : undefined);
                        }
                      }}
                      hasNextMainlineMove={traceDeviation.anchorPly < totalPlies}
                    />
                  )}
                </div>
              )}

              {/* Mobile Embedded Quiz Card (Directly visible beneath the board on smartphone screens) */}
              {!isZenMode && activeMode === 'QUIZ' && (
                <div className="lg:hidden w-full max-w-sm px-1.5 py-1 space-y-1.5 shrink-0">
                  {quizPool.length > 0 && (
                    <div className="rounded-lg bg-slate-900/90 border border-slate-800 px-2 py-1.5 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setIsQuizFilterOpen((o) => !o)}
                          className={`font-bold flex items-center gap-1 ${
                            hasActiveQuizFilter ? 'text-amber-300' : 'text-slate-300'
                          }`}
                        >
                          <span>🔍</span>
                          <span>{t('quiz.filter.title')}</span>
                          <span className="font-mono text-[10px] text-slate-400">
                            ({t('quiz.filter.count_badge', {
                              matched: filteredQuizPool.length,
                              total: quizPool.length,
                            })})
                          </span>
                        </button>
                        {hasActiveQuizFilter && (
                          <button
                            type="button"
                            onClick={() => handleUpdateQuizFilter(DEFAULT_QUIZ_POOL_FILTER)}
                            className="text-[10px] font-semibold text-amber-300 underline"
                          >
                            {t('quiz.filter.reset')}
                          </button>
                        )}
                      </div>
                      {isQuizFilterOpen && (
                        <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-800/80">
                          <select
                            aria-label={t('quiz.filter.my_folder')}
                            value={quizFilter.myFilterId}
                            onChange={(e) =>
                              handleUpdateQuizFilter({
                                ...quizFilter,
                                myFilterId: e.target.value,
                              })
                            }
                            className="w-full rounded bg-slate-950 border border-slate-700 px-1.5 py-1 text-[10px] text-slate-200"
                          >
                            <option value="all">
                              {t('quiz.filter.my_folder')}: {t('quiz.filter.all')}
                            </option>
                            {quizMyFilterPresets.map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.name}
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label={t('quiz.filter.tag')}
                            value={quizFilter.tag}
                            onChange={(e) =>
                              handleUpdateQuizFilter({
                                ...quizFilter,
                                tag: e.target.value,
                              })
                            }
                            className="w-full rounded bg-slate-950 border border-slate-700 px-1.5 py-1 text-[10px] text-slate-200"
                          >
                            <option value="all">
                              {t('quiz.filter.tag')}: {t('quiz.filter.all')}
                            </option>
                            {availableQuizTags.map((tag) => (
                              <option key={tag} value={tag}>
                                {tag}
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label={t('quiz.filter.type')}
                            value={quizFilter.quizType}
                            onChange={(e) =>
                              handleUpdateQuizFilter({
                                ...quizFilter,
                                quizType: e.target.value as 'all' | TacticalQuizType,
                              })
                            }
                            className="w-full rounded bg-slate-950 border border-slate-700 px-1.5 py-1 text-[10px] text-slate-200"
                          >
                            <option value="all">
                              {t('quiz.filter.type')}: {t('quiz.filter.all')}
                            </option>
                            <option value="attack">{t('quiz.filter.type_attack')}</option>
                            <option value="defense">{t('quiz.filter.type_defense')}</option>
                            <option value="race">{t('quiz.filter.type_race')}</option>
                            <option value="mate">{t('quiz.filter.type_mate')}</option>
                          </select>
                          <select
                            aria-label={t('quiz.filter.recent')}
                            value={String(quizFilter.recentDays)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              handleUpdateQuizFilter({
                                ...quizFilter,
                                recentDays: raw === '7' ? 7 : raw === '30' ? 30 : 'all',
                              });
                            }}
                            className="w-full rounded bg-slate-950 border border-slate-700 px-1.5 py-1 text-[10px] text-slate-200"
                          >
                            <option value="all">
                              {t('quiz.filter.recent')}: {t('quiz.filter.all')}
                            </option>
                            <option value="7">{t('quiz.filter.recent_7d')}</option>
                            <option value="30">{t('quiz.filter.recent_30d')}</option>
                          </select>
                        </div>
                      )}
                    </div>
                  )}
                  {!currentQuizCard ? (
                    <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 text-center space-y-2">
                      <div className="text-xs font-bold text-slate-200">
                        {quizPool.length > 0 && hasActiveQuizFilter
                          ? t('quiz.filter.empty_filtered')
                          : `🎯 ${t('quiz.pool.empty')}`}
                      </div>
                      {quizPool.length > 0 && hasActiveQuizFilter ? (
                        <button
                          type="button"
                          onClick={() => handleUpdateQuizFilter(DEFAULT_QUIZ_POOL_FILTER)}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-xs shadow transition"
                        >
                          {t('quiz.filter.reset')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => navigate('/library?tab=quiz')}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-xs shadow transition"
                        >
                          📚 {t('studio.library_modal.tab_library', '棋譜ライブラリから選ぶ')}
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {currentQuizCard.title && (
                        <div className="px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-800 text-[11px] font-bold text-slate-100 truncate">
                          🎯 {currentQuizCard.title}
                        </div>
                      )}
                      <div className="px-2.5 py-1.5 rounded-lg bg-amber-950/30 border border-amber-900/40 text-xs flex items-center justify-between">
                        <span className="font-bold text-slate-200">
                          {t('studio.quiz_inline.prompt_turn', {
                            turn: currentQuizCard.sideToMove === 'b' ? t('studio.position_summary.turn_sente', '▲ 先手') : t('studio.position_summary.turn_gote', '△ 後手'),
                          })}
                        </span>
                        <span className="font-mono text-[11px] text-amber-300">
                          {t('studio.quiz_inline.question_progress', {
                            current: activeQuizIndex + 1,
                            total: filteredQuizPool.length,
                          })}
                        </span>
                      </div>

                      {/* Mobile Compact Quiz Replay Controller */}
                      {quizReplayState?.isActive && (
                        <div className="p-2 rounded-lg bg-slate-900 border border-amber-500/50 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-amber-300 text-[11px]">
                              {t('studio.quiz_inline.replay_title', {
                                current: quizReplayState.currentIndex,
                                total: quizReplayState.moves.length,
                              })}
                            </span>
                            <button
                              type="button"
                              onClick={handleExitQuizReplay}
                              className="text-[10px] text-slate-400 hover:text-slate-200 underline"
                            >
                              {t('studio.quiz_inline.return_to_question', '出題局面に戻る')}
                            </button>
                          </div>
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleQuizReplayStep('first')}
                                className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[11px] font-mono"
                              >
                                |&lt;
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuizReplayStep('prev')}
                                disabled={quizReplayState.currentIndex <= 0}
                                className="px-2.5 py-1 rounded bg-slate-800 disabled:opacity-30 text-slate-200 text-[11px] font-bold"
                              >
                                ◀
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuizReplayStep('next')}
                                disabled={quizReplayState.currentIndex >= quizReplayState.moves.length}
                                className="px-2.5 py-1 rounded bg-slate-800 disabled:opacity-30 text-slate-200 text-[11px] font-bold"
                              >
                                ▶
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuizReplayStep('last')}
                                className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[11px] font-mono"
                              >
                                &gt;|
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={handleToggleQuizReplayPlay}
                              className="px-2.5 py-1 rounded bg-amber-600 text-slate-950 font-bold text-[11px]"
                            >
                              {quizReplayState.isPlaying
                                ? t('studio.quiz_inline.replay_stop', '⏸ 停止')
                                : t('studio.quiz_inline.replay_play', '▶ 自動再生')}
                            </button>
                          </div>
                        </div>
                      )}
                  {/* Verdict & Explanation Banner */}
                  {quizVerdict !== null && (
                    <div
                      className={`p-2 rounded-lg border text-xs space-y-1 shadow ${
                        quizVerdict === 'best'
                          ? 'bg-emerald-950/70 border-emerald-500/70 text-emerald-200'
                          : quizVerdict === 'acceptable'
                          ? 'bg-sky-950/70 border-sky-500/70 text-sky-200'
                          : 'bg-rose-950/70 border-rose-500/70 text-rose-200'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span className="flex items-center gap-1.5">
                          <span>
                            {quizVerdict === 'best'
                              ? t('studio.quiz_inline.verdict_best', '🎉 最善手! 一致しました')
                              : quizVerdict === 'acceptable'
                              ? t('studio.quiz_inline.verdict_acceptable', '✨ 許容手（好手）')
                              : t('studio.quiz_inline.verdict_wrong', '❌ 惜しい、もう一度')}
                          </span>
                          {quizEvalLossCp !== null && (
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.2 rounded ${
                                quizVerdict === 'best'
                                  ? 'bg-emerald-900 text-emerald-300'
                                  : quizVerdict === 'acceptable'
                                  ? 'bg-sky-900 text-sky-300'
                                  : 'bg-rose-900 text-rose-300'
                              }`}
                            >
                              {quizEvalLossCp === 0 ? '±0' : `-${quizEvalLossCp} cp`}
                            </span>
                          )}
                        </span>
                        {quizVerdict === 'wrong' && !isAnswerRevealed ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (currentQuizCard) {
                                loadQuizPosition(currentQuizCard);
                              }
                            }}
                            className="px-2.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-rose-500/40 text-amber-300 text-xs font-bold shadow"
                          >
                            {t('studio.quiz_inline.retry_btn', '🔄 やり直す')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleNextQuizCard}
                            className="px-2.5 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-slate-950 text-xs font-black shadow"
                          >
                            {t('studio.quiz_inline.next_btn', '次へ進む ➔')}
                          </button>
                        )}
                      </div>

                      {/* Move Details & Explanation */}
                      <div className="text-[11px] pt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-slate-700/40">
                        {quizLastPlayedMove && (
                          <span>
                            {t('studio.quiz_inline.last_move', {
                              defaultValue: `着手: ${quizLastPlayedMove}`,
                              move: quizLastPlayedMove,
                            })}
                          </span>
                        )}
                        {currentQuizCard && (quizVerdict !== 'wrong' || isAnswerRevealed) && (
                          <span>
                            {t('studio.quiz_inline.ai_best_move', {
                              defaultValue: 'AI最善手: {{move}}',
                              move: (() => {
                                const baseP = createQuizBasePlayer(currentQuizCard);
                                return formatUsiToJapanese(
                                  currentQuizCard.bestMove,
                                  currentQuizCard.sideToMove === 'w' ? 1 : 0,
                                  baseP.shogi
                                );
                              })(),
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 3-Choice selection buttons embedded under board (with score delta tags after answer) */}
                  {currentQuizCard?.choices && currentQuizCard.choices.length > 0 && (mobileChoicesVisible || quizVerdict !== null) && (
                    <div className="space-y-1 animate-fade-in">
                      <div className="text-[11px] font-bold text-slate-400 flex items-center justify-between px-0.5">
                        <span>{t('studio.quiz_inline.choices_heading', '💡 選択肢 (三択)')}</span>
                        {quizVerdict === null && (
                          <span className="text-[10px] text-amber-400/80">{t('studio.quiz_inline.choices_sub', '候補から選択')}</span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 gap-1">
                        {currentQuizCard.choices.map((choice) => {
                          const isFinished = quizVerdict === 'best' || quizVerdict === 'acceptable' || isAnswerRevealed;
                          const isSelectedAndBest = isFinished && choice.isCorrect;
                          const turnColor: 0 | 1 = currentQuizCard.sideToMove === 'w' ? 1 : 0;
                          const label =
                            choice.label ||
                            (() => {
                              const baseP = createQuizBasePlayer(currentQuizCard);
                              return formatUsiToJapanese(choice.usi, turnColor, baseP.shogi);
                            })();

                          return (
                            <div key={`mobile-choice-${choice.usi}`} className="space-y-0.5">
                              <button
                                type="button"
                                onClick={() => executeQuizAttempt(choice.usi)}
                                className={`w-full py-1.5 px-2.5 rounded-lg border text-xs font-bold transition flex items-center justify-between ${
                                  isSelectedAndBest
                                    ? 'bg-emerald-950/80 border-emerald-500 text-emerald-200 shadow'
                                    : isFinished && !choice.isCorrect
                                    ? 'bg-slate-900/50 border-slate-800 text-slate-400'
                                    : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-amber-600 hover:text-slate-950 hover:border-amber-500'
                                }`}
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="text-sm">{label}</span>
                                  {choice.role === 'actual' && isFinished && (
                                    <span className="text-[9px] px-1 py-0.2 rounded bg-amber-500/10 text-amber-300 border border-amber-500/30">
                                      {t('studio.quiz_inline.choice_role_actual', '実戦手')}
                                    </span>
                                  )}
                                  {choice.role === 'best' && isFinished && (
                                    <span className="text-[9px] px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                      {t('studio.quiz_inline.choice_role_best', 'AI最善')}
                                    </span>
                                  )}
                                </div>
                                {isFinished && choice.scoreDelta !== undefined && (
                                  <span
                                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                                      choice.isCorrect
                                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                        : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                    }`}
                                  >
                                    {choice.isCorrect ? t('studio.quiz_inline.choice_best_label', '最善手') : `${choice.scoreDelta} cp`}
                                  </span>
                                )}
                              </button>

                              {/* Mobile PV Playback Trigger */}
                              {isFinished && (choice.continuationPv || [choice.usi]).length > 0 && (
                                <div className="flex items-center justify-between px-1 text-[10px] text-slate-400">
                                  <span className="truncate text-slate-500">
                                    {choice.explanation || (choice.isCorrect ? t('studio.quiz_inline.choice_default_exp_best', '最善の継続進行') : t('studio.quiz_inline.choice_default_exp_counter', '相手からの反撃'))}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handlePlayPvContinuation(choice.continuationPv || [choice.usi], choice.usi)}
                                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-amber-600 hover:text-slate-950 text-amber-300 font-bold transition flex items-center gap-0.5"
                                  >
                                    <span>▶</span>
                                    <span>{t('studio.quiz_inline.play_pv_btn', '変化を盤面再生')}</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Quick Bottom Control Buttons: Hint, Reveal, Next */}
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileChoicesVisible(true);
                      }}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-amber-300 font-semibold text-xs transition flex items-center justify-center gap-1"
                    >
                      <span>💡</span>
                      <span>{mobileChoicesVisible ? t('studio.quiz_inline.choices_visible_label', '三択表示中') : t('studio.quiz_inline.show_choices_btn', '三択を見る')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileChoicesVisible(true);
                        if (currentQuizCard) {
                          executeQuizAttempt(currentQuizCard.bestMove);
                        }
                      }}
                      className="flex-1 py-1.5 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 font-semibold text-xs transition"
                    >
                      {t('studio.quiz_inline.reveal_btn', '👁️ 正解')}
                    </button>
                      <button
                        type="button"
                        onClick={handleNextQuizCard}
                        className="flex-1 py-1.5 px-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-xs transition active:scale-95 shadow"
                      >
                        {t('studio.quiz_inline.next_card_btn', '次へ ➔')}
                      </button>
                    </div>
                    <div className="flex items-center justify-between pt-0.5 px-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={async () => {
                          const games = loadSavedStudioGames();
                          const targetGame = games.find((g) => g.id === currentQuizCard.sourceGameId);
                          if (targetGame) {
                            await handleOpenGame(targetGame, currentQuizCard.ply);
                            setActiveMode('STUDY');
                            setMobileActiveTab('board');
                          }
                        }}
                        className="text-amber-400 hover:underline flex items-center gap-1"
                      >
                        <span>🌳</span>
                        <span>{t('studio.quiz_inline.study_source_game', '元の棋譜で研究')}</span>
                      </button>
                    </div>
                    </>
                  )}
                </div>
              )}

              {/* Piece Box (Edit Mode) OR Navigation / Quick Quiz Controls (Fixed Height Zero Layout Shift) */}
              {isPositionEditMode ? (() => {
                const pos = parsePositionSfen(displayShogi.toSFENString());
                const boxCounts = getPieceBoxCounts(pos);
                const availableBoxBases = PIECE_ORDER.filter((base) => boxCounts[base] > 0);
                const canReturnToBox =
                  editPreviewState === null &&
                  (editSelection?.source === 'board' || editSelection?.source === 'hand');
                return (
                  <div
                    onClick={() => handleEditBoxClick()}
                    title={canReturnToBox ? t('position_editor.piece_box_drop_hint') : undefined}
                    className={`w-full h-[44px] px-3 py-1 rounded-lg border flex items-center justify-between gap-2 shrink-0 transition-colors ${
                      canReturnToBox
                        ? 'bg-amber-950/30 border-amber-400/80 ring-1 ring-amber-400/40 cursor-pointer'
                        : 'bg-slate-900/95 border-slate-800'
                    }`}
                  >
                    <span className="text-[11px] font-bold text-slate-400 shrink-0">
                      {t('position_editor.piece_box_label')}
                    </span>
                    <div className="flex items-center gap-1.5 overflow-x-auto py-1 px-0.5">
                      {availableBoxBases.length === 0 ? (
                        <span className="text-[11px] text-slate-600 font-mono px-1">-</span>
                      ) : (
                        availableBoxBases.map((base) => {
                          const cnt = boxCounts[base];
                          const isSel =
                            editPreviewState === null &&
                            editSelection?.source === 'box' &&
                            editSelection.base === base;
                          const { col, row } = getPieceSpriteCoords(SFEN_BASE_TO_KIND[base], false);
                          return (
                            <button
                              key={base}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleEditBoxClick(base);
                              }}
                              title={`${t(`position_editor.piece_${base}`)} ×${cnt}`}
                              className={`relative inline-flex items-center justify-center w-[28px] h-[30px] rounded p-0.5 shrink-0 cursor-pointer hover:scale-105 active:scale-95 transition-transform ${
                                isSel
                                  ? 'ring-2 ring-emerald-400 scale-110 shadow-lg shadow-emerald-500/40'
                                  : ''
                              }`}
                            >
                              <svg
                                className="w-full h-full drop-shadow"
                                viewBox={`${col * 35} ${row * 37} 35 37`}
                              >
                                <image
                                  href={pieceSpriteHref}
                                  x="0"
                                  y="0"
                                  width="280"
                                  height="148"
                                />
                              </svg>

                              {cnt > 1 && (
                                <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-0.5 rounded-full bg-red-600 text-white font-mono text-[9px] font-black flex items-center justify-center shadow ring-1 ring-white/60">
                                  {cnt}
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })() : !isZenMode && activeMode === 'QUIZ' ? (
                <div className="hidden lg:flex items-center gap-1.5 shrink-0 w-full max-w-sm justify-center px-2">
                  {(quizVerdict === 'best' || quizVerdict === 'acceptable' || isAnswerRevealed) ? (
                    <button
                      type="button"
                      onClick={handleNextQuizCard}
                      className="flex-1 py-1 px-3 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-bold text-xs shadow transition active:scale-95 flex items-center justify-center gap-1"
                    >
                      <span>{t('studio.quiz_inline.next_btn', '次へ進む ➔')}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (currentQuizCard) {
                            const parsed = parseUsiMove(currentQuizCard.bestMove, player.shogi);
                            if (parsed && parsed.from) {
                              setHintHighlightMove({ from: parsed.from, to: parsed.from });
                            }
                          }
                        }}
                        className="flex-1 py-1 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 font-semibold text-xs transition"
                      >
                        {t('studio.tsumego.hint_btn', '💡 ヒント')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAnswerRevealed(true);
                          if (currentQuizCard) {
                            executeQuizAttempt(currentQuizCard.bestMove);
                          }
                        }}
                        className="flex-1 py-1 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-semibold text-xs transition"
                      >
                        {t('studio.quiz_inline.reveal_btn', '👁️ 正解')}
                      </button>
                    </>
                  )}
                </div>
              ) : !isZenMode ? (
                <div
                  className={`${
                    activeMode === 'STUDY' && studioViewTier === 3 && !isPositionEditMode
                      ? 'hidden lg:flex'
                      : 'flex'
                  } items-center gap-1.5 shrink-0`}
                >
                  <button
                    type="button"
                    onClick={() => goToPly(0)}
                    className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-mono font-bold transition"
                  >
                    |&lt;
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPly(currentPly - 1)}
                    className="px-4 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-mono font-bold transition"
                  >
                    &lt;
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPly(currentPly + 1)}
                    className="px-4 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-mono font-bold transition"
                  >
                    &gt;
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPly(totalPlies)}
                    className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-mono font-bold transition"
                  >
                    &gt;|
                  </button>
                  {!isMatchActive &&
                    !isPositionEditMode && (
                      <button
                        type="button"
                        onClick={handleUndoLastMove}
                        disabled={!canUndoLastMove}
                        title={t('studio.tree.undo_last_move_title')}
                        className="ml-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed text-xs font-semibold text-amber-300 transition whitespace-nowrap"
                      >
                        ↩ {t('studio.tree.undo_last_move')}
                      </button>
                    )}
                  {!isPositionEditMode && activeMode === 'STUDY' && (
                    <button
                      type="button"
                      disabled={!progressiveBestUsi}
                      onClick={() =>
                        setProgressiveHintStage(
                          (s) => ((s + 1) % 4) as ProgressiveHintStage
                        )
                      }
                      title={t('progressive_hint.btn_title')}
                      className={`ml-1 px-2.5 py-1 rounded border text-xs font-semibold transition whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed ${
                        progressiveHintStage > 0
                          ? 'bg-purple-500/20 border-purple-400/60 text-purple-200'
                          : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-purple-300'
                      }`}
                    >
                      💡 {t('progressive_hint.btn_label')} {progressiveHintStage}/3
                    </button>
                  )}
                </div>
              ) : null}
              {!isZenMode && activeProgressiveHint && (
                <div className="w-full max-w-md flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg border border-purple-500/40 bg-purple-950/40 text-[11px] text-purple-100">
                  <span className="truncate">
                    {activeProgressiveHint.stage === 1
                      ? activeProgressiveHint.isDrop
                        ? t('progressive_hint.stage1_drop', {
                            piece: t(
                              `material_impasse.piece_${activeProgressiveHint.dropPieceKind ?? 'FU'}`,
                              activeProgressiveHint.dropPieceKind ?? ''
                            ),
                          })
                        : t('progressive_hint.stage1_move')
                      : activeProgressiveHint.stage === 2
                        ? activeProgressiveHint.isDrop
                          ? t('progressive_hint.stage2_drop', {
                              piece: t(
                                `material_impasse.piece_${activeProgressiveHint.dropPieceKind ?? 'FU'}`,
                                activeProgressiveHint.dropPieceKind ?? ''
                              ),
                            })
                          : t('progressive_hint.stage2_target')
                        : t('progressive_hint.stage3_answer', {
                            move: activeProgressiveHint.japaneseMove ?? '',
                          })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setProgressiveHintStage(0)}
                    className="text-slate-400 hover:text-slate-200 text-xs shrink-0"
                  >
                    ×
                  </button>
                </div>
              )}
            </div>

            {/* Side Column: Physical Shogi Clock (Rotated facing board) & Quick Controls - Shown on desktop/large screens */}
            {isMatchActive && (
              <div className="hidden lg:flex items-center justify-center h-full max-h-[92vh] gap-3 shrink-0 select-none">
                {/* Physical Clock Box (Integrated Dual Shogi Clock - Clean, large digits without duplicate names) */}
                <div className="flex flex-col items-center p-3 bg-slate-900/95 border-2 border-slate-700/80 rounded-2xl shadow-2xl w-28 sm:w-32 gap-3 select-none justify-center">
                  {/* Top Display: Opponent side (Rotated 90 degrees so text bottom faces the board) */}
                  <div
                    className={`flex items-center justify-center rounded-xl border w-24 h-24 rotate-90 text-center transition-all ${
                      matchResult !== null
                        ? 'bg-slate-950/70 border-slate-800/80 opacity-60'
                        : (clockSwitchMode === 'manual' && isWaitingClockPress
                        ? (isFlipped ? player.shogi.turn === 1 : player.shogi.turn === 0)
                        : (isFlipped ? player.shogi.turn === 0 : player.shogi.turn === 1))
                        ? 'bg-amber-950/40 border-amber-500/70 shadow-inner'
                        : 'bg-slate-950/70 border-slate-800/80 opacity-60'
                    }`}
                  >
                    {(() => {
                      const topPhysicalSide: 0 | 1 = isFlipped ? 0 : 1;
                      const topTc = resolveSideTimeControl(
                        matchSession,
                        topPhysicalSide
                      );
                      const tickingTurn = resolveTickingTurn(
                        player.shogi.turn === 1 ? 1 : 0,
                        clockSwitchMode,
                        isWaitingClockPress
                      );
                      return (
                        <MatchClockTimeText
                          variant="physical"
                          side={topPhysicalSide}
                          isActiveTickingSide={tickingTurn === topPhysicalSide}
                          isMatchEnded={matchResult !== null}
                          baseTimeMin={topTc.baseTimeMin}
                          byoyomiSec={topTc.byoyomiSec}
                          remainingSec={
                            isFlipped ? senteRemainingSec : goteRemainingSec
                          }
                          byoyomiRemainingSec={
                            isFlipped
                              ? senteByoyomiRemaining
                              : goteByoyomiRemaining
                          }
                          aiThinking={aiThinkingBudget}
                          className="text-slate-100"
                        />
                      );
                    })()}
                  </div>

                  {/* Built-in Seamless Switch Button (Natural Mechanical Button) */}
                  <button
                    type="button"
                    disabled={clockSwitchMode !== 'manual' || !isWaitingClockPress || matchResult !== null}
                    onClick={() => {
                      setIsWaitingClockPress(false);
                    }}
                    className={`w-24 py-2.5 rounded-xl border font-bold text-xs transition-all flex items-center justify-center ${
                      matchResult === null && clockSwitchMode === 'manual' && isWaitingClockPress
                        ? 'bg-amber-600 hover:bg-amber-500 text-slate-950 border-amber-400 cursor-pointer shadow-lg active:scale-95'
                        : 'bg-slate-800/80 border-slate-700/70 text-slate-500 cursor-default'
                    }`}
                  >
                    <span className="font-mono text-xs rotate-90 whitespace-nowrap font-bold">
                      {matchResult === null && clockSwitchMode === 'manual' && isWaitingClockPress
                        ? t('studio.match.clock_press_short')
                        : '─'}
                    </span>
                  </button>

                  {/* Bottom Display: Player side (Rotated 90 degrees so text bottom faces the board) */}
                  <div
                    className={`flex items-center justify-center rounded-xl border w-24 h-24 rotate-90 text-center transition-all ${
                      matchResult !== null
                        ? 'bg-slate-950/70 border-slate-800/80 opacity-60'
                        : (clockSwitchMode === 'manual' && isWaitingClockPress
                        ? (isFlipped ? player.shogi.turn === 0 : player.shogi.turn === 1)
                        : (isFlipped ? player.shogi.turn === 1 : player.shogi.turn === 0))
                        ? 'bg-amber-950/40 border-amber-500/70 shadow-inner'
                        : 'bg-slate-950/70 border-slate-800/80 opacity-60'
                    }`}
                  >
                    {(() => {
                      const bottomPhysicalSide: 0 | 1 = isFlipped ? 1 : 0;
                      const bottomTc = resolveSideTimeControl(
                        matchSession,
                        bottomPhysicalSide
                      );
                      const tickingTurn = resolveTickingTurn(
                        player.shogi.turn === 1 ? 1 : 0,
                        clockSwitchMode,
                        isWaitingClockPress
                      );
                      return (
                        <MatchClockTimeText
                          variant="physical"
                          side={bottomPhysicalSide}
                          isActiveTickingSide={
                            tickingTurn === bottomPhysicalSide
                          }
                          isMatchEnded={matchResult !== null}
                          baseTimeMin={bottomTc.baseTimeMin}
                          byoyomiSec={bottomTc.byoyomiSec}
                          remainingSec={
                            isFlipped ? goteRemainingSec : senteRemainingSec
                          }
                          byoyomiRemainingSec={
                            isFlipped
                              ? goteByoyomiRemaining
                              : senteByoyomiRemaining
                          }
                          aiThinking={aiThinkingBudget}
                          className="text-amber-300"
                        />
                      );
                    })()}
                  </div>
                </div>

                {/* Right of Clock: Vertical Evaluation Bar aligned to Rank 5 */}
                <div className="flex flex-col items-center justify-center h-full max-h-[520px] py-1">
                  {/* Vertical Evaluation Bar (Centered directly at 5th rank / 50% midpoint) */}
                  {showLiveEvalBar && (() => {
                    const currentCp = evalHistory.get(currentPly)?.scoreCp ?? 0;
                    const clampedCp = Math.max(-2000, Math.min(2000, currentCp));
                    const sentePct = Math.round(50 + (clampedCp / 2000) * 50);
                    const gotePct = 100 - sentePct;

                    return (
                      <div className="flex flex-col items-center gap-3 my-auto select-none">
                        {/* Top: Sente Percent (Rotated 90 with larger bold font) */}
                        <div className="flex items-center gap-1 rotate-90 font-mono font-black text-sm text-amber-400 bg-slate-900/90 px-1.5 py-0.5 rounded border border-amber-500/40 shadow">
                          <span>▲</span>
                          <span>{sentePct}%</span>
                        </div>

                        {/* Bar Body */}
                        <div className="w-3.5 h-60 bg-slate-900 rounded-full overflow-hidden flex flex-col border-2 border-slate-700 shadow-xl relative">
                          {/* 5th Rank Centerline marker */}
                          <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-slate-400/60 z-10 -translate-y-1/2 pointer-events-none" />

                          {/* Top half: Sente Advantage */}
                          <div
                            className="w-full bg-gradient-to-t from-amber-600 to-amber-400 transition-all duration-300"
                            style={{ height: `${sentePct}%` }}
                          />
                          {/* Bottom half: Gote Advantage */}
                          <div
                            className="w-full bg-gradient-to-b from-slate-700 to-slate-800 transition-all duration-300 flex-1"
                          />
                        </div>

                        {/* Bottom: Gote Percent (Rotated 90 with larger bold font) */}
                        <div className="flex items-center gap-1 rotate-90 font-mono font-black text-sm text-slate-200 bg-slate-900/90 px-1.5 py-0.5 rounded border border-slate-700 shadow">
                          <span>△</span>
                          <span>{gotePct}%</span>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Spacer for bottom balance */}
                  {isZenMode && <div className="h-6 mt-auto" />}
                </div>
              </div>
            )}
          </div>
          </>
          )}
        </main>

        {/* Mobile Full-Screen Joseki Tree View (keeps bottom nav visible) */}
        {!isZenMode && mobileActiveTab === 'fulltree' && (
          <div className="lg:hidden flex-1 min-h-0 flex flex-col bg-slate-950 z-20 overflow-hidden">
            <JosekiTreeVisualizer
              games={loadSavedStudioGames()}
              maxPlyLimit={30}
              onClose={() => setMobileActiveTab('board')}
              onOpenGame={(game, ply) => {
                setActiveMode('STUDY');
                setMobileActiveTab('board');
                handleOpenGame(game, ply ?? 0);
              }}
              onSelectPosition={(sfen, gameId, ply) => {
                setActiveMode('STUDY');
                setMobileActiveTab('board');
                const games = loadSavedStudioGames();
                const matchedGame = gameId ? games.find((g) => g.id === gameId) : undefined;
                if (matchedGame) {
                  handleOpenGame(matchedGame, ply ?? 0);
                } else if (ply !== undefined && ply <= player.getMaxTesuu() && player.getMaxTesuu() > 0) {
                  goToPly(ply);
                } else if (sfen) {
                  player.shogi.initializeFromSFENString(sfen);
                  bumpVersion();
                }
              }}
            />
          </div>
        )}

        {/* Right Pane: Contextual Mode Operations (320px on desktop, full overlay on mobile when action/practice tab active) */}
        {/* Right Pane Boundary Collapse Toggle (Desktop) (#97) */}
        {!isZenMode && (
          <button
            type="button"
            onClick={() => setIsRightPaneCollapsed((prev) => !prev)}
            title={
              isRightPaneCollapsed
                ? t('studio.panes.expand_right')
                : t('studio.panes.collapse_right')
            }
            aria-label={
              isRightPaneCollapsed
                ? t('studio.panes.expand_right')
                : t('studio.panes.collapse_right')
            }
            className="hidden lg:flex items-center justify-center w-4 shrink-0 bg-slate-900/60 hover:bg-slate-800 border-l border-slate-800 text-slate-400 hover:text-amber-300 text-[10px] transition cursor-pointer"
          >
            {isRightPaneCollapsed ? '◀' : '▶'}
          </button>
        )}

        {/* Right Pane: Mode Controls & AI / Evaluation / Quiz / Tsumego */}
        {!isZenMode && (
          <aside
            className={`relative w-full lg:w-[320px] bg-slate-900/95 lg:bg-slate-900/80 border-l border-slate-800 flex flex-col shrink-0 ${
              mobileActiveTab === 'action' || mobileActiveTab === 'practice'
                ? `flex flex-1 z-20 lg:flex-none lg:z-auto ${isRightPaneCollapsed ? 'lg:hidden' : 'lg:flex'}`
                : isRightPaneCollapsed
                  ? 'hidden'
                  : 'hidden lg:flex'
            }`}
          >
          <div
            className={`flex flex-col flex-1 min-h-0 transition ${
              isPositionEditMode ? 'opacity-10 grayscale pointer-events-none select-none' : ''
            }`}
          >
          {/* Desktop Mode Tabs: Study / Training Menu (#98) */}
          <div className="hidden lg:grid grid-cols-2 p-1 bg-slate-950 border-b border-slate-800 gap-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setIsTrainingMenuOpen(false);
                setActiveMode('STUDY');
              }}
              className={`py-1.5 rounded transition-colors ${
                !isTrainingMenuOpen && (activeMode === 'STUDY' || activeMode === 'RESIGN_MATE')
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              📊 {t('studio.tabs.study')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (isMatchActive) {
                  setIsTrainingMenuOpen(false);
                  setActiveMode('AI_MATCH');
                } else {
                  setIsTrainingMenuOpen(true);
                }
              }}
              className={`py-1.5 rounded transition-colors ${
                isTrainingMenuOpen || (activeMode !== 'STUDY' && activeMode !== 'RESIGN_MATE')
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              🔥 {t('studio.mobile.tab_practice', '特訓')}
            </button>
          </div>

          {/* Training Mode Sub-Bar: Back to Menu + 4 modes (Desktop & Mobile) */}
          {!isTrainingMenuOpen && activeMode !== 'STUDY' && activeMode !== 'RESIGN_MATE' && (
            <div className="flex items-center p-1 bg-slate-950 border-b border-slate-800 gap-1 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setIsTrainingMenuOpen(true)}
                className="px-2 py-1.5 rounded bg-slate-900 border border-slate-800 text-slate-300 hover:text-amber-300 shrink-0"
                title={t('studio.mobile.training_menu.title')}
              >
                ← {t('studio.mobile.training_menu.back_to_menu')}
              </button>
              <div className="grid grid-cols-4 flex-1 gap-1">
                <button
                  type="button"
                  onClick={() => setActiveMode('AI_MATCH')}
                  className={`py-1.5 rounded transition-colors ${
                    activeMode === 'AI_MATCH' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  ⚔️ {t('studio.tabs.ai_match')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveMode('QUIZ');
                    setMobileActiveTab('board');
                  }}
                  className={`py-1.5 rounded transition-colors ${
                    activeMode === 'QUIZ' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  🎯 {t('studio.tabs.quiz')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMode('TSUMEGO')}
                  className={`py-1.5 rounded transition-colors ${
                    activeMode === 'TSUMEGO' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  👑 {t('studio.tabs.tsumego')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMode('SHOGI_TRACE')}
                  className={`py-1.5 rounded transition-colors ${
                    activeMode === 'SHOGI_TRACE' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  ✍️ {t('studio.tabs.trace')}
                </button>
              </div>
            </div>
          )}

          {/* Mode Body Panel */}
          <div className="flex-1 p-4 overflow-y-auto space-y-4">
            {/* Training Menu Screen (Desktop & Mobile) */}
            {isTrainingMenuOpen ? (
              <div className="space-y-3">
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-amber-300 flex items-center gap-2">
                    <span>🔥</span>
                    <span>{t('studio.mobile.training_menu.title')}</span>
                  </h2>
                  <p className="text-xs text-slate-400">
                    {t('studio.mobile.training_menu.subtitle')}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsTrainingMenuOpen(false);
                      setActiveMode('AI_MATCH');
                    }}
                    className="w-full text-left p-3.5 rounded-xl bg-slate-950/80 hover:bg-slate-800/80 border border-slate-800 hover:border-amber-500/50 transition space-y-1"
                  >
                    <div className="text-sm font-bold text-slate-100 flex items-center gap-2">
                      <span>⚔️</span>
                      <span>{t('studio.tabs.ai_match')}</span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {t('studio.mobile.training_menu.match_desc')}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsTrainingMenuOpen(false);
                      setActiveMode('QUIZ');
                      setMobileActiveTab('board');
                    }}
                    className="w-full text-left p-3.5 rounded-xl bg-slate-950/80 hover:bg-slate-800/80 border border-slate-800 hover:border-amber-500/50 transition space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <div className="text-sm font-bold text-slate-100 flex items-center gap-2">
                        <span>🎯</span>
                        <span>{t('studio.tabs.quiz')}</span>
                      </div>
                      {quizPoolCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                          {t('studio.quiz.count_badge', { count: quizPoolCount })}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {t('studio.mobile.training_menu.quiz_desc')}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsTrainingMenuOpen(false);
                      setActiveMode('TSUMEGO');
                    }}
                    className="w-full text-left p-3.5 rounded-xl bg-slate-950/80 hover:bg-slate-800/80 border border-slate-800 hover:border-amber-500/50 transition space-y-1"
                  >
                    <div className="text-sm font-bold text-slate-100 flex items-center gap-2">
                      <span>👑</span>
                      <span>{t('studio.tabs.tsumego')}</span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {t('studio.mobile.training_menu.tsumego_desc')}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsTrainingMenuOpen(false);
                      setActiveMode('SHOGI_TRACE');
                    }}
                    className="w-full text-left p-3.5 rounded-xl bg-slate-950/80 hover:bg-slate-800/80 border border-slate-800 hover:border-amber-500/50 transition space-y-1"
                  >
                    <div className="text-sm font-bold text-slate-100 flex items-center gap-2">
                      <span>✍️</span>
                      <span>{t('studio.tabs.trace')}</span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">
                      {t('studio.mobile.training_menu.trace_desc')}
                    </p>
                  </button>
                </div>
              </div>
            ) : (
            <>
            {/* Current Position Summary (Shown for study, trace, and resign mate modes; Quiz and Tsumego modes render their own specialized headers) */}
            {activeMode !== 'QUIZ' && activeMode !== 'TSUMEGO' && (
              <div className="p-3 rounded-lg bg-slate-800/50 border border-slate-700/50 text-xs space-y-1.5">
                <div className="text-amber-400 font-bold flex justify-between">
                  <span>{t('studio.position_summary.ply', { ply: currentPly })}</span>
                  <span>
                    {t('studio.position_summary.turn_label', {
                      turn: player.shogi.turn === 0 ? t('studio.position_summary.turn_sente') : t('studio.position_summary.turn_gote'),
                    })}
                  </span>
                </div>
                <div className="text-slate-300">
                  {t('studio.position_summary.last_move', {
                    move:
                      (currentPly <= player.getMaxTesuu()
                        ? player.getReadableKifu(currentPly)
                        : '') || t('studio.position_summary.start_pos'),
                  })}
                </div>
              </div>
            )}

            <RightModePanel
              activeMode={activeMode}
              studyContent={
                activeMode === 'STUDY' ? (
                  <StudyModePanel
                    resignMateNode={
                      <ResignMateModePanel
                        totalPlies={totalPlies}
                        isResignMateAnalyzing={isResignMateAnalyzing}
                        hasUserUid={Boolean(user?.uid)}
                        activeSpotMate={activeSpotMate}
                        isQueuingSpot={isQueuingSpot}
                        resignMateResult={resignMateResult}
                        shogi={player.shogi}
                        onJumpToFinalPly={() => goToPly(totalPlies)}
                        onAnalyzeResignMate={handleAnalyzeResignMate}
                        onQueueSpotMate={() => void handleQueueSpotAnalysis('mate')}
                        onReplayResignMatePv={handleReplayResignMatePv}
                        onAdoptResignMateAsStudy={handleAdoptResignMateAsStudy}
                      />
                    }
                    assistSummaryNode={
                      !isZenMode && !isPositionEditMode ? (
                        <div className="space-y-2">
                          {assistConfig.enabled && assistConfig.showMaterialImpasse && (
                            <MaterialImpasseStrip shogi={displayShogi} className="w-full shrink-0" />
                          )}

                          {assistConfig.enabled && assistConfig.showOpponentThreat && (() => {
                            const threatSideColor: 0 | 1 = displayShogi.turn === 1 ? 0 : 1;
                            return (
                              <div className="w-full h-7 shrink-0 flex items-center justify-between gap-2 px-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-[11px] text-rose-200 overflow-hidden">
                                <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                                  <span className="shrink-0">🎯</span>
                                  <span
                                    className={`font-semibold shrink-0 ${
                                      threatSideColor === 0 ? 'text-amber-300' : 'text-sky-300'
                                    }`}
                                  >
                                    {threatSideColor === 0
                                      ? `▲ ${t('opponent_threat.label_sente')}`
                                      : `△ ${t('opponent_threat.label_gote')}`}
                                    ：
                                  </span>
                                  {activeThreat ? (
                                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                                      <span className="font-bold shrink-0">{activeThreat.japaneseMove}</span>
                                      {activeThreat.pvJapanese && activeThreat.pvJapanese.length > 1 && (
                                        <span className="text-[10px] text-rose-200/75 truncate">
                                          → {activeThreat.pvJapanese.slice(1).join(' ')}
                                        </span>
                                      )}
                                    </div>
                                  ) : displayShogi.isCheck(displayShogi.turn === 1 ? 1 : 0) ? (
                                    <span className="font-semibold text-rose-300/80 truncate">{t('opponent_threat.in_check')}</span>
                                  ) : (
                                    <span className="text-slate-400 font-normal truncate">{t('opponent_threat.searching')}</span>
                                  )}
                                </div>
                              </div>
                            );
                          })()}

                          {matchedTacticNotes.length > 0 && (() => {
                            const topNote = matchedTacticNotes[0];
                            if (!topNote) return null;
                            return (
                              <div className="w-full shrink-0 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-teal-500/40 bg-teal-950/45 text-[11px] text-teal-100 overflow-hidden">
                                <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                                  <span className="shrink-0">📚</span>
                                  <span className="px-1.5 py-0.5 rounded bg-teal-500/20 text-teal-300 border border-teal-400/30 text-[10px] font-bold shrink-0">
                                    {t('tactic_overlay.badge')}
                                  </span>
                                  <span className="font-bold text-teal-200 truncate">
                                    {topNote.title}
                                  </span>
                                  {(topNote.tip || topNote.summary) && (
                                    <span className="text-[10px] text-teal-100/80 truncate hidden sm:inline">
                                      {topNote.tip || topNote.summary}
                                    </span>
                                  )}
                                  {matchedTacticNotes.length > 1 && (
                                    <span className="text-[10px] text-teal-300/80 shrink-0">
                                      {t('tactic_overlay.more_count', {
                                        count: matchedTacticNotes.length - 1,
                                      })}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => navigate(`/tactics/${topNote.id}`)}
                                    className="px-1.5 py-0.5 rounded bg-teal-500/25 hover:bg-teal-500/40 border border-teal-400/40 text-[10px] font-bold text-teal-100 transition whitespace-nowrap"
                                  >
                                    {t('tactic_overlay.open_btn')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDismissedTacticOverlaySfen(currentSfen)}
                                    aria-label={t('tactic_overlay.dismiss')}
                                    className="px-1 py-0.5 rounded hover:bg-slate-800/70 text-slate-400 hover:text-slate-200 text-xs leading-none transition"
                                  >
                                    ×
                                  </button>
                                </div>
                              </div>
                            );
                          })()}

                          {activeBlunderWarning && (
                            <div className="w-full shrink-0 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-orange-500/50 bg-orange-950/50 text-[11px] text-orange-100 overflow-hidden">
                              <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                                <span className="shrink-0">⚠️</span>
                                <span className="font-bold text-orange-300 shrink-0">
                                  {t(`blunder_warning.reason_${activeBlunderWarning.reason}`)}
                                </span>
                                <span className="font-mono text-[10px] px-1 py-0.2 rounded bg-orange-500/20 text-orange-200 shrink-0">
                                  -{activeBlunderWarning.cpDrop}
                                </span>
                                <span className="text-[10px] text-orange-100/90 truncate">
                                  {activeBlunderWarning.refutationPvJapanese.join(' → ')}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => goToPly(currentPly - 1)}
                                  className="px-1.5 py-0.5 rounded bg-orange-500/25 hover:bg-orange-500/40 border border-orange-400/40 text-[10px] font-bold text-orange-100 transition whitespace-nowrap"
                                >
                                  ↩ {t('blunder_warning.step_back_btn')}
                                </button>
                                {activeBlunderWarning.refutationUsi && (
                                  <button
                                    type="button"
                                    disabled={savedBlunderBranchSfen === currentSfen}
                                    onClick={() =>
                                      handleSaveBlunderRefutationAsBranch(
                                        activeBlunderWarning.refutationUsi
                                          ? [activeBlunderWarning.refutationUsi]
                                          : []
                                      )
                                    }
                                    className="px-1.5 py-0.5 rounded bg-emerald-600/30 hover:bg-emerald-600/50 disabled:opacity-50 border border-emerald-400/40 text-[10px] font-bold text-emerald-100 transition whitespace-nowrap"
                                  >
                                    🌿{' '}
                                    {savedBlunderBranchSfen === currentSfen
                                      ? t('blunder_warning.branch_saved')
                                      : t('blunder_warning.save_branch_btn')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setDismissedBlunderSfen(currentSfen)}
                                  aria-label={t('blunder_warning.dismiss_btn')}
                                  className="px-1 py-0.5 rounded hover:bg-slate-800/70 text-slate-400 hover:text-slate-200 text-xs leading-none transition"
                                >
                                  ×
                                </button>
                              </div>
                            </div>
                          )}

                          {activeEndgameAlerts.length > 0 && (
                            <div className="w-full shrink-0 flex flex-col gap-1">
                              {activeEndgameAlerts.map((alert) => {
                                const isSpoilerRevealed = revealedEndgameSpoilerSfen === currentSfen;
                                const sideLabel =
                                  alert.turnColor === 0
                                    ? `▲${t('material_impasse.sente')}`
                                    : `△${t('material_impasse.gote')}`;
                                if (alert.kind === 'enemy_mate') {
                                  const mateLineJp =
                                    isSpoilerRevealed && alert.spoilerPv
                                      ? formatThreatPvMoves(alert.spoilerPv, currentSfen, 5)
                                      : [];
                                  return (
                                    <div
                                      key={`endgame-${alert.kind}`}
                                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg border border-emerald-500/50 bg-emerald-950/50 text-[11px] text-emerald-100 overflow-hidden"
                                    >
                                      <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                                        <span className="shrink-0">✨</span>
                                        <span className="font-bold text-emerald-300 shrink-0">
                                          {t('endgame_alerts.enemy_mate_title', { side: sideLabel })}
                                        </span>
                                        {isSpoilerRevealed && alert.matePly !== undefined && alert.matePly > 0 && (
                                          <span className="text-[10px] text-emerald-200/80 shrink-0">
                                            {t('endgame_alerts.enemy_mate_plies', { count: alert.matePly })}
                                          </span>
                                        )}
                                        {isSpoilerRevealed && mateLineJp.length > 0 && (
                                          <span className="text-[10px] text-emerald-100/90 truncate">
                                            {mateLineJp.join(' → ')}
                                          </span>
                                        )}
                                      </div>
                                      {alert.spoilerPv && alert.spoilerPv.length > 0 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setRevealedEndgameSpoilerSfen((prev) =>
                                              prev === currentSfen ? null : currentSfen
                                            )
                                          }
                                          className="px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-[10px] font-bold text-emerald-200 shrink-0 transition"
                                        >
                                          {isSpoilerRevealed
                                            ? t('endgame_alerts.hide_btn')
                                            : t('endgame_alerts.reveal_btn')}
                                        </button>
                                      )}
                                    </div>
                                  );
                                }

                                const styleMap: Record<
                                  Exclude<typeof alert.kind, 'enemy_mate'>,
                                  { icon: string; label: string; box: string; text: string }
                                > = {
                                  own_hisshi: {
                                    icon: '🚨',
                                    label: t('endgame_alerts.own_hisshi_title', { side: sideLabel }),
                                    box: 'border-rose-500/60 bg-rose-950/60 text-rose-100',
                                    text: 'text-rose-300',
                                  },
                                  own_tsumero: {
                                    icon: '⚠️',
                                    label: t('endgame_alerts.own_tsumero_title', { side: sideLabel }),
                                    box: 'border-amber-500/50 bg-amber-950/50 text-amber-100',
                                    text: 'text-amber-300',
                                  },
                                  enemy_decisive: {
                                    icon: '⚡',
                                    label: t('endgame_alerts.enemy_decisive_title', { side: sideLabel }),
                                    box: 'border-sky-500/50 bg-sky-950/50 text-sky-100',
                                    text: 'text-sky-300',
                                  },
                                };
                                const cfg = styleMap[alert.kind];
                                return (
                                  <div
                                    key={`endgame-${alert.kind}`}
                                    className={`w-full flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] ${cfg.box}`}
                                  >
                                    <span className="shrink-0">{cfg.icon}</span>
                                    <span className={`font-bold ${cfg.text}`}>{cfg.label}</span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ) : null
                    }
                    aiEvalPanelProps={{
                      status: engine.status,
                      isReady: engine.isReady,
                      isSearching: engine.isSearching,
                      activeEngineId: engine.activeEngineId,
                      availableEngines: engine.availableEngines,
                      onSwitchEngine: engine.switchEngine,
                      evaluation:
                        evalSourceView === 'local'
                          ? (getLocalEvalForSfen(currentPly, currentSfen) ??
                              (engine.candidatesSfen === currentSfen ? engine.evaluation : null))
                          : (evalHistory.get(currentPly) ??
                              getLocalEvalForSfen(currentPly, currentSfen) ??
                              (engine.candidatesSfen === currentSfen ? engine.evaluation : null)),
                      candidates:
                        getLocalEvalForSfen(currentPly, currentSfen)?.candidates ??
                        (engine.candidatesSfen === currentSfen ? engine.candidates : []),
                      multiPv: studyMultiPv,
                      onMultiPvChange: (nextPv) => {
                        setStudyMultiPv(nextPv);
                        if (engine.isReady) {
                          engine.setOption('MultiPV', nextPv);
                          if (!isPositionEditMode && !batchProgress) {
                            const sfen = player.shogi.toSFENString();
                            const targetPly = currentPly;
                            engine
                              .searchPosition(sfen, undefined, { depth: 10, movetime: 900 })
                              .then((res) => {
                                if (res.evaluation) {
                                  recordLocalEval(targetPly, res.evaluation, sfen);
                                }
                              })
                              .catch((err) => {
                                console.warn('MultiPV switch search error:', err);
                              });
                          }
                        }
                      },
                      currentInfo:
                        engine.candidatesSfen === currentSfen ? engine.currentInfo : null,
                      evalHistory,
                      localEvalHistory,
                      evalSourceView,
                      onChangeEvalSourceView: setEvalSourceView,
                      currentPly,
                      totalPlies,
                      currentTurn: player.shogi.turn,
                      shogiInstance: player.shogi,
                      onAnalyzeCurrent: handleAnalyzeCurrentPosition,
                      onBatchAnalyzeGame: handleBatchAnalyzeGame,
                      batchProgress,
                      onSelectPly: goToPly,
                      onPlayRecommendedMove: handlePlayRecommendedMove,
                      onOpenMatchReview: () => setIsReviewModalOpen(true),
                      onOpenFiveMinReview: () => setIsFiveMinReviewOpen(true),
                      showFutureMoves: showStudyFutureMoves,
                      showEval: showStudyEval,
                      showBestMove: showStudyBestMove,
                      showCandidates: showStudyCandidates,
                      onToggleFutureMoves: () => setShowStudyFutureMoves((prev) => !prev),
                      onToggleEval: () => setShowStudyEval((prev) => !prev),
                      onToggleBestMove: () => setShowStudyBestMove((prev) => !prev),
                      onToggleCandidates: () => setShowStudyCandidates((prev) => !prev),
                    }}
                    hasUserUid={Boolean(user?.uid)}
                    activeSpotPosition={activeSpotPosition}
                    isQueuingSpot={isQueuingSpot}
                    shogi={player.shogi}
                    onQueueSpotPosition={() => void handleQueueSpotAnalysis('position')}
                    onPlayRecommendedMove={handlePlayRecommendedMove}
                    isCommentEditing={isCommentEditing}
                    commentDraft={commentDraft}
                    onStartCommentEdit={() => setIsCommentEditing(true)}
                    onCommentDraftChange={setCommentDraft}
                    onCancelCommentEdit={() => {
                      const comments = player.getComments(currentPly);
                      setCommentDraft(comments ? comments.join('\n') : '');
                      setIsCommentEditing(false);
                    }}
                    onSaveComment={handleSaveComment}
                    studyAutoReplySide={studyAutoReplySide}
                    isStudyAutoReplying={isStudyAutoReplying}
                    lastStudyAutoReply={lastStudyAutoReply}
                    onChangeStudyAutoReplySide={setStudyAutoReplySide}
                    onBranchStudyAutoReplyCandidate={handleBranchStudyAutoReplyCandidate}
                  />
                ) : null
              }
              shogiTraceContent={
                activeMode === 'SHOGI_TRACE' ? (
                  <ShogiTraceModePanel
                    isTraceActive={isTraceActive}
                    totalPlies={totalPlies}
                    currentPly={currentPly}
                    targetGameTitle={
                      player.kifu.header['棋戦'] ||
                      player.kifu.header['戦型'] ||
                      t('studio.free_study')
                    }
                    senteName={senteName}
                    goteName={goteName}
                    traceStartMode={traceStartMode}
                    traceCustomPly={traceCustomPly}
                    traceSideMode={traceSideMode}
                    traceStats={traceStats}
                    traceExploredCount={traceExploredCount}
                    traceBranchesAddedCount={traceBranchesAddedCount}
                    traceFeedback={traceFeedback}
                    onOpenLibraryForTrace={() => navigate('/library?returnTo=trace')}
                    onSelectInitialStart={() => {
                      setTraceStartMode('initial');
                      setTraceCustomPly(0);
                      player.goto(0);
                      setCurrentPly(0);
                      setSelectedSquare(null);
                      setSelectedPieceFromHand(null);
                      setPendingPromotion(null);
                      bumpVersion();
                    }}
                    onSelectCustomStart={() => {
                      setTraceStartMode('custom');
                      setTraceCustomPly(currentPly);
                    }}
                    onSelectRandomStart={() => setTraceStartMode('random')}
                    onChangeCustomStartPly={(clamped) => {
                      setTraceStartMode('custom');
                      setTraceCustomPly(clamped);
                      player.goto(clamped);
                      setCurrentPly(player.tesuu);
                      setSelectedSquare(null);
                      setSelectedPieceFromHand(null);
                      setPendingPromotion(null);
                      bumpVersion();
                    }}
                    onChangeSideMode={setTraceSideMode}
                    onStartTrace={() => {
                      const maxStart = Math.max(0, totalPlies - 1);
                      const targetPly =
                        traceStartMode === 'initial'
                          ? 0
                          : traceStartMode === 'random'
                          ? Math.floor(Math.random() * (maxStart + 1))
                          : Math.max(0, Math.min(maxStart, traceCustomPly));
                      if (traceSideMode === 'gote') setIsFlipped(true);
                      else if (traceSideMode === 'sente') setIsFlipped(false);
                      setTraceStats({ exact: 0, near: 0, aiBest: 0, wrong: 0, skipped: 0 });
                      setTraceExploredCount(0);
                      setTraceBranchesAddedCount(0);
                      traceAiReqIdRef.current += 1;
                      setTraceDeviation(null);
                      setTraceStartPlyActual(targetPly);
                      setTraceEndPlyLimit(null);
                      setIsTraceActive(true);
                      goToPly(targetPly);
                      setTraceFeedback(null);
                      setMobileActiveTab('board');
                    }}
                    onRequestHint={() => {
                      const next = player.getMove(currentPly + 1);
                      if (next) {
                        const pieceLabel = PIECE_KIND_LABEL[next.piece] || next.piece;
                        setTraceFeedback(t('studio.trace.hint_msg', { piece: pieceLabel }));
                      }
                    }}
                    onSkipMove={() => {
                      if (currentPly >= totalPlies) return;
                      setTraceStats((prev) => ({ ...prev, skipped: prev.skipped + 1 }));
                      goToPly(currentPly + 1);
                      setTraceFeedback(t('studio.trace.skipped_feedback'));
                    }}
                    onEndTrace={() => {
                      const title =
                        player.kifu.header['棋戦'] ||
                        (senteName && goteName ? `${senteName} vs ${goteName}` : t('studio.free_study'));
                      saveTraceSession({
                        id: `trace-${Date.now()}`,
                        gameId: activeGameId,
                        gameTitle: title,
                        sideMode: traceSideMode,
                        startPly: traceStartPlyActual,
                        endPly: currentPly,
                        stats: traceStats,
                        playedAt: new Date().toISOString(),
                      });
                      trackEvent('trace_complete');
                      setTraceSummaryModal({
                        stats: traceStats,
                        title,
                        pliesCovered: Math.max(0, currentPly - traceStartPlyActual),
                        exploredCount: traceExploredCount,
                        branchesAddedCount: traceBranchesAddedCount,
                      });
                      traceAiReqIdRef.current += 1;
                      setTraceDeviation(null);
                      setTraceEndPlyLimit(null);
                      setIsTraceActive(false);
                      setTraceFeedback(null);
                    }}
                    highlightWindow={highlightTraceWindow}
                    traceEndPlyLimit={traceEndPlyLimit}
                    onStartHighlightTrace={() => {
                      if (!highlightTraceWindow) return;
                      if (traceSideMode === 'gote') setIsFlipped(true);
                      else if (traceSideMode === 'sente') setIsFlipped(false);
                      setTraceStartMode('custom');
                      setTraceCustomPly(highlightTraceWindow.startPly);
                      setTraceEndPlyLimit(highlightTraceWindow.endPly);
                      setTraceStats({ exact: 0, near: 0, aiBest: 0, wrong: 0, skipped: 0 });
                      setTraceExploredCount(0);
                      setTraceBranchesAddedCount(0);
                      traceAiReqIdRef.current += 1;
                      setTraceDeviation(null);
                      setTraceStartPlyActual(highlightTraceWindow.startPly);
                      setIsTraceActive(true);
                      goToPly(highlightTraceWindow.startPly);
                      setTraceFeedback(null);
                      setMobileActiveTab('board');
                    }}
                    traceComparisonPanelProps={
                      traceDeviation
                        ? {
                            anchorPly: traceDeviation.anchorPly,
                            anchorEvalCp: traceDeviation.anchorEvalCp,
                            proMoves: traceProMoves,
                            userMoves: traceDeviation.userMoves,
                            aiBestLine: traceDeviation.aiBestLine,
                            isAiThinking: traceDeviation.isAiThinking,
                            savedMyLine: traceDeviation.savedMyLine,
                            savedAiLine: traceDeviation.savedAiLine,
                            isComparisonRevealed: traceDeviation.isComparisonRevealed,
                            reviewRoute: traceDeviation.reviewRoute,
                            reviewStepIndex: traceDeviation.reviewStepIndex,
                            onSelectReview: (route, step) =>
                              setTraceDeviation((prev) =>
                                prev ? { ...prev, reviewRoute: route, reviewStepIndex: step } : null
                              ),
                            onRevealComparison: handleRevealTraceComparison,
                            onSaveMyLineAsBranch: () =>
                              handleSaveTraceLineAsBranch(
                                traceDeviation.userMoves.map((m) => m.usi),
                                'user'
                              ),
                            onSaveAiLineAsBranch: () =>
                              handleSaveTraceLineAsBranch(traceDeviation.aiBestLine.moves, 'ai'),
                            onReturnToAnchor: () => {
                              const anchor = traceDeviation.anchorPly;
                              const anchorFork = traceDeviation.anchorForkPointers;
                              goToPly(anchor, anchorFork.length > 0 ? anchorFork : undefined);
                            },
                            onAdvanceMainline: () => {
                              const anchor = traceDeviation.anchorPly;
                              const anchorFork = traceDeviation.anchorForkPointers;
                              if (anchor < totalPlies) {
                                goToPly(anchor + 1, anchorFork.length > 0 ? anchorFork : undefined);
                              }
                            },
                            hasNextMainlineMove: traceDeviation.anchorPly < totalPlies,
                          }
                        : null
                    }
                  />
                ) : null
              }
              aiMatchContent={
                activeMode === 'AI_MATCH' ? (
                  <AiMatchModePanel
                    isMatchActive={isMatchActive}
                    setupProps={{
                      matchStartOrigin,
                      currentPly,
                      matchSentePlayer,
                      matchGotePlayer,
                      availableEngines: engine.availableEngines,
                      customSenteName,
                      customGoteName,
                      baseTimeMin,
                      byoyomiSec,
                      fischerSec,
                      isHandicapTime,
                      goteBaseTimeMin,
                      goteByoyomiSec,
                      goteFischerSec,
                      activeSparringProfile,
                      goteSparringProfile,
                      sparringProfiles,
                      senteDennoKijuConfig,
                      goteDennoKijuConfig,
                      onChangeSenteDennoKijuConfig: (cfg) =>
                        setSenteDennoKijuConfig(saveDennoKijuSideConfig(0, cfg)),
                      onChangeGoteDennoKijuConfig: (cfg) =>
                        setGoteDennoKijuConfig(saveDennoKijuSideConfig(1, cfg)),
                      senteAdaptiveSummary: senteDennoKijuConfig.adaptiveDifficulty
                        ? computeAdaptiveDennoKijuAdjustment(
                            loadKifuRecords(),
                            senteDennoKijuConfig.skillLevel
                          )
                        : null,
                      goteAdaptiveSummary: goteDennoKijuConfig.adaptiveDifficulty
                        ? computeAdaptiveDennoKijuAdjustment(
                            loadKifuRecords(),
                            goteDennoKijuConfig.skillLevel
                          )
                        : null,
                      customNnueFileName,
                      onChangeCustomNnue: (fileName, buffer) => {
                        setCustomNnueFileName(fileName);
                        try {
                          if (fileName) {
                            window.localStorage?.setItem(
                              'joseki_denno_kiju_custom_nnue_name',
                              fileName
                            );
                          } else {
                            window.localStorage?.removeItem(
                              'joseki_denno_kiju_custom_nnue_name'
                            );
                          }
                        } catch {
                          // Ignore storage errors
                        }
                        if (buffer && engine.activeEngineId === DENNO_KIJU_ENGINE_ID) {
                          engine.loadNnueWeights(buffer);
                        }
                      },
                      matchAiThinkTime,
                      clockSwitchMode,
                      hintLimit,
                      startWithZenMode,
                      showLiveEvalBar,
                      onOpenP2pModal: () => setIsP2pModalOpen(true),
                      onChangeMatchStartOrigin: setMatchStartOrigin,
                      onChangeSentePlayer: setMatchSentePlayer,
                      onChangeGotePlayer: setMatchGotePlayer,
                      onChangeCustomSenteName: setCustomSenteName,
                      onChangeCustomGoteName: setCustomGoteName,
                      onSelectPresetTimeControl: (min, byo, fischer) => {
                        setIsHandicapTime(false);
                        setBaseTimeMin(min);
                        setByoyomiSec(byo);
                        setFischerSec(fischer);
                      },
                      onOpenAiSettings: () => openSettings('ai'),
                      onSelectSparringProfile: setSelectedSparringProfileId,
                      onSelectGoteSparringProfile: setGoteSparringProfileId,
                      onChangeAiThinkTime: setMatchAiThinkTime,
                      onToggleHandicapTime: setIsHandicapTime,
                      onChangeBaseTimeMin: (min) => {
                        setBaseTimeMin(min);
                        if (min === 0) {
                          setFischerSec(0);
                        }
                      },
                      onChangeByoyomiSec: setByoyomiSec,
                      onChangeFischerSec: setFischerSec,
                      onChangeGoteBaseTimeMin: (min) => {
                        setGoteBaseTimeMin(min);
                        if (min === 0) {
                          setGoteFischerSec(0);
                        }
                      },
                      onChangeGoteByoyomiSec: setGoteByoyomiSec,
                      onChangeGoteFischerSec: setGoteFischerSec,
                      onChangeClockSwitchMode: setClockSwitchMode,
                      onChangeHintLimit: setHintLimit,
                      onToggleStartWithZenMode: setStartWithZenMode,
                      onToggleShowLiveEvalBar: setShowLiveEvalBar,
                      guidedTacticOptions,
                      guidedTacticId,
                      guidedStopOffset,
                      onChangeGuidedTacticId: setGuidedTacticId,
                      onChangeGuidedStopOffset: setGuidedStopOffset,
                      rivalConquests,
                      onStartMatch: handleStartMatch,
                    }}
                    hudProps={{
                      matchResult,
                      currentTurn: player.shogi.turn,
                      matchPlayerSide,
                      p2pSession,
                      p2pPendingUndoPly,
                      currentTesuu: player.tesuu,
                      baseTimeMin,
                      byoyomiSec,
                      fischerSec,
                      isHandicapTime,
                      goteBaseTimeMin,
                      goteByoyomiSec,
                      clockSwitchMode,
                      isWaitingClockPress,
                      aiThinkingBudget,
                      senteName,
                      goteName,
                      senteRemainingSec,
                      goteRemainingSec,
                      senteByoyomiRemaining,
                      goteByoyomiRemaining,
                      hintLimit,
                      hintsUsedCount,
                      isEngineSearching: engine.isSearching,
                      activeHintMove,
                      commentDraft,
                      onAcceptP2pUndo: () => {
                        if (!p2pSession) return;
                        p2pSession.connection.send({
                          kind: 'undo_response',
                          accepted: true,
                        });
                        if (player.tesuu > 0) {
                          player.backward();
                          setCurrentPly(player.tesuu);
                          bumpVersion();
                        }
                        setP2pPendingUndoPly(null);
                      },
                      onDeclineP2pUndo: () => {
                        if (!p2pSession) return;
                        p2pSession.connection.send({
                          kind: 'undo_response',
                          accepted: false,
                        });
                        setP2pPendingUndoPly(null);
                      },
                      onRequestP2pUndo: () => {
                        if (!p2pSession) return;
                        p2pSession.connection.send({
                          kind: 'undo_request',
                          ply: player.tesuu,
                        });
                      },
                      onRequestMatchHint: handleRequestMatchHint,
                      onEnterZenMode: () => setIsZenMode(true),
                      onSuspendMatch: handleSuspendMatch,
                      onResignMatch: handleResignMatch,
                      onExitMatch: handleExitMatch,
                      guidedStatus: activeGuidedConfig
                        ? (() => {
                            const res = resolveGuidedAiMove(
                              activeGuidedConfig,
                              extractUsiMovesFromJkf(player.kifu).slice(0, currentPly),
                              currentPly
                            );
                            return {
                              tacticTitle: activeGuidedConfig.tacticTitle,
                              isGuidedActive: res.isGuidedActive,
                              remainingGuidedPlies: res.remainingGuidedPlies,
                            };
                          })()
                        : null,
                      onRequestDiscardMatch: () => setIsDiscardMatchConfirmOpen(true),
                    }}
                  />
                ) : null
              }
              quizContent={
                activeMode === 'QUIZ' ? (
                  <QuizModePanel
                    quizPoolLength={quizPool.length}
                    filteredQuizPoolLength={filteredQuizPool.length}
                    isQuizFilterOpen={isQuizFilterOpen}
                    hasActiveQuizFilter={hasActiveQuizFilter}
                    quizFilter={quizFilter}
                    quizMyFilterPresets={quizMyFilterPresets}
                    availableQuizTags={availableQuizTags}
                    onToggleQuizFilterOpen={() => setIsQuizFilterOpen((prev) => !prev)}
                    onUpdateQuizFilter={handleUpdateQuizFilter}
                    onResetQuizFilter={() => handleUpdateQuizFilter(DEFAULT_QUIZ_POOL_FILTER)}
                    inlineQuizPanelProps={{
                      card: currentQuizCard,
                      cardIndex: activeQuizIndex,
                      totalCards: filteredQuizPool.length,
                      engine,
                      savedGames: loadSavedStudioGames(),
                      shogiInstance: player.shogi,
                      verdict: quizVerdict,
                      evalLossCp: quizEvalLossCp,
                      lastPlayedMove: quizLastPlayedMove,
                      isAnswerRevealed,
                      isDeepThinking: isQuizDeepThinking,
                      onPickChoice: (usi) => executeQuizAttempt(usi),
                      onRequestHint: () => {
                        // Hint only reveals 3 choices in the panel, no board square highlight spoilers
                      },
                      onRevealAnswer: () => {
                        setIsAnswerRevealed(true);
                        if (currentQuizCard) {
                          executeQuizAttempt(currentQuizCard.bestMove);
                        }
                      },
                      onNextCard: handleNextQuizCard,
                      onRetryPosition: () => {
                        if (currentQuizCard) {
                          loadQuizPosition(currentQuizCard);
                        }
                      },
                      onOpenPoolModal: () => navigate('/library?tab=quiz'),
                      onJumpToGamePosition: async (gameId, targetPly) => {
                        const games = loadSavedStudioGames();
                        const targetGame = games.find((g) => g.id === gameId);
                        if (targetGame) {
                          await handleOpenGame(targetGame, targetPly);
                          setActiveMode('STUDY');
                          setMobileActiveTab('board');
                        }
                      },
                      onPlayPvContinuation: handlePlayPvContinuation,
                      onAdoptVariationAsStudy: handleAdoptVariationAsStudy,
                      replayState: quizReplayState,
                      onReplayStep: handleQuizReplayStep,
                      onToggleReplayPlay: handleToggleQuizReplayPlay,
                      onExitReplay: handleExitQuizReplay,
                      isFlipped,
                      onToggleFlip: () => setIsFlipped(!isFlipped),
                      isShuffled: isQuizShuffled,
                      onToggleShuffle: () => {
                        const nextShuffled = !isQuizShuffled;
                        setIsQuizShuffled(nextShuffled);
                        if (nextShuffled) {
                          // Generate new Fisher-Yates shuffle order
                          const indices = filteredQuizPool.map((_, i) => i);
                          for (let i = indices.length - 1; i > 0; i--) {
                            const j = Math.floor(Math.random() * (i + 1));
                            const temp = indices[i]!;
                            indices[i] = indices[j]!;
                            indices[j] = temp;
                          }
                          setQuizShuffledOrder(indices);
                        }
                      },
                    }}
                  />
                ) : null
              }
              tsumegoContent={
                <TsumegoModePanel
                  tsumegoList={tsumegoList}
                  filteredTsumegoList={filteredTsumegoList}
                  activeTsumego={activeTsumego}
                  selectedTsumegoId={selectedTsumegoId}
                  tsumegoFilterPly={tsumegoFilterPly}
                  isTsumegoRandom={isTsumegoRandom}
                  isTsumegoMasked={isTsumegoMasked}
                  onFilterPlyChange={setTsumegoFilterPly}
                  onSelectedTsumegoIdChange={setSelectedTsumegoId}
                  onToggleRandom={() => setIsTsumegoRandom((prev) => !prev)}
                  onToggleMasked={() => setIsTsumegoMasked((prev) => !prev)}
                  onSelectNextTsumego={() => {
                    handleSelectNextTsumego();
                    setMobileActiveTab('board');
                  }}
                  onSelectTsumego={(id) => {
                    setSelectedTsumegoId(id);
                    setMobileActiveTab('board');
                  }}
                />
              }
              resignMateContent={
                <ResignMateModePanel
                  totalPlies={totalPlies}
                  isResignMateAnalyzing={isResignMateAnalyzing}
                  hasUserUid={Boolean(user?.uid)}
                  activeSpotMate={activeSpotMate}
                  isQueuingSpot={isQueuingSpot}
                  resignMateResult={resignMateResult}
                  shogi={player.shogi}
                  onJumpToFinalPly={() => goToPly(totalPlies)}
                  onAnalyzeResignMate={handleAnalyzeResignMate}
                  onQueueSpotMate={() => void handleQueueSpotAnalysis('mate')}
                  onReplayResignMatePv={handleReplayResignMatePv}
                  onAdoptResignMateAsStudy={handleAdoptResignMateAsStudy}
                />
              }
            />
            </>
            )}
          </div>
          </div>

          {isPositionEditMode && (
            <div className="absolute inset-0 z-20 flex flex-col">
              <PositionEditAnalysisPanel
                currentSfen={player.shogi.toSFENString()}
                engineIsReady={engine.isReady}
                engineIsSearching={engine.isSearching}
                activeEngineName={getEngineDisplayName(engine.activeEngineId)}
                engineSearchPosition={engine.searchPosition}
                onEngineStop={engine.stop}
                previewState={editPreviewState}
                onPreviewChange={setEditPreviewState}
              />
            </div>
          )}
        </aside>
        )}
      </div>

      {/* Shogi Trace Result Summary Modal */}
      <TraceResultSummaryModal
        summary={traceSummaryModal}
        onClose={() => setTraceSummaryModal(null)}
      />

      {/* Zen Mode Kifu Sheet Modal */}
      <ZenKifuSheetModal
        isOpen={showKifuSheet}
        onClose={() => setShowKifuSheet(false)}
        kifuSheetViewerSide={kifuSheetViewerSide}
        isFlipped={isFlipped}
        senteName={senteName}
        goteName={goteName}
        matchMovesList={matchMovesList}
      />

      {/* Unified Studio Kifu Management Modal */}
      <StudioKifuManagementModal
        isOpen={isManagementModalOpen}
        onClose={() => setIsManagementModalOpen(false)}
        initialTab={searchParams.get('tab') === 'save' ? 'save' : 'import'}
        onOpenGame={handleOpenGame}
        activeGameId={activeGameId}
        currentGameData={{
          senteName,
          goteName,
          tournament: player.kifu.header['棋戦'] || player.kifu.header['棋戦名'] || player.kifu.header['場所'],
          openingName: player.kifu.header['戦型'] || t('studio.free_study'),
          totalPlies,
          forkCount: kifuSteps.reduce((acc, s) => acc + (s.forks ? s.forks.length : 0), 0),
          jkfJson: JSON.stringify(player.kifu),
          rawKif: kifText,
        }}
        onBatchAnalyzeGames={handleBatchAnalyzeMultipleGames}
        isEngineAnalyzing={Boolean(batchProgress) || engine.isSearching}
        availableEngines={engine.availableEngines}
        activeEngineId={engine.activeEngineId}
        batchProgress={batchProgress}
        onCancelBatchAnalysis={handleCancelBatchAnalysis}
      />

      {/* Match Result / Game Over Modal */}
      {matchResult !== null &&
        (matchSentePlayer === DENNO_KIJU_ENGINE_ID ||
          matchGotePlayer === DENNO_KIJU_ENGINE_ID) && (
          <div className="hidden" aria-hidden="true" />
        )}
      <StudioMatchResultModal
        isAiVsAi={matchSentePlayer !== 'human' && matchGotePlayer !== 'human'}
        isOpen={isResultModalOpen}
        outcome={matchResult}
        totalPlies={player.getMaxTesuu()}
        senteName={senteName}
        goteName={goteName}
        isPlayerSente={matchPlayerSide === 0}
        onCompareWithOriginal={
          searchParams.get('revengeId') && searchParams.get('gameId') && activeGameId
            ? () => {
                const origGameId = searchParams.get('gameId')!;
                const origPly = Number(searchParams.get('ply') ?? '0') || 0;
                setIsResultModalOpen(false);
                navigate(
                  `/dual-studio?leftGameId=${encodeURIComponent(origGameId)}&rightGameId=${encodeURIComponent(activeGameId)}&ply=${origPly + 1}${isFlipped ? '&flip=1' : ''}`
                );
              }
            : undefined
        }
        processAwards={
          isResultModalOpen
            ? (() => {
                const totalPlies = player.getMaxTesuu();
                const div = detectResearchDivergence(
                  extractUsiMovesFromJkf(player.kifu),
                  collectResearchMoveSources(loadTacticsItems(), loadKifuRecords()),
                  matchPlayerSide === 0
                );
                const priorSelf = loadKifuRecords().find(
                  (r) => !r.deletedAt && r.gameKind === 'self' && r.id !== activeGameId
                );
                let userBlunderCount: number | null = null;
                if (evalHistory.size >= 4) {
                  let blunders = 0;
                  for (let p = 1; p <= totalPlies; p++) {
                    const isUserTurn =
                      (matchPlayerSide === 0 && p % 2 === 1) ||
                      (matchPlayerSide === 1 && p % 2 === 0);
                    if (!isUserTurn) continue;
                    const prevEval = evalHistory.get(p - 1);
                    const currEval = evalHistory.get(p);
                    if (!prevEval || !currEval) continue;
                    const prevScore =
                      matchPlayerSide === 0 ? prevEval.scoreCp : -prevEval.scoreCp;
                    const currScore =
                      matchPlayerSide === 0 ? currEval.scoreCp : -currEval.scoreCp;
                    if (prevScore - currScore >= 300) blunders++;
                  }
                  userBlunderCount = blunders;
                }
                return evaluateProcessAwards({
                  totalPlies,
                  hintsUsedCount,
                  researchDepthPlies: div ? Math.max(0, div.outOfBookPly - 1) : 0,
                  researchReproductionPct: div?.reproductionRatePct,
                  userBlunderCount,
                  previousMatchPlies: priorSelf?.totalPlies ?? null,
                });
              })()
            : []
        }
        divergence={
          isResultModalOpen
            ? detectResearchDivergence(
                extractUsiMovesFromJkf(player.kifu),
                collectResearchMoveSources(loadTacticsItems(), loadKifuRecords()),
                matchPlayerSide === 0
              )
            : null
        }
        onJumpToDivergencePly={(ply) => {
          setIsResultModalOpen(false);
          setIsMatchActive(false);
          setIsZenMode(false);
          setActiveMode('STUDY');
          goToPly(ply);
        }}
        onEnqueueDivergenceToQuiz={() => {
          const usiMoves = extractUsiMovesFromJkf(player.kifu);
          const div = detectResearchDivergence(
            usiMoves,
            collectResearchMoveSources(loadTacticsItems(), loadKifuRecords()),
            matchPlayerSide === 0
          );
          if (div) {
            enqueueDivergenceToQuizPool(
              div,
              usiMoves.slice(0, Math.max(0, div.outOfBookPly - 1)),
              activeGameId || 'match'
            );
          }
        }}
        onClose={() => setIsResultModalOpen(false)}
        onOpenReview={() => {
          setIsResultModalOpen(false);
          setIsReviewModalOpen(true);
        }}
        onShareKifu={() => {
          setIsResultModalOpen(false);
          setIsShareKifuModalOpen(true);
        }}
        onStudy={() => {
          setIsResultModalOpen(false);
          setIsMatchActive(false);
          setIsZenMode(false);
          setActiveMode('STUDY');
        }}
        onRematch={() => {
          setIsResultModalOpen(false);
          if (p2pSessionRef.current) {
            p2pSessionRef.current.connection.send({ kind: 'rematch_request' });
            startFreshP2pGame(p2pSessionRef.current);
          } else {
            handleStartMatch('new');
          }
        }}
      />

      {/* Post-Match Review & AI Graph Analysis Modal */}
      <StudioMatchReviewModal
        isOpen={isReviewModalOpen}
        onClose={() => setIsReviewModalOpen(false)}
        outcome={matchResult}
        winnerColor={(() => {
          const w = detectGameWinner(player.kifu, kifText);
          return w === 'sente' ? 'b' : w === 'gote' ? 'w' : null;
        })()}
        totalPlies={player.getMaxTesuu()}
        senteName={senteName}
        goteName={goteName}
        isPlayerSente={matchPlayerSide === 0}
        evalHistory={evalHistory}
        getMoveText={(p) => {
          try {
            return player.getReadableKifu(p) || t('sparring.ply_number', { ply: p });
          } catch {
            return t('sparring.ply_number', { ply: p });
          }
        }}
        getMoveAtPly={(p) => {
          try {
            const rawMove = player.kifu.moves[p]?.move;
            return rawMove as JkfMoveData | null | undefined;
          } catch {
            return undefined;
          }
        }}
        onJumpToPlyAndStudy={(targetPly) => {
          setIsReviewModalOpen(false);
          setIsMatchActive(false);
          setIsZenMode(false);
          setActiveMode('STUDY');
          player.goto(targetPly);
          setCurrentPly(player.tesuu);
          bumpVersion();
        }}
        onRematch={() => {
          setIsReviewModalOpen(false);
          handleStartMatch('new');
        }}
      />

      {/* Five-Minute Post-Game Review Guide Modal (#31) */}
      <FiveMinReviewModal
        isOpen={isFiveMinReviewOpen}
        isMinimized={isFiveMinReviewMinimized}
        onMinimize={() => setIsFiveMinReviewMinimized(true)}
        onRestore={() => {
          setIsFiveMinReviewMinimized(false);
          if (studyVisibilityBeforeBlindRef.current) {
            setShowStudyEval(studyVisibilityBeforeBlindRef.current.eval);
            setShowStudyBestMove(studyVisibilityBeforeBlindRef.current.bestMove);
            setShowStudyCandidates(studyVisibilityBeforeBlindRef.current.candidates);
            studyVisibilityBeforeBlindRef.current = null;
          }
        }}
        onClose={() => {
          setIsFiveMinReviewOpen(false);
          setIsFiveMinReviewMinimized(false);
          if (studyVisibilityBeforeBlindRef.current) {
            setShowStudyEval(studyVisibilityBeforeBlindRef.current.eval);
            setShowStudyBestMove(studyVisibilityBeforeBlindRef.current.bestMove);
            setShowStudyCandidates(studyVisibilityBeforeBlindRef.current.candidates);
            studyVisibilityBeforeBlindRef.current = null;
          }
        }}
        evalHistory={evalHistory}
        totalPlies={player.getMaxTesuu()}
        senteName={senteName}
        goteName={goteName}
        gameTitle={activeGameTitle || `${senteName} vs ${goteName}`}
        sourceGameId={activeGameId ?? 'studio_review'}
        getMoveText={(p) => {
          try {
            return player.getReadableKifu(p) || `#${p}`;
          } catch {
            return `#${p}`;
          }
        }}
        getMoveUsiAtPly={(p) => {
          try {
            const rawMove = player.kifu.moves[p]?.move as JkfMoveData | undefined;
            return rawMove ? jkfMoveToUsi(rawMove) : undefined;
          } catch {
            return undefined;
          }
        }}
        getSfenAtPly={(targetPly) => {
          try {
            const temp = new JKFPlayer(
              JSON.parse(JSON.stringify(player.kifu)) as Formats.JSONKifuFormat
            );
            temp.goto(targetPly);
            return temp.shogi.toSFENString();
          } catch {
            return null;
          }
        }}
        onJumpToPly={(targetPly, options) => {
          setIsFiveMinReviewMinimized(true);
          if (options?.blindMode) {
            if (!studyVisibilityBeforeBlindRef.current) {
              studyVisibilityBeforeBlindRef.current = {
                eval: showStudyEval,
                bestMove: showStudyBestMove,
                candidates: showStudyCandidates,
              };
            }
            setShowStudyEval(false);
            setShowStudyBestMove(false);
            setShowStudyCandidates(false);
          } else if (studyVisibilityBeforeBlindRef.current) {
            setShowStudyEval(studyVisibilityBeforeBlindRef.current.eval);
            setShowStudyBestMove(studyVisibilityBeforeBlindRef.current.bestMove);
            setShowStudyCandidates(studyVisibilityBeforeBlindRef.current.candidates);
            studyVisibilityBeforeBlindRef.current = null;
          }
          setIsMatchActive(false);
          setIsZenMode(false);
          setActiveMode('STUDY');
          player.goto(targetPly);
          setCurrentPly(player.tesuu);
          bumpVersion();
        }}
      />

      {/* Shogi Rules & Guide Modal */}
      <ShogiRulebookModal
        isOpen={isRulebookModalOpen}
        onClose={() => setIsRulebookModalOpen(false)}
        initialTopic={rulebookInitialTab}
      />

      {/* Personal Editor AI Modal (#246) */}
      <StudyNotesEditorAiModal
        isOpen={isEditorAiModalOpen}
        onClose={() => setIsEditorAiModalOpen(false)}
        gameTitle={activeGameTitle || `${senteName} vs ${goteName}`}
        materials={
          isEditorAiModalOpen
            ? extractStudyNoteMaterials(
                player.kifu.moves,
                (p) => player.getReadableKifu(p) || `${p}手目`,
                Object.fromEntries(evalHistory)
              )
            : []
        }
      />

      {/* Serverless QR Code & Link Kifu Share Modal (#32) */}
      <KifuShareModal
        isOpen={isShareKifuModalOpen}
        onClose={() => setIsShareKifuModalOpen(false)}
        payload={
          isShareKifuModalOpen
            ? buildSharePayloadFromJkf({
                kifu: player.kifu,
                title: activeGameTitle || `${senteName} vs ${goteName}`,
                senteName,
                goteName,
                matchDate:
                  player.kifu.header['開始日時']?.slice(0, 10) ||
                  new Date().toISOString().slice(0, 10),
              })
            : null
        }
        rawKif={isShareKifuModalOpen ? buildCurrentBranchKifText(totalPlies) : undefined}
      />

      {/* Serverless WebRTC P2P Two-Device Match Modal (#33) */}
      <P2pMatchModal
        isOpen={isP2pModalOpen}
        onClose={() => setIsP2pModalOpen(false)}
        defaultPlayerName={customSenteName || t('studio.match.player_you')}
        onConnected={handleP2pConnected}
      />

      {/* Auto-extracted Quiz Notification Toast */}
      {quizCreatedToast && (
        <div className="fixed bottom-16 lg:bottom-6 right-4 sm:right-6 z-50 bg-gradient-to-r from-amber-600 to-amber-700 text-slate-950 font-bold px-4 py-3 rounded-2xl shadow-2xl border border-amber-400 flex items-center gap-3 animate-bounce">
          <span className="text-xl">🎯</span>
          <div>
            <div className="text-xs text-amber-100 font-normal">
              {t('studio.quiz_inline.toast_auto_title', '次の一手クイズ自動生成')}
            </div>
            <div className="text-sm font-extrabold text-white">
              {t('studio.quiz_inline.toast_auto_desc', {
                defaultValue: `好手・悪手から ${quizCreatedToast.count}問 をクイズプールに自動登録しました！`,
                count: quizCreatedToast.count,
              })}
            </div>
          </div>
        </div>
      )}

      {/* Studio Save Tactic Modal */}
      <StudioSaveTacticModal
        isOpen={isSaveTacticModalOpen}
        onClose={() => setIsSaveTacticModalOpen(false)}
        currentMoves={(() => {
          const res: string[] = [];
          for (let p = 1; p <= player.getMaxTesuu(); p++) {
            const m = player.kifu.moves[p]?.move;
            if (m) {
              const u = toUsi(m.from, m.to, m.piece, m.same);
              if (u) res.push(u);
            }
          }
          return res;
        })()}
        currentPly={currentPly}
        rangeStartPly={tacticRangeStart ?? 1}
        rangeEndPly={tacticRangeEnd ?? Math.max(1, currentPly || player.getMaxTesuu() || 1)}
        currentEvaluations={(() => {
          const evMap: Record<number, { scoreCp: number; isMate?: boolean }> = {};
          evalHistory.forEach((ev, p) => {
            evMap[p] = { scoreCp: ev.scoreCp, isMate: ev.isMate };
          });
          localEvalHistory.forEach((ev, p) => {
            if (!evMap[p]) {
              evMap[p] = { scoreCp: ev.scoreCp, isMate: ev.isMate };
            }
          });
          return evMap;
        })()}
        initialSfen={player.kifu.initial?.data ? player.shogi.toSFENString() : undefined}
        jkfJson={JSON.stringify(player.kifu)}
        moveComments={(() => {
          const comments: Array<{ ply: number; comment: string }> = [];
          for (let p = 1; p <= player.getMaxTesuu(); p++) {
            const mf = player.getMoveFormat(p);
            if (mf?.comments && mf.comments.length > 0) {
              comments.push({ ply: p, comment: mf.comments.join('\n') });
            }
          }
          return comments;
        })()}
        defaultTitle={player.kifu.header['戦型'] || player.kifu.header['棋戦'] || (activeGameId ? generateGameTitle(player.kifu.header) : '定跡研究')}
        sourceGameInfo={
          activeGameId || player.kifu.header['先手'] || player.kifu.header['後手'] || player.kifu.header['棋戦']
            ? {
                gameId: activeGameId || undefined,
                gameTitle: generateGameTitle(player.kifu.header),
                tournament: player.kifu.header['棋戦'],
                matchDate: player.kifu.header['開始日時'] || player.kifu.header['対局日'],
              }
            : undefined
        }
        onSuccess={(created) => {
          navigate(`/tactics/${created.id}`);
        }}
      />

      {/* Studio Tactics Library & Save-As-New Modal */}
      <StudioTacticsLibraryModal
        isOpen={isTacticsLibraryOpen}
        onClose={() => setIsTacticsLibraryOpen(false)}
        onLoadTactic={(tacticItem) => {
          const game = createStudioGameFromTactic(tacticItem);
          handleOpenGame(game);
        }}
        currentBoardJkfJson={JSON.stringify(player.kifu)}
        currentTitle={player.kifu.header['戦型'] || player.kifu.header['棋戦'] || '定跡研究'}
        totalPlies={player.getMaxTesuu()}
        evaluations={(() => {
          const evMap: Record<number, { scoreCp: number; isMate?: boolean }> = {};
          evalHistory.forEach((ev, p) => {
            evMap[p] = { scoreCp: ev.scoreCp, isMate: ev.isMate };
          });
          localEvalHistory.forEach((ev, p) => {
            if (!evMap[p]) {
              evMap[p] = { scoreCp: ev.scoreCp, isMate: ev.isMate };
            }
          });
          return evMap;
        })()}
        moveComments={(() => {
          const comments: Array<{ ply: number; comment: string }> = [];
          for (let p = 1; p <= player.getMaxTesuu(); p++) {
            const mf = player.getMoveFormat(p);
            if (mf?.comments && mf.comments.length > 0) {
              comments.push({ ply: p, comment: mf.comments.join('\n') });
            }
          }
          return comments;
        })()}
      />

      {/* Tsume-shogi Initial Setup Dialog (Modal - Zero Layout Shift) */}
      <TsumegoSetupModal
        isOpen={showTsumegoSetupModal}
        onSelectToBox={() => {
          applyEditedSfenInPlace(TSUMEGO_BOX_SFEN);
          setEditSelection(null);
          setShowTsumegoSetupModal(false);
        }}
        onSelectToHand={() => {
          applyEditedSfenInPlace(TSUMEGO_INITIAL_SFEN);
          setEditSelection(null);
          setShowTsumegoSetupModal(false);
        }}
        onCancel={() => setShowTsumegoSetupModal(false)}
      />

      {/* Register & Save Position Modal */}
      <PositionSaveModal
        isOpen={showSavePositionModal}
        currentSfen={player.shogi.toSFENString()}
        initialTarget={editSaveTarget}
        defaultCategory={editDefaultCategory}
        engineSearchFn={engine.isReady ? engine.searchPosition : undefined}
        onClose={() => setShowSavePositionModal(false)}
        onSaved={(result) => {
          if (result.category === 'tsumego') {
            setTsumegoList(loadTsumegoProblems());
            if (result.tsumegoProblem) {
              setSelectedTsumegoId(result.tsumegoProblem.id);
            }
          } else if (result.category === 'quiz') {
            setQuizPool(loadQuizPool().filter((c) => c.isEnabled));
          }
          commitAndExitPositionEditMode();
          setPositionSaveToast(t('position_editor.save_success_toast'));
          window.setTimeout(() => setPositionSaveToast(null), 2500);
        }}
      />

      {/* Save Study / Match Kifu Modal */}
      <StudioSaveKifuModal
        isOpen={isSaveKifuModalOpen}
        jkfJson={JSON.stringify(player.kifu)}
        totalPlies={player.getMaxTesuu()}
        defaultTitle={
          activeGameTitle ||
          player.kifu.header['棋戦'] ||
          player.kifu.header['戦型'] ||
          `${senteName} vs ${goteName}`
        }
        senteName={senteName}
        goteName={goteName}
        activeGameId={activeGameId}
        activeTags={activeGameTags}
        activeForkPointers={player.forkPointers}
        evaluations={(() => {
          const evMap: Record<number, MoveEvaluation> = {};
          evalHistory.forEach((ev, p) => {
            evMap[p] = ev;
          });
          localEvalHistory.forEach((ev, p) => {
            if (!evMap[p]) {
              evMap[p] = ev;
            }
          });
          return evMap;
        })()}
        preferredSaveMode={saveKifuModalPreferredMode}
        onClose={() => {
          setIsSaveKifuModalOpen(false);
          setSaveKifuModalPreferredMode(null);
        }}
        onSaved={handleKifuModalSaved}
      />

      <PositionReverseSearchModal
        isOpen={isPositionReverseSearchOpen}
        targetSfen={currentSfen}
        currentGameId={activeGameId}
        onClose={() => setIsPositionReverseSearchOpen(false)}
        onJumpToMatch={(record, matchedPly) => {
          if (activeGameId && record.id === activeGameId) {
            player.goto(matchedPly);
            setCurrentPly(matchedPly);
            setSelectedSquare(null);
            return;
          }
          void handleOpenGame(kifuRecordToStudioGame(record), matchedPly);
        }}
      />

      <BodPasteModal
        isOpen={isBodPasteOpen}
        onClose={() => setIsBodPasteOpen(false)}
        onApply={(sfen) => {
          if (isPositionEditMode) {
            applyEditedSfenInPlace(sfen);
            setEditSelection(null);
            return;
          }
          setSelectedSquare(null);
          const freshPlayer = createJkfPlayerFromSfen(sfen);
          setPlayer(freshPlayer);
          setActiveGameId(null);
          setActiveGameTitle('');
          setCurrentPly(0);
          setEvalHistory(new Map());
          setLocalEvalHistory(new Map());
          setActiveMode('STUDY');
          bumpVersion();
        }}
      />

      <ConfirmModal
        isOpen={pendingMatchRecovery !== null}
        title={t('studio.match.recovery_title')}
        message={
          pendingMatchRecovery
            ? `${t('studio.match.recovery_message', { ply: pendingMatchRecovery.currentPly })}${
                pendingMatchRecovery.wasP2pMatch
                  ? `\n\n${t('studio.match.recovery_p2p_note')}`
                  : ''
              }`
            : ''
        }
        confirmLabel={t('studio.match.recovery_resume_btn')}
        cancelLabel={t('studio.match.recovery_discard_btn')}
        onCancel={() => {
          clearMatchRecoverySnapshot();
          setPendingMatchRecovery(null);
        }}
        onConfirm={handleResumeMatchRecovery}
      />
      <ConfirmModal
        isOpen={isResignConfirmOpen}
        title={t('studio.match.resign_btn')}
        message={t('studio.match.resign_confirm')}
        confirmLabel={t('studio.match.resign_btn')}
        cancelLabel={t('common.cancel')}
        isDestructive
        onCancel={() => setIsResignConfirmOpen(false)}
        onConfirm={confirmResignMatch}
      />
      <ConfirmModal
        isOpen={isDiscardMatchConfirmOpen}
        title={t('studio.match.discard_and_exit_btn')}
        message={t('studio.match.discard_confirm')}
        confirmLabel={t('studio.match.discard_and_exit_btn')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setIsDiscardMatchConfirmOpen(false)}
        onConfirm={() => {
          setIsDiscardMatchConfirmOpen(false);
          setIsZenMode(false);
          handleExitMatch();
        }}
      />
      <ConfirmModal
        isOpen={studioConfirmDialog !== null}
        title={studioConfirmDialog?.title ?? ''}
        message={studioConfirmDialog?.message ?? ''}
        confirmLabel={studioConfirmDialog?.confirmLabel}
        isDestructive={studioConfirmDialog?.isDestructive}
        onConfirm={() => studioConfirmDialog?.onConfirm()}
        onCancel={() => setStudioConfirmDialog(null)}
      />

      {boardExportStatus !== 'idle' && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 px-3.5 py-2 rounded-xl border text-xs font-bold shadow-2xl backdrop-blur-md transition ${
            boardExportStatus === 'copied'
              ? 'bg-emerald-950/90 border-emerald-500/60 text-emerald-200'
              : 'bg-rose-950/90 border-rose-500/60 text-rose-200'
          }`}
        >
          {boardExportStatus === 'copied'
            ? `✓ ${t('board_export.copied_short')}`
            : t('board_export.copy_failed_short')}
        </div>
      )}
    </div>
  );
};
