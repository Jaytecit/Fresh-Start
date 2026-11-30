import {
  cloneElement,
  isValidElement,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useHoverHelpEnabled } from '../help/HoverHelpContext';

interface Props {
  tip: string;
  children: ReactNode;
  /** Optional wider max width for longer tips. */
  wide?: boolean;
}

/**
 * Newcomer hover/focus help. Silent when hover help is off.
 */
export function HelpTip({ tip, children, wide }: Props) {
  const enabled = useHoverHelpEnabled();
  const tipId = useId();
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const open = enabled && (hovered || keyboardFocus);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const anchor = wrapRef.current;
    const bubble = bubbleRef.current;
    if (!open || !anchor || !bubble) return;
    const position = () => {
      const { left, top, bottom } = anchor.getBoundingClientRect();
      const { clientWidth, clientHeight } = document.documentElement;
      const gap = 6;
      bubble.style.left = `${Math.max(gap, Math.min(left, clientWidth - bubble.offsetWidth - gap))}px`;
      const spaceBelow = clientHeight - bottom;
      const above = spaceBelow < bubble.offsetHeight + gap && top > spaceBelow;
      bubble.style.top = `${above ? Math.max(gap, top - bubble.offsetHeight - gap) : bottom + gap}px`;
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      bubble.style.removeProperty('left');
      bubble.style.removeProperty('top');
    };
  }, [open, tip, wide]);

  if (!enabled) {
    return <>{children}</>;
  }

  const style: CSSProperties | undefined = wide
    ? { maxWidth: '18rem' }
    : undefined;

  return (
    <span
      ref={wrapRef}
      className="help-tip"
      onPointerEnter={e => setHovered(e.pointerType !== 'touch')}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={e => setKeyboardFocus(e.target.matches(':focus-visible'))}
      onBlurCapture={(e) => {
        if (!wrapRef.current?.contains(e.relatedTarget as Node)) {
          setKeyboardFocus(false);
        }
      }}
    >
      {isValidElement<{ 'aria-describedby'?: string }>(children)
        ? cloneElement(children, { 'aria-describedby': [children.props['aria-describedby'], tipId].filter(Boolean).join(' ') })
        : children}
        <span
          ref={bubbleRef}
          role="tooltip"
          id={tipId}
          className={open ? "help-tip-bubble" : "studio-sr"}
          style={style}
        >
          {tip}
        </span>
    </span>
  );
}
