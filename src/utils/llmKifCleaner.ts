/**
 * BYOK KIF Text Cleaner + JKFPlayer Legality Validator (Issue #245).
 * Converts messy/prose Shogi text into KIF via BYOK LLM, then strictly
 * validates every move with JKFPlayer.parseKIF.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { JKFPlayer } from 'json-kifu-format';
import { callByokLlm } from '../services/byokLlmClient';

export interface KifValidationResult {
  isValid: boolean;
  validMoveCount: number;
  errorPly?: number;
  errorMessage?: string;
  partialValidKif?: string;
}

const MOVE_LINE_RE = /^\s*(\d+)\s+\S+/;

/**
 * Validates a KIF string move-by-move using JKFPlayer.parseKIF.
 * If an illegal or unparseable move is encountered, locates the exact
 * failing ply and builds `partialValidKif` up to the last legal move.
 */
export function validateKifMoves(kifText: string): KifValidationResult {
  const trimmed = kifText.trim();
  if (!trimmed) {
    return { isValid: false, validMoveCount: 0, errorMessage: 'Empty KIF' };
  }

  try {
    const player = JKFPlayer.parseKIF(trimmed);
    const total = Math.max(0, player.kifu.moves.length - 1);
    for (let i = 1; i <= total; i++) {
      player.goto(i);
    }
    return { isValid: true, validMoveCount: total };
  } catch (err) {
    const lines = trimmed.split(/\r?\n/);
    const headerLines: string[] = [];
    const moveLines: string[] = [];
    let inMoves = false;

    for (const line of lines) {
      if (!inMoves && MOVE_LINE_RE.test(line)) {
        inMoves = true;
      }
      if (inMoves) {
        if (MOVE_LINE_RE.test(line)) {
          moveLines.push(line);
        }
      } else {
        headerLines.push(line);
      }
    }

    let validCount = 0;
    for (let k = 1; k <= moveLines.length; k++) {
      const candidate = [...headerLines, ...moveLines.slice(0, k)].join('\n');
      try {
        const p = JKFPlayer.parseKIF(candidate);
        for (let i = 1; i < p.kifu.moves.length; i++) {
          p.goto(i);
        }
        validCount = k;
      } catch {
        break;
      }
    }

    const partialValidKif =
      validCount > 0
        ? [...headerLines, ...moveLines.slice(0, validCount)].join('\n')
        : undefined;

    return {
      isValid: false,
      validMoveCount: validCount,
      errorPly: validCount + 1,
      errorMessage: err instanceof Error ? err.message : 'Invalid KIF move',
      partialValidKif,
    };
  }
}

export async function cleanseTextToKif(rawText: string): Promise<{
  kifText: string;
  validation: KifValidationResult;
}> {
  const systemPrompt = [
    'Extract Shogi game metadata and move sequence from the user text and format it as valid KIF.',
    'Include standard headers if present (先手：, 後手：, 棋戦：, 開始日時：, 手合割：平手).',
    'Format moves as numbered KIF lines (e.g. "1 ７六歩(77)").',
    'Return ONLY the KIF text without markdown fences or explanations.',
  ].join('\n');

  const rawOut = await callByokLlm({
    systemPrompt,
    userPrompt: rawText,
    jsonMode: false,
  });

  const kifText = rawOut
    .trim()
    .replace(/^```(?:kif)?\s*/i, '')
    .replace(/\s*```$/, '');

  return {
    kifText,
    validation: validateKifMoves(kifText),
  };
}
