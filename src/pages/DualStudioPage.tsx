/**
 * PC Dual-Board Study Workspace (/dual-studio, Issue #203).
 * Allows side-by-side comparison of two kifu records, synchronized ply stepping,
 * cloning left position to right, and opening the free diagram/problem editor.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeaderShell } from '../components/layout/PageHeaderShell';
import { DualBoardPane } from '../components/studio/DualBoardPane';
import { FreeBoardDiagramEditorModal } from '../components/diagram/FreeBoardDiagramEditorModal';
import { useBoardSession } from '../hooks/useBoardSession';
import { useSmartBack } from '../hooks/useSmartBack';
import { auth } from '../services/firebase';
import { ensureKifuRecordPayload } from '../services/firestoreKifuSync';
import { loadKifuRecords } from '../utils/kifuRecordStorage';

export const DualStudioPage: React.FC = () => {
  const { t } = useTranslation();
  const goBack = useSmartBack('/');
  const leftSession = useBoardSession();
  const rightSession = useBoardSession();
  const [syncPlies, setSyncPlies] = useState(false);
  const [isDiagramModalOpen, setIsDiagramModalOpen] = useState(false);

  const records = useMemo(
    () =>
      loadKifuRecords()
        .filter((r) => !r.deletedAt)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    []
  );

  const handleSelectRecord = useCallback(
    async (
      target: typeof leftSession,
      recordId: string
    ): Promise<void> => {
      if (!recordId) {
        target.resetBoard();
        return;
      }
      const hydrated = await ensureKifuRecordPayload(
        auth?.currentUser?.uid,
        recordId
      );
      if (!hydrated) return;
      if (hydrated.jkfJson && hydrated.jkfJson !== '{}') {
        target.loadJkfJson(hydrated.jkfJson, hydrated.id, 0);
      } else if (hydrated.rawKif) {
        target.loadKif(hydrated.rawKif, hydrated.id, 0);
      }
    },
    []
  );

  const handleStep = useCallback(
    (side: 'left' | 'right', delta: number) => {
      if (syncPlies) {
        leftSession.gotoPly(leftSession.currentPly + delta);
        rightSession.gotoPly(rightSession.currentPly + delta);
      } else if (side === 'left') {
        leftSession.gotoPly(leftSession.currentPly + delta);
      } else {
        rightSession.gotoPly(rightSession.currentPly + delta);
      }
    },
    [syncPlies, leftSession, rightSession]
  );

  const handleCopyLeftToRight = useCallback(() => {
    const jkfJson = JSON.stringify(leftSession.player.kifu);
    rightSession.loadJkfJson(
      jkfJson,
      leftSession.activeGameId,
      leftSession.currentPly
    );
  }, [leftSession, rightSession]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans pb-12">
      <PageHeaderShell
        onBack={goBack}
        icon="🪞"
        title={t('dual_studio.title')}
        titleClassName="text-base sm:text-lg font-bold text-slate-100"
        subtitle={t('dual_studio.subtitle')}
        maxWidthClassName="max-w-7xl"
        className="z-20 px-4 sm:px-6 py-3"
        actions={
          <button
            type="button"
            onClick={() => setSyncPlies((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer ${
              syncPlies
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                : 'bg-slate-800 border-slate-700 text-slate-300'
            }`}
          >
            {syncPlies
              ? t('dual_studio.sync_plies_on')
              : t('dual_studio.sync_plies_off')}
          </button>
        }
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <DualBoardPane
            label={t('dual_studio.pane_left')}
            session={leftSession}
            records={records}
            onSelectRecord={(id) => void handleSelectRecord(leftSession, id)}
            onStep={(d) => handleStep('left', d)}
            onGotoStart={() => {
              leftSession.goStart();
              if (syncPlies) rightSession.goStart();
            }}
            onGotoEnd={() => {
              leftSession.goEnd();
              if (syncPlies) rightSession.goEnd();
            }}
          />

          <DualBoardPane
            label={t('dual_studio.pane_right')}
            session={rightSession}
            records={records}
            onSelectRecord={(id) => void handleSelectRecord(rightSession, id)}
            onStep={(d) => handleStep('right', d)}
            onGotoStart={() => {
              rightSession.goStart();
              if (syncPlies) leftSession.goStart();
            }}
            onGotoEnd={() => {
              rightSession.goEnd();
              if (syncPlies) leftSession.goEnd();
            }}
            onCopyFromOther={handleCopyLeftToRight}
            onOpenDiagramEditor={() => setIsDiagramModalOpen(true)}
          />
        </div>
      </main>

      <FreeBoardDiagramEditorModal
        isOpen={isDiagramModalOpen}
        onClose={() => setIsDiagramModalOpen(false)}
        onSaved={() => setIsDiagramModalOpen(false)}
      />
    </div>
  );
};

export default DualStudioPage;
