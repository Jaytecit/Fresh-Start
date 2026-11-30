import { useEffect, useState } from 'react';
import { compareWinner, type ComparisonPolicy, type ComparisonResult } from '../sim/compareWinner';
import { ModalSurface } from './ModalSurface';

export function WinnerComparison({ policy, onClose }: { policy: ComparisonPolicy; onClose: () => void }) {
  const [shifts, setShifts] = useState(false);
  const [results, setResults] = useState<ComparisonResult[]>([]);
  const [progress, setProgress] = useState([0, 2]);
  const [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    setResults([]);
    setError('');
    void compareWinner(policy, shifts, abort.signal, (completed, total) => setProgress([completed, total]),
      result => { if (!abort.signal.aborted) setResults(previous => [...previous, result]); })
      .catch(cause => { if (!abort.signal.aborted) setError(String(cause)); });
    return () => abort.abort();
  }, [policy, shifts]);
  const checkpoints = (policy.environment.markers ?? []).filter(m => m.kind === 'checkpoint').length;
  const running = progress[0] !== progress[1] && !error;
  return <ModalSurface className="share-dialog-backdrop" labelledBy="winner-comparison-title" onDismiss={onClose}>
    <div className="share-dialog winner-comparison">
      <h2 id="winner-comparison-title">Compare controllers</h2>
      <p>{policy.design.name} · {policy.environment.name} · {policy.evaluation.episodeSeconds} s at {policy.evaluation.brainHz} Hz</p>
      {policy.environment.obstacles.length > 0 && <label><input type="checkbox" checked={shifts}
        onChange={event => setShifts(event.target.checked)} /> Include obstacle shifts of ±0.25 m and ±0.5 m</label>}
      <p role="status">{running ? `Running comparison · ${progress[0]} of ${progress[1]} complete` :
        error || `Completed ${progress[1]} runs`}</p>
      {!!results.length && <div className="comparison-scroll"><table>
        <thead><tr><th>Course</th><th>Controller</th><th>Distance</th><th>Checkpoints</th><th>Finish gate</th><th>Fitness</th><th>Episode end</th></tr></thead>
        <tbody>{results.map(({ offset, controller, metrics, termination }) => <tr key={offset + controller}>
          <td>{offset === 0 ? 'Original' : `${offset > 0 ? '+' : ''}${offset} m`}</td><th scope="row">{controller}</th>
          <td>{metrics.distance.toFixed(2)} m</td><td>{metrics.checkpointsHit} / {checkpoints}</td>
          <td>{metrics.finished ? `${metrics.finishTime?.toFixed(2)} s` : '—'}</td>
          <td>{metrics.fitness.toFixed(3)}</td><td>{termination} · {metrics.episodeTime.toFixed(2)} s</td>
        </tr>)}</tbody>
      </table></div>}
      <button type="button" onClick={onClose}>{running ? 'Cancel comparison' : 'Close'}</button>
    </div>
  </ModalSurface>;
}
