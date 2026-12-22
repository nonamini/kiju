import { describe, it, expect } from 'vitest';
import {
  buildStrictEditorPrompt,
  extractStudyNoteMaterials,
} from './studyNotesEditorAi';

describe('studyNotesEditorAi', () => {
  it('extracts only commented plies with evalCp', () => {
    const moves = [
      { comments: [] },
      { comments: ['ここで角交換'] },
      {},
      { comments: ['銀上がりが好手'] },
    ];
    const res = extractStudyNoteMaterials(
      moves,
      (ply) => `${ply}手目`,
      { 1: { scoreCp: 120 } }
    );
    expect(res).toHaveLength(2);
    expect(res[0]).toEqual({
      ply: 1,
      moveLabel: '1手目',
      evalCp: 120,
      userComment: 'ここで角交換',
    });
    expect(res[1]?.evalCp).toBeUndefined();
  });

  it('builds strict zero-fabrication prompt containing only user materials', () => {
    const { systemPrompt, userPrompt } = buildStrictEditorPrompt('角換わり研究', [
      { ply: 5, moveLabel: '▲２五歩', evalCp: 50, userComment: '先手ペース' },
    ]);
    expect(systemPrompt).toContain('ZERO-FABRICATION');
    expect(userPrompt).toContain('Ply 5 (▲２五歩) [eval: 50 cp]: 先手ペース');
  });
});
