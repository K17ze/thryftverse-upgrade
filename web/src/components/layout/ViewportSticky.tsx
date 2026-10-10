'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

interface ViewportStickyProps {
  children: ReactNode;
  top: number;
  className?: string;
  elementRef?: (node: HTMLDivElement | null) => void;
}

export function ViewportSticky({
  children,
  top,
  className,
  elementRef,
}: ViewportStickyProps) {
  const localRef = useRef<HTMLDivElement | null>(null);
  const [fits, setFits] = useState(false);
  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      localRef.current = node;
      elementRef?.(node);
    },
    [elementRef],
  );

  useEffect(() => {
    const node = localRef.current;
    if (!node) return;
    const measure = () =>
      setFits(node.offsetHeight + top + 16 <= window.innerHeight);
    measure();
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    observer?.observe(node);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [top]);

  return (
    <div
      ref={setRefs}
      className={`${className ?? ''}${fits ? ' lg:sticky' : ''}`}
      style={{ top }}
    >
      {children}
    </div>
  );
}
