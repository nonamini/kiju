/**
 * Serverless WebRTC P2P Match Setup & Handshake Modal (Issue #33).
 * Supports both local QR-code exchange and remote copy-paste invite/answer exchange
 * across Discord, SNS, or messaging apps with zero backend infrastructure.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import {
  MAX_P2P_QR_LENGTH,
  P2pConnectionState,
  P2pMatchConnection,
  P2pTimeControl,
} from '../../utils/p2pMatchEngine';

export interface P2pConnectedSession {
  role: 'host' | 'guest';
  mySide: 0 | 1;
  myName: string;
  opponentName: string;
  timeControl: P2pTimeControl;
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

export const P2pMatchModal: React.FC<P2pMatchModalProps> = ({
  isOpen,
  onClose,
  defaultPlayerName,
  onConnected,
}) => {
  const { t } = useTranslation();
  const [role, setRole] = useState<'host' | 'guest'>('host');
  const [playerName, setPlayerName] = useState(defaultPlayerName);
  const [hostSide, setHostSide] = useState<0 | 1>(0);
  const [timeControlIdx, setTimeControlIdx] = useState(2);

  const [connState, setConnState] = useState<P2pConnectionState>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offerToken, setOfferToken] = useState('');
  const [offerQrUrl, setOfferQrUrl] = useState<string | null>(null);
  const [answerInput, setAnswerInput] = useState('');
  const [guestOfferInput, setGuestOfferInput] = useState('');
  const [guestAnswerToken, setGuestAnswerToken] = useState('');
  const [guestAnswerQrUrl, setGuestAnswerQrUrl] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'offer' | 'answer' | null>(null);

  const connRef = useRef<P2pMatchConnection | null>(null);
  const handedOffRef = useRef<boolean>(false);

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
      setConnState('idle');
      setErrorMsg(null);
      setOfferToken('');
      setOfferQrUrl(null);
      setAnswerInput('');
      setGuestOfferInput('');
      setGuestAnswerToken('');
      setGuestAnswerQrUrl(null);
    }
    return () => {
      cleanupPendingConnection();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const renderQr = async (token: string, setUrl: (val: string | null) => void) => {
    if (token.length > MAX_P2P_QR_LENGTH) {
      setUrl(null);
      return;
    }
    try {
      const dataUrl = await QRCode.toDataURL(token, {
        width: 196,
        margin: 2,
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
    const tc = P2P_TIME_PRESETS[timeControlIdx]?.tc ?? {
      baseTimeMin: 0,
      byoyomiSec: 0,
      fischerSec: 0,
    };
    const name = playerName.trim() || t('p2p_match.default_host_name');
    const conn = new P2pMatchConnection({
      onStateChange: setConnState,
    });
    connRef.current = conn;
    try {
      const token = await conn.createOffer({
        hostName: name,
        hostSide,
        timeControl: tc,
      });
      setOfferToken(token);
      await renderQr(token, setOfferQrUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('p2p_match.err_offer'));
    }
  };

  const handleHostConnect = async () => {
    const conn = connRef.current;
    if (!conn || !answerInput.trim()) return;
    setErrorMsg(null);
    const tc = P2P_TIME_PRESETS[timeControlIdx]?.tc ?? {
      baseTimeMin: 0,
      byoyomiSec: 0,
      fischerSec: 0,
    };
    const name = playerName.trim() || t('p2p_match.default_host_name');
    try {
      const { guestName } = await conn.acceptAnswer(answerInput.trim());
      handedOffRef.current = true;
      onConnected({
        role: 'host',
        mySide: hostSide,
        myName: name,
        opponentName: guestName || t('p2p_match.default_guest_name'),
        timeControl: tc,
        connection: conn,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('p2p_match.err_connect'));
    }
  };

  const handleGuestAcceptOffer = async () => {
    if (!guestOfferInput.trim()) return;
    cleanupPendingConnection();
    setErrorMsg(null);
    const name = playerName.trim() || t('p2p_match.default_guest_name');

    let hostMetaRef: {
      hostName: string;
      hostSide: 0 | 1;
      timeControl: P2pTimeControl;
    } | null = null;

    const conn = new P2pMatchConnection({
      onStateChange: (next) => {
        setConnState(next);
        if (next === 'connected' && hostMetaRef && !handedOffRef.current) {
          handedOffRef.current = true;
          onConnected({
            role: 'guest',
            mySide: hostMetaRef.hostSide === 0 ? 1 : 0,
            myName: name,
            opponentName: hostMetaRef.hostName,
            timeControl: hostMetaRef.timeControl,
            connection: conn,
          });
          onClose();
        }
      },
    });
    connRef.current = conn;

    try {
      const res = await conn.acceptOfferAndCreateAnswer(guestOfferInput.trim(), name);
      hostMetaRef = {
        hostName: res.hostName,
        hostSide: res.hostSide,
        timeControl: res.timeControl,
      };
      setGuestAnswerToken(res.answerToken);
      await renderQr(res.answerToken, setGuestAnswerQrUrl);

      if (conn.getState() === 'connected' && !handedOffRef.current) {
        handedOffRef.current = true;
        onConnected({
          role: 'guest',
          mySide: res.hostSide === 0 ? 1 : 0,
          myName: name,
          opponentName: res.hostName,
          timeControl: res.timeControl,
          connection: conn,
        });
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('p2p_match.err_offer'));
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-lg max-h-[92vh] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 className="text-base font-bold text-amber-300 flex items-center gap-2">
              <span>📡</span>
              <span>{t('p2p_match.modal_title')}</span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('p2p_match.modal_subtitle')}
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

        {/* Role Tabs */}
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

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Player Name */}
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

          {errorMsg && (
            <div className="rounded-lg bg-rose-950/60 border border-rose-500/40 px-3 py-2 text-[11px] text-rose-200">
              {errorMsg}
            </div>
          )}

          {role === 'host' ? (
            <div className="space-y-3">
              {/* Side & Time Control */}
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-400">
                    {t('p2p_match.host_side_label')}
                  </label>
                  <div className="flex gap-1">
                    {([0, 1] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setHostSide(s)}
                        className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold border transition ${
                          hostSide === s
                            ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                            : 'bg-slate-950 border-slate-800 text-slate-400'
                        }`}
                      >
                        {s === 0 ? t('p2p_match.side_sente') : t('p2p_match.side_gote')}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-400">
                    {t('p2p_match.time_control_label')}
                  </label>
                  <select
                    value={timeControlIdx}
                    onChange={(e) => setTimeControlIdx(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-200"
                  >
                    {P2P_TIME_PRESETS.map((p, idx) => (
                      <option key={p.labelKey} value={idx}>
                        {t(p.labelKey)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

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
                      onClick={() => void handleHostConnect()}
                      disabled={!answerInput.trim() || connState === 'awaiting_open'}
                      className="w-full py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-bold text-xs shadow transition"
                    >
                      {connState === 'awaiting_open'
                        ? t('p2p_match.connecting')
                        : t('p2p_match.host_connect_btn')}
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
                    ⏳ {t('p2p_match.waiting_host_connect')}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
