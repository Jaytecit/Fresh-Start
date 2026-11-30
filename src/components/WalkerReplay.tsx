import { useEffect, useRef, useState } from 'react';
import { loadPipit, pipitModelURL } from '../library/pipitExperiment';
import { applyCourseCurriculumStage, courseCurriculumFromAuthored } from '../env/courseCurriculum';
import { SimCanvas } from '../sim/SimCanvas';
import type { Simulation } from '../sim/simulation';
import { trackWalkerGait, WALKER_LESSON_SECONDS } from '../sim/walkerGait';
import { openSandbox } from '../sim/openSandbox';

type Model = Awaited<ReturnType<typeof loadPipit>>;
type Playback = 'Ready' | 'Walking' | 'Paused' | 'Finished' | 'Time limit' | 'Fell';

export function WalkerReplay() {
  const [model, setModel] = useState<Model | null>(null);
  const [error, setError] = useState('');
  const [lesson, setLesson] = useState('full');
  const [trained, setTrained] = useState(true);
  const [run, setRun] = useState(0);
  const [sim, setSim] = useState<Simulation | null>(null);
  const [playback, setPlayback] = useState<Playback>('Ready');
  const [stats, setStats] = useState({ time: 0, distance: 0, checkpoints: 0, lifts: 0, gateTime: null as number | null });
  const lastPaint = useRef(-1);
  const course = model?.environment;
  const stages = course?.curriculum?.stages ?? [];

  useEffect(() => {
    const abort = new AbortController();
    loadPipit(abort.signal).then(setModel)
      .catch(e => { if (!abort.signal.aborted) setError(String(e)); });
    return () => abort.abort();
  }, []);

  useEffect(() => {
    if (!model || !course) return;
    let cancelled = false;
    let current: Simulation | undefined;
    setSim(null);
    setPlayback('Ready');
    setStats({ time: 0, distance: 0, checkpoints: 0, lifts: 0, gateTime: null });
    lastPaint.current = -1;
    // A fresh world gives replay the same initial solver state as training.
    const curriculum = courseCurriculumFromAuthored(course);
    const index = curriculum?.stages.findIndex(s => s.id === lesson) ?? -1;
    const environment = curriculum && index >= 0 ? applyCourseCurriculumStage(curriculum, index) : course;
    void openSandbox({ ...model, environment, brain: { shape: model.shape,
      weights: trained ? model.weights : new Float32Array(model.shape.weightCount) } }).then(next => {
      if (cancelled) { next.world?.free(); return; }
      current = next;
      const tick = trackWalkerGait(next.creature!, environment, next.getEnvObstacles()?.visuals,
        WALKER_LESSON_SECONDS[index] ?? WALKER_LESSON_SECONDS[3]);
      next.onFixedStep = () => {
        const result = tick(next.time);
        if (!result.done && next.time - lastPaint.current < 0.1) return;
        lastPaint.current = next.time;
        setStats({ time: result.time, distance: result.distance, checkpoints: result.checkpoints,
          lifts: result.lifts.reduce((a, b) => a + b, 0), gateTime: result.gateTime });
        if (result.done) {
          next.running = false;
          setPlayback(result.completed ? 'Finished' : result.fell ? 'Fell' : 'Time limit');
        }
      };
      next.running = false;
      setSim(next);
    }).catch(e => { if (!cancelled) setError(String(e)); });
    return () => {
      cancelled = true;
      if (current) {
        current.running = false;
        current.world?.free();
        current.world = null;
      }
    };
  }, [course, lesson, model, run, trained]);

  const done = playback === 'Finished' || playback === 'Time limit' || playback === 'Fell';
  return <main className="walker-replay">
    <header><a href="./">Solemn Sandbox</a><a href={pipitModelURL} download="Pipit.json">Download trained model</a></header>
    <h1>Pipit proving ground</h1>
    <p>A two-legged walker with a muscle at each hip and knee. Watch its learned gait or compare it with the same body at rest.</p>
    <div className="walker-controls">
      <label>Course <select value={lesson} onChange={e => setLesson(e.target.value)}>
        <option value="full">Full obstacle course</option>
        {stages.slice(0, -1).map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
      </select></label>
      <label>Controller <select value={trained ? 'trained' : 'neutral'} onChange={e => setTrained(e.target.value === 'trained')}>
        <option value="trained">Trained</option><option value="neutral">Zero drive</option>
      </select></label>
    </div>
    <div className="walker-viewport">{sim && <SimCanvas simulation={sim} />}
      {error && <p role="alert">{error}</p>}
    </div>
    <div className="walker-controls">
      <button type="button" disabled={!sim || done} onClick={() => {
        if (sim) { sim.running = !sim.running; setPlayback(sim.running ? 'Walking' : 'Paused'); }
      }}>{playback === 'Walking' ? 'Pause' : playback === 'Paused' ? 'Resume' : 'Walk'}</button>
      <button type="button" disabled={!sim} onClick={() => setRun(n => n + 1)}>Reset</button>
      <strong role="status">{playback}</strong>
      <span>{stats.time.toFixed(1)} s</span><span>{stats.distance.toFixed(1)} m</span>
      {stats.gateTime !== null && <span>Finish gate at {stats.gateTime.toFixed(2)} s</span>}
      {playback === 'Finished' && <span>Two-foot crossing at {stats.time.toFixed(3)} s</span>}
      <span>{stats.checkpoints} checkpoints</span><span>{stats.lifts} foot lifts</span>
    </div>
    <p className="muted">The full course adds a curb, incline and steps after the flat approach.</p>
    <a href="?workshop=pipit">Open Pipit in the sandbox to edit or train →</a>
  </main>;
}
