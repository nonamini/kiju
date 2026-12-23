/**
 * PC Dual-Board Study Workspace (/dual-studio, Issue #203).
 * Embeds two full SingleScreenStudioPage instances side-by-side via same-origin
 * iframes with a postMessage bridge for synchronized ply stepping and
 * left-to-right position cloning.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PageHeaderShell } from '../components/layout/PageHeaderShell';
import { useSmartBack } from '../hooks/useSmartBack';
import {
  loadDualStudioSession,
} from '../utils/studioKifuStorage';
import { computeBoardDiffSquares } from '../utils/dualBoardDiff';

function buildPaneSrc(
  pane: 'left' | 'right',
  snap?: { gameId?: string | null; currentPly: number },
  flip?: boolean
): string {
  const rawBase = import.meta.env.BASE_URL || '/';
  const basePrefix =
    rawBase === './' || rawBase === '/' ? '' : rawBase.replace(/\/$/, '');
  const flipQuery = flip ? '&flip=1' : '';
  if (snap?.gameId) {
    return `${basePrefix}/studio?embedded=1&pane=${pane}&gameId=${encodeURIComponent(snap.gameId)}&ply=${snap.currentPly}${flipQuery}`;
  }
  return `${basePrefix}/studio?embedded=1&pane=${pane}&new=true${flipQuery}`;
}

export const DualStudioPage: React.FC = () => {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const goBack = useSmartBack('/');
  const leftIframeRef = useRef<HTMLIFrameElement | null>(null);
  const rightIframeRef = useRef<HTMLIFrameElement | null>(null);
  const leftGameId = searchParams.get('leftGameId');
  const rightGameId = searchParams.get('rightGameId');
  const plyParam = Number(searchParams.get('ply') ?? '0') || 0;
  const flipParam = searchParams.get('flip') === '1';
  const [syncPlies, setSyncPlies] = useState(() =>
    Boolean(leftGameId && rightGameId)
  );
  const [showDiffHighlight, setShowDiffHighlight] = useState(false);
  const leftSfenRef = useRef<string>('');
  const rightSfenRef = useRef<string>('');

  const broadcastDiffSquares = useCallback(
    (enabled: boolean) => {
      const squares =
        enabled && leftSfenRef.current && rightSfenRef.current
          ? computeBoardDiffSquares(leftSfenRef.current, rightSfenRef.current)
          : [];
      leftIframeRef.current?.contentWindow?.postMessage(
        { type: 'DUAL_STUDIO_DIFF_SQUARES', squares },
        window.location.origin
      );
      rightIframeRef.current?.contentWindow?.postMessage(
        { type: 'DUAL_STUDIO_DIFF_SQUARES', squares },
        window.location.origin
      );
    },
    []
  );

  useEffect(() => {
    broadcastDiffSquares(showDiffHighlight);
  }, [showDiffHighlight, broadcastDiffSquares]);

  const { leftSrc, rightSrc } = useMemo(() => {
    const saved = loadDualStudioSession();
    return {
      leftSrc: buildPaneSrc(
        'left',
        leftGameId
          ? { gameId: leftGameId, currentPly: plyParam }
          : saved?.left,
        flipParam
      ),
      rightSrc: buildPaneSrc(
        'right',
        rightGameId
          ? { gameId: rightGameId, currentPly: plyParam }
          : saved?.right,
        flipParam
      ),
    };
  }, [leftGameId, rightGameId, plyParam, flipParam]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data.type !== 'string') return;

      if (data.type === 'DUAL_STUDIO_STATE' && data.pane === 'left') {
        rightIframeRef.current?.contentWindow?.postMessage(
          {
            type: 'DUAL_STUDIO_LOAD_JKF',
            jkfJson: data.jkfJson,
            activeGameId: data.activeGameId,
            currentPly: data.currentPly,
          },
          window.location.origin
        );
      } else if (data.type === 'DUAL_STUDIO_PLY_CHANGED') {
        if (syncPlies && typeof data.delta === 'number' && data.delta !== 0) {
          const targetRef =
            data.pane === 'left' ? rightIframeRef : leftIframeRef;
          targetRef.current?.contentWindow?.postMessage(
            {
              type: 'DUAL_STUDIO_STEP_PLY',
              delta: data.delta,
            },
            window.location.origin
          );
        }
      } else if (
        data.type === 'DUAL_STUDIO_SFEN_CHANGED' &&
        typeof data.sfen === 'string'
      ) {
        if (data.pane === 'left') {
          leftSfenRef.current = data.sfen;
        } else if (data.pane === 'right') {
          rightSfenRef.current = data.sfen;
        }
        broadcastDiffSquares(showDiffHighlight);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [syncPlies, showDiffHighlight, broadcastDiffSquares]);

  const handleCopyLeftToRight = useCallback(() => {
    leftIframeRef.current?.contentWindow?.postMessage(
      { type: 'DUAL_STUDIO_GET_STATE' },
      window.location.origin
    );
  }, []);

  return (
    <div className="h-screen bg-slate-950 text-slate-100 flex flex-col font-sans overflow-hidden">
      <PageHeaderShell
        onBack={goBack}
        icon="🪞"
        title={t('dual_studio.title')}
        titleClassName="text-base sm:text-lg font-bold text-slate-100"
        subtitle={t('dual_studio.subtitle')}
        maxWidthClassName="max-w-full"
        className="z-20 px-4 sm:px-6 py-2.5"
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyLeftToRight}
              className="px-3 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/40 text-xs font-bold text-indigo-200 transition cursor-pointer"
            >
              {t('dual_studio.copy_left_to_right')}
            </button>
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
            <button
              type="button"
              onClick={() => setShowDiffHighlight((v) => !v)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer ${
                showDiffHighlight
                  ? 'bg-sky-500/20 border-sky-500/50 text-sky-200'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              {showDiffHighlight
                ? t('dual_studio.diff_highlight_on')
                : t('dual_studio.diff_highlight_off')}
            </button>
          </div>
        }
      />

      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-2 gap-1 bg-slate-900 overflow-hidden">
        <iframe
          ref={leftIframeRef}
          name="dual-studio-left"
          title="Left Study Board"
          src={leftSrc}
          className="w-full h-full border-0 bg-slate-950"
        />
        <iframe
          ref={rightIframeRef}
          name="dual-studio-right"
          title="Right Study Board"
          src={rightSrc}
          className="w-full h-full border-0 bg-slate-950"
        />
      </main>
    </div>
  );
};
