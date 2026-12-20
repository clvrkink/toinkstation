import { useEffect, useRef, useState } from 'react';
import { AutoFitNumber } from '../components/AutoFitNumber';
import { formatNum } from '../lib/toinkEngine';

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
  className?: string;
  autoFit?: boolean;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function AnimatedNumber({
  value,
  decimals = 2,
  prefix = '',
  suffix = '',
  durationMs = 460,
  className = '',
  autoFit = false,
}: AnimatedNumberProps) {
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [displayValue, setDisplayValue] = useState<number>(() =>
    prefersReducedMotion() ? safeTarget : 0
  );
  const [tickActive, setTickActive] = useState<boolean>(() => !prefersReducedMotion());
  const prevTargetRef = useRef<number>(prefersReducedMotion() ? safeTarget : 0);
  const currentShownRef = useRef<number>(prefersReducedMotion() ? safeTarget : 0);

  useEffect(() => {
    if (prefersReducedMotion()) {
      prevTargetRef.current = safeTarget;
      currentShownRef.current = safeTarget;
      setDisplayValue(safeTarget);
      setTickActive(false);
      return;
    }

    const from = currentShownRef.current;
    const to = safeTarget;
    prevTargetRef.current = to;

    if (Math.abs(to - from) < 1e-6) {
      setDisplayValue(to);
      return;
    }

    setTickActive(true);
    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = from + (to - from) * eased;
      currentShownRef.current = next;
      setDisplayValue(progress >= 1 ? to : next);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        currentShownRef.current = to;
      }
    };

    rafId = window.requestAnimationFrame(step);
    const popTimer = window.setTimeout(() => setTickActive(false), Math.max(durationMs, 380));

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(popTimer);
    };
  }, [safeTarget, durationMs]);

  const formatted = `${prefix}${formatNum(displayValue, decimals)}${suffix}`;

  if (autoFit) {
    return (
      <AutoFitNumber
        fitKey={formatted}
        className={`station-num-widget tabular-nums ${tickActive ? 'station-num-pop' : ''} ${className}`.trim()}
      >
        {formatted}
      </AutoFitNumber>
    );
  }

  return (
    <span
      className={`station-num-widget tabular-nums ${tickActive ? 'station-num-pop' : ''} ${className}`.trim()}
    >
      {formatted}
    </span>
  );
}

export function AnimatedNumericString({
  val,
  className = '',
}: {
  val: string;
  className?: string;
}) {
  const cleaned = val.replace(/,/g, '').trim();
  const parsed = Number(cleaned);
  if (!cleaned || Number.isNaN(parsed)) {
    return <span className={className}>{val}</span>;
  }
  const dotIdx = cleaned.indexOf('.');
  const decimals = dotIdx >= 0 ? cleaned.length - dotIdx - 1 : 0;
  return <AnimatedNumber value={parsed} decimals={decimals} className={className} />;
}
