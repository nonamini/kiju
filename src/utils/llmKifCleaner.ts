/**
 * BYOK KIF/KI2 Text Cleaner + JKFPlayer Legality Validator (Issue #245).
 * Converts messy/prose/reverse-order Shogi text into clean KI2 via BYOK LLM,
 * then strictly validates every move with JKFPlayer (supporting both KIF & KI2).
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

const KIF_MOVE_LINE_RE = /^\s*(\d+)\s+\S+/;
const KI2_MOVE_LINE_RE = /^\s*[▲△▽☗☖]/;

function parseKifOrKi2(text: string): JKFPlayer {
  const hasNumberedMoves = text
    .split(/\r?\n/)
    .some((l) => KIF_MOVE_LINE_RE.test(l));
  if (hasNumberedMoves) {
    try {
      return JKFPlayer.parseKIF(text);
    } catch {
      return JKFPlayer.parseKI2(text);
    }
  }
  try {
    return JKFPlayer.parseKI2(text);
  } catch {
    return JKFPlayer.parseKIF(text);
  }
}

/**
 * Validates a KIF or KI2 string move-by-move using JKFPlayer.
 * If an illegal or unparseable move is encountered, locates the exact
 * failing ply and builds `partialValidKif` up to the last legal move.
 */
export function validateKifMoves(kifText: string): KifValidationResult {
  const trimmed = kifText.trim();
  if (!trimmed) {
    return { isValid: false, validMoveCount: 0, errorMessage: 'Empty KIF/KI2' };
  }

  try {
    const player = parseKifOrKi2(trimmed);
    const total = Math.max(0, player.kifu.moves.length - 1);
    for (let i = 1; i <= total; i++) {
      player.goto(i);
    }
    return { isValid: true, validMoveCount: total };
  } catch (err) {
    const lines = trimmed.split(/\r?\n/);
    const headerLines: string[] = [];
    const moveTokens: string[] = [];
    let isKifMode = false;
    let inMoves = false;

    for (const line of lines) {
      if (!inMoves && KIF_MOVE_LINE_RE.test(line)) {
        inMoves = true;
        isKifMode = true;
      } else if (!inMoves && KI2_MOVE_LINE_RE.test(line)) {
        inMoves = true;
        isKifMode = false;
      }

      if (inMoves) {
        if (isKifMode) {
          if (KIF_MOVE_LINE_RE.test(line)) moveTokens.push(line);
        } else {
          const tokens = line
            .trim()
            .split(/\s+/)
            .filter((tok) => KI2_MOVE_LINE_RE.test(tok));
          moveTokens.push(...tokens);
        }
      } else {
        headerLines.push(line);
      }
    }

    let validCount = 0;
    for (let k = 1; k <= moveTokens.length; k++) {
      const candidate = isKifMode
        ? [...headerLines, ...moveTokens.slice(0, k)].join('\n')
        : [...headerLines, moveTokens.slice(0, k).join(' ')].join('\n');
      try {
        const p = parseKifOrKi2(candidate);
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
        ? (isKifMode
            ? [...headerLines, ...moveTokens.slice(0, validCount)]
            : [...headerLines, moveTokens.slice(0, validCount).join(' ')]
          ).join('\n')
        : undefined;

    return {
      isValid: false,
      validMoveCount: validCount,
      errorPly: validCount + 1,
      errorMessage: err instanceof Error ? err.message : 'Invalid KIF/KI2 move',
      partialValidKif,
    };
  }
}

export async function cleanseTextToKif(rawText: string): Promise<{
  kifText: string;
  validation: KifValidationResult;
}> {
  const systemPrompt = [
    'Extract Shogi game metadata and move sequence from the user text and format it as clean KI2.',
    'CRITICAL RULES:',
    '1. Moves MUST be in ascending chronological order starting from ply 1 (if the input is reverse-ordered like 125 -> 1, reverse it back to 1 -> 125).',
    '2. Strip all commentary, win-rate percentages (e.g. 51%), timestamps, "ai..." hints, and ads.',
    '3. Include standard headers if present: 先手：, 後手：, 棋戦：, 手合割：平手.',
    '4. Output moves in KI2 format WITHOUT source coordinates, e.g. "▲２六歩 △８四歩 ▲７六歩" (use full-width digits １-９ and kanji 一-九, or standard KI2 like ▲同　銀).',
    '5. Return ONLY the KI2 text without markdown fences or explanations.',
  ].join('\n');

  const rawOut = await callByokLlm({
    systemPrompt,
    userPrompt: rawText,
    jsonMode: false,
  });

  const kifText = rawOut
    .trim()
    .replace(/^```(?:kif|ki2)?\s*/i, '')
    .replace(/\s*```$/, '');

  return {
    kifText,
    validation: validateKifMoves(kifText),
  };
}
