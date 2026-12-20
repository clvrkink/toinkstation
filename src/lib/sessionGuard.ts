import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiAuthError, isApiNetworkOrLagError } from './apiClient';
import type { ConnectionGuardSettings } from '../types/toink';

export const DEFAULT_GUARD_SETTINGS: ConnectionGuardSettings = {
  detectLag: true,
  detectLogout: true,
  idleAutoLogoutMinutes: 0,
};

export type ConnectionHealth = 'online' | 'lag' | 'offline';

export interface ConnectionStatusInfo {
  health: ConnectionHealth;
  latencyMs: number | null;
  lastCheckedAt: number | null;
  message: string;
}

export function normalizeGuardSettings(
  raw?: Partial<ConnectionGuardSettings> | null
): ConnectionGuardSettings {
  return {
    detectLag: raw?.detectLag !== false,
    detectLogout: raw?.detectLogout !== false,
    idleAutoLogoutMinutes:
      typeof raw?.idleAutoLogoutMinutes === 'number' && raw.idleAutoLogoutMinutes >= 0
        ? raw.idleAutoLogoutMinutes
        : 0,
  };
}

export function loadStoredGuardSettings(storageKey: string): ConnectionGuardSettings {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return DEFAULT_GUARD_SETTINGS;
    return normalizeGuardSettings(JSON.parse(raw) as Partial<ConnectionGuardSettings>);
  } catch {
    return DEFAULT_GUARD_SETTINGS;
  }
}

export function saveStoredGuardSettings(
  storageKey: string,
  settings: ConnectionGuardSettings
) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(normalizeGuardSettings(settings)));
  } catch {
    // Ignore storage quota errors
  }
}

interface UseConnectionGuardOptions {
  enabled: boolean;
  settings: ConnectionGuardSettings;
  checkServer: () => Promise<void>;
  onForceLogout: (reason: string) => void;
  onRecovered?: () => void;
}

export function useConnectionGuard({
  enabled,
  settings,
  checkServer,
  onForceLogout,
  onRecovered,
}: UseConnectionGuardOptions) {
  const [status, setStatus] = useState<ConnectionStatusInfo>(() => ({
    health: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online',
    latencyMs: null,
    lastCheckedAt: null,
    message: '',
  }));
  const [checking, setChecking] = useState(false);

  const lastActivityRef = useRef<number>(Date.now());
  const prevHealthRef = useRef<ConnectionHealth>(status.health);
  const checkInFlightRef = useRef(false);

  const checkServerRef = useRef(checkServer);
  checkServerRef.current = checkServer;
  const onForceLogoutRef = useRef(onForceLogout);
  onForceLogoutRef.current = onForceLogout;
  const onRecoveredRef = useRef(onRecovered);
  onRecoveredRef.current = onRecovered;

  const updateHealth = useCallback((next: ConnectionStatusInfo) => {
    const prev = prevHealthRef.current;
    prevHealthRef.current = next.health;
    setStatus(next);
    if ((prev === 'offline' || prev === 'lag') && next.health === 'online') {
      onRecoveredRef.current?.();
    }
  }, []);

  const runHealthCheck = useCallback(async () => {
    if (!enabled || checkInFlightRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      updateHealth({
        health: 'offline',
        latencyMs: null,
        lastCheckedAt: Date.now(),
        message: 'Internet disconnected — waiting to reconnect.',
      });
      return;
    }

    checkInFlightRef.current = true;
    setChecking(true);
    const started = performance.now();
    try {
      await checkServerRef.current();
      const elapsed = Math.round(performance.now() - started);
      if (settings.detectLag && elapsed > 3500) {
        updateHealth({
          health: 'lag',
          latencyMs: elapsed,
          lastCheckedAt: Date.now(),
          message: `Slow network detected (${(elapsed / 1000).toFixed(1)}s response).`,
        });
      } else {
        updateHealth({
          health: 'online',
          latencyMs: elapsed,
          lastCheckedAt: Date.now(),
          message: '',
        });
      }
    } catch (err) {
      if (settings.detectLogout && isApiAuthError(err)) {
        onForceLogoutRef.current(
          'System logged you out because your session expired or was reset on the server. Please sign in again.'
        );
      } else if (settings.detectLag && isApiNetworkOrLagError(err)) {
        const offlineNow = typeof navigator !== 'undefined' && !navigator.onLine;
        updateHealth({
          health: offlineNow ? 'offline' : 'lag',
          latencyMs: null,
          lastCheckedAt: Date.now(),
          message:
            err instanceof Error
              ? err.message
              : 'Connection lagged out or server unreachable.',
        });
      }
    } finally {
      checkInFlightRef.current = false;
      setChecking(false);
    }
  }, [enabled, settings.detectLag, settings.detectLogout, updateHealth]);

  const reportApiError = useCallback(
    (err: unknown): boolean => {
      if (settings.detectLogout && isApiAuthError(err)) {
        onForceLogoutRef.current(
          'System logged you out because your session expired or was invalidated. Please sign in again.'
        );
        return true;
      }
      if (settings.detectLag && isApiNetworkOrLagError(err)) {
        const offlineNow = typeof navigator !== 'undefined' && !navigator.onLine;
        updateHealth({
          health: offlineNow ? 'offline' : 'lag',
          latencyMs: null,
          lastCheckedAt: Date.now(),
          message:
            err instanceof Error
              ? err.message
              : 'Connection lagged out. Changes will retry automatically.',
        });
        return true;
      }
      return false;
    },
    [settings.detectLag, settings.detectLogout, updateHealth]
  );

  // Track browser online / offline & tab visibility
  useEffect(() => {
    if (!enabled) return;

    const handleOffline = () => {
      if (!settings.detectLag) return;
      updateHealth({
        health: 'offline',
        latencyMs: null,
        lastCheckedAt: Date.now(),
        message: 'Internet disconnected — waiting to reconnect.',
      });
    };

    const handleOnline = () => {
      void runHealthCheck();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runHealthCheck();
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [enabled, settings.detectLag, runHealthCheck, updateHealth]);

  // Periodic heartbeat for lag + system logout detection
  useEffect(() => {
    if (!enabled) return;
    if (!settings.detectLag && !settings.detectLogout) return;

    void runHealthCheck();
    const intervalId = window.setInterval(() => {
      void runHealthCheck();
    }, 15000);

    return () => window.clearInterval(intervalId);
  }, [enabled, settings.detectLag, settings.detectLogout, runHealthCheck]);

  // Inactivity auto-logout watchdog
  useEffect(() => {
    if (!enabled) return;
    lastActivityRef.current = Date.now();
    if (!settings.idleAutoLogoutMinutes || settings.idleAutoLogoutMinutes <= 0) return;

    const touch = () => {
      lastActivityRef.current = Date.now();
    };
    const events: (keyof WindowEventMap)[] = [
      'pointerdown',
      'keydown',
      'touchstart',
      'scroll',
    ];
    events.forEach((evt) => window.addEventListener(evt, touch, { passive: true }));

    const limitMs = settings.idleAutoLogoutMinutes * 60 * 1000;
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= limitMs) {
        onForceLogoutRef.current(
          `System logged you out automatically after ${settings.idleAutoLogoutMinutes} minutes of inactivity.`
        );
      }
    }, 10000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, touch));
      window.clearInterval(timer);
    };
  }, [enabled, settings.idleAutoLogoutMinutes]);

  return {
    status,
    checking,
    runHealthCheck,
    reportApiError,
  };
}
