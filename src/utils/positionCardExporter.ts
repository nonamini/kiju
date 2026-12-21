/**
 * Position Commentary Card PNG Exporter (Issue #240).
 * Renders a 1200x675 (landscape) or 1080x1080 (square) dark-theme card
 * containing the 9x9 Shogi board, hands, eval bar, best move, and note.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

export type PositionCardAspect = 'landscape' | 'square';

export interface PositionCardOptions {
  sfen: string;
  title: string;
  senteName: string;
  goteName: string;
  ply: number;
  scoreCp?: number;
  bestMoveLabel?: string;
  note?: string;
  aspect?: PositionCardAspect;
}

const KANJI_PIECE: Record<string, string> = {
  P: '歩',
  L: '香',
  N: '桂',
  S: '銀',
  G: '金',
  B: '角',
  R: '飛',
  K: '玉',
  '+P': 'と',
  '+L': '杏',
  '+N': '圭',
  '+S': '全',
  '+B': '馬',
  '+R': '龍',
};

const KANJI_RANKS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

function parseSfenForCard(sfen: string): {
  grid: Array<Array<{ side: 'b' | 'w'; label: string; promoted: boolean } | null>>;
  handsB: string;
  handsW: string;
} {
  const grid: Array<Array<{ side: 'b' | 'w'; label: string; promoted: boolean } | null>> =
    Array.from({ length: 9 }, () => Array(9).fill(null));
  const parts = sfen.trim().split(/\s+/);
  const ranks = (parts[0] ?? '').split('/');
  for (let r = 0; r < 9 && r < ranks.length; r++) {
    const rowStr = ranks[r] ?? '';
    let col = 0; // 0 = file 9, 8 = file 1
    let promoted = false;
    for (let i = 0; i < rowStr.length; i++) {
      const ch = rowStr[i] ?? '';
      if (ch === '+') {
        promoted = true;
        continue;
      }
      if (ch >= '1' && ch <= '9') {
        col += Number(ch);
        promoted = false;
        continue;
      }
      const side: 'b' | 'w' = ch === ch.toUpperCase() ? 'b' : 'w';
      const key = promoted ? `+${ch.toUpperCase()}` : ch.toUpperCase();
      if (col < 9) {
        grid[r]![col] = {
          side,
          label: KANJI_PIECE[key] ?? key,
          promoted,
        };
      }
      col += 1;
      promoted = false;
    }
  }

  const formatHands = (raw: string, isSente: boolean): string => {
    if (!raw || raw === '-') return '-';
    const items: string[] = [];
    let cnt = '';
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i] ?? '';
      if (ch >= '0' && ch <= '9') {
        cnt += ch;
        continue;
      }
      const belongs = isSente ? ch === ch.toUpperCase() : ch === ch.toLowerCase();
      if (belongs) {
        const k = KANJI_PIECE[ch.toUpperCase()] ?? ch.toUpperCase();
        items.push(cnt ? `${k}${cnt}` : k);
      }
      cnt = '';
    }
    return items.length > 0 ? items.join(' ') : '-';
  };

  const handsRaw = parts[2] ?? '-';
  return {
    grid,
    handsB: formatHands(handsRaw, true),
    handsW: formatHands(handsRaw, false),
  };
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): void {
  const chars = Array.from(text);
  let line = '';
  let lineCount = 0;
  for (let i = 0; i < chars.length; i++) {
    const test = line + chars[i];
    if (ctx.measureText(test).width > maxWidth && line.length > 0) {
      ctx.fillText(line, x, y + lineCount * lineHeight);
      line = chars[i] ?? '';
      lineCount += 1;
      if (lineCount >= maxLines) return;
    } else {
      line = test;
    }
  }
  if (line && lineCount < maxLines) {
    ctx.fillText(line, x, y + lineCount * lineHeight);
  }
}

export function renderPositionCardCanvas(
  opts: PositionCardOptions
): HTMLCanvasElement {
  const isSquare = opts.aspect === 'square';
  const width = isSquare ? 1080 : 1200;
  const height = isSquare ? 1080 : 675;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Background
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, width, height);

  // Subtle border
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, width - 32, height - 32);

  const { grid, handsB, handsW } = parseSfenForCard(opts.sfen);

  // Board geometry
  const boardSize = isSquare ? 520 : 500;
  const cellSize = boardSize / 9;
  const boardX = isSquare ? (width - boardSize) / 2 : 54;
  const boardY = isSquare ? 110 : 88;

  // Board surface
  ctx.fillStyle = '#e6c27a';
  ctx.fillRect(boardX, boardY, boardSize, boardSize);
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 2;
  ctx.strokeRect(boardX, boardY, boardSize, boardSize);

  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 1;
  for (let i = 1; i < 9; i++) {
    ctx.beginPath();
    ctx.moveTo(boardX + i * cellSize, boardY);
    ctx.lineTo(boardX + i * cellSize, boardY + boardSize);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(boardX, boardY + i * cellSize);
    ctx.lineTo(boardX + boardSize, boardY + i * cellSize);
    ctx.stroke();
  }

  // Coordinates
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let c = 0; c < 9; c++) {
    ctx.fillText(String(9 - c), boardX + (c + 0.5) * cellSize, boardY - 14);
  }
  for (let r = 0; r < 9; r++) {
    ctx.fillText(
      KANJI_RANKS[r] ?? '',
      boardX + boardSize + 16,
      boardY + (r + 0.5) * cellSize
    );
  }

  // Pieces
  ctx.font = `bold ${Math.round(cellSize * 0.54)}px serif`;
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const p = grid[r]?.[c];
      if (!p) continue;
      const cx = boardX + (c + 0.5) * cellSize;
      const cy = boardY + (r + 0.5) * cellSize;
      ctx.save();
      ctx.translate(cx, cy);
      if (p.side === 'w') ctx.rotate(Math.PI);
      ctx.fillStyle = p.promoted ? '#b91c1c' : '#1e293b';
      ctx.fillText(p.label, 0, 1);
      ctx.restore();
    }
  }

  // Info panel
  const infoX = isSquare ? 64 : boardX + boardSize + 52;
  const infoY = isSquare ? boardY + boardSize + 48 : 72;
  const infoW = isSquare ? width - 128 : width - infoX - 48;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(`棋樹 (Kiju)  •  ${opts.ply}手目`, infoX, infoY);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px sans-serif';
  drawWrappedText(ctx, opts.title, infoX, infoY + 30, infoW, 32, 2);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '16px sans-serif';
  ctx.fillText(`▲ ${opts.senteName}  (持駒: ${handsB})`, infoX, infoY + 106);
  ctx.fillText(`△ ${opts.goteName}  (持駒: ${handsW})`, infoX, infoY + 134);

  // Evaluation bar
  if (typeof opts.scoreCp === 'number') {
    const clamped = Math.max(-2000, Math.min(2000, opts.scoreCp));
    const sentePct = Math.round(((clamped + 2000) / 4000) * 100);
    const barY = infoY + 178;
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px sans-serif';
    const scoreText = opts.scoreCp > 0 ? `+${opts.scoreCp}` : `${opts.scoreCp}`;
    ctx.fillText(`評価値: ${scoreText} cp`, infoX, barY);

    ctx.fillStyle = '#0284c7';
    ctx.fillRect(infoX, barY + 24, infoW, 10);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(infoX, barY + 24, (infoW * sentePct) / 100, 10);
  }

  if (opts.bestMoveLabel) {
    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(`AI最善手: ${opts.bestMoveLabel}`, infoX, infoY + 226);
  }

  if (opts.note && opts.note.trim()) {
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '16px sans-serif';
    drawWrappedText(ctx, opts.note.trim(), infoX, infoY + 266, infoW, 24, 6);
  }

  return canvas;
}

export async function downloadPositionCardPng(
  opts: PositionCardOptions,
  filename: string = `kiju-card-ply${opts.ply}.png`
): Promise<void> {
  const canvas = renderPositionCardCanvas(opts);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png')
  );
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function copyPositionCardToClipboard(
  opts: PositionCardOptions
): Promise<boolean> {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    return false;
  }
  const canvas = renderPositionCardCanvas(opts);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png')
  );
  if (!blob) return false;
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  return true;
}
