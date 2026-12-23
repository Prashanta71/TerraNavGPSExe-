import React from 'react';
import {
  CheckCircle2,
  Crown,
  HelpCircle,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unlock,
  X,
} from 'lucide-react';
import { APP_BRAND, PLAN_FEATURES, PREMIUM_CONFIG } from '../config/premium';
import type { PremiumEntitlementState } from '../hooks/usePremiumEntitlement';

interface PremiumUpgradeModalProps {
  open: boolean;
  onClose: () => void;
  entitlement: PremiumEntitlementState;
  onOpenUpgradeHelp?: () => void;
}

export const PremiumUpgradeModal: React.FC<PremiumUpgradeModalProps> = ({
  open,
  onClose,
  entitlement,
  onOpenUpgradeHelp,
}) => {
  if (!open) return null;

  const freeFeatures = PLAN_FEATURES.filter((f) => f.tier === 'free');
  const premiumFeatures = PLAN_FEATURES.filter((f) => f.tier === 'premium');

  const statusLabel =
    entitlement.source === 'play_billing'
      ? 'Google Play Verified'
      : entitlement.source === 'owner_preview_unlock'
        ? 'Preview Unlocked'
        : entitlement.enforcePreviewLock
          ? 'Free Tier (Lock Preview)'
          : 'Free Access Active';

  return (
    <div className="fixed inset-0 z-[2200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-3xl max-h-[90dvh] bg-[#0B0E17] border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 bg-[#0E131D] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
              <Crown className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-sm sm:text-base font-bold text-white truncate">
                  {APP_BRAND.fullName}
                </h2>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
                    entitlement.isPremiumUnlocked
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                      : 'bg-slate-800 border-slate-600 text-slate-300'
                  }`}
                >
                  {entitlement.isPremiumUnlocked ? (
                    <Unlock className="w-3 h-3" />
                  ) : (
                    <Lock className="w-3 h-3" />
                  )}
                  {statusLabel}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                {PREMIUM_CONFIG.billingModel} · {entitlement.displayPrice}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenUpgradeHelp && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenUpgradeHelp();
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-sky-300 cursor-pointer"
                title="Open simple step-by-step upgrade help"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">How to Upgrade</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Premium modal"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {entitlement.statusMessage && (
            <div className="flex items-start justify-between gap-2 rounded-lg border border-sky-500/40 bg-sky-950/40 px-3 py-2 text-xs text-sky-100">
              <span>{entitlement.statusMessage}</span>
              <button
                type="button"
                onClick={entitlement.clearStatus}
                className="text-sky-300 hover:text-white text-[11px] font-medium shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Value Banner */}
          <div className="rounded-lg border border-amber-500/35 bg-gradient-to-r from-amber-500/10 via-[#111722] to-sky-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                Lifetime Upgrade · No Subscription
              </div>
              <div className="font-display text-lg sm:text-xl font-bold text-white">
                Pay once {entitlement.displayPrice} — Own it for life
              </div>
              <p className="text-xs text-slate-300 max-w-lg leading-relaxed">
                All field tools remain open during early free access. Upgrade securely via Google
                Play to unlock every advanced GIS, offline map, and export tool permanently.
              </p>
            </div>

            <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0">
              <button
                type="button"
                disabled={entitlement.isBusy || entitlement.source === 'play_billing'}
                onClick={() => void entitlement.initiatePlayPurchase()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 text-xs font-bold shadow cursor-pointer transition-colors"
              >
                <Crown className="w-4 h-4" />
                <span>
                  {entitlement.source === 'play_billing'
                    ? 'Lifetime Unlocked'
                    : entitlement.isBusy
                      ? 'Checking Play Store...'
                      : `Upgrade ${entitlement.displayPrice} Lifetime`}
                </span>
              </button>
              <button
                type="button"
                disabled={entitlement.isBusy}
                onClick={() => void entitlement.restorePurchases()}
                className="inline-flex items-center justify-center gap-1 text-[11px] font-medium text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Restore Google Play Purchase</span>
              </button>
            </div>
          </div>

          {/* Two-Column Comparison */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Free Tier */}
            <div className="rounded-lg border border-slate-700/80 bg-[#111722] p-3.5 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-white">
                    {PREMIUM_CONFIG.freeTierName}
                  </h3>
                  <p className="text-[11px] text-slate-400">Essential handheld GPS surveying</p>
                </div>
                <span className="font-mono-tabular text-sm font-bold text-emerald-400">₹0</span>
              </div>
              <ul className="space-y-2.5">
                {freeFeatures.map((item) => (
                  <li key={item.id} className="flex items-start gap-2 text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-slate-100">{item.label}</div>
                      <div className="text-[11px] text-slate-400 leading-snug">{item.detail}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {/* Premium Lifetime Tier */}
            <div className="rounded-lg border border-amber-500/50 bg-[#141926] p-3.5 space-y-3">
              <div className="flex items-center justify-between border-b border-amber-500/20 pb-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-amber-300 flex items-center gap-1.5">
                    <Crown className="w-4 h-4" />
                    <span>{PREMIUM_CONFIG.premiumTierName}</span>
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Everything in Free, plus pro GIS tools
                  </p>
                </div>
                <div className="text-right">
                  <div className="font-mono-tabular text-sm font-bold text-amber-300">
                    {entitlement.displayPrice}
                  </div>
                  <div className="text-[10px] text-slate-400">One-time</div>
                </div>
              </div>
              <ul className="space-y-2">
                {premiumFeatures.map((item) => (
                  <li key={item.id} className="flex items-start gap-2 text-xs">
                    <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-slate-100">{item.label}</div>
                      <div className="text-[11px] text-slate-400 leading-snug">{item.detail}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Secure Billing Note */}
          <div className="rounded-lg border border-slate-800 bg-[#0E131D] p-3 flex items-center gap-2 text-xs text-slate-300">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              Payments and purchase verification are handled securely through{' '}
              <strong className="text-white">Google Play</strong>.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
