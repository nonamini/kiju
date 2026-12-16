/**
 * Cross-Game Self-Play Weakness & Blunder Diagnosis Report (Issue #117).
 * Aggregates major evaluation swings (>= 300cp) across all analyzed self-play
 * KifuRecords by game phase (opening / midgame / endgame) and opening name.
 * Strictly English code, comments, and identifiers (Rule 1).
 */

import type { KifuRecord } from '../types/kifuRecord';

export type DiagnosisPhase = 'opening' | 'midgame' | 'endgame';

export interface OpeningWeaknessSummary {
  openingName: string;
  gameCount: number;
  blunderCount: number;
  sampleRecordId: string;
}

export interface SelfDiagnosisReport {
  analyzedSelfGamesCount: number;
  totalBlunders: number;
  phaseCounts: Record<DiagnosisPhase, number>;
  weakestPhase: DiagnosisPhase | null;
  topWeakOpenings: OpeningWeaknessSummary[];
}

const BLUNDER_THRESHOLD_CP = 300;

function classifyPhase(ply: number): DiagnosisPhase {
  if (ply <= 25) return 'opening';
  if (ply <= 65) return 'midgame';
  return 'endgame';
}

export function buildSelfDiagnosisReport(
  records: KifuRecord[]
): SelfDiagnosisReport {
  const phaseCounts: Record<DiagnosisPhase, number> = {
    opening: 0,
    midgame: 0,
    endgame: 0,
  };
  const openingMap = new Map<
    string,
    { gameIds: Set<string>; blunderCount: number; sampleRecordId: string }
  >();

  let analyzedSelfGamesCount = 0;
  let totalBlunders = 0;

  for (const rec of records) {
    if (rec.deletedAt || rec.gameKind !== 'self' || !rec.evaluations) continue;
    const plies = Object.keys(rec.evaluations)
      .map(Number)
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
    if (plies.length < 2) continue;

    analyzedSelfGamesCount += 1;
    const openingName = rec.openingName || rec.title;
    let entry = openingMap.get(openingName);
    if (!entry) {
      entry = {
        gameIds: new Set(),
        blunderCount: 0,
        sampleRecordId: rec.id,
      };
      openingMap.set(openingName, entry);
    }
    entry.gameIds.add(rec.id);

    for (const p of plies) {
      if (p <= 0) continue;
      const prev = rec.evaluations[p - 1];
      const curr = rec.evaluations[p];
      if (!prev || !curr) continue;
      if (Math.abs(curr.scoreCp - prev.scoreCp) >= BLUNDER_THRESHOLD_CP) {
        const phase = classifyPhase(p);
        phaseCounts[phase] += 1;
        totalBlunders += 1;
        entry.blunderCount += 1;
      }
    }
  }

  let weakestPhase: DiagnosisPhase | null = null;
  if (totalBlunders > 0) {
    const phases: DiagnosisPhase[] = ['opening', 'midgame', 'endgame'];
    weakestPhase = phases.reduce((best, cur) =>
      phaseCounts[cur] > phaseCounts[best] ? cur : best
    );
  }

  const topWeakOpenings: OpeningWeaknessSummary[] = Array.from(
    openingMap.entries()
  )
    .filter(([, val]) => val.blunderCount > 0)
    .map(([openingName, val]) => ({
      openingName,
      gameCount: val.gameIds.size,
      blunderCount: val.blunderCount,
      sampleRecordId: val.sampleRecordId,
    }))
    .sort((a, b) => b.blunderCount - a.blunderCount || b.gameCount - a.gameCount)
    .slice(0, 3);

  return {
    analyzedSelfGamesCount,
    totalBlunders,
    phaseCounts,
    weakestPhase,
    topWeakOpenings,
  };
}
