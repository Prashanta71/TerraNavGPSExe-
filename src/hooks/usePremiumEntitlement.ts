import { useCallback, useEffect, useState } from 'react';
import { PREMIUM_CONFIG } from '../config/premium';

const LS_PREMIUM_PREVIEW = 'terranavgps_premium_preview_state_v1';

interface DigitalGoodsDetails {
  itemId: string;
  title: string;
  description?: string;
  price?: {
    currency: string;
    value: string;
  };
}

interface DigitalGoodsPurchase {
  itemId: string;
  purchaseToken: string;
}

interface DigitalGoodsService {
  getDetails: (itemIds: string[]) => Promise<DigitalGoodsDetails[]>;
  listPurchases: () => Promise<DigitalGoodsPurchase[]>;
  consume?: (purchaseToken: string) => Promise<void>;
}

type WindowWithDigitalGoods = Window & {
  getDigitalGoodsService?: (paymentMethod: string) => Promise<DigitalGoodsService>;
};

export type PremiumSource = 'free_preview' | 'play_billing' | 'owner_preview_unlock';

export interface PremiumEntitlementState {
  isPremiumUnlocked: boolean;
  source: PremiumSource;
  /** True when Google Play Digital Goods API is active inside a Play Store TWA wrapper. */
  isPlayBillingAvailable: boolean;
  /** Localized price returned by Google Play if available, otherwise ₹299. */
  displayPrice: string;
  /** True while checking Play Billing purchases or launching checkout. */
  isBusy: boolean;
  /** Status or error notice suitable for displaying in the upgrade modal. */
  statusMessage: string | null;
  /**
   * Future-model preview flag: when false (default), all features stay usable during
   * the free-access rollout while still showcasing the ₹299 lifetime plan.
   */
  enforcePreviewLock: boolean;
  purchaseToken: string | null;
  togglePreviewUnlock: () => void;
  toggleEnforcePreviewLock: () => void;
  initiatePlayPurchase: () => Promise<void>;
  restorePurchases: () => Promise<void>;
  clearStatus: () => void;
}

function readPreviewPrefs(): { unlocked: boolean; enforceLock: boolean } {
  try {
    const raw = localStorage.getItem(LS_PREMIUM_PREVIEW);
    if (!raw) return { unlocked: false, enforceLock: false };
    const parsed = JSON.parse(raw) as { unlocked?: boolean; enforceLock?: boolean };
    return {
      unlocked: Boolean(parsed.unlocked),
      enforceLock: Boolean(parsed.enforceLock),
    };
  } catch {
    return { unlocked: false, enforceLock: false };
  }
}

function savePreviewPrefs(unlocked: boolean, enforceLock: boolean): void {
  try {
    localStorage.setItem(LS_PREMIUM_PREVIEW, JSON.stringify({ unlocked, enforceLock }));
  } catch {
    // Ignore storage errors
  }
}

export function usePremiumEntitlement(): PremiumEntitlementState {
  const [previewPrefs, setPreviewPrefs] = useState(readPreviewPrefs);
  const [playBillingAvailable, setPlayBillingAvailable] = useState(false);
  const [playOwned, setPlayOwned] = useState(false);
  const [purchaseToken, setPurchaseToken] = useState<string | null>(null);
  const [displayPrice, setDisplayPrice] = useState<string>(PREMIUM_CONFIG.priceDisplay);
  const [isBusy, setIsBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const checkPlayService = useCallback(async (showFeedback: boolean) => {
    const win = window as WindowWithDigitalGoods;
    if (typeof win.getDigitalGoodsService !== 'function') {
      setPlayBillingAvailable(false);
      if (showFeedback) {
        setStatusMessage(
          'Google Play Billing activates automatically when this app is installed from Google Play.'
        );
      }
      return;
    }

    setIsBusy(true);
    try {
      const service = await win.getDigitalGoodsService(PREMIUM_CONFIG.playBillingPaymentMethod);
      setPlayBillingAvailable(true);

      const details = await service.getDetails([PREMIUM_CONFIG.skuId]);
      const match = details.find((d) => d.itemId === PREMIUM_CONFIG.skuId);
      if (match?.price?.value && match.price.currency) {
        try {
          const formatted = new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: match.price.currency,
            maximumFractionDigits: 0,
          }).format(Number(match.price.value));
          setDisplayPrice(formatted);
        } catch {
          setDisplayPrice(`${match.price.currency} ${match.price.value}`);
        }
      }

      const purchases = await service.listPurchases();
      const existing = purchases.find((p) => p.itemId === PREMIUM_CONFIG.skuId);
      if (existing) {
        setPlayOwned(true);
        setPurchaseToken(existing.purchaseToken);
        if (showFeedback) {
          setStatusMessage('Lifetime Premium purchase verified from Google Play.');
        }
      } else if (showFeedback) {
        setStatusMessage('No previous Google Play lifetime purchase found for this account.');
      }
    } catch {
      setPlayBillingAvailable(false);
      if (showFeedback) {
        setStatusMessage('Could not reach Google Play Billing right now. Please try again.');
      }
    } finally {
      setIsBusy(false);
    }
  }, []);

  useEffect(() => {
    void checkPlayService(false);
  }, [checkPlayService]);

  const initiatePlayPurchase = useCallback(async () => {
    const win = window as WindowWithDigitalGoods;
    if (typeof win.getDigitalGoodsService !== 'function' || typeof PaymentRequest === 'undefined') {
      setStatusMessage(
        `One-time lifetime upgrade (${PREMIUM_CONFIG.priceDisplay}) will process securely through Google Play Billing once available on the Play Store.`
      );
      return;
    }

    setIsBusy(true);
    setStatusMessage(null);
    try {
      const paymentMethods: PaymentMethodData[] = [
        {
          supportedMethods: PREMIUM_CONFIG.playBillingPaymentMethod,
          data: { sku: PREMIUM_CONFIG.skuId },
        },
      ];
      const details: PaymentDetailsInit = {
        total: {
          label: `${PREMIUM_CONFIG.premiumTierName} (${PREMIUM_CONFIG.billingModel})`,
          amount: {
            currency: PREMIUM_CONFIG.currency,
            value: String(PREMIUM_CONFIG.priceAmount),
          },
        },
      };
      const request = new PaymentRequest(paymentMethods, details);
      const response = await request.show();
      const token =
        typeof (response.details as { purchaseToken?: unknown } | undefined)?.purchaseToken ===
        'string'
          ? (response.details as { purchaseToken: string }).purchaseToken
          : null;

      await response.complete('success');
      if (token) {
        setPlayOwned(true);
        setPurchaseToken(token);
        setStatusMessage(
          'Purchase received from Google Play. Server-side token verification should run before production lock enforcement.'
        );
      } else {
        await checkPlayService(true);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatusMessage('Purchase cancelled.');
      } else {
        setStatusMessage(
          'Google Play checkout could not be completed in this environment. Test using an internal testing track on Google Play Console.'
        );
      }
    } finally {
      setIsBusy(false);
    }
  }, [checkPlayService]);

  const restorePurchases = useCallback(async () => {
    await checkPlayService(true);
  }, [checkPlayService]);

  const togglePreviewUnlock = useCallback(() => {
    setPreviewPrefs((prev) => {
      const nextUnlocked = !prev.unlocked;
      savePreviewPrefs(nextUnlocked, prev.enforceLock);
      return { ...prev, unlocked: nextUnlocked };
    });
  }, []);

  const toggleEnforcePreviewLock = useCallback(() => {
    setPreviewPrefs((prev) => {
      const nextEnforce = !prev.enforceLock;
      savePreviewPrefs(prev.unlocked, nextEnforce);
      return { ...prev, enforceLock: nextEnforce };
    });
  }, []);

  const clearStatus = useCallback(() => {
    setStatusMessage(null);
  }, []);

  const source: PremiumSource = playOwned
    ? 'play_billing'
    : previewPrefs.unlocked
      ? 'owner_preview_unlock'
      : 'free_preview';

  const isPremiumUnlocked = playOwned || previewPrefs.unlocked || !previewPrefs.enforceLock;

  return {
    isPremiumUnlocked,
    source,
    isPlayBillingAvailable: playBillingAvailable,
    displayPrice,
    isBusy,
    statusMessage,
    enforcePreviewLock: previewPrefs.enforceLock,
    purchaseToken,
    togglePreviewUnlock,
    toggleEnforcePreviewLock,
    initiatePlayPurchase,
    restorePurchases,
    clearStatus,
  };
}
