/**
 * Personal Editor AI (Zero-Fabrication Note Structurer, Issue #246).
 * Extracts ONLY the user's own move comments and engine eval numbers, then
 * asks BYOK LLM to structure them into a TacticsNote draft without inventing
 * any Shogi variations or commentary.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { callByokLlm } from '../services/byokLlmClient';

export interface StudyNoteMaterialItem {
  ply: number;
  moveLabel: string;
  evalCp?: number;
  userComment: string;
}

export interface StructuredTacticDraft {
  title: string;
  summary: string;
  strengths: string[];
  cautions: string[];
  checklist: string[];
}

export function extractStudyNoteMaterials(
  moves: Array<{ comments?: string[]; move?: unknown }>,
  getMoveLabel: (ply: number) => string,
  evalHistory: Record<number, { scoreCp?: number }>
): StudyNoteMaterialItem[] {
  const items: StudyNoteMaterialItem[] = [];
  for (let ply = 0; ply < moves.length; ply++) {
    const cmts = moves[ply]?.comments;
    if (!cmts || cmts.length === 0) continue;
    const text = cmts.map((c) => c.trim()).filter(Boolean).join(' / ');
    if (!text) continue;
    items.push({
      ply,
      moveLabel: getMoveLabel(ply),
      evalCp: evalHistory[ply]?.scoreCp,
      userComment: text,
    });
  }
  return items;
}

export function buildStrictEditorPrompt(
  gameTitle: string,
  materials: StudyNoteMaterialItem[]
): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = [
    'You are a strict personal editor organizing the user\'s Shogi study notes.',
    'STRICT ZERO-FABRICATION RULE: Do NOT invent any Shogi variations, move explanations, evaluations, or tactics that are not explicitly present in the provided user comments.',
    'Organize ONLY the provided materials into a JSON object with keys:',
    '- title: string',
    '- summary: string (2-3 sentences summarizing the user notes)',
    '- strengths: string[] (bullet points derived strictly from user notes)',
    '- cautions: string[] (bullet points derived strictly from user notes)',
    '- checklist: string[] (review items derived strictly from user notes)',
    'Return ONLY valid JSON.',
  ].join('\n');

  const lines = materials.map((m) => {
    const evalStr = typeof m.evalCp === 'number' ? ` [eval: ${m.evalCp} cp]` : '';
    return `- Ply ${m.ply} (${m.moveLabel})${evalStr}: ${m.userComment}`;
  });

  const userPrompt = `Title: ${gameTitle}\nUser Notes:\n${lines.join('\n')}`;
  return { systemPrompt, userPrompt };
}

export async function generateStructuredStudyNote(
  gameTitle: string,
  materials: StudyNoteMaterialItem[]
): Promise<StructuredTacticDraft> {
  if (materials.length === 0) {
    throw new Error('No user comments found to structure');
  }
  const { systemPrompt, userPrompt } = buildStrictEditorPrompt(gameTitle, materials);
  const raw = await callByokLlm({
    systemPrompt,
    userPrompt,
    jsonMode: true,
  });
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  const parsed = JSON.parse(cleaned) as Partial<StructuredTacticDraft>;
  const toArr = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];

  return {
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : gameTitle,
    summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
    strengths: toArr(parsed.strengths),
    cautions: toArr(parsed.cautions),
    checklist: toArr(parsed.checklist),
  };
}
