/**
 * Grounded 3-Perspective Position AI Commentary Generator (Issue #363).
 * Consumes ONLY a verified `PositionFactDossier` and instructs the BYOK LLM
 * to verbalize engine facts without inventing any moves or evaluations.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { callByokLlm, isByokLlmConfigured } from '../services/byokLlmClient';
import type { PositionFactDossier } from './positionCommentaryDossier';

export type CommentaryPerspective = 'overall' | 'sente' | 'gote';

export interface PositionAiCommentaryResult {
  overall: string;
  sente: string;
  gote: string;
  source: 'byok-llm' | 'deterministic-fallback';
}

export function buildGroundedCommentaryPrompt(
  dossier: PositionFactDossier
): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = [
    'You are an articulate Shogi commentator.',
    'STRICT ZERO-FABRICATION RULE: Rely ONLY on the provided PositionFactDossier JSON.',
    'Do NOT invent, guess, or extrapolate any Shogi moves, square coordinates, piece placements, or evaluations not explicitly present in the JSON.',
    'NEVER output raw internal identifiers or English codes (such as material_diff, own_hisshi, own_tsumero, enemy_mate, KE, FU, scoreCp, winRate) in your Japanese text.',
    'If isGameOver is true: clearly state that the game has already ended in checkmate for the winner, do NOT suggest next moves or check evasions, and summarize the final outcome and key takeaways for each side.',
    'Return ONLY a valid JSON object with exactly 3 string keys in natural Japanese:',
    '- "overall": Objective overview from both Sente and Gote perspectives (balance, key claims, critical focal points).',
    '- "sente": Advice-focused commentary for Sente (▲): recommended plan from topCandidates/focalFacts and opponent threats to watch out for.',
    '- "gote": Advice-focused commentary for Gote (△): recommended plan/counterplay and Sente threats to watch out for.',
  ].join('\n');

  const userPrompt = `PositionFactDossier JSON:\n${JSON.stringify(dossier, null, 2)}`;
  return { systemPrompt, userPrompt };
}

export function buildDeterministicFallbackCommentary(
  dossier: PositionFactDossier
): PositionAiCommentaryResult {
  if (dossier.isGameOver) {
    const winLabel = dossier.winner === 'sente' ? '▲先手勝ち' : '△後手勝ち';
    return {
      overall: `${dossier.ply}手目、詰みにより終局しています（${winLabel}）。駒割は${dossier.materialSummary}でした。`,
      sente:
        dossier.winner === 'sente'
          ? `【▲先手向け】見事に詰みを決めて勝利しました（${dossier.ply}手目）。駒割は${dossier.materialSummary}でした。`
          : `【▲先手向け】残念ながら${dossier.ply}手目で詰まされて終局となりました。終局前の受けや玉の安全度を振り返ってみましょう。`,
      gote:
        dossier.winner === 'gote'
          ? `【△後手向け】見事に詰みを決めて勝利しました（${dossier.ply}手目）。駒割は${dossier.materialSummary}でした。`
          : `【△後手向け】残念ながら${dossier.ply}手目で詰まされて終局となりました。終局前の受けや玉の安全度を振り返ってみましょう。`,
      source: 'deterministic-fallback',
    };
  }

  const turnLabel = dossier.sideToMove === 'b' ? '▲先手番' : '△後手番';
  const scoreStr = `${dossier.scoreCp > 0 ? `+${dossier.scoreCp}` : dossier.scoreCp} cp`;
  const ciStr =
    typeof dossier.ciLo === 'number' && typeof dossier.ciHi === 'number'
      ? `（90%信頼区間: ${dossier.ciLo}〜${dossier.ciHi} cp）`
      : '';
  const best = dossier.topCandidates[0];
  const bestLine = best
    ? `最善候補は ${best.moveJp}（読み筋: ${best.pvJp.join(' ')}）です。`
    : '候補手解析を実行すると具体的な推奨手順が表示されます。';
  const threatLine = dossier.opponentThreat.skippedInCheck
    ? '現在王手がかかっているため、まずは王手回避が最優先です。'
    : dossier.opponentThreat.threatMoveJp
      ? `相手側の主な狙い筋は ${dossier.opponentThreat.threatMoveJp}${
          dossier.opponentThreat.threatPvJp?.length
            ? `（${dossier.opponentThreat.threatPvJp.join(' ')}）`
            : ''
        } です。`
      : '相手の差し迫った狙い筋は現時点で検出されていません。';

  const overall = [
    `${dossier.ply}手目（${turnLabel}）、評価値は ${scoreStr}${ciStr}、先手期待勝率は ${dossier.winRateSentePct}% です。`,
    `駒割は ${dossier.materialSummary} です。`,
    bestLine,
    threatLine,
  ].join(' ');

  const sente = [
    `【▲先手向け】現在の先手期待勝率は ${dossier.winRateSentePct}%（評価値 ${scoreStr}）です。`,
    dossier.sideToMove === 'b'
      ? `手番のため ${bestLine}`
      : `相手番のため ${threatLine}`,
    `駒割（${dossier.materialSummary}）と玉の安全度を意識して方針を組み立ててください。`,
  ].join(' ');

  const gote = [
    `【△後手向け】現在の後手期待勝率は ${100 - dossier.winRateSentePct}%（先手視点 ${scoreStr}）です。`,
    dossier.sideToMove === 'w'
      ? `手番のため ${bestLine}`
      : `相手番のため ${threatLine}`,
    `駒割（${dossier.materialSummary}）の損得と受け・反撃のバランスに注意してください。`,
  ].join(' ');

  return {
    overall,
    sente,
    gote,
    source: 'deterministic-fallback',
  };
}

export async function generatePositionAiCommentary(
  dossier: PositionFactDossier
): Promise<PositionAiCommentaryResult> {
  const fallback = buildDeterministicFallbackCommentary(dossier);
  if (!isByokLlmConfigured()) {
    return fallback;
  }

  const { systemPrompt, userPrompt } = buildGroundedCommentaryPrompt(dossier);
  const raw = await callByokLlm({
    systemPrompt,
    userPrompt,
    jsonMode: true,
  });

  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  const parsed = JSON.parse(cleaned) as Partial<PositionAiCommentaryResult>;

  return {
    overall:
      typeof parsed.overall === 'string' && parsed.overall.trim()
        ? parsed.overall.trim()
        : fallback.overall,
    sente:
      typeof parsed.sente === 'string' && parsed.sente.trim()
        ? parsed.sente.trim()
        : fallback.sente,
    gote:
      typeof parsed.gote === 'string' && parsed.gote.trim()
        ? parsed.gote.trim()
        : fallback.gote,
    source: 'byok-llm',
  };
}
