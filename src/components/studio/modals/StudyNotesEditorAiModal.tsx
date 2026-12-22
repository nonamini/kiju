/**
 * StudyNotesEditorAiModal — BYOK Personal Editor AI preview & save modal (#246).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  generateStructuredStudyNote,
  type StructuredTacticDraft,
  type StudyNoteMaterialItem,
} from '../../../utils/studyNotesEditorAi';
import { saveTacticsItem } from '../../../utils/tacticsStorage';

export interface StudyNotesEditorAiModalProps {
  isOpen: boolean;
  onClose: () => void;
  gameTitle: string;
  materials: StudyNoteMaterialItem[];
}

export const StudyNotesEditorAiModal: React.FC<StudyNotesEditorAiModalProps> = ({
  isOpen,
  onClose,
  gameTitle,
  materials,
}) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<StructuredTacticDraft | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  if (!isOpen) return null;

  const handleGenerate = async () => {
    if (materials.length === 0 || isLoading) return;
    setIsLoading(true);
    setErrorMsg(null);
    setSavedNotice(false);
    try {
      const res = await generateStructuredStudyNote(gameTitle, materials);
      setDraft(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('studio.editor_ai.error'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = () => {
    if (!draft) return;
    const now = new Date().toISOString();
    saveTacticsItem({
      id: `tactic_ai_note_${Date.now()}`,
      category: 'custom',
      isCustom: true,
      title: draft.title,
      summary: [
        draft.summary,
        ...draft.strengths.map((s) => `✅ ${s}`),
        ...draft.cautions.map((c) => `⚠️ ${c}`),
      ]
        .filter(Boolean)
        .join('\n'),
      tag: 'AI清書',
      boardRows: [],
      moves: [],
      updatedAt: now,
    });
    setSavedNotice(true);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-3 shadow-2xl text-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-100">
            ✍️ {t('studio.editor_ai.title')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
          >
            {t('common.close')}
          </button>
        </div>

        <p className="text-slate-400">
          {t('studio.editor_ai.material_count', { count: materials.length })}
        </p>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={isLoading || materials.length === 0}
            className="px-4 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-white font-bold"
          >
            {isLoading
              ? t('studio.editor_ai.generating')
              : t('studio.editor_ai.generate_btn')}
          </button>
        </div>

        {errorMsg && <div className="text-rose-300 font-semibold">{errorMsg}</div>}

        {draft && (
          <div className="space-y-2.5 border-t border-slate-800 pt-3">
            <input
              type="text"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-slate-100 font-bold"
            />
            <textarea
              value={draft.summary}
              onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
              rows={3}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 p-2.5 text-slate-100"
            />
            {savedNotice && (
              <div className="text-emerald-300 font-semibold">
                {t('studio.editor_ai.saved_msg')}
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSave}
                className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
              >
                {t('studio.editor_ai.save_btn')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
