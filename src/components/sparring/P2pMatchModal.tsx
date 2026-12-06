/**
 * Two-Phase Serverless WebRTC P2P Match Modal (Issue #33):
 *   Phase 1 ('connect'): Exchange Offer & Answer via QR / invite code to establish DataChannel.
 *   Phase 2 ('lobby'):   Connected players inspect and agree on rules (sides, time control,
 *                        AI hint limit, undo permission) with live sync & mutual ready check.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import {
  DEFAULT_P2P_LOBBY_RULES,
  MAX_P2P_QR_LENGTH,
  P2pConnectionState,
  P2pLobbyRules,
  P2pMatchConnection,
  P2pMatchMessage,
  P2pTimeControl,
} from '../../utils/p2pMatchEngine';

export interface P2pConnectedSession {
  role: 'host' | 'guest';
  mySide: 0 | 1;
  myName: string;
  opponentName: string;
  rules: P2pLobbyRules;
  connection: P2pMatchConnection;
}

export interface P2pMatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultPlayerName: string;
  onConnected: (session: P2pConnectedSession) => void;
}

const P2P_TIME_PRESETS: Array<{ labelKey: string; tc: P2pTimeControl }> = [
  { labelKey: 'p2p_match.tc_unlimited', tc: { baseTimeMin: 0, byoyomiSec: 0, fischerSec: 0 } },
  { labelKey: 'p2p_match.tc_3m_5s', tc: { baseTimeMin: 3, byoyomiSec: 0, fischerSec: 5 } },
  { labelKey: 'p2p_match.tc_5m_10s', tc: { baseTimeMin: 5, byoyomiSec: 10, fischerSec: 0 } },
  { labelKey: 'p2p_match.tc_10m_30s', tc: { baseTimeMin: 10, byoyomiSec: 30, fischerSec: 0 } },
];

const HINT_LIMIT_OPTIONS: ReadonlyArray<{ value: number; labelKey: string }> = [
  { value: 0, labelKey: 'p2p_match.hint_0' },
  { value: 1, labelKey: 'p2p_match.hint_1' },
  { value: 3, labelKey: 'p2p_match.hint_3' },
  { value: 5, labelKey: 'p2p_match.hint_5' },
  { value: 999, labelKey: 'p2p_match.hint_unlimited' },
];

function findTimePresetIdx(tc: P2pTimeControl): number {
  const idx = P2P_TIME_PRESETS.findIndex(
    (p) =>
      p.tc.baseTimeMin === tc.baseTimeMin &&
      p.tc.byoyomiSec === tc.byoyomiSec &&
      p.tc.fischerSec === tc.fischerSec
  );
  return idx >= 0 ? idx : 2;
}

export const P2pMatchModal: React.FC<P2pMatchModalProps> = ({
  isOpen,
  onClose,
  defaultPlayerName,
  onConnected,
}) => {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<'connect' | 'lobby'>('connect');
  const [role, setRole] = useState<'host' | 'guest'>('host');
  const [playerName, setPlayerName] = useState(defaultPlayerName);
  const [opponentName, setOpponentName] = useState('');

  // Phase 1 signaling state
  const [connState, setConnState] = useState<P2pConnectionState>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offerToken, setOfferToken] = useState('');
  const [offerQrUrl, setOfferQrUrl] = useState<string | null>(null);
  const [answerInput, setAnswerInput] = useState('');
  const [guestOfferInput, setGuestOfferInput] = useState('');
  const [guestAnswerToken, setGuestAnswerToken] = useState('');
  const [guestAnswerQrUrl, setGuestAnswerQrUrl] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'offer' | 'answer' | null>(null);

  // Phase 2 live rule negotiation & mutual ready state
  const [lobbyRules, setLobbyRules] = useState<P2pLobbyRules>(DEFAULT_P2P_LOBBY_RULES);
  const [myReady, setMyReady] = useState(false);
  const [peerReady, setPeerReady] = useState(false);

  const connRef = useRef<P2pMatchConnection | null>(null);
  const handedOffRef = useRef<boolean>(false);
  const lobbyMsgHandlerRef = useRef<(msg: P2pMatchMessage) => void>(() => {});

  const cleanupPendingConnection = () => {
    if (!handedOffRef.current && connRef.current) {
      connRef.current.close();
    }
    connRef.current = null;
    handedOffRef.current = false;
  };

  useEffect(() => {
    if (!isOpen) {
      cleanupPendingConnection();
      setPhase('connect');
      setConnState('idle');
      setErrorMsg(null);
      setOfferToken('');
      setOfferQrUrl(null);
      setAnswerInput('');
      setGuestOfferInput('');
      setGuestAnswerToken('');
      setGuestAnswerQrUrl(null);
      setLobbyRules(DEFAULT_P2P_LOBBY_RULES);
      setMyReady(false);
      setPeerReady(false);
      setOpponentName('');
    }
    return () => {
      cleanupPendingConnection();
    };
  }, [isOpen]);

  const resolvedMyName =
    playerName.trim() ||
    (role === 'host'
      ? t('p2p_match.default_host_name')
      : t('p2p_match.default_guest_name'));

  // Handle incoming lobby messages using fresh state via ref
  lobbyMsgHandlerRef.current = (msg: P2pMatchMessage) => {
    if (msg.kind === 'rules_update') {
      setLobbyRules(msg.rules);
      setMyReady(false);
      setPeerReady(false);
      return;
    }
    if (msg.kind === 'ready_state') {
      setPeerReady(msg.ready);
      return;
    }
    if (msg.kind === 'start_game') {
      const conn = connRef.current;
      if (!conn || handedOffRef.current) return;
      handedOffRef.current = true;
      const mySide: 0 | 1 =
        role === 'host' ? msg.rules.hostSide : msg.rules.hostSide === 0 ? 1 : 0;
      onConnected({
        role,
        mySide,
        myName: resolvedMyName,
        opponentName:
          opponentName ||
          (role === 'host'
            ? t('p2p_match.default_guest_name')
            : t('p2p_match.default_host_name')),
        rules: msg.rules,
        connection: conn,
      });
      onClose();
    }
  };

  // Host triggers start_game automatically once both players are ready
  useEffect(() => {
    if (
      phase !== 'lobby' ||
      role !== 'host' ||
      !myReady ||
      !peerReady ||
      handedOffRef.current
    ) {
      return;
    }
    const conn = connRef.current;
    if (!conn) return;
    handedOffRef.current = true;
    conn.send({ kind: 'start_game', rules: lobbyRules });
    onConnected({
      role: 'host',
      mySide: lobbyRules.hostSide,
      myName: resolvedMyName,
      opponentName: opponentName || t('p2p_match.default_guest_name'),
      rules: lobbyRules,
      connection: conn,
    });
    onClose();
  }, [
    phase,
    role,
    myReady,
    peerReady,
    lobbyRules,
    resolvedMyName,
    opponentName,
    onConnected,
    onClose,
    t,
  ]);

  if (!isOpen) return null;

  const renderQr = async (token: string, setUrl: (val: string | null) => void) => {
    if (token.length > MAX_P2P_QR_LENGTH) {
      setUrl(null);
      return;
    }
    try {
      const dataUrl = await QRCode.toDataURL(token, {
        width: 280,
        margin: 3,
        errorCorrectionLevel: 'L',
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setUrl(dataUrl);
    } catch {
      setUrl(null);
    }
  };

  const handleCopyToken = async (text: string, key: 'offer' | 'answer') => {
    if (!text || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleCreateOffer = async () => {
    cleanupPendingConnection();
    setErrorMsg(null);
    const conn = new P2pMatchConnection({
      onStateChange: setConnState,
      onMessage: (msg) => lobbyMsgHandlerRef.current(msg),
    });
    connRef.current = conn;
    try {
      const token = await conn.createOffer({ hostName: resolvedMyName });
      setOfferToken(token);
      await renderQr(token, setOfferQrUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('p2p_match.err_offer'));
    }
  };

  const handleHostConnectToLobby = async () => {
    const conn = connRef.current;
    if (!conn || !answerInput.trim()) return;
    setErrorMsg(null);
    try {
      const { guestName } = await conn.acceptAnswer(answerInput.trim());
      setOpponentName(guestName || t('p2p_match.default_guest_name'));
      setLobbyRules(DEFAULT_P2P_LOBBY_RULES);
      setMyReady(false);
      setPeerReady(false);
      setPhase('lobby');
      conn.send({ kind: 'rules_update', rules: DEFAULT_P2P_LOBBY_RULES });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('p2p_match.err_connect'));
    }
  };

  const handleGuestAcceptOffer = async () => {
    if (!guestOfferInput.trim()) return;
    cleanupPendingConnection();
    setErrorMsg(null);
    let capturedHostName = t('p2p_match.default_host_name');

    const conn = new P2pMatchConnection({
      onStateChange: (next) => {
        setConnState(next);
        if (next === 'connected') {
          setOpponentName(capturedHostName);
          setMyReady(false);
          setPeerReady(false);
          setPhase('lobby');
        }
      },
      onMessage: (msg) => lobbyMsgHandlerRef.current(msg),
    });
    connRef.current = conn;

    try {
      const res = await conn.acceptOfferAndCreateAnswer(
        guestOfferInput.trim(),
        resolvedMyName
      );
      capturedHostName = res.hostName || t('p2p_match.default_host_name');
      setOpponentName(capturedHostName);
      setGuestAnswerToken(res.answerToken);
      await renderQr(res.answerToken, setGuestAnswerQrUrl);

      if (conn.getState() === 'connected') {
        setMyReady(false);
        setPeerReady(false);
        setPhase('lobby');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('p2p_match.err_offer'));
    }
  };

  const updateHostRules = (patch: Partial<P2pLobbyRules>) => {
    if (role !== 'host') return;
    const next: P2pLobbyRules = { ...lobbyRules, ...patch };
    setLobbyRules(next);
    setMyReady(false);
    setPeerReady(false);
    connRef.current?.send({ kind: 'rules_update', rules: next });
  };

  const toggleMyReady = () => {
    const next = !myReady;
    setMyReady(next);
    connRef.current?.send({ kind: 'ready_state', ready: next });
  };

  const myLobbySide: 0 | 1 =
    role === 'host' ? lobbyRules.hostSide : lobbyRules.hostSide === 0 ? 1 : 0;
  const sentePlayerLabel =
    myLobbySide === 0 ? resolvedMyName : opponentName || '-';
  const gotePlayerLabel =
    myLobbySide === 1 ? resolvedMyName : opponentName || '-';
  const timeIdx = findTimePresetIdx(lobbyRules.timeControl);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-lg max-h-[92vh] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 className="text-base font-bold text-amber-300 flex items-center gap-2">
              <span>📡</span>
              <span>
                {phase === 'connect'
                  ? t('p2p_match.modal_title')
                  : t('p2p_match.lobby_title')}
              </span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {phase === 'connect'
                ? t('p2p_match.connect_subtitle')
                : t('p2p_match.lobby_subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-bold transition"
            aria-label={t('common.close')}
          >
            ✕
          </button>
        </div>

        {/* Phase 1: Role Tabs */}
        {phase === 'connect' && (
          <div className="px-5 pt-3 flex gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                cleanupPendingConnection();
                setRole('host');
                setErrorMsg(null);
              }}
              className={`flex-1 py-2 rounded-xl text-xs font-bold border transition ${
                role === 'host'
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              {t('p2p_match.tab_host')}
            </button>
            <button
              type="button"
              onClick={() => {
                cleanupPendingConnection();
                setRole('guest');
                setErrorMsg(null);
              }}
              className={`flex-1 py-2 rounded-xl text-xs font-bold border transition ${
                role === 'guest'
                  ? 'bg-sky-500 text-slate-950 border-sky-400'
                  : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
              }`}
            >
              {t('p2p_match.tab_guest')}
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {errorMsg && (
            <div className="rounded-lg bg-rose-950/60 border border-rose-500/40 px-3 py-2 text-[11px] text-rose-200">
              {errorMsg}
            </div>
          )}

          {phase === 'connect' ? (
            <>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-400">
                  {t('p2p_match.your_name_label')}
                </label>
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder={t('p2p_match.your_name_placeholder')}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              {role === 'host' ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => void handleCreateOffer()}
                    disabled={connState === 'creating_offer'}
                    className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs shadow transition"
                  >
                    {connState === 'creating_offer'
                      ? t('p2p_match.generating')
                      : t('p2p_match.host_step1_btn')}
                  </button>

                  {offerToken && (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-amber-300">
                          {t('p2p_match.host_offer_ready')}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyToken(offerToken, 'offer')}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-bold transition"
                        >
                          {copiedKey === 'offer'
                            ? t('kifu_share.copied_done')
                            : t('p2p_match.copy_offer_btn')}
                        </button>
                      </div>
                      {offerQrUrl && (
                        <div className="flex justify-center bg-white rounded-lg p-2.5">
                          <img src={offerQrUrl} alt="Offer QR" className="w-44 h-44" />
                        </div>
                      )}
                      <textarea
                        readOnly
                        rows={2}
                        value={offerToken}
                        className="w-full bg-slate-900 border border-slate-800 rounded p-2 text-[10px] font-mono text-slate-400 select-all"
                      />

                      <div className="pt-2 border-t border-slate-800 space-y-1.5">
                        <label className="text-[11px] font-semibold text-slate-300 block">
                          {t('p2p_match.host_step2_label')}
                        </label>
                        <textarea
                          rows={2}
                          value={answerInput}
                          onChange={(e) => setAnswerInput(e.target.value)}
                          placeholder={t('p2p_match.answer_placeholder')}
                          className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={() => void handleHostConnectToLobby()}
                          disabled={!answerInput.trim() || connState === 'awaiting_open'}
                          className="w-full py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold text-xs shadow transition"
                        >
                          {connState === 'awaiting_open'
                            ? t('p2p_match.connecting')
                            : t('p2p_match.enter_lobby_btn')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-300">
                      {t('p2p_match.guest_step1_label')}
                    </label>
                    <textarea
                      rows={3}
                      value={guestOfferInput}
                      onChange={(e) => setGuestOfferInput(e.target.value)}
                      placeholder={t('p2p_match.offer_placeholder')}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleGuestAcceptOffer()}
                    disabled={!guestOfferInput.trim() || connState === 'creating_answer'}
                    className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold text-xs shadow transition"
                  >
                    {connState === 'creating_answer'
                      ? t('p2p_match.generating')
                      : t('p2p_match.guest_accept_btn')}
                  </button>

                  {guestAnswerToken && (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-sky-300">
                          {t('p2p_match.guest_answer_ready')}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyToken(guestAnswerToken, 'answer')}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-bold transition"
                        >
                          {copiedKey === 'answer'
                            ? t('kifu_share.copied_done')
                            : t('p2p_match.copy_answer_btn')}
                        </button>
                      </div>
                      {guestAnswerQrUrl && (
                        <div className="flex justify-center bg-white rounded-lg p-2.5">
                          <img src={guestAnswerQrUrl} alt="Answer QR" className="w-44 h-44" />
                        </div>
                      )}
                      <textarea
                        readOnly
                        rows={2}
                        value={guestAnswerToken}
                        className="w-full bg-slate-900 border border-slate-800 rounded p-2 text-[10px] font-mono text-slate-400 select-all"
                      />
                      <div className="text-[11px] text-emerald-300 font-semibold text-center animate-pulse">
                        ⏳ {t('p2p_match.waiting_host_lobby')}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            /* Phase 2: Rule Negotiation Lobby */
            <div className="space-y-4">
              {/* Connected Players & Assigned Sides */}
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                    <span>{t('p2p_match.lobby_connected_badge')}</span>
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {role === 'host'
                      ? t('p2p_match.lobby_host_hint')
                      : t('p2p_match.lobby_guest_hint')}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-2.5 py-1.5">
                    <div className="text-[10px] text-amber-300 font-bold">
                      {t('p2p_match.side_sente')}
                    </div>
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {sentePlayerLabel}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-2.5 py-1.5">
                    <div className="text-[10px] text-sky-300 font-bold">
                      {t('p2p_match.side_gote')}
                    </div>
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {gotePlayerLabel}
                    </div>
                  </div>
                </div>
              </div>

              {/* Agreed Rule Controls */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-3">
                {/* Side Selection */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-300">
                    {t('p2p_match.host_side_label')}
                  </span>
                  {role === 'host' ? (
                    <div className="flex gap-1">
                      {([0, 1] as const).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => updateHostRules({ hostSide: s })}
                          className={`px-2.5 py-1 rounded text-[11px] font-bold border transition ${
                            lobbyRules.hostSide === s
                              ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                              : 'bg-slate-900 border-slate-800 text-slate-400'
                          }`}
                        >
                          {s === 0 ? t('p2p_match.side_sente') : t('p2p_match.side_gote')}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="font-semibold text-amber-300 text-[11px]">
                      {lobbyRules.hostSide === 0
                        ? t('p2p_match.side_sente')
                        : t('p2p_match.side_gote')}
                    </span>
                  )}
                </div>

                {/* Time Control */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-300">
                    {t('p2p_match.time_control_label')}
                  </span>
                  {role === 'host' ? (
                    <select
                      value={timeIdx}
                      onChange={(e) => {
                        const preset = P2P_TIME_PRESETS[Number(e.target.value)];
                        if (preset) updateHostRules({ timeControl: preset.tc });
                      }}
                      className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200"
                    >
                      {P2P_TIME_PRESETS.map((p, idx) => (
                        <option key={p.labelKey} value={idx}>
                          {t(p.labelKey)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-semibold text-slate-200 text-[11px]">
                      {t(P2P_TIME_PRESETS[timeIdx]!.labelKey)}
                    </span>
                  )}
                </div>

                {/* AI Hint Limit */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-300">
                    💡 {t('p2p_match.hint_rule_label')}
                  </span>
                  {role === 'host' ? (
                    <select
                      value={lobbyRules.hintLimit}
                      onChange={(e) =>
                        updateHostRules({ hintLimit: Number(e.target.value) })
                      }
                      className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200"
                    >
                      {HINT_LIMIT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {t(opt.labelKey)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-semibold text-slate-200 text-[11px]">
                      {t(
                        HINT_LIMIT_OPTIONS.find((o) => o.value === lobbyRules.hintLimit)
                          ?.labelKey ?? 'p2p_match.hint_0'
                      )}
                    </span>
                  )}
                </div>

                {/* Undo Policy */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-300">
                    ↩️ {t('p2p_match.undo_rule_label')}
                  </span>
                  {role === 'host' ? (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => updateHostRules({ allowUndo: true })}
                        className={`px-2.5 py-1 rounded text-[11px] font-bold border transition ${
                          lobbyRules.allowUndo
                            ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        {t('p2p_match.undo_allowed')}
                      </button>
                      <button
                        type="button"
                        onClick={() => updateHostRules({ allowUndo: false })}
                        className={`px-2.5 py-1 rounded text-[11px] font-bold border transition ${
                          !lobbyRules.allowUndo
                            ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                            : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        {t('p2p_match.undo_disallowed')}
                      </button>
                    </div>
                  ) : (
                    <span className="font-semibold text-slate-200 text-[11px]">
                      {lobbyRules.allowUndo
                        ? t('p2p_match.undo_allowed')
                        : t('p2p_match.undo_disallowed')}
                    </span>
                  )}
                </div>
              </div>

              {/* Mutual Ready Status & Toggle */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-3">
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div
                    className={`rounded-lg border px-2.5 py-2 text-center font-bold ${
                      myReady
                        ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    {resolvedMyName}:{' '}
                    {myReady ? t('p2p_match.status_ready') : t('p2p_match.status_not_ready')}
                  </div>
                  <div
                    className={`rounded-lg border px-2.5 py-2 text-center font-bold ${
                      peerReady
                        ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    {opponentName || '-'}:{' '}
                    {peerReady ? t('p2p_match.status_ready') : t('p2p_match.status_not_ready')}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={toggleMyReady}
                  className={`w-full py-2.5 rounded-xl font-bold text-xs shadow transition ${
                    myReady
                      ? 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200'
                      : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                  }`}
                >
                  {myReady
                    ? t('p2p_match.cancel_ready_btn')
                    : t('p2p_match.ready_agree_btn')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
