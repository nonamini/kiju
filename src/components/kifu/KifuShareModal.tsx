/**
 * Serverless QR Code & Share Link Modal (Issue #32).
 * Renders a scannable QR code when the compressed URL fits within QR limits,
 * and automatically offers Web Share API + URL / KIF clipboard fallbacks.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import { buildKifuShareUrl, KifuSharePayload } from '../../utils/kifuShareLink';

export interface KifuShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  payload: KifuSharePayload | null;
  rawKif?: string;
}

export const KifuShareModal: React.FC<KifuShareModalProps> = ({
  isOpen,
  onClose,
  payload,
  rawKif,
}) => {
  const { t } = useTranslation();
  const [shareUrl, setShareUrl] = useState<string>('');
  const [isQrCompatible, setIsQrCompatible] = useState<boolean>(true);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<'link' | 'kif' | 'native' | null>(null);

  const canUseWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    if (!isOpen || !payload) {
      setShareUrl('');
      setQrDataUrl(null);
      return;
    }

    let cancelled = false;

    void (async () => {
      const built = await buildKifuShareUrl(payload);
      if (cancelled) return;
      setShareUrl(built.url);
      setIsQrCompatible(built.isQrCompatible);

      if (built.isQrCompatible) {
        try {
          const dataUrl = await QRCode.toDataURL(built.url, {
            width: 240,
            margin: 2,
            errorCorrectionLevel: 'M',
            color: { dark: '#0f172a', light: '#ffffff' },
          });
          if (!cancelled) setQrDataUrl(dataUrl);
        } catch {
          if (!cancelled) {
            setIsQrCompatible(false);
            setQrDataUrl(null);
          }
        }
      } else {
        setQrDataUrl(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, payload]);

  if (!isOpen || !payload) return null;

  const moveCount = payload.m.trim() ? payload.m.trim().split(/\s+/).length : 0;

  const showTempFeedback = (kind: 'link' | 'kif' | 'native') => {
    setFeedback(kind);
    window.setTimeout(() => {
      setFeedback((curr) => (curr === kind ? null : curr));
    }, 2200);
  };

  const handleCopyUrl = async () => {
    if (!shareUrl || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showTempFeedback('link');
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyKif = async () => {
    const text = rawKif?.trim();
    if (!text || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(text);
      showTempFeedback('kif');
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleNativeShare = async () => {
    if (!canUseWebShare || !shareUrl) return;
    try {
      await navigator.share({
        title: payload.t || t('kifu_share.modal_title'),
        text: `${payload.s || ''} vs ${payload.g || ''} (${moveCount})`,
        url: shareUrl,
      });
      showTempFeedback('native');
    } catch {
      // User cancelled share sheet
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-amber-300 flex items-center gap-2">
              <span>📱</span>
              <span>{t('kifu_share.modal_title')}</span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('kifu_share.modal_subtitle')}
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

        {/* Body */}
        <div className="p-5 space-y-4 text-xs">
          {/* Metadata Summary */}
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 space-y-1">
            {payload.t && (
              <div className="font-bold text-slate-100 truncate">{payload.t}</div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
              <span>
                ▲ {payload.s || '-'} vs △ {payload.g || '-'}
              </span>
              <span className="font-mono text-amber-300">
                {t('kifu_share.move_count', { count: moveCount })}
              </span>
            </div>
            {payload.d && (
              <div className="text-[10px] text-slate-500 font-mono">{payload.d}</div>
            )}
          </div>

          {/* QR Code Area or Capacity Fallback Notice */}
          {isQrCompatible && qrDataUrl ? (
            <div className="flex flex-col items-center gap-2 rounded-xl bg-white p-4">
              <img
                src={qrDataUrl}
                alt={t('kifu_share.qr_alt')}
                className="w-56 h-56 object-contain"
              />
              <span className="text-[10px] font-semibold text-slate-600">
                {t('kifu_share.scan_hint')}
              </span>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-4 space-y-1.5">
              <div className="font-bold text-amber-300 text-xs">
                ⚠️ {t('kifu_share.qr_limit_title')}
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                {t('kifu_share.qr_limit_desc')}
              </p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="space-y-2">
            {canUseWebShare && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition shadow flex items-center justify-center gap-2"
              >
                <span>📤</span>
                <span>
                  {feedback === 'native'
                    ? t('kifu_share.shared_done')
                    : t('kifu_share.native_share_btn')}
                </span>
              </button>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className={`py-2 px-3 rounded-xl font-semibold text-xs border transition flex items-center justify-center gap-1.5 ${
                  canUseWebShare
                    ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                    : 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-slate-950 font-bold'
                }`}
              >
                <span>🔗</span>
                <span>
                  {feedback === 'link'
                    ? t('kifu_share.copied_done')
                    : t('kifu_share.copy_link_btn')}
                </span>
              </button>

              {rawKif && rawKif.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleCopyKif()}
                  className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-xs transition flex items-center justify-center gap-1.5"
                >
                  <span>📋</span>
                  <span>
                    {feedback === 'kif'
                      ? t('kifu_share.copied_done')
                      : t('kifu_share.copy_kif_btn')}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
