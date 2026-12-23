import { useCallback, useEffect, useRef, useState } from 'react';
import type { GpsTelemetry } from '../types/gis';

const INITIAL_TELEMETRY: GpsTelemetry = {
  latitude: null,
  longitude: null,
  altitude: null,
  accuracy: null,
  altitudeAccuracy: null,
  speed: null,
  heading: null,
  compassHeading: null,
  satellitesAvailable: false,
  satelliteCount: null,
  timestamp: null,
  status: 'acquiring',
  errorMessage: null,
};

export function useGeolocation() {
  const [telemetry, setTelemetry] = useState<GpsTelemetry>(INITIAL_TELEMETRY);
  const manualModeRef = useRef(false);
  const watchIdRef = useRef<number | null>(null);

  const stopWatch = useCallback(() => {
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const startWatch = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setTelemetry((prev) => ({
        ...prev,
        status: 'unavailable',
        errorMessage: 'Geolocation API is not supported by this browser/device.',
      }));
      return;
    }

    stopWatch();
    manualModeRef.current = false;
    setTelemetry((prev) => ({
      ...prev,
      status: prev.latitude !== null ? 'active' : 'acquiring',
      errorMessage: null,
    }));

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        if (manualModeRef.current) return;
        const {
          latitude,
          longitude,
          altitude,
          accuracy,
          altitudeAccuracy,
          speed,
          heading,
        } = pos.coords;
        setTelemetry((prev) => ({
          ...prev,
          latitude,
          longitude,
          altitude: altitude ?? null,
          accuracy: accuracy ?? null,
          altitudeAccuracy: altitudeAccuracy ?? null,
          speed: speed !== null && !Number.isNaN(speed) ? speed : null,
          heading: heading !== null && !Number.isNaN(heading) ? heading : null,
          timestamp: pos.timestamp,
          status: 'active',
          errorMessage: null,
        }));
      },
      (err) => {
        if (manualModeRef.current) return;
        let status: GpsTelemetry['status'] = 'unavailable';
        let message = err.message || 'Unable to acquire GPS signal.';
        if (err.code === err.PERMISSION_DENIED) {
          status = 'denied';
          message =
            'Location permission denied. Enable browser location access or switch to Manual Coordinate Entry.';
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          status = 'unavailable';
          message =
            'GPS position unavailable on this device. Check GPS hardware or use Manual Coordinate Entry.';
        } else if (err.code === err.TIMEOUT) {
          status = 'acquiring';
          message = 'GPS fix timed out while acquiring high-accuracy signal. Retrying...';
        }
        setTelemetry((prev) => ({
          ...prev,
          status,
          errorMessage: message,
        }));
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000,
      }
    );
  }, [stopWatch]);

  useEffect(() => {
    startWatch();
    return () => stopWatch();
  }, [startWatch, stopWatch]);

  // Real device compass orientation (when hardware magnetometer is exposed)
  useEffect(() => {
    const handleOrientation = (event: DeviceOrientationEvent) => {
      const webkitHeading = (event as DeviceOrientationEvent & { webkitCompassHeading?: number })
        .webkitCompassHeading;
      let heading: number | null = null;
      if (typeof webkitHeading === 'number' && !Number.isNaN(webkitHeading)) {
        heading = webkitHeading;
      } else if (event.absolute && typeof event.alpha === 'number') {
        heading = (360 - event.alpha) % 360;
      }
      if (heading !== null) {
        setTelemetry((prev) => ({ ...prev, compassHeading: heading }));
      }
    };

    window.addEventListener('deviceorientationabsolute', handleOrientation as EventListener);
    window.addEventListener('deviceorientation', handleOrientation);
    return () => {
      window.removeEventListener('deviceorientationabsolute', handleOrientation as EventListener);
      window.removeEventListener('deviceorientation', handleOrientation);
    };
  }, []);

  const setManualPosition = useCallback(
    (latitude: number, longitude: number, altitude: number | null = null) => {
      manualModeRef.current = true;
      stopWatch();
      setTelemetry((prev) => ({
        ...prev,
        latitude,
        longitude,
        altitude,
        accuracy: null,
        altitudeAccuracy: null,
        speed: null,
        heading: null,
        timestamp: Date.now(),
        status: 'manual',
        errorMessage: null,
      }));
    },
    [stopWatch]
  );

  const setSimulatedPosition = useCallback(
    (
      latitude: number,
      longitude: number,
      options?: { speed?: number | null; heading?: number | null; altitude?: number | null }
    ) => {
      manualModeRef.current = true;
      stopWatch();
      setTelemetry((prev) => ({
        ...prev,
        latitude,
        longitude,
        altitude: options?.altitude ?? prev.altitude ?? null,
        accuracy: 3,
        altitudeAccuracy: null,
        speed: options?.speed ?? null,
        heading: options?.heading ?? null,
        timestamp: Date.now(),
        status: 'manual',
        errorMessage: null,
      }));
    },
    [stopWatch]
  );

  const resumeLiveGps = useCallback(() => {
    manualModeRef.current = false;
    startWatch();
  }, [startWatch]);

  return {
    telemetry,
    requestFix: startWatch,
    setManualPosition,
    setSimulatedPosition,
    resumeLiveGps,
  };
}
