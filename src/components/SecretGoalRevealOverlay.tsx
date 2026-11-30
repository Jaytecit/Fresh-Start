/**
 * E5.4 / H4 — Secret discovery reveal + confetti.
 */
import { useEffect, useRef } from 'react';
import { ModalSurface } from './ModalSurface';
import confetti from 'canvas-confetti';
import {
  secretGoalById,
  type SecretGoalFlavor,
} from '../secrets/definitions';
import type { SecretGoalDiscovery } from '../secrets/progress';

interface SecretGoalRevealOverlayProps {
  discovery: SecretGoalDiscovery | null;
  savePending?: boolean;
  onDismiss: () => void;
}

function fireConfetti(canvas: HTMLCanvasElement, flavor: SecretGoalFlavor) {
  const burst = confetti.create(canvas, { resize: true, disableForReducedMotion: true });
  const base = { origin: { y: 0.65 } };
  let delayed: number | undefined;
  if (flavor === 'triumph') {
    burst({
      ...base,
      particleCount: 120,
      spread: 72,
      startVelocity: 42,
      colors: ['#fbbf24', '#f59e0b', '#fcd34d', '#ffffff'],
    });
    delayed = window.setTimeout(() => {
      burst({ ...base, particleCount: 60, spread: 100, scalar: 0.9 });
    }, 180);
  } else if (flavor === 'disaster') {
    burst({
      ...base,
      particleCount: 90,
      spread: 55,
      startVelocity: 38,
      colors: ['#ef4444', '#991b1b', '#6b7280', '#374151'],
    });
  } else {
    burst({
      ...base,
      particleCount: 80,
      spread: 65,
      startVelocity: 35,
      colors: ['#a855f7', '#f97316', '#fbbf24', '#94a3b8'],
    });
  }
  return () => { window.clearTimeout(delayed); burst.reset(); };
}

export function SecretGoalRevealOverlay({
  discovery,
  savePending,
  onDismiss,
}: SecretGoalRevealOverlayProps) {
  const def = discovery
    ? secretGoalById(discovery.secretGoalId)
    : undefined;

  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!def || !canvas.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    return fireConfetti(canvas.current, def.flavor);
  }, [def]);

  if (!discovery || !def) return null;

  const flavorLabel =
    def.flavor === 'triumph'
      ? 'Triumph'
      : def.flavor === 'disaster'
        ? 'Disaster'
        : 'Mishap';

  return (
    <ModalSurface className="secret-reveal-backdrop" labelledBy="secret-goal-reveal-title" onDismiss={onDismiss} focusKey={def.id}>
      <div className={`secret-reveal-panel flavor-${def.flavor}`}>
        <button
          type="button"
          className="secret-reveal-dismiss"
          onClick={onDismiss}
          aria-label="Dismiss"
        >
          ×
        </button>
        <p className="secret-reveal-eyebrow">Secret Goal Discovered · {flavorLabel}</p>
        <h2 id="secret-goal-reveal-title">{def.title}</h2>
        <p className="secret-reveal-desc">{def.description}</p>
        {savePending && <p role="status">Collected in this session. Open Trophies to retry saving the cabinet.</p>}
        <p className="secret-reveal-meta muted">
          <span>{discovery.modelName}</span>
          {' · '}
          {discovery.context === 'evolve' ? 'Evolve' : 'Replay'}
          {discovery.generation !== undefined && ` · Gen ${discovery.generation}`}
        </p>
        <button type="button" className="secret-reveal-collect" onClick={onDismiss}>
          Collect Trophy
        </button>
      </div>
      <canvas ref={canvas} className="secret-reveal-confetti" aria-hidden="true" />
    </ModalSurface>
  );
}
