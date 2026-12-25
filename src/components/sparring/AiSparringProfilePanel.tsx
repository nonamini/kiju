/**
 * Compact AI Sparring Personality, MultiPV Tuning & Opening Book Panel (Issue #24).
 * Lets the player select presets or customize MultiPV slack rate, coherence cooldown,
 * formation/pace preferences, and assigned Tactics Notebook opening books.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  AiFormationStyle,
  AiPaceStyle,
  AiSparringProfile,
} from '../../utils/aiSparringPersonality';
import { loadTacticsItems } from '../../utils/tacticsStorage';

export interface AiSparringProfilePanelProps {
  profiles: AiSparringProfile[];
  selectedProfileId: string;
  onSelectProfile: (id: string) => void;
  onSaveCustomProfile: (profile: AiSparringProfile) => void;
  onDeleteCustomProfile: (id: string) => void;
  disabled?: boolean;
}

export const AiSparringProfilePanel: React.FC<AiSparringProfilePanelProps> = ({
  profiles,
  selectedProfileId,
  onSelectProfile,
  onSaveCustomProfile,
  onDeleteCustomProfile,
  disabled = false,
}) => {
  const { t } = useTranslation();
  const [isCustomizerOpen, setIsCustomizerOpen] = useState(false);

  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId) ?? profiles[0]!,
    [profiles, selectedProfileId]
  );

  const [draftName, setDraftName] = useState('');
  const [draftMultiPv, setDraftMultiPv] = useState(selectedProfile.multiPvCount);
  const [draftInaccuracyPct, setDraftInaccuracyPct] = useState(
    Math.round(selectedProfile.inaccuracyRate * 100)
  );
  const [draftMaxCpLoss, setDraftMaxCpLoss] = useState(selectedProfile.maxCpLoss);
  const [draftCooldown, setDraftCooldown] = useState(
    selectedProfile.coherenceCooldownPlies
  );
  const [draftFormation, setDraftFormation] = useState<AiFormationStyle>(
    selectedProfile.formationStyle
  );
  const [draftPace, setDraftPace] = useState<AiPaceStyle>(
    selectedProfile.paceStyle
  );
  const [draftBookIds, setDraftBookIds] = useState<string[]>(
    selectedProfile.assignedTacticIds
  );
  const [draftOpeningScale, setDraftOpeningScale] = useState<number>(
    selectedProfile.openingTimeScalePct ?? 100
  );
  const [draftEndgameScale, setDraftEndgameScale] = useState<number>(
    selectedProfile.endgameTimeScalePct ?? 100
  );

  const tacticsList = useMemo(() => loadTacticsItems(), []);

  const syncDraftFromProfile = (p: AiSparringProfile) => {
    setDraftName(p.isBuiltin ? '' : p.name);
    setDraftMultiPv(p.multiPvCount);
    setDraftInaccuracyPct(Math.round(p.inaccuracyRate * 100));
    setDraftMaxCpLoss(p.maxCpLoss);
    setDraftCooldown(p.coherenceCooldownPlies);
    setDraftFormation(p.formationStyle);
    setDraftPace(p.paceStyle);
    setDraftBookIds(p.assignedTacticIds);
    setDraftOpeningScale(p.openingTimeScalePct ?? 100);
    setDraftEndgameScale(p.endgameTimeScalePct ?? 100);
  };

  const handleSelectChange = (nextId: string) => {
    onSelectProfile(nextId);
    const next = profiles.find((p) => p.id === nextId);
    if (next) syncDraftFromProfile(next);
  };

  const getProfileDisplayName = (p: AiSparringProfile) =>
    p.isBuiltin ? t(`ai_sparring.preset_${p.id}`, p.name) : `★ ${p.name}`;

  const toggleBookId = (id: string) => {
    setDraftBookIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSave = () => {
    const trimmedName = draftName.trim() || t('ai_sparring.default_custom_name');
    const customId =
      !selectedProfile.isBuiltin && selectedProfile.name === trimmedName
        ? selectedProfile.id
        : `sparring-custom-${Date.now()}`;
    onSaveCustomProfile({
      id: customId,
      name: trimmedName,
      isBuiltin: false,
      multiPvCount: Math.max(1, Math.min(8, draftMultiPv)),
      inaccuracyRate: Math.max(0, Math.min(1, draftInaccuracyPct / 100)),
      maxCpLoss: Math.max(0, Math.min(800, draftMaxCpLoss)),
      coherenceCooldownPlies: Math.max(0, Math.min(6, draftCooldown)),
      endgameBoostPly: selectedProfile.endgameBoostPly || 65,
      formationStyle: draftFormation,
      paceStyle: draftPace,
      assignedTacticIds: draftBookIds,
      bookMaxCpLoss: selectedProfile.bookMaxCpLoss || 150,
      openingTimeScalePct: draftOpeningScale,
      endgameTimeScalePct: draftEndgameScale,
    });
  };

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 space-y-2 text-[11px]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-amber-300">
          🧠 {t('ai_sparring.section_title')}
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            if (!isCustomizerOpen) syncDraftFromProfile(selectedProfile);
            setIsCustomizerOpen((v) => !v);
          }}
          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300 transition disabled:opacity-40"
        >
          {isCustomizerOpen ? t('ai_sparring.close_custom') : t('ai_sparring.open_custom')}
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <select
          aria-label={t('ai_sparring.preset_label')}
          disabled={disabled}
          value={selectedProfile.id}
          onChange={(e) => handleSelectChange(e.target.value)}
          className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-amber-500 disabled:opacity-50"
        >
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {getProfileDisplayName(p)}
            </option>
          ))}
        </select>
        {!selectedProfile.isBuiltin && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onDeleteCustomProfile(selectedProfile.id)}
            title={t('ai_sparring.delete_btn')}
            className="px-2 py-1 rounded bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-300 text-[10px] font-bold transition disabled:opacity-40"
          >
            ✕
          </button>
        )}
      </div>

      {/* Compact summary pills */}
      <div className="flex flex-wrap gap-1 text-[10px] text-slate-400">
        <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800">
          MultiPV: {selectedProfile.multiPvCount}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800">
          {t(`ai_sparring.formation_${selectedProfile.formationStyle}`)}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800">
          {t(`ai_sparring.pace_${selectedProfile.paceStyle}`)}
        </span>
        {selectedProfile.assignedTacticIds.length > 0 && (
          <span className="px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-300">
            {t('ai_sparring.book_count', { count: selectedProfile.assignedTacticIds.length })}
          </span>
        )}
      </div>

      {isCustomizerOpen && (
        <div className="pt-2 border-t border-slate-800 space-y-2.5 text-[11px]">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                MultiPV ({draftMultiPv})
              </label>
              <input
                type="range"
                min={1}
                max={6}
                value={draftMultiPv}
                onChange={(e) => setDraftMultiPv(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                {t('ai_sparring.inaccuracy_label')} ({draftInaccuracyPct}%)
              </label>
              <input
                type="range"
                min={0}
                max={80}
                step={5}
                value={draftInaccuracyPct}
                onChange={(e) => setDraftInaccuracyPct(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                {t('ai_sparring.max_cp_loss')} ({draftMaxCpLoss})
              </label>
              <input
                type="range"
                min={0}
                max={500}
                step={20}
                value={draftMaxCpLoss}
                onChange={(e) => setDraftMaxCpLoss(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                {t('ai_sparring.cooldown_label')} ({draftCooldown})
              </label>
              <input
                type="range"
                min={0}
                max={5}
                value={draftCooldown}
                onChange={(e) => setDraftCooldown(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                {t('ai_sparring.formation_label')}
              </label>
              <select
                value={draftFormation}
                onChange={(e) => setDraftFormation(e.target.value as AiFormationStyle)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
              >
                <option value="balanced">{t('ai_sparring.formation_balanced')}</option>
                <option value="ibisha">{t('ai_sparring.formation_ibisha')}</option>
                <option value="furibisha">{t('ai_sparring.formation_furibisha')}</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                {t('ai_sparring.pace_label')}
              </label>
              <select
                value={draftPace}
                onChange={(e) => setDraftPace(e.target.value as AiPaceStyle)}
                className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px] text-slate-200"
              >
                <option value="balanced">{t('ai_sparring.pace_balanced')}</option>
                <option value="aggressive">{t('ai_sparring.pace_aggressive')}</option>
                <option value="positional">{t('ai_sparring.pace_positional')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                {t('ai_sparring.opening_time_scale_label')} ({draftOpeningScale}%)
              </label>
              <input
                type="range"
                min={20}
                max={150}
                step={5}
                value={draftOpeningScale}
                onChange={(e) => setDraftOpeningScale(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 mb-0.5">
                {t('ai_sparring.endgame_time_scale_label')} ({draftEndgameScale}%)
              </label>
              <input
                type="range"
                min={20}
                max={150}
                step={5}
                value={draftEndgameScale}
                onChange={(e) => setDraftEndgameScale(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
          </div>

          {/* Assigned Opening Books from Tactics Notebook */}
          <div className="space-y-1">
            <label className="block text-[10px] text-slate-400">
              {t('ai_sparring.book_assign_label')}
            </label>
            <div className="max-h-24 overflow-y-auto rounded border border-slate-800 bg-slate-950/70 p-1.5 space-y-1">
              {tacticsList.slice(0, 20).map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer hover:text-white"
                >
                  <input
                    type="checkbox"
                    checked={draftBookIds.includes(item.id)}
                    onChange={() => toggleBookId(item.id)}
                    className="rounded border-slate-600 bg-slate-900 text-amber-500"
                  />
                  <span className="truncate">{item.title}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Custom profile name + save */}
          <div className="flex items-center gap-1.5 pt-1">
            <input
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder={t('ai_sparring.name_placeholder')}
              className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-600"
            />
            <button
              type="button"
              onClick={handleSave}
              className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold text-[11px] transition shrink-0"
            >
              {t('ai_sparring.save_custom')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
