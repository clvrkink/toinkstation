import { type ReactNode, useLayoutEffect, useRef } from 'react';

interface AutoFitNumberProps {
  children: ReactNode;
  className?: string;
  /** Minimum scale ratio relative to the element's normal CSS font size (default 0.45). */
  minScale?: number;
  /** Re-measure key (e.g. formatted string) when children is a complex node. */
  fitKey?: string | number;
}

/**
 * Automatically shrinks font size when a number is too wide for its container,
 * keeping the full value readable without overflowing or truncating with ellipses.
 */
export function AutoFitNumber({
  children,
  className = '',
  minScale = 0.45,
  fitKey,
}: AutoFitNumberProps) {
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const text = textRef.current;
    if (!container || !text) return;

    const fit = () => {
      const available = container.clientWidth;
      if (available <= 0) return;

      text.style.fontSize = '';
      const naturalWidth = text.getBoundingClientRect().width || text.scrollWidth;
      if (naturalWidth > available && naturalWidth > 0) {
        const scale = Math.max(minScale, (available / naturalWidth) * 0.985);
        text.style.fontSize = `${scale.toFixed(4)}em`;
      }
    };

    fit();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(fit);
      ro.observe(container);
    } else {
      window.addEventListener('resize', fit);
    }

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) fit();
      });
    }

    return () => {
      cancelled = true;
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', fit);
    };
  }, [children, fitKey, minScale]);

  return (
    <span
      ref={containerRef}
      className={`block w-full min-w-0 max-w-full overflow-hidden whitespace-nowrap ${className}`.trim()}
    >
      <span
        ref={textRef}
        className="inline-block whitespace-nowrap align-baseline tabular-nums leading-tight"
      >
        {children}
      </span>
    </span>
  );
}
