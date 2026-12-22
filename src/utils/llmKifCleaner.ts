/**
 * BYOK KIF/KI2 Text Cleaner + JKFPlayer Legality Validator (Issue #245).
 * Converts messy/prose/reverse-order Shogi text into clean KI2 via BYOK LLM,
 * then strictly validates every move with JKFPlayer (supporting both KIF & KI2).
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { JKFPlayer } from 'json-kifu-format';
import { callByokLlm, isByokLlmConfigured } from '../services/byokLlmClient';
import { loadPlayerProfiles } from './playerStorage';
import type { ShogiPlayerProfile } from '../types/player';

export interface KifValidationResult {
  isValid: boolean;
  validMoveCount: number;
  errorPly?: number;
  errorMessage?: string;
  partialValidKif?: string;
}

const KIF_MOVE_LINE_RE = /^\s*(\d+)\s+\S+/;
const KI2_MOVE_LINE_RE = /^\s*[▲△▽☗☖]/;
const RANK_SUFFIX_RE = /(九段|八段|七段|六段|五段|四段|三段|二段|初段|竜王|名人|王位|叡王|王座|棋王|王将|棋聖|女流.+)$/;

/**
 * Expands an abbreviated player name (e.g. `羽生九段`) using registered
 * player profiles when a unique surname match exists (`羽生善治 九段`).
 */
export function resolvePlayerNameFromProfiles(
  rawName: string,
  profiles: ShogiPlayerProfile[]
): string | null {
  const trimmed = rawName.trim();
  if (!trimmed) return null;
  const rankMatch = trimmed.match(RANK_SUFFIX_RE);
  const rank = rankMatch ? rankMatch[1] : '';
  const stem = (rank ? trimmed.slice(0, trimmed.length - rank.length) : trimmed).trim();
  if (stem.length < 1 || stem.length > 3) return null;

  const matches = profiles.filter(
    (p) => !p.deletedAt && p.name.startsWith(stem) && p.name.length > stem.length
  );
  if (matches.length === 1 && matches[0]) {
    return rank ? `${matches[0].name} ${rank}` : matches[0].name;
  }
  return null;
}

async function expandPlayerNamesInKif(kifText: string): Promise<string> {
  const senteMatch = kifText.match(/^先手：(.+)$/m);
  const goteMatch = kifText.match(/^後手：(.+)$/m);
  const rawSente = senteMatch?.[1]?.trim() ?? '';
  const rawGote = goteMatch?.[1]?.trim() ?? '';
  if (!rawSente && !rawGote) return kifText;

  const profiles = loadPlayerProfiles();
  let nextSente = (rawSente && resolvePlayerNameFromProfiles(rawSente, profiles)) || rawSente;
  let nextGote = (rawGote && resolvePlayerNameFromProfiles(rawGote, profiles)) || rawGote;

  const needsLlm =
    (nextSente === rawSente && rawSente.length <= 5) ||
    (nextGote === rawGote && rawGote.length <= 5);

  if (needsLlm && isByokLlmConfigured()) {
    try {
      const rawJson = await callByokLlm({
        systemPrompt:
          'Expand abbreviated Japanese Shogi player names (e.g. "羽生九段" -> "羽生善治 九段", "深浦九段" -> "深浦康市 九段") into full name + rank. Return ONLY JSON {"sente":"...","gote":"..."}. If unsure, keep original.',
        userPrompt: JSON.stringify({ sente: nextSente, gote: nextGote }),
        jsonMode: true,
      });
      const parsed = JSON.parse(rawJson.trim()) as { sente?: string; gote?: string };
      if (typeof parsed.sente === 'string' && parsed.sente.trim()) {
        nextSente = parsed.sente.trim();
      }
      if (typeof parsed.gote === 'string' && parsed.gote.trim()) {
        nextGote = parsed.gote.trim();
      }
    } catch {
      // keep resolved/original names on LLM error
    }
  }

  let out = kifText;
  if (rawSente && nextSente !== rawSente) {
    out = out.replace(/^先手：.+$/m, `先手：${nextSente}`);
  }
  if (rawGote && nextGote !== rawGote) {
    out = out.replace(/^後手：.+$/m, `後手：${nextGote}`);
  }
  return out;
}

const FULLWIDTH_DIGITS = ['０', '１', '２', '３', '４', '５', '６', '７', '８', '９'];
const KANJI_RANKS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

function toDigitIndex(ch: string): number {
  if (ch >= '1' && ch <= '9') return Number(ch);
  const code = ch.charCodeAt(0);
  if (code >= 0xff11 && code <= 0xff19) return code - 0xff10;
  return 0;
}

/**
 * Normalizes KI2 move coordinates such as `▲７７角` or `▲77角` into `▲７七角`.
 */
export function normalizeKi2Text(text: string): string {
  return text.replace(
    /([▲△▽☗☖])\s*([1-9１-９])([1-9１-９])/g,
    (_m, turn: string, fCh: string, rCh: string) => {
      const f = toDigitIndex(fCh);
      const r = toDigitIndex(rCh);
      if (!f || !r) return _m;
      return `${turn}${FULLWIDTH_DIGITS[f]}${KANJI_RANKS[r]}`;
    }
  );
}

/**
 * If numbered move lines (e.g. `125手 ...` down to `1手 ...`) are in descending
 * order, sorts them into ascending order deterministically before calling the LLM.
 */
export function preSortNumberedLinesIfReverse(rawText: string): string {
  const lines = rawText.split(/\r?\n/);
  const numbered: Array<{ ply: number; line: string }> = [];
  const other: string[] = [];

  for (const line of lines) {
    const m = line.match(/^\s*(\d+)\s*手/);
    if (m && m[1]) {
      numbered.push({ ply: Number(m[1]), line });
    } else if (line.trim()) {
      other.push(line);
    }
  }

  if (
    numbered.length >= 4 &&
    (numbered[0]?.ply ?? 0) > (numbered[numbered.length - 1]?.ply ?? 0)
  ) {
    numbered.sort((a, b) => a.ply - b.ply);
    return [...other, ...numbered.map((n) => n.line)].join('\n');
  }
  return rawText;
}

/**
 * Deterministic fast-path for structured/semi-structured broadcast logs
 * (e.g. `125手 ▲勝14手 ▲21銀 0:01`). Extracts ply + move token directly
 * without LLM typos, sorts ascending, and validates via JKFPlayer.
 */
export function tryDeterministicCleanseToKi2(rawText: string): {
  kifText: string;
  validation: KifValidationResult;
} | null {
  const lines = rawText.split(/\r?\n/);
  const moveByPly = new Map<number, string>();
  const commentsByPly = new Map<number, string[]>();
  let senteName = '';
  let goteName = '';
  let lastPly: number | null = null;
  let resignedSide: 'sente' | 'gote' | 'auto' | null = null;

  for (const line of lines) {
    if (!resignedSide && /投了/.test(line)) {
      if (/[△▽☖]\s*投了/.test(line)) resignedSide = 'gote';
      else if (/[▲☗]\s*投了/.test(line)) resignedSide = 'sente';
      else resignedSide = 'auto';
    }
    if (!senteName) {
      const sm = line.match(/先手[：:\s]*[▲☗]?\s*([^\s　]+)/);
      if (sm && sm[1]) senteName = sm[1];
    }
    if (!goteName) {
      const gm = line.match(/後手[：:\s]*[△▽☖]?\s*([^\s　]+)/);
      if (gm && gm[1]) goteName = gm[1];
    }

    const mm = line.match(/^\s*(\d+)\s*手(.*)$/);
    if (mm && mm[1] && mm[2]) {
      const ply = Number(mm[1]);
      const rest = mm[2].replace(/[▲△▽☗☖]勝\d+手/g, ' ');
      const mvMatch = rest.match(/([▲△▽☗☖][^\s　]+)/);
      if (mvMatch && mvMatch[1] && !moveByPly.has(ply)) {
        moveByPly.set(ply, mvMatch[1]);
      }
      lastPly = ply;
      continue;
    }

    const trimmedLine = line.trim();
    if (!trimmedLine || line.includes('後手△') || line.includes('先手▲')) {
      lastPly = null;
      continue;
    }

    if (
      lastPly !== null &&
      /^[ 　]+/.test(line) &&
      !trimmedLine.includes('▶PR◀') &&
      !/^ー+/.test(trimmedLine)
    ) {
      const existing = commentsByPly.get(lastPly) ?? [];
      existing.push(trimmedLine);
      commentsByPly.set(lastPly, existing);
    }
  }

  if (moveByPly.size < 4) return null;

  const sortedPlies = [...moveByPly.keys()].sort((a, b) => a - b);
  const moveLines: string[] = [];
  for (const p of sortedPlies) {
    moveLines.push(moveByPly.get(p)!);
    const cmts = commentsByPly.get(p);
    if (cmts && cmts.length > 0) {
      for (const c of cmts) {
        moveLines.push(`*${c}`);
      }
    }
  }

  const headers = ['手合割：平手'];
  if (senteName) headers.push(`先手：${senteName}`);
  if (goteName) headers.push(`後手：${goteName}`);

  if (resignedSide && sortedPlies.length > 0) {
    const finalPly = sortedPlies[sortedPlies.length - 1]!;
    const winnerLabel =
      resignedSide === 'gote'
        ? '先手の勝ち'
        : resignedSide === 'sente'
          ? '後手の勝ち'
          : finalPly % 2 === 1
            ? '先手の勝ち'
            : '後手の勝ち';
    moveLines.push(`まで${finalPly}手で${winnerLabel}`);
  }

  const kifText = normalizeKi2Text([...headers, ...moveLines].join('\n'));
  const validation = validateKifMoves(kifText);
  return { kifText, validation };
}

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
  const trimmed = normalizeKi2Text(kifText.trim());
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
  const fast = tryDeterministicCleanseToKi2(rawText);
  if (fast && fast.validation.isValid) {
    const expanded = await expandPlayerNamesInKif(fast.kifText);
    return { kifText: expanded, validation: fast.validation };
  }

  const systemPrompt = [
    'Extract Shogi game metadata and move sequence from the user text and format it as clean KI2.',
    'CRITICAL RULES:',
    '1. Moves MUST be in ascending chronological order starting from ply 1 (if the input is reverse-ordered like 125 -> 1, reverse it back to 1 -> 125).',
    '2. Strip all commentary, win-rate percentages (e.g. 51%), timestamps, "ai..." hints, and ads.',
    '3. Include standard headers if present: 先手：, 後手：, 棋戦：, 手合割：平手.',
    '4. Output moves in KI2 format WITHOUT source coordinates, e.g. "▲２六歩 △８四歩 ▲７六歩" (use full-width digits １-９ and kanji 一-九, or standard KI2 like ▲同　銀).',
    '5. Return ONLY the KI2 text without markdown fences or explanations.',
  ].join('\n');

  const preparedInput = preSortNumberedLinesIfReverse(rawText);
  const rawOut = await callByokLlm({
    systemPrompt,
    userPrompt: preparedInput,
    jsonMode: false,
  });

  const kifText = normalizeKi2Text(
    rawOut
      .trim()
      .replace(/^```(?:kif|ki2)?\s*/i, '')
      .replace(/\s*```$/, '')
  );

  return {
    kifText,
    validation: validateKifMoves(kifText),
  };
}
