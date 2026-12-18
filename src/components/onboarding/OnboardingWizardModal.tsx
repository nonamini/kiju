/**
 * First-Run Onboarding Wizard Modal (Issue #209).
 * Shown once when the user has 0 saved kifu records and has not dismissed the wizard.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strict TypeScript, zero any (Rule 2).
 */

import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { loadKifuRecords } from '../../utils/kifuRecordStorage';
import { ONBOARDING_WIZARD_DONE_KEY } from '../../utils/keyboardShortcuts';

export const OnboardingWizardModal: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [isOpen, setIsOpen] = useState<boolean>(() => {
    try {
      const done = localStorage.getItem(ONBOARDING_WIZARD_DONE_KEY) === 'done';
      if (done) return false;
      return loadKifuRecords().length === 0;
    } catch {
      return false;
    }
  });

  if (!isOpen) return null;

  const markDoneAndClose = (targetRoute?: string) => {
    try {
      localStorage.setItem(ONBOARDING_WIZARD_DONE_KEY, 'done');
    } catch {
      // ignore
    }
    setIsOpen(false);
    if (targetRoute) {
      navigate(targetRoute);
    }
  };

  const steps = [
    {
      icon: '🌳',
      title: t('onboarding_wizard.step1_title'),
      body: t('onboarding_wizard.step1_body'),
    },
    {
      icon: '🤖',
      title: t('onboarding_wizard.step2_title'),
      body: t('onboarding_wizard.step2_body'),
    },
    {
      icon: '🎯',
      title: t('onboarding_wizard.step3_title'),
      body: t('onboarding_wizard.step3_body'),
    },
  ];

  const current = steps[step]!;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('onboarding_wizard.title')}
    >
      <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-slate-900 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-amber-300">
            {t('onboarding_wizard.title')}
          </h2>
          <button
            type="button"
            onClick={() => markDoneAndClose()}
            className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            {t('onboarding_wizard.btn_skip')}
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-2xl shrink-0">
              {current.icon}
            </div>
            <h3 className="text-sm font-bold text-slate-100">
              {current.title}
            </h3>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">{current.body}</p>

          {step === steps.length - 1 && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => markDoneAndClose('/studio?new=true')}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                {t('onboarding_wizard.quick_study')}
              </button>
              <button
                type="button"
                onClick={() => markDoneAndClose('/studio?modal=import')}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                {t('onboarding_wizard.quick_import')}
              </button>
              <button
                type="button"
                onClick={() => markDoneAndClose('/studio?mode=match')}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                {t('onboarding_wizard.quick_match')}
              </button>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-800 bg-slate-950/50 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {steps.map((_, idx) => (
              <span
                key={idx}
                className={`w-2 h-2 rounded-full ${
                  idx === step ? 'bg-amber-400' : 'bg-slate-700'
                }`}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep((s) => s - 1)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
              >
                {t('onboarding_wizard.btn_prev')}
              </button>
            )}
            {step < steps.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                {t('onboarding_wizard.btn_next')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => markDoneAndClose()}
                className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                {t('onboarding_wizard.btn_finish')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
