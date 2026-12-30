/**
 * AI Match / Sparring (including P2P Match) Mode Panel for Studio Right Pane.
 * Pure UI extraction from SingleScreenStudioPage with zero logic changes.
 * Follows Rule 1: strictly English identifiers, comments, and types.
 */

import React from 'react';
import type { GuidedStopOffset } from '../../../utils/guidedSparring';
import {
  RIVAL_AI_TARGETS,
  getRivalConquestSummary,
  type RivalConquestRecord,
} from '../../../utils/rivalAiTargets';
import { useTranslation } from 'react-i18next';
import {
  DENNO_KIJU_ENGINE_ID,
  EngineId,
  EngineProfile,
  resolveEngineDisplayName,
} from '../../../engine/engineConfig';
import {
  AiSparringProfile,
  saveSelectedAiSparringProfileId,
  saveSelectedGoteAiSparringProfileId,
} from '../../../utils/aiSparringPersonality';
import type {
  DennoKijuBookSource,
  DennoKijuEvalMode,
  DennoKijuHumanTimePacing,
  DennoKijuPlayMode,
  DennoKijuSideConfig,
  DennoKijuStyleArchetype,
} from '../../../utils/dennoKijuMatchConfig';
import {
  type AdaptiveAdjustmentResult,
  exportSideConfigToKijuProfileJson,
  validateAndParseKijuProfileJson,
} from '../../../utils/dennoKijuAppLinkage';
import { downloadJsonFile } from '../../../utils/exportHelpers';
import {
  deleteCustomEngineModelBinary,
  saveCustomEngineModelBinary,
} from '../../../engine/customEngineModelStore';
import {
  listTrainedModels,
  loadKijuTrainingMeta,
} from '../../../engine/kijuTrainingStore';
import { loadPlayerProfiles } from '../../../utils/playerStorage';
import { StudioMatchOutcome } from '../../kifu/StudioMatchResultModal';
import { P2pConnectedSession } from '../../sparring/P2pMatchModal';
import {
  AiThinkingBudgetSnapshot,
  MatchClockTimeText,
} from '../../board/MatchClockTimeText';

export interface AiMatchSetupProps {
  matchStartOrigin: 'new' | 'resume';
  currentPly: number;
  matchSentePlayer: 'human' | EngineId;
  matchGotePlayer: 'human' | EngineId;
  availableEngines: EngineProfile[];
  customSenteName: string;
  customGoteName: string;
  baseTimeMin: number;
  byoyomiSec: number;
  fischerSec: number;
  isHandicapTime: boolean;
  goteBaseTimeMin: number;
  goteByoyomiSec: number;
  goteFischerSec: number;
  activeSparringProfile: AiSparringProfile;
  goteSparringProfile?: AiSparringProfile;
  sparringProfiles: AiSparringProfile[];
  senteDennoKijuConfig?: DennoKijuSideConfig;
  goteDennoKijuConfig?: DennoKijuSideConfig;
  onChangeSenteDennoKijuConfig?: (cfg: DennoKijuSideConfig) => void;
  onChangeGoteDennoKijuConfig?: (cfg: DennoKijuSideConfig) => void;
  senteAdaptiveSummary?: AdaptiveAdjustmentResult | null;
  goteAdaptiveSummary?: AdaptiveAdjustmentResult | null;
  customNnueFileName?: string | null;
  onChangeCustomNnue?: (fileName: string | null, buffer?: ArrayBuffer) => void;
  matchAiThinkTime: number;
  clockSwitchMode: 'auto' | 'manual';
  hintLimit: number;
  startWithZenMode: boolean;
  showLiveEvalBar: boolean;
  onOpenP2pModal: () => void;
  onChangeMatchStartOrigin: (origin: 'new' | 'resume') => void;
  onChangeSentePlayer: (player: 'human' | EngineId) => void;
  onChangeGotePlayer: (player: 'human' | EngineId) => void;
  onChangeCustomSenteName: (name: string) => void;
  onChangeCustomGoteName: (name: string) => void;
  onSelectPresetTimeControl: (min: number, byo: number, fischer: number) => void;
  onOpenAiSettings: () => void;
  onSelectSparringProfile: (profileId: string) => void;
  onSelectGoteSparringProfile?: (profileId: string) => void;
  onChangeAiThinkTime: (ms: number) => void;
  onToggleHandicapTime: (checked: boolean) => void;
  onChangeBaseTimeMin: (min: number) => void;
  onChangeByoyomiSec: (sec: number) => void;
  onChangeFischerSec: (sec: number) => void;
  onChangeGoteBaseTimeMin: (min: number) => void;
  onChangeGoteByoyomiSec: (sec: number) => void;
  onChangeGoteFischerSec: (sec: number) => void;
  onChangeClockSwitchMode: (mode: 'auto' | 'manual') => void;
  onChangeHintLimit: (limit: number) => void;
  onToggleStartWithZenMode: (checked: boolean) => void;
  onToggleShowLiveEvalBar: (checked: boolean) => void;
  guidedTacticOptions?: Array<{ id: string; title: string; moveCount: number }>;
  guidedTacticId?: string;
  guidedStopOffset?: GuidedStopOffset;
  onChangeGuidedTacticId?: (id: string) => void;
  onChangeGuidedStopOffset?: (offset: GuidedStopOffset) => void;
  rivalConquests?: Record<string, RivalConquestRecord>;
  onStartMatch: (origin: 'new' | 'resume') => void;
}

export interface AiMatchHudProps {
  matchResult: StudioMatchOutcome | null;
  currentTurn: 0 | 1;
  matchPlayerSide: 0 | 1;
  p2pSession: P2pConnectedSession | null;
  p2pPendingUndoPly: number | null;
  currentTesuu: number;
  baseTimeMin: number;
  byoyomiSec: number;
  fischerSec: number;
  isHandicapTime?: boolean;
  goteBaseTimeMin?: number;
  goteByoyomiSec?: number;
  clockSwitchMode?: 'auto' | 'manual';
  isWaitingClockPress?: boolean;
  aiThinkingBudget?: AiThinkingBudgetSnapshot | null;
  senteName: string;
  goteName: string;
  senteRemainingSec: number;
  goteRemainingSec: number;
  senteByoyomiRemaining: number;
  goteByoyomiRemaining: number;
  hintLimit: number;
  hintsUsedCount: number;
  isEngineSearching: boolean;
  activeHintMove: string | null;
  commentDraft: string;
  onAcceptP2pUndo: () => void;
  onDeclineP2pUndo: () => void;
  onRequestP2pUndo: () => void;
  onRequestMatchHint: () => void;
  onEnterZenMode: () => void;
  onSuspendMatch: () => void;
  onResignMatch: () => void;
  onExitMatch: () => void;
  onRequestDiscardMatch?: () => void;
  guidedStatus?: {
    tacticTitle: string;
    isGuidedActive: boolean;
    remainingGuidedPlies: number;
  } | null;
}

export interface AiMatchModePanelProps {
  isMatchActive: boolean;
  setupProps: AiMatchSetupProps;
  hudProps: AiMatchHudProps;
}

/** Right-pane match configuration and active session HUD for Studio AI Match mode. */
export const AiMatchModePanel: React.FC<AiMatchModePanelProps> = ({
  isMatchActive,
  setupProps,
  hudProps,
}) => {
  const { t } = useTranslation();
  const [trainedModelsTick, setTrainedModelsTick] = React.useState(0);
  React.useEffect(() => {
    const onUpdated = () => setTrainedModelsTick((v) => v + 1);
    window.addEventListener('kiju-trained-model-updated', onUpdated);
    return () => window.removeEventListener('kiju-trained-model-updated', onUpdated);
  }, []);
  const trainedModels = React.useMemo(
    () => listTrainedModels(),
    [trainedModelsTick]
  );
  const trainingMeta = React.useMemo(
    () => loadKijuTrainingMeta(),
    [trainedModelsTick]
  );
  const isAiVsAi =
    setupProps.matchSentePlayer !== 'human' &&
    setupProps.matchGotePlayer !== 'human';
  const [rivalTargetSide, setRivalTargetSide] = React.useState<0 | 1>(0);
  const goteProfile =
    setupProps.goteSparringProfile ?? setupProps.activeSparringProfile;

  const renderProfileOptionLabel = (p: AiSparringProfile) => {
    const rival = RIVAL_AI_TARGETS.find((r) => r.id === p.id);
    return rival
      ? t(rival.nameKey)
      : p.isBuiltin
        ? t(`ai_sparring.preset_${p.id}`, { defaultValue: p.name })
        : p.name;
  };

  const renderDennoKijuSideControls = (
    sideLabel: string,
    accentClass: string,
    cfg: DennoKijuSideConfig,
    onChange: (next: DennoKijuSideConfig) => void,
    adaptiveSummary?: AdaptiveAdjustmentResult | null
  ) => (
    <div className="p-2 rounded-lg bg-slate-900/80 border border-slate-800 space-y-1.5">
      <div className="flex items-center justify-between gap-1">
        <div className={`text-[11px] font-bold ${accentClass}`}>
          🤖 {t('ai_sparring.denno_kiju_config_title')} ({sideLabel})
        </div>
        {cfg.customProfileJson && (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/20 border border-indigo-500/40 text-[10px] text-indigo-200 font-semibold">
            <span className="truncate max-w-[110px]">
              {cfg.customProfileName || 'Custom'}
            </span>
            <button
              type="button"
              disabled={isMatchActive}
              onClick={() =>
                onChange({
                  ...cfg,
                  customProfileName: undefined,
                  customProfileJson: undefined,
                })
              }
              className="hover:text-white leading-none"
              title={t('ai_sparring.denno_kiju_clear_profile')}
            >
              ✕
            </button>
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <div>
          <label className="block text-[10px] text-slate-400 mb-0.5">
            {t('ai_sparring.denno_kiju_archetype')}
          </label>
          <select
            value={cfg.styleArchetype}
            disabled={isMatchActive || Boolean(cfg.customProfileJson)}
            onChange={(e) =>
              onChange({
                ...cfg,
                styleArchetype: e.target.value as DennoKijuStyleArchetype,
              })
            }
            className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200 disabled:opacity-50"
          >
            {(['ModernAI', 'ProOrthodox', 'LadiesAttack', 'AmateurTop'] as const).map(
              (a) => (
                <option key={a} value={a}>
                  {t(`ai_sparring.arch_${a}`)}
                </option>
              )
            )}
          </select>
        </div>
        <div>
          <label className="block text-[10px] text-slate-400 mb-0.5">
            {t('ai_sparring.denno_kiju_play_mode')}
          </label>
          <select
            value={cfg.playMode}
            disabled={isMatchActive}
            onChange={(e) =>
              onChange({
                ...cfg,
                playMode: e.target.value as DennoKijuPlayMode,
              })
            }
            className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
          >
            {(['Normal', 'HumanPractical', 'Entertain', 'WorstMove'] as const).map(
              (m) => (
                <option key={m} value={m}>
                  {t(`ai_sparring.mode_${m}`)}
                </option>
              )
            )}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <div>
          <label className="block text-[10px] text-slate-400 mb-0.5">
            {t('ai_sparring.denno_kiju_eval_mode')}
          </label>
          <select
            value={cfg.evalMode}
            disabled={isMatchActive}
            onChange={(e) =>
              onChange({
                ...cfg,
                evalMode: e.target.value as DennoKijuEvalMode,
              })
            }
            className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
          >
            {(['Hybrid', 'Classical', 'Nnue'] as const).map((em) => (
              <option key={em} value={em}>
                {t(`ai_sparring.eval_${em}`)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[10px] text-slate-400 mb-0.5">
            {t('ai_sparring.denno_kiju_book_source')}
          </label>
          <select
            value={cfg.bookSource}
            disabled={isMatchActive || Boolean(cfg.customProfileJson)}
            onChange={(e) =>
              onChange({
                ...cfg,
                bookSource: e.target.value as DennoKijuBookSource,
              })
            }
            className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200 disabled:opacity-50"
          >
            {(
              [
                'standard',
                'tree_weak',
                'tactics_drill',
                'trend_pro',
                'trend_ladies',
                'trend_amateur',
              ] as const
            ).map((bs) => (
              <option key={bs} value={bs}>
                {t(`ai_sparring.book_${bs}`)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-1.5 items-center">
        <div>
          <label className="block text-[10px] text-slate-400 mb-0.5">
            {t('ai_sparring.denno_kiju_skill')}: {cfg.skillLevel}
          </label>
          <input
            type="range"
            min={0}
            max={20}
            value={cfg.skillLevel}
            disabled={isMatchActive}
            onChange={(e) =>
              onChange({ ...cfg, skillLevel: Number(e.target.value) })
            }
            className="w-full accent-amber-500"
          />
        </div>
        <div>
          <label className="block text-[10px] text-slate-400 mb-0.5">
            {t('ai_sparring.denno_kiju_pacing')}
          </label>
          <select
            value={cfg.humanTimePacing}
            disabled={isMatchActive}
            onChange={(e) =>
              onChange({
                ...cfg,
                humanTimePacing: e.target.value as DennoKijuHumanTimePacing,
              })
            }
            className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
          >
            {(['Off', 'Natural', 'RapidBluff', 'DeepThinker'] as const).map(
              (p) => (
                <option key={p} value={p}>
                  {t(`ai_sparring.pacing_${p}`)}
                </option>
              )
            )}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <label className="flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.mateThinkDelay}
            disabled={isMatchActive}
            onChange={(e) =>
              onChange({ ...cfg, mateThinkDelay: e.target.checked })
            }
            className="rounded border-slate-700 text-amber-500"
          />
          <span>{t('ai_sparring.denno_kiju_mate_delay')}</span>
        </label>
        <label className="flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={cfg.adaptiveDifficulty}
            disabled={isMatchActive}
            onChange={(e) =>
              onChange({ ...cfg, adaptiveDifficulty: e.target.checked })
            }
            className="rounded border-slate-700 text-emerald-500"
          />
          <span>{t('ai_sparring.denno_kiju_adaptive')}</span>
        </label>
      </div>
      <div>
        <div className="text-[10px] text-slate-400 mb-0.5">
          🧠 {t('ai_sparring.denno_kiju_trained_model')}
        </div>
        <select
          value={cfg.trainedModelId || 'active'}
          disabled={isMatchActive}
          onChange={(e) =>
            onChange({
              ...cfg,
              trainedModelId:
                e.target.value === 'active' ? undefined : e.target.value,
            })
          }
          className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
        >
          <option value="active">
            {t('ai_sparring.trained_model_active_default')}
          </option>
          <option value="builtin">
            {t('ai_sparring.trained_model_builtin')}
          </option>
          {trainingMeta.generation > 0 && (
            <option value="base">
              {t('kiju_training.base_model_name')} (Gen {trainingMeta.generation})
            </option>
          )}
          {trainedModels.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} (Gen {m.generation} / {m.gamesLearned}G)
            </option>
          ))}
        </select>
      </div>
      {cfg.adaptiveDifficulty && adaptiveSummary && (
        <div className="text-[10px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded px-2 py-0.5">
          {adaptiveSummary.sampleCount > 0
            ? t('ai_sparring.denno_kiju_adaptive_stats', {
                count: adaptiveSummary.sampleCount,
                rate: adaptiveSummary.winRatePct,
                skill: adaptiveSummary.effectiveSkillLevel,
              })
            : t('ai_sparring.denno_kiju_adaptive_empty')}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-800/70">
        <label className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold cursor-pointer transition">
          <span>📂 {t('ai_sparring.denno_kiju_import_profile')}</span>
          <input
            type="file"
            accept=".json,application/json"
            disabled={isMatchActive}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              void file.text().then((txt) => {
                const res = validateAndParseKijuProfileJson(txt);
                if (res.ok) {
                  onChange({
                    ...cfg,
                    customProfileName: res.name,
                    customProfileJson: res.normalizedJson,
                  });
                }
              });
            }}
          />
        </label>
        <button
          type="button"
          onClick={() => {
            const schema = exportSideConfigToKijuProfileJson(cfg);
            downloadJsonFile(
              JSON.stringify(schema, null, 2),
              `${(cfg.customProfileName || cfg.styleArchetype).replace(/\s+/g, '_')}.kiju-profile.json`
            );
          }}
          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold transition"
        >
          💾 {t('ai_sparring.denno_kiju_export_profile')}
        </button>
        <label className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-200 text-[10px] font-semibold cursor-pointer transition">
          <span>🧠 {t('ai_sparring.denno_kiju_load_nnue')}</span>
          <input
            type="file"
            accept=".kiju-nnue,.nnue,.bin"
            disabled={isMatchActive}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              void file.arrayBuffer().then(async (buf) => {
                await saveCustomEngineModelBinary({
                  id: 'denno-kiju-custom-nnue',
                  nnFileName: file.name,
                  nnBuffer: buf,
                  sizeBytes: buf.byteLength,
                  createdAt: new Date().toISOString(),
                });
                setupProps.onChangeCustomNnue?.(file.name, buf);
              });
            }}
          />
        </label>
        {setupProps.customNnueFileName && (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-[10px] text-sky-200 font-mono">
            <span className="truncate max-w-[90px]">{setupProps.customNnueFileName}</span>
            <button
              type="button"
              disabled={isMatchActive}
              onClick={() => {
                void deleteCustomEngineModelBinary('denno-kiju-custom-nnue');
                setupProps.onChangeCustomNnue?.(null);
              }}
              className="hover:text-white leading-none"
            >
              ✕
            </button>
          </span>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
          <span>⚔️</span>
          <span>{t('studio.match.title')}</span>
        </h3>
        <p className="text-xs text-slate-400 leading-relaxed">
          {t('studio.match.subtitle')}
        </p>
      </div>

      {!isMatchActive ? (
        /* Match Configuration Setup */
        <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-3 text-xs">
          {/* P2P Two-Device Match Entry (Issue #33) */}
          <button
            type="button"
            onClick={setupProps.onOpenP2pModal}
            className="w-full py-2 px-3 rounded-lg bg-gradient-to-r from-sky-500/20 to-indigo-500/20 hover:from-sky-500/30 hover:to-indigo-500/30 border border-sky-500/40 text-sky-200 font-bold text-xs flex items-center justify-center gap-2 transition shadow-sm"
          >
            <span>📡</span>
            <span>{t('p2p_match.launch_btn')}</span>
          </button>

          {/* Origin Switch: New Hirate vs Resume Study */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setupProps.onChangeMatchStartOrigin('new')}
                className={`py-1.5 rounded font-bold border transition ${
                  setupProps.matchStartOrigin === 'new'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-sm'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('studio.match.tab_new_game')}
              </button>
              <button
                type="button"
                onClick={() => setupProps.onChangeMatchStartOrigin('resume')}
                className={`py-1.5 rounded font-bold border transition ${
                  setupProps.matchStartOrigin === 'resume'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-sm'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('studio.match.tab_resume_game')}
              </button>
            </div>
          </div>

          {/* Participant Selection: Sente & Gote */}
          <div className="space-y-2 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
            {/* Sente Player Selection */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-amber-300 flex items-center justify-between">
                <span>{t('studio.match.sente_player_select')}</span>
                <span className="text-[10px] text-slate-500 font-normal">
                  {t('studio.match.player_sente', '先手番')}
                </span>
              </label>
              <select
                value={setupProps.matchSentePlayer}
                onChange={(e) =>
                  setupProps.onChangeSentePlayer(e.target.value as 'human' | EngineId)
                }
                className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-amber-300 font-semibold focus:outline-none focus:border-amber-500 cursor-pointer"
              >
                <option value="human">👤 {t('studio.match.player_human')}</option>
                {setupProps.availableEngines.map((eng) => (
                  <option key={`sente-${eng.id}`} value={eng.id}>
                    🤖 {resolveEngineDisplayName(eng, t)}
                  </option>
                ))}
              </select>
              {setupProps.matchSentePlayer === 'human' && (
                <div className="space-y-1">
                  <input
                    list="my-users-sente-list"
                    type="text"
                    placeholder={t('studio.match.custom_player_name_placeholder')}
                    value={setupProps.customSenteName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setupProps.onChangeCustomSenteName(val);
                      try {
                        localStorage.setItem('joseki_custom_sente_name', val);
                      } catch {
                        // Ignore storage error
                      }
                    }}
                    className="w-full bg-slate-950/80 border border-slate-800 rounded px-2.5 py-1 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-amber-500"
                  />
                  <datalist id="my-users-sente-list">
                    {loadPlayerProfiles()
                      .filter((p) => p.category === 'user')
                      .map((p) => (
                        <option key={`sente-dl-${p.id}`} value={p.name}>
                          {p.title ? `${p.name} (${p.title})` : p.name}
                        </option>
                      ))}
                  </datalist>
                </div>
              )}
            </div>

            {/* Gote Player Selection */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-blue-300 flex items-center justify-between">
                <span>{t('studio.match.gote_player_select')}</span>
                <span className="text-[10px] text-slate-500 font-normal">
                  {t('studio.match.player_gote', '後手番')}
                </span>
              </label>
              <select
                value={setupProps.matchGotePlayer}
                onChange={(e) =>
                  setupProps.onChangeGotePlayer(e.target.value as 'human' | EngineId)
                }
                className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-blue-300 font-semibold focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="human">👤 {t('studio.match.player_human')}</option>
                {setupProps.availableEngines.map((eng) => (
                  <option key={`gote-${eng.id}`} value={eng.id}>
                    🤖 {resolveEngineDisplayName(eng, t)}
                  </option>
                ))}
              </select>
              {setupProps.matchGotePlayer === 'human' && (
                <div className="space-y-1">
                  <input
                    list="my-users-gote-list"
                    type="text"
                    placeholder={t('studio.match.custom_player_name_placeholder')}
                    value={setupProps.customGoteName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setupProps.onChangeCustomGoteName(val);
                      try {
                        localStorage.setItem('joseki_custom_gote_name', val);
                      } catch {
                        // Ignore storage error
                      }
                    }}
                    className="w-full bg-slate-950/80 border border-slate-800 rounded px-2.5 py-1 text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                  />
                  <datalist id="my-users-gote-list">
                    {loadPlayerProfiles()
                      .filter((p) => p.category === 'user')
                      .map((p) => (
                        <option key={`gote-dl-${p.id}`} value={p.name}>
                          {p.title ? `${p.name} (${p.title})` : p.name}
                        </option>
                      ))}
                  </datalist>
                </div>
              )}
            </div>
          </div>

          {/* Preset Time Control Selection */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-300 flex items-center justify-between">
              <span>⏱️ {t('studio.match.time_control_preset_label')}</span>
              <span className="text-[10px] text-amber-400 font-mono">
                {setupProps.baseTimeMin === 0 && setupProps.byoyomiSec === 0
                  ? t('studio.match.time_unlimited', '無制限')
                  : setupProps.baseTimeMin === 0 && setupProps.byoyomiSec > 0
                    ? t('studio.match.per_move_sec_summary', { sec: setupProps.byoyomiSec })
                    : `${setupProps.baseTimeMin}分 / 秒読み${setupProps.byoyomiSec}秒`}
              </span>
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { label: t('studio.match.clock_preset_wars_10m', '10分切れ負け'), min: 10, byo: 0, fischer: 0 },
                { label: t('studio.match.clock_preset_wars_3m', '3分切れ負け'), min: 3, byo: 0, fischer: 0 },
                { label: t('studio.match.clock_preset_byoyomi_10m_30s', '10分+30秒'), min: 10, byo: 30, fischer: 0 },
                { label: t('studio.match.clock_preset_bullet_10s', '1手10秒'), min: 0, byo: 10, fischer: 0 },
                { label: t('studio.match.clock_preset_unlimited', '無制限 (検討)'), min: 0, byo: 0, fischer: 0 },
              ].map((preset) => {
                const isActive =
                  setupProps.baseTimeMin === preset.min &&
                  setupProps.byoyomiSec === preset.byo &&
                  setupProps.fischerSec === preset.fischer &&
                  !setupProps.isHandicapTime;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setupProps.onSelectPresetTimeControl(preset.min, preset.byo, preset.fischer)
                    }
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition text-left flex items-center justify-between ${
                      isActive
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-sm'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>{preset.label}</span>
                    {isActive && <span className="text-[10px] text-amber-400">✓</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {/* AI Sparring Preset Selector (independent Sente & Gote in AI-vs-AI) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-semibold text-slate-400">
                {isAiVsAi
                  ? t('ai_sparring.sente_preset_label')
                  : t('ai_sparring.preset_label')}
              </label>
              <button
                type="button"
                onClick={setupProps.onOpenAiSettings}
                className="text-[10px] font-semibold text-amber-300 hover:text-amber-200 transition"
              >
                ⚙️ {t('ai_sparring.manage_in_settings')}
              </button>
            </div>
            <select
              value={setupProps.activeSparringProfile.id}
              disabled={isMatchActive}
              onChange={(e) => {
                const nextId = e.target.value;
                setupProps.onSelectSparringProfile(nextId);
                saveSelectedAiSparringProfileId(nextId);
              }}
              className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500 cursor-pointer disabled:opacity-50"
            >
              {setupProps.sparringProfiles.map((p) => (
                <option key={`sente-prof-${p.id}`} value={p.id}>
                  {renderProfileOptionLabel(p)}
                </option>
              ))}
            </select>
            <div className="text-[10px] text-slate-400 flex flex-wrap gap-x-2">
              <span>MultiPV={setupProps.activeSparringProfile.multiPvCount}</span>
              <span>
                {t('ai_sparring.inaccuracy_label')}:{' '}
                {Math.round(setupProps.activeSparringProfile.inaccuracyRate * 100)}%
              </span>
              {setupProps.activeSparringProfile.assignedTacticIds.length > 0 && (
                <span className="text-emerald-300">
                  {t('ai_sparring.book_count', {
                    count: setupProps.activeSparringProfile.assignedTacticIds.length,
                  })}
                </span>
              )}
            </div>

            {isAiVsAi && (
              <div className="space-y-1 pt-1 border-t border-slate-800/60">
                <label className="block text-[11px] font-semibold text-blue-300">
                  {t('ai_sparring.gote_preset_label')}
                </label>
                <select
                  value={goteProfile.id}
                  disabled={isMatchActive}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setupProps.onSelectGoteSparringProfile?.(nextId);
                    saveSelectedGoteAiSparringProfileId(nextId);
                  }}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer disabled:opacity-50"
                >
                  {setupProps.sparringProfiles.map((p) => (
                    <option key={`gote-prof-${p.id}`} value={p.id}>
                      {renderProfileOptionLabel(p)}
                    </option>
                  ))}
                </select>
                <div className="text-[10px] text-slate-400 flex flex-wrap gap-x-2">
                  <span>MultiPV={goteProfile.multiPvCount}</span>
                  <span>
                    {t('ai_sparring.inaccuracy_label')}:{' '}
                    {Math.round(goteProfile.inaccuracyRate * 100)}%
                  </span>
                </div>
              </div>
            )}

            {setupProps.matchSentePlayer === DENNO_KIJU_ENGINE_ID &&
              setupProps.senteDennoKijuConfig &&
              setupProps.onChangeSenteDennoKijuConfig &&
              renderDennoKijuSideControls(
                t('studio.match.player_sente', '先手'),
                'text-amber-300',
                setupProps.senteDennoKijuConfig,
                setupProps.onChangeSenteDennoKijuConfig,
                setupProps.senteAdaptiveSummary
              )}

            {setupProps.matchGotePlayer === DENNO_KIJU_ENGINE_ID &&
              setupProps.goteDennoKijuConfig &&
              setupProps.onChangeGoteDennoKijuConfig &&
              renderDennoKijuSideControls(
                t('studio.match.player_gote', '後手'),
                'text-sky-300',
                setupProps.goteDennoKijuConfig,
                setupProps.onChangeGoteDennoKijuConfig,
                setupProps.goteAdaptiveSummary
              )}
          </div>

          {/* Rival Target AIs (Issue #114) */}
          <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-semibold text-slate-400">
                {t('rival_ai.section_title')}
              </label>
              <div className="flex items-center gap-1.5">
                {isAiVsAi && (
                  <div className="flex rounded overflow-hidden border border-slate-700 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setRivalTargetSide(0)}
                      className={`px-1.5 py-0.5 font-bold ${
                        rivalTargetSide === 0
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-900 text-slate-400'
                      }`}
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      onClick={() => setRivalTargetSide(1)}
                      className={`px-1.5 py-0.5 font-bold ${
                        rivalTargetSide === 1
                          ? 'bg-blue-500 text-slate-950'
                          : 'bg-slate-900 text-slate-400'
                      }`}
                    >
                      △
                    </button>
                  </div>
                )}
                {(() => {
                  const summary = getRivalConquestSummary(setupProps.rivalConquests ?? {});
                  return (
                    <span className="text-[10px] font-semibold text-amber-300">
                      {t('rival_ai.summary', {
                        conquered: summary.conqueredCount,
                        total: summary.totalRivals,
                      })}
                    </span>
                  );
                })()}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {RIVAL_AI_TARGETS.map((rival) => {
                const targetProfile =
                  isAiVsAi && rivalTargetSide === 1
                    ? goteProfile
                    : setupProps.activeSparringProfile;
                const isSelected = targetProfile.id === rival.id;
                const rec = setupProps.rivalConquests?.[rival.id];
                const wins = rec?.wins ?? 0;
                const isConquered = Boolean(rec?.conqueredAt) || wins >= rival.targetWins;
                return (
                  <button
                    key={rival.id}
                    type="button"
                    onClick={() => {
                      if (isAiVsAi && rivalTargetSide === 1) {
                        setupProps.onSelectGoteSparringProfile?.(rival.id);
                        saveSelectedGoteAiSparringProfileId(rival.id);
                      } else {
                        setupProps.onSelectSparringProfile(rival.id);
                        saveSelectedAiSparringProfileId(rival.id);
                      }
                    }}
                    className={`p-2 rounded-lg border text-left transition cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                        : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-bold truncate">
                        {t(rival.nameKey)}
                      </span>
                      <span
                        className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                          isConquered
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {isConquered
                          ? t('rival_ai.conquered_badge')
                          : t('rival_ai.progress_badge', {
                              wins,
                              target: rival.targetWins,
                            })}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate mt-0.5">
                      {t(rival.styleKey)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Guided Sparring (Issue #111) */}
          {setupProps.matchStartOrigin === 'new' &&
            setupProps.guidedTacticOptions &&
            setupProps.guidedTacticOptions.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                <label className="text-[11px] font-semibold text-slate-400">
                  {t('studio.match.guided_title')}
                </label>
                <select
                  value={setupProps.guidedTacticId ?? ''}
                  onChange={(e) => setupProps.onChangeGuidedTacticId?.(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500 cursor-pointer"
                >
                  <option value="">{t('studio.match.guided_none')}</option>
                  {setupProps.guidedTacticOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.title} ({opt.moveCount})
                    </option>
                  ))}
                </select>
                {setupProps.guidedTacticId && (
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[10px] text-slate-400">
                      {t('studio.match.guided_stop_offset_label')}
                    </span>
                    <div className="flex items-center gap-1">
                      {([0, 1, 2] as GuidedStopOffset[]).map((offset) => {
                        const active = (setupProps.guidedStopOffset ?? 0) === offset;
                        return (
                          <button
                            key={offset}
                            type="button"
                            onClick={() => setupProps.onChangeGuidedStopOffset?.(offset)}
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition cursor-pointer ${
                              active
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                                : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
                            }`}
                          >
                            {t(`studio.match.guided_stop_${offset}`)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

          {/* AI Think Time */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-400">
              {t('studio.match.ai_strength')}
            </label>
            <select
              value={setupProps.matchAiThinkTime}
              onChange={(e) => setupProps.onChangeAiThinkTime(Number(e.target.value))}
              className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500 cursor-pointer"
            >
              <option value={500}>{t('studio.match.strength_05s')}</option>
              <option value={1000}>{t('studio.match.strength_1s')}</option>
              <option value={3000}>{t('studio.match.strength_3s')}</option>
              <option value={5000}>{t('studio.match.strength_5s')}</option>
              <option value={10000}>{t('studio.match.strength_10s')}</option>
            </select>
          </div>

          {/* Separate Handicap Checkbox */}
          <label className="flex items-center gap-2 p-1.5 rounded-lg bg-slate-900 border border-slate-800 cursor-pointer hover:bg-slate-800/80 transition">
            <input
              type="checkbox"
              checked={setupProps.isHandicapTime}
              onChange={(e) => setupProps.onToggleHandicapTime(e.target.checked)}
              className="rounded border-slate-700 text-amber-500 focus:ring-amber-400 focus:ring-offset-slate-950"
            />
            <span className="text-[11px] font-semibold text-slate-300">
              ⚖️ {t('studio.match.handicap_time_setting')}
            </span>
          </label>

          {/* Composite Time Controls */}
          {/* 1. Sente (or Shared) Base Time */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-amber-300">
              {setupProps.isHandicapTime
                ? t('studio.match.sente_time_header')
                : t('studio.match.base_time_label')}
            </label>
            <div className="grid grid-cols-4 gap-1">
              {[
                { min: 0, label: t('studio.match.time_unlimited') },
                { min: 3, label: t('studio.match.time_3m') },
                { min: 5, label: t('studio.match.time_5m') },
                { min: 10, label: t('studio.match.time_10m') },
              ].map((opt) => (
                <button
                  key={`sente-base-${opt.min}`}
                  type="button"
                  onClick={() => setupProps.onChangeBaseTimeMin(opt.min)}
                  className={`py-1 rounded text-[11px] font-bold border transition ${
                    setupProps.baseTimeMin === opt.min
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Byoyomi & Fischer for Sente */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="space-y-1">
                <span className="text-[10px] text-slate-400">
                  {t('studio.match.byoyomi_label')}
                </span>
                <div className="grid grid-cols-3 gap-0.5">
                  {[0, 10, 30].map((s) => (
                    <button
                      key={`sente-byo-${s}`}
                      type="button"
                      onClick={() => setupProps.onChangeByoyomiSec(s)}
                      className={`py-0.5 text-[10px] rounded font-bold border ${
                        setupProps.byoyomiSec === s
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-slate-900 text-slate-400 border-slate-800'
                      }`}
                    >
                      {s === 0 ? '無' : `${s}s`}
                    </button>
                  ))}
                </div>
              </div>
              {setupProps.baseTimeMin > 0 && (
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400">
                    {t('studio.match.fischer_label')}
                  </span>
                  <div className="grid grid-cols-3 gap-0.5">
                    {[0, 5, 10].map((s) => (
                      <button
                        key={`sente-fisch-${s}`}
                        type="button"
                        onClick={() => setupProps.onChangeFischerSec(s)}
                        className={`py-0.5 text-[10px] rounded font-bold border ${
                          setupProps.fischerSec === s
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : 'bg-slate-900 text-slate-400 border-slate-800'
                        }`}
                      >
                        {s === 0 ? '無' : `+${s}s`}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Dedicated Gote Time Control (when handicap enabled) */}
          {setupProps.isHandicapTime && (
            <div className="space-y-1.5 pt-1 border-t border-slate-800">
              <label className="text-[11px] font-semibold text-blue-300">
                {t('studio.match.gote_time_header')}
              </label>
              <div className="grid grid-cols-4 gap-1">
                {[
                  { min: 0, label: t('studio.match.time_unlimited') },
                  { min: 3, label: t('studio.match.time_3m') },
                  { min: 5, label: t('studio.match.time_5m') },
                  { min: 10, label: t('studio.match.time_10m') },
                ].map((opt) => (
                  <button
                    key={`gote-base-${opt.min}`}
                    type="button"
                    onClick={() => setupProps.onChangeGoteBaseTimeMin(opt.min)}
                    className={`py-1 rounded text-[11px] font-bold border transition ${
                      setupProps.goteBaseTimeMin === opt.min
                        ? 'bg-blue-500 text-slate-950 border-blue-400'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400">
                    {t('studio.match.byoyomi_label')}
                  </span>
                  <div className="grid grid-cols-3 gap-0.5">
                    {[0, 10, 30].map((s) => (
                      <button
                        key={`gote-byo-${s}`}
                        type="button"
                        onClick={() => setupProps.onChangeGoteByoyomiSec(s)}
                        className={`py-0.5 text-[10px] rounded font-bold border ${
                          setupProps.goteByoyomiSec === s
                            ? 'bg-blue-500 text-slate-950 border-blue-400'
                            : 'bg-slate-900 text-slate-400 border-slate-800'
                        }`}
                      >
                        {s === 0 ? '無' : `${s}s`}
                      </button>
                    ))}
                  </div>
                </div>
                {setupProps.goteBaseTimeMin > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10px] text-slate-400">
                      {t('studio.match.fischer_label')}
                    </span>
                    <div className="grid grid-cols-3 gap-0.5">
                      {[0, 5, 10].map((s) => (
                        <button
                          key={`gote-fisch-${s}`}
                          type="button"
                          onClick={() => setupProps.onChangeGoteFischerSec(s)}
                          className={`py-0.5 text-[10px] rounded font-bold border ${
                            setupProps.goteFischerSec === s
                              ? 'bg-blue-500 text-slate-950 border-blue-400'
                              : 'bg-slate-900 text-slate-400 border-slate-800'
                          }`}
                        >
                          {s === 0 ? '無' : `+${s}s`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Clock Switch Mode: Auto vs Manual (90-deg physical clock simulation) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-400">
              {t('studio.match.clock_switch_mode')}
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setupProps.onChangeClockSwitchMode('auto')}
                className={`py-1.5 rounded font-bold border transition ${
                  setupProps.clockSwitchMode === 'auto'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-sm'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('studio.match.clock_switch_auto')}
              </button>
              <button
                type="button"
                onClick={() => setupProps.onChangeClockSwitchMode('manual')}
                className={`py-1.5 rounded font-bold border transition ${
                  setupProps.clockSwitchMode === 'manual'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-sm'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {t('studio.match.clock_switch_manual')}
              </button>
            </div>
          </div>

          {/* Hint Limit Selection */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-slate-400">
              {t('studio.match.hint_limit_label')}
            </label>
            <div className="grid grid-cols-5 gap-1">
              {[0, 1, 3, 5, 999].map((limitVal) => (
                <button
                  key={limitVal}
                  type="button"
                  onClick={() => setupProps.onChangeHintLimit(limitVal)}
                  className={`py-1 rounded text-[11px] font-bold border transition ${
                    setupProps.hintLimit === limitVal
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {limitVal === 999 ? '∞' : `${limitVal}回`}
                </button>
              ))}
            </div>
          </div>

          {/* Checkboxes: Zen Mode & Live Eval Bar */}
          <div className="space-y-1.5 pt-1">
            <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900 border border-slate-800 cursor-pointer hover:bg-slate-800/80 transition">
              <input
                type="checkbox"
                checked={setupProps.startWithZenMode}
                onChange={(e) => setupProps.onToggleStartWithZenMode(e.target.checked)}
                className="rounded border-slate-700 text-amber-500 focus:ring-amber-400 focus:ring-offset-slate-950"
              />
              <span className="text-xs font-semibold text-amber-200">
                {t('studio.match.start_with_zen_mode')}
              </span>
            </label>

            <label className="flex items-center gap-2 p-2 rounded-lg bg-slate-900 border border-slate-800 cursor-pointer hover:bg-slate-800/80 transition">
              <input
                type="checkbox"
                checked={setupProps.showLiveEvalBar}
                onChange={(e) => setupProps.onToggleShowLiveEvalBar(e.target.checked)}
                className="rounded border-slate-700 text-amber-500 focus:ring-amber-400 focus:ring-offset-slate-950"
              />
              <span className="text-xs font-semibold text-slate-300">
                📊 {t('studio.match.show_eval_bar_setting')}
              </span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => setupProps.onStartMatch(setupProps.matchStartOrigin)}
            className="w-full py-2.5 bg-gradient-to-r from-amber-600 to-amber-500 hover:brightness-110 rounded-lg text-xs font-bold text-slate-950 shadow transition flex items-center justify-center gap-1.5 mt-2"
          >
            <span>⚔️</span>
            <span>
              {setupProps.matchStartOrigin === 'new'
                ? t('studio.match.start_new')
                : t('studio.match.start_from_current', { ply: setupProps.currentPly })}
            </span>
          </button>
        </div>
      ) : (
        /* Active Match Session HUD */
        <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl space-y-3 text-xs">
          {/* Status Banner */}
          <div
            className={`p-2.5 rounded-lg border text-center font-bold ${
              hudProps.matchResult === 'win' || hudProps.matchResult === 'timeout_win'
                ? 'bg-emerald-950/50 border-emerald-500 text-emerald-200'
                : hudProps.matchResult === 'loss' || hudProps.matchResult === 'timeout_loss'
                  ? 'bg-red-950/50 border-red-500 text-red-200'
                  : hudProps.currentTurn === hudProps.matchPlayerSide
                    ? 'bg-amber-950/40 border-amber-500/40 text-amber-300'
                    : 'bg-slate-900 border-slate-700 text-slate-300'
            }`}
          >
            {hudProps.matchResult === 'win' ? (
              <span>{t('studio.match.game_over_win')}</span>
            ) : hudProps.matchResult === 'loss' ? (
              <span>{t('studio.match.game_over_lose')}</span>
            ) : hudProps.matchResult === 'timeout_win' ? (
              <span>{t('studio.match.game_over_timeout_win')}</span>
            ) : hudProps.matchResult === 'timeout_loss' ? (
              <span>{t('studio.match.game_over_timeout_loss')}</span>
            ) : hudProps.currentTurn === hudProps.matchPlayerSide ? (
              <span className="flex items-center justify-center gap-1.5">
                <span className="animate-pulse">●</span>
                <span>{t('studio.match.your_turn')}</span>
              </span>
            ) : (
              <span className="flex items-center justify-center gap-1.5 text-slate-400">
                <span className="animate-spin">⏳</span>
                <span>
                  {hudProps.p2pSession
                    ? t('p2p_match.waiting_opponent_move', {
                        name: hudProps.p2pSession.opponentName,
                      })
                    : t('studio.match.ai_thinking')}
                </span>
              </span>
            )}
          </div>

          {/* Guided Sparring Status Badge (Issue #111) */}
          {hudProps.guidedStatus && (
            <div
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold ${
                hudProps.guidedStatus.isGuidedActive
                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-800/70 border-slate-700 text-slate-300'
              }`}
            >
              {hudProps.guidedStatus.isGuidedActive
                ? t('studio.match.guided_status_active', {
                    title: hudProps.guidedStatus.tacticTitle,
                    count: hudProps.guidedStatus.remainingGuidedPlies,
                  })
                : t('studio.match.guided_status_free', {
                    title: hudProps.guidedStatus.tacticTitle,
                  })}
            </div>
          )}

          {/* Active P2P Connection Controls (#33) */}
          {hudProps.p2pSession && (
            <div className="p-2.5 rounded-lg bg-sky-950/30 border border-sky-500/40 space-y-2 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sky-300 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                  <span>
                    P2P: {hudProps.p2pSession.myName} vs {hudProps.p2pSession.opponentName}
                  </span>
                </span>
              </div>

              {hudProps.p2pPendingUndoPly !== null && (
                <div className="p-2 rounded bg-amber-950/50 border border-amber-500/40 space-y-1.5">
                  <div className="text-[11px] font-semibold text-amber-200">
                    {t('p2p_match.undo_requested_notice', {
                      ply: hudProps.p2pPendingUndoPly,
                    })}
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={hudProps.onAcceptP2pUndo}
                      className="flex-1 py-1 rounded bg-emerald-500 text-slate-950 font-bold text-[10px]"
                    >
                      {t('p2p_match.undo_accept_btn')}
                    </button>
                    <button
                      type="button"
                      onClick={hudProps.onDeclineP2pUndo}
                      className="flex-1 py-1 rounded bg-slate-800 text-slate-300 font-semibold text-[10px]"
                    >
                      {t('p2p_match.undo_decline_btn')}
                    </button>
                  </div>
                </div>
              )}

              {hudProps.matchResult === null && (
                <div className="flex gap-1.5">
                  {hudProps.p2pSession.rules.allowUndo && (
                    <button
                      type="button"
                      disabled={hudProps.currentTesuu === 0}
                      onClick={hudProps.onRequestP2pUndo}
                      className="flex-1 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 text-[10px] font-semibold transition"
                    >
                      ↩️ {t('p2p_match.request_undo_btn')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={hudProps.onExitMatch}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-rose-950/60 border border-slate-700 text-slate-300 hover:text-rose-200 text-[10px] font-semibold transition"
                  >
                    {t('p2p_match.disconnect_btn')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Match Time Control Summary (#101) */}
          <div className="p-2.5 rounded-xl bg-slate-900/90 border border-amber-500/30 space-y-2">
            <div className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
              <span>⏱️</span>
              <span>{t('studio.match.match_rules_title')}</span>
            </div>
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-200 font-bold font-mono">
                {hudProps.baseTimeMin === 0 && hudProps.byoyomiSec === 0
                  ? `${t('studio.match.time_control_label')}: ${t('studio.match.time_unlimited')}`
                  : hudProps.baseTimeMin === 0 && hudProps.byoyomiSec > 0
                    ? t('studio.match.per_move_sec_summary', { sec: hudProps.byoyomiSec })
                    : `${t('studio.match.time_control_label')} ${hudProps.baseTimeMin}${t('studio.match.min_unit')}`}
              </span>
              {hudProps.baseTimeMin > 0 && hudProps.byoyomiSec > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/40 text-sky-200 font-semibold font-mono">
                  {t('studio.match.byoyomi_label')} {hudProps.byoyomiSec}{t('studio.match.sec_unit')}
                </span>
              )}
              {hudProps.baseTimeMin > 0 && hudProps.fischerSec > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 font-semibold font-mono">
                  {t('studio.match.fischer_short')} +{hudProps.fischerSec}{t('studio.match.sec_unit')}
                </span>
              )}
            </div>
          </div>

          {/* Live Match Clock (shown for timed modes or active AI thinking budget in Unlimited mode) */}
          {(hudProps.baseTimeMin > 0 ||
            hudProps.byoyomiSec > 0 ||
            (hudProps.isHandicapTime &&
              ((hudProps.goteBaseTimeMin ?? 0) > 0 ||
                (hudProps.goteByoyomiSec ?? 0) > 0)) ||
            Boolean(hudProps.aiThinkingBudget)) && (
            <div className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-700/80 space-y-1.5 text-xs">
              <div
                className={`flex items-center justify-between px-2 py-1 rounded-lg border ${
                  hudProps.currentTurn === 0
                    ? 'border-amber-400/70 bg-amber-950/30'
                    : 'border-transparent'
                }`}
              >
                <span className="text-[11px] text-amber-300 font-semibold truncate">
                  {hudProps.senteName} (▲)
                </span>
                <MatchClockTimeText
                  variant="hud"
                  side={0}
                  isActiveTickingSide={
                    hudProps.clockSwitchMode === 'manual' && hudProps.isWaitingClockPress
                      ? hudProps.currentTurn === 1
                      : hudProps.currentTurn === 0
                  }
                  isMatchEnded={hudProps.matchResult !== null}
                  baseTimeMin={hudProps.baseTimeMin}
                  byoyomiSec={hudProps.byoyomiSec}
                  remainingSec={hudProps.senteRemainingSec}
                  byoyomiRemainingSec={hudProps.senteByoyomiRemaining}
                  aiThinking={hudProps.aiThinkingBudget ?? null}
                />
              </div>
              <div
                className={`flex items-center justify-between px-2 py-1 rounded-lg border ${
                  hudProps.currentTurn === 1
                    ? 'border-sky-400/70 bg-sky-950/30'
                    : 'border-transparent'
                }`}
              >
                <span className="text-[11px] text-sky-300 font-semibold truncate">
                  {hudProps.goteName} (△)
                </span>
                <MatchClockTimeText
                  variant="hud"
                  side={1}
                  isActiveTickingSide={
                    hudProps.clockSwitchMode === 'manual' && hudProps.isWaitingClockPress
                      ? hudProps.currentTurn === 0
                      : hudProps.currentTurn === 1
                  }
                  isMatchEnded={hudProps.matchResult !== null}
                  baseTimeMin={
                    hudProps.isHandicapTime
                      ? (hudProps.goteBaseTimeMin ?? hudProps.baseTimeMin)
                      : hudProps.baseTimeMin
                  }
                  byoyomiSec={
                    hudProps.isHandicapTime
                      ? (hudProps.goteByoyomiSec ?? hudProps.byoyomiSec)
                      : hudProps.byoyomiSec
                  }
                  remainingSec={hudProps.goteRemainingSec}
                  byoyomiRemainingSec={hudProps.goteByoyomiRemaining}
                  aiThinking={hudProps.aiThinkingBudget ?? null}
                />
              </div>
            </div>
          )}

          {/* Hint Controls */}
          <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-400">
                {t('studio.match.hint_btn')}
              </span>
              <span className="text-[10px] text-amber-400 font-mono">
                {hudProps.hintLimit === 999
                  ? t('studio.match.hint_unlimited')
                  : t('studio.match.hint_remaining', {
                      count: Math.max(0, hudProps.hintLimit - hudProps.hintsUsedCount),
                    })}
              </span>
            </div>

            <button
              type="button"
              onClick={hudProps.onRequestMatchHint}
              disabled={
                hudProps.matchResult !== null ||
                hudProps.currentTurn !== hudProps.matchPlayerSide ||
                hudProps.isEngineSearching ||
                (hudProps.hintLimit < 999 && hudProps.hintsUsedCount >= hudProps.hintLimit)
              }
              className="w-full py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 rounded text-xs font-bold text-amber-300 transition flex items-center justify-center gap-1.5 shadow"
            >
              <span>
                {hudProps.hintLimit < 999 && hudProps.hintsUsedCount >= hudProps.hintLimit
                  ? t('studio.match.hint_exhausted')
                  : t('studio.match.hint_btn')}
              </span>
            </button>

            {/* Revealed Hint Message */}
            {hudProps.activeHintMove && (
              <div className="p-2 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs text-center font-bold">
                {t('studio.match.hint_used_log', {
                  defaultValue: `AI推奨手: ${hudProps.activeHintMove}`,
                  move: hudProps.activeHintMove,
                })}
              </div>
            )}
          </div>

          {/* Position Notes during match */}
          <div className="p-2.5 bg-slate-900/60 border border-slate-800 rounded-lg space-y-1.5">
            <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
              <span>📝</span>
              <span>{t('studio.comment.title')}</span>
            </span>
            {hudProps.commentDraft ? (
              <div className="text-[11px] text-slate-300 leading-relaxed bg-slate-950 p-2 rounded border border-slate-800/80">
                {hudProps.commentDraft}
              </div>
            ) : (
              <div className="text-[10px] text-slate-500 italic">
                {t('studio.comment.empty_hint')}
              </div>
            )}
          </div>

          {/* Actions: Zen Mode, Resign or Exit */}
          <div className="space-y-1.5 pt-1">
            <button
              type="button"
              onClick={hudProps.onEnterZenMode}
              className="w-full py-2 bg-gradient-to-r from-indigo-900/60 to-purple-900/60 hover:from-indigo-800/70 hover:to-purple-800/70 border border-indigo-500/40 rounded-lg text-indigo-200 font-bold text-xs transition shadow flex items-center justify-center gap-1.5"
            >
              <span>🧘</span>
              <span>{t('studio.match.zen_mode_btn')}</span>
            </button>

            <div className="flex gap-2">
              {hudProps.matchResult === null ? (
                <>
                  <button
                    type="button"
                    onClick={hudProps.onSuspendMatch}
                    className="flex-1 py-1.5 bg-slate-800 hover:bg-amber-950/40 border border-slate-700 hover:border-amber-500/50 rounded text-slate-200 hover:text-amber-300 text-xs font-semibold transition"
                    title={t('studio.match.suspend_btn', '対局を中断してライブラリに保存')}
                  >
                    {t('studio.match.suspend_btn')}
                  </button>
                  <button
                    type="button"
                    onClick={hudProps.onResignMatch}
                    className="flex-1 py-1.5 bg-slate-800 hover:bg-rose-950/50 border border-slate-700 hover:border-rose-500/50 rounded text-slate-300 hover:text-rose-200 text-xs font-semibold transition"
                  >
                    {t('studio.match.resign_btn')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={hudProps.onExitMatch}
                  className="flex-1 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded text-amber-300 text-xs font-bold transition"
                >
                  {t('studio.match.end_match_btn')}
                </button>
              )}
            </div>
            {hudProps.matchResult === null && (
              <button
                type="button"
                onClick={() => (hudProps.onRequestDiscardMatch ?? hudProps.onExitMatch)()}
                className="w-full py-1.5 bg-slate-900 hover:bg-rose-950/40 border border-slate-800 hover:border-rose-500/40 rounded text-slate-400 hover:text-rose-300 text-[11px] font-semibold transition"
              >
                {t('studio.match.discard_and_exit_btn')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
