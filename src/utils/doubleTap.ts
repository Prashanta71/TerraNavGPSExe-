import type React from 'react';

export interface TapTracker {
  lastId: string | null;
  lastTimeMs: number;
}

export function createTapTracker(): TapTracker {
  return { lastId: null, lastTimeMs: 0 };
}

/**
 * Returns true if the same featureId is tapped/clicked twice within thresholdMs.
 * Used alongside native dblclick handlers so touchscreens and mice both trigger reliably.
 */
export function checkDoubleTap(
  tracker: TapTracker,
  featureId: string,
  thresholdMs = 400
): boolean {
  const now = Date.now();
  const isDouble =
    tracker.lastId === featureId && now - tracker.lastTimeMs <= thresholdMs;
  if (isDouble) {
    tracker.lastId = null;
    tracker.lastTimeMs = 0;
    return true;
  }
  tracker.lastId = featureId;
  tracker.lastTimeMs = now;
  return false;
}

export const DEFAULT_LONG_PRESS_MS = 480;
export const LONG_PRESS_MOVE_TOLERANCE_PX = 12;
export const LONG_PRESS_CLICK_SUPPRESS_MS = 750;

export function getEventClientCoords(
  ev: unknown
): { x: number; y: number } | null {
  if (!ev || typeof ev !== 'object') return null;
  const obj = ev as {
    clientX?: unknown;
    clientY?: unknown;
    touches?: ArrayLike<{ clientX: number; clientY: number }>;
    changedTouches?: ArrayLike<{ clientX: number; clientY: number }>;
  };
  if (obj.touches && obj.touches.length > 0) {
    return { x: obj.touches[0].clientX, y: obj.touches[0].clientY };
  }
  if (obj.changedTouches && obj.changedTouches.length > 0) {
    return { x: obj.changedTouches[0].clientX, y: obj.changedTouches[0].clientY };
  }
  if (typeof obj.clientX === 'number' && typeof obj.clientY === 'number') {
    return { x: obj.clientX, y: obj.clientY };
  }
  return null;
}

export function isTouchLikeEvent(ev: unknown): boolean {
  if (!ev || typeof ev !== 'object') return false;
  const obj = ev as {
    pointerType?: unknown;
    type?: unknown;
    touches?: unknown;
    changedTouches?: unknown;
  };
  if (obj.pointerType === 'touch' || obj.pointerType === 'pen') return true;
  if (typeof obj.type === 'string' && obj.type.startsWith('touch')) return true;
  if ('touches' in obj || 'changedTouches' in obj) return true;
  return false;
}

export function triggerHapticFeedback(ms = 15): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore unsupported or restricted vibration environments
  }
}

export interface LongPressCoordinator {
  cancelActive: () => void;
  registerCancel: (cancelFn: () => void) => () => void;
}

export function createLongPressCoordinator(): LongPressCoordinator {
  const activeCancels = new Set<() => void>();
  return {
    cancelActive: () => {
      activeCancels.forEach((fn) => {
        try {
          fn();
        } catch {
          // Ignore callback errors during cancellation
        }
      });
    },
    registerCancel: (cancelFn: () => void) => {
      activeCancels.add(cancelFn);
      return () => {
        activeCancels.delete(cancelFn);
      };
    },
  };
}

export interface DomLongPressOptions {
  onLongPress: () => void;
  delayMs?: number;
  tolerancePx?: number;
  suppressClickUntilRef?: { current: number };
  coordinator?: LongPressCoordinator;
  stopPropagation?: boolean;
}

/**
 * Attaches mobile-reliable long-press detection to any DOM or SVG element (Leaflet layers,
 * markers, SVG paths). Handles PointerEvents (or TouchEvents fallback), suppresses native
 * OS touch callouts/context menus, and cancels automatically on finger drift or map pan/zoom.
 */
export function attachDomLongPress(
  el: Element,
  {
    onLongPress,
    delayMs = DEFAULT_LONG_PRESS_MS,
    tolerancePx = LONG_PRESS_MOVE_TOLERANCE_PX,
    suppressClickUntilRef,
    coordinator,
    stopPropagation = false,
  }: DomLongPressOptions
): () => void {
  let timerId: number | null = null;
  let startCoords: { x: number; y: number } | null = null;
  let activePointerId: number | null = null;
  let localSuppressUntilMs = 0;

  if (el instanceof HTMLElement || el instanceof SVGElement) {
    const styleObj = el.style as CSSStyleDeclaration & { webkitTouchCallout?: string };
    styleObj.userSelect = 'none';
    styleObj.webkitUserSelect = 'none';
    styleObj.webkitTouchCallout = 'none';
  }

  const cancel = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    startCoords = null;
    activePointerId = null;
  };

  const unregisterCoord = coordinator ? coordinator.registerCancel(cancel) : null;

  const startHold = (coords: { x: number; y: number } | null, pointerId: number | null) => {
    cancel();
    startCoords = coords;
    activePointerId = pointerId;
    timerId = window.setTimeout(() => {
      timerId = null;
      startCoords = null;
      activePointerId = null;
      const until = Date.now() + LONG_PRESS_CLICK_SUPPRESS_MS;
      localSuppressUntilMs = until;
      if (suppressClickUntilRef) {
        suppressClickUntilRef.current = until;
      }
      triggerHapticFeedback();
      onLongPress();
    }, delayMs);
  };

  const moveHold = (coords: { x: number; y: number } | null, pointerId: number | null) => {
    if (timerId === null) return;
    if (activePointerId !== null && pointerId !== null && pointerId !== activePointerId) {
      return;
    }
    if (startCoords && coords) {
      if (Math.hypot(coords.x - startCoords.x, coords.y - startCoords.y) > tolerancePx) {
        cancel();
      }
    }
  };

  const supportsPointer = typeof window !== 'undefined' && 'PointerEvent' in window;

  const handlePointerDown = (e: Event) => {
    const pe = e as PointerEvent;
    if (pe.pointerType === 'mouse' && pe.button !== 0) return;
    if (stopPropagation) pe.stopPropagation();
    startHold({ x: pe.clientX, y: pe.clientY }, pe.pointerId);
  };

  const handlePointerMove = (e: Event) => {
    const pe = e as PointerEvent;
    moveHold({ x: pe.clientX, y: pe.clientY }, pe.pointerId);
  };

  const handlePointerEnd = (e: Event) => {
    const pe = e as PointerEvent;
    if (activePointerId !== null && pe.pointerId !== activePointerId) return;
    cancel();
  };

  const handleTouchStart = (e: Event) => {
    const te = e as TouchEvent;
    if (te.touches.length > 1) {
      cancel();
      return;
    }
    if (stopPropagation) te.stopPropagation();
    startHold(getEventClientCoords(te), null);
  };

  const handleTouchMove = (e: Event) => {
    const te = e as TouchEvent;
    if (te.touches.length > 1) {
      cancel();
      return;
    }
    moveHold(getEventClientCoords(te), null);
  };

  const handleTouchEnd = () => {
    cancel();
  };

  const handleContextMenu = (e: Event) => {
    const isSuppressed =
      Date.now() < localSuppressUntilMs ||
      (suppressClickUntilRef ? Date.now() < suppressClickUntilRef.current : false);
    if (isSuppressed || isTouchLikeEvent(e)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  if (supportsPointer) {
    el.addEventListener('pointerdown', handlePointerDown);
    el.addEventListener('pointermove', handlePointerMove);
    el.addEventListener('pointerup', handlePointerEnd);
    el.addEventListener('pointercancel', handlePointerEnd);
  } else {
    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: true });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    el.addEventListener('touchcancel', handleTouchEnd, { passive: true });
  }
  el.addEventListener('contextmenu', handleContextMenu);

  return () => {
    cancel();
    unregisterCoord?.();
    if (supportsPointer) {
      el.removeEventListener('pointerdown', handlePointerDown);
      el.removeEventListener('pointermove', handlePointerMove);
      el.removeEventListener('pointerup', handlePointerEnd);
      el.removeEventListener('pointercancel', handlePointerEnd);
    } else {
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchEnd);
    }
    el.removeEventListener('contextmenu', handleContextMenu);
  };
}

export interface LongPressTracker {
  timerId: number | null;
  startX: number;
  startY: number;
  pointerId: number | null;
  triggeredUntilMs: number;
}

export function createLongPressTracker(): LongPressTracker {
  return {
    timerId: null,
    startX: 0,
    startY: 0,
    pointerId: null,
    triggeredUntilMs: 0,
  };
}

export function cancelLongPress(tracker: LongPressTracker): void {
  if (tracker.timerId !== null) {
    window.clearTimeout(tracker.timerId);
    tracker.timerId = null;
  }
  tracker.pointerId = null;
}

export function shouldSuppressClickAfterLongPress(tracker: LongPressTracker): boolean {
  return Date.now() < tracker.triggeredUntilMs;
}

export interface ReactLongPressOptions {
  ignoreInteractiveChildren?: boolean;
  delayMs?: number;
  tolerancePx?: number;
  stopPropagation?: boolean;
}

export function bindLongPressProps<T extends Element = HTMLElement>(
  tracker: LongPressTracker,
  onTrigger: () => void,
  options: ReactLongPressOptions = {}
) {
  const {
    ignoreInteractiveChildren = false,
    delayMs = DEFAULT_LONG_PRESS_MS,
    tolerancePx = LONG_PRESS_MOVE_TOLERANCE_PX,
    stopPropagation = false,
  } = options;

  return {
    onPointerDown: (e: React.PointerEvent<T>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (ignoreInteractiveChildren) {
        const target = e.target as Element | null;
        if (target?.closest('button,input,select,textarea,a')) return;
      }
      if (stopPropagation) e.stopPropagation();
      cancelLongPress(tracker);
      tracker.startX = e.clientX;
      tracker.startY = e.clientY;
      tracker.pointerId = e.pointerId;
      tracker.timerId = window.setTimeout(() => {
        tracker.timerId = null;
        tracker.pointerId = null;
        tracker.triggeredUntilMs = Date.now() + LONG_PRESS_CLICK_SUPPRESS_MS;
        triggerHapticFeedback();
        onTrigger();
      }, delayMs);
    },
    onPointerMove: (e: React.PointerEvent<T>) => {
      if (tracker.timerId === null) return;
      if (tracker.pointerId !== null && e.pointerId !== tracker.pointerId) return;
      if (Math.hypot(e.clientX - tracker.startX, e.clientY - tracker.startY) > tolerancePx) {
        cancelLongPress(tracker);
      }
    },
    onPointerUp: (e: React.PointerEvent<T>) => {
      if (tracker.pointerId !== null && e.pointerId !== tracker.pointerId) return;
      cancelLongPress(tracker);
    },
    onPointerCancel: () => {
      cancelLongPress(tracker);
    },
    onContextMenu: (e: React.MouseEvent<T>) => {
      if (shouldSuppressClickAfterLongPress(tracker) || isTouchLikeEvent(e.nativeEvent)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
  };
}
