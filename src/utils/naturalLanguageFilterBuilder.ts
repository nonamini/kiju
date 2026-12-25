/**
 * Natural Language -> Strict KifuLibraryFilterState Builder (Issue #244).
 * Uses BYOK LLM solely for structured JSON conversion, then validates every
 * field deterministically before applying to `filterKifuLibraryRecords`.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { callByokLlm } from '../services/byokLlmClient';
import type {
  KifuLibraryFilterState,
  LibraryAnalysisFilter,
} from './kifuLibraryFilter';
import type { KifuGameKind, KifuWinner } from '../types/kifuRecord';

const VALID_GAME_KINDS = new Set<string>([
  'all',
  'pro',
  'ladies',
  'women_pro',
  'amateur',
  'ama',
  'self',
  'ai',
  'joseki',
  'other',
]);
const VALID_WINNERS = new Set<string>([
  'all',
  'sente',
  'gote',
  'draw',
  'unknown',
]);
const VALID_ANALYSIS = new Set<string>([
  'all',
  'analyzed',
  'unanalyzed',
  'queued',
  'processing',
  'failed',
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Strictly validates and normalizes an untrusted JSON object into a safe
 * `Partial<KifuLibraryFilterState>`. Unknown keys and invalid enum values are stripped.
 */
export function validateAndNormalizeFilterPatch(
  raw: unknown
): Partial<KifuLibraryFilterState> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const patch: Partial<KifuLibraryFilterState> = {};

  if (typeof obj.query === 'string' && obj.query.trim()) {
    patch.query = obj.query.trim().slice(0, 120);
  }
  if (typeof obj.gameKind === 'string' && VALID_GAME_KINDS.has(obj.gameKind)) {
    patch.gameKind = obj.gameKind as 'all' | KifuGameKind;
  }
  if (typeof obj.winner === 'string' && VALID_WINNERS.has(obj.winner)) {
    patch.winner = obj.winner as 'all' | KifuWinner;
  }
  if (
    typeof obj.analysisStatus === 'string' &&
    VALID_ANALYSIS.has(obj.analysisStatus)
  ) {
    patch.analysisStatus = obj.analysisStatus as LibraryAnalysisFilter;
  }
  if (typeof obj.dateFrom === 'string' && ISO_DATE_RE.test(obj.dateFrom.trim())) {
    patch.dateFrom = obj.dateFrom.trim();
  }
  if (typeof obj.dateTo === 'string' && ISO_DATE_RE.test(obj.dateTo.trim())) {
    patch.dateTo = obj.dateTo.trim();
  }
  if (typeof obj.openingId === 'string' && obj.openingId.trim()) {
    patch.openingId = obj.openingId.trim();
  }
  if (typeof obj.tagId === 'string' && obj.tagId.trim()) {
    patch.tagId = obj.tagId.trim();
  }
  if (typeof obj.favoriteOnly === 'boolean') {
    patch.favoriteOnly = obj.favoriteOnly;
  }
  if (typeof obj.minPlies === 'number' && Number.isFinite(obj.minPlies) && obj.minPlies >= 0) {
    patch.minPlies = Math.floor(obj.minPlies);
  }
  if (typeof obj.maxPlies === 'number' && Number.isFinite(obj.maxPlies) && obj.maxPlies >= 0) {
    patch.maxPlies = Math.floor(obj.maxPlies);
  }
  if (typeof obj.playerWin === 'string' && obj.playerWin.trim()) {
    patch.playerWin = obj.playerWin.trim().slice(0, 80);
  }
  if (typeof obj.playerLoss === 'string' && obj.playerLoss.trim()) {
    patch.playerLoss = obj.playerLoss.trim().slice(0, 80);
  }
  if (typeof obj.openingQuery === 'string' && obj.openingQuery.trim()) {
    patch.openingQuery = obj.openingQuery.trim().slice(0, 80);
  }

  return patch;
}

export async function buildFilterFromNaturalLanguage(
  queryText: string,
  todayIso: string = new Date().toISOString().slice(0, 10)
): Promise<Partial<KifuLibraryFilterState>> {
  const systemPrompt = [
    'Convert the user natural-language Shogi game search query into a JSON object matching KifuLibraryFilterState.',
    `Today is ${todayIso}.`,
    'Allowed keys (all optional):',
    '- query: string (free-text keyword)',
    '- gameKind: "all" | "pro" | "women_pro" | "ama" | "self" | "joseki" | "other"',
    '- winner: "all" | "sente" | "gote" | "draw" | "unknown"',
    '- analysisStatus: "all" | "analyzed" | "unanalyzed"',
    '- dateFrom: "YYYY-MM-DD"',
    '- dateTo: "YYYY-MM-DD"',
    '- minPlies: number (minimum total plies)',
    '- maxPlies: number (maximum total plies)',
    '- playerWin: string (name of winning player)',
    '- playerLoss: string (name of losing player)',
    '- openingQuery: string (opening name keyword)',
    '- favoriteOnly: boolean',
    'Return ONLY valid JSON.',
  ].join('\n');

  const rawText = await callByokLlm({
    systemPrompt,
    userPrompt: queryText,
    jsonMode: true,
  });

  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  const parsed = JSON.parse(cleaned) as unknown;
  return validateAndNormalizeFilterPatch(parsed);
}
