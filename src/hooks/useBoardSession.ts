/**
 * Independent Board Session Hook (Issue #201).
 * Encapsulates JKFPlayer, ply navigation, board flip, and kifu loading state
 * so multiple board sessions (e.g. Dual-Board Study in v2.1.0) can coexist
 * without global singletons.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import { useCallback, useState } from 'react';
import { JKFPlayer } from 'json-kifu-format';

const DEFAULT_HIRATE_KIF = '手合割：平手\n';

export interface UseBoardSessionOptions {
  initialKif?: string;
  initialGameId?: string | null;
  initialFlipped?: boolean;
}

export interface BoardSessionHandle {
  kifText: string;
  setKifText: React.Dispatch<React.SetStateAction<string>>;
  player: JKFPlayer;
  setPlayer: React.Dispatch<React.SetStateAction<JKFPlayer>>;
  currentPly: number;
  setCurrentPly: React.Dispatch<React.SetStateAction<number>>;
  maxPly: number;
  activeGameId: string | null;
  setActiveGameId: React.Dispatch<React.SetStateAction<string | null>>;
  version: number;
  setVersion: React.Dispatch<React.SetStateAction<number>>;
  bumpVersion: () => void;
  isFlipped: boolean;
  setIsFlipped: React.Dispatch<React.SetStateAction<boolean>>;
  toggleFlipped: () => void;
  gotoPly: (ply: number) => void;
  goForward: () => void;
  goBackward: () => void;
  goStart: () => void;
  goEnd: () => void;
  loadKif: (kif: string, gameId?: string | null, targetPly?: number) => void;
  loadJkfJson: (
    jkfJson: string,
    gameId?: string | null,
    targetPly?: number
  ) => boolean;
  resetBoard: () => void;
}

export function createInitialPlayer(kif = DEFAULT_HIRATE_KIF): JKFPlayer {
  return JKFPlayer.parseKIF(kif);
}

export function useBoardSession(
  options: UseBoardSessionOptions = {}
): BoardSessionHandle {
  const initialKif = options.initialKif ?? DEFAULT_HIRATE_KIF;
  const [kifText, setKifText] = useState<string>(initialKif);
  const [player, setPlayer] = useState<JKFPlayer>(() =>
    createInitialPlayer(initialKif)
  );
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [activeGameId, setActiveGameId] = useState<string | null>(
    options.initialGameId ?? null
  );
  const [version, setVersion] = useState<number>(0);
  const [isFlipped, setIsFlipped] = useState<boolean>(
    options.initialFlipped ?? false
  );

  const bumpVersion = useCallback(() => {
    setVersion((v) => v + 1);
  }, []);

  const toggleFlipped = useCallback(() => {
    setIsFlipped((prev) => !prev);
  }, []);

  const gotoPly = useCallback(
    (ply: number) => {
      const clamped = Math.max(0, Math.min(ply, player.getMaxTesuu()));
      player.goto(clamped);
      setCurrentPly(player.tesuu);
      setVersion((v) => v + 1);
    },
    [player]
  );

  const goForward = useCallback(() => {
    gotoPly(player.tesuu + 1);
  }, [gotoPly, player]);

  const goBackward = useCallback(() => {
    gotoPly(player.tesuu - 1);
  }, [gotoPly, player]);

  const goStart = useCallback(() => {
    gotoPly(0);
  }, [gotoPly]);

  const goEnd = useCallback(() => {
    gotoPly(player.getMaxTesuu());
  }, [gotoPly, player]);

  const loadKif = useCallback(
    (kif: string, gameId: string | null = null, targetPly = 0) => {
      const next = JKFPlayer.parseKIF(kif);
      const clamped = Math.max(0, Math.min(targetPly, next.getMaxTesuu()));
      next.goto(clamped);
      setKifText(kif);
      setPlayer(next);
      setCurrentPly(next.tesuu);
      setActiveGameId(gameId);
      setVersion((v) => v + 1);
    },
    []
  );

  const loadJkfJson = useCallback(
    (jkfJson: string, gameId: string | null = null, targetPly = 0): boolean => {
      try {
        const parsed = JSON.parse(jkfJson) as ConstructorParameters<typeof JKFPlayer>[0];
        const next = new JKFPlayer(parsed);
        const clamped = Math.max(0, Math.min(targetPly, next.getMaxTesuu()));
        next.goto(clamped);
        setPlayer(next);
        setCurrentPly(next.tesuu);
        setActiveGameId(gameId);
        setVersion((v) => v + 1);
        return true;
      } catch {
        return false;
      }
    },
    []
  );

  const resetBoard = useCallback(() => {
    loadKif(initialKif, null, 0);
  }, [initialKif, loadKif]);

  return {
    kifText,
    setKifText,
    player,
    setPlayer,
    currentPly,
    setCurrentPly,
    maxPly: player.getMaxTesuu(),
    activeGameId,
    setActiveGameId,
    version,
    setVersion,
    bumpVersion,
    isFlipped,
    setIsFlipped,
    toggleFlipped,
    gotoPly,
    goForward,
    goBackward,
    goStart,
    goEnd,
    loadKif,
    loadJkfJson,
    resetBoard,
  };
}
