import { useId, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { screenToWorld, worldToScreen, type Camera } from '../sim/Camera';

export type EditPointer = Pick<PointerEvent, 'clientX' | 'clientY' | 'button' | 'altKey' | 'shiftKey'>;
type Point = { x: number; y: number };
function touchReleasePoint(event: PointerEvent<HTMLCanvasElement>, last: EditPointer): EditPointer {
  if (event.clientX !== 0 || event.clientY !== 0) return event;
  const {left, top, right, bottom} = event.currentTarget.getBoundingClientRect();
  const inside = (x: number, y: number) => x >= left && x < right && y >= top && y < bottom;
  if (inside(0, 0) || !inside(last.clientX, last.clientY)) return event;
  // A touch release can omit its position. Keep the final contact sample and the release button.
  return {clientX: last.clientX, clientY: last.clientY, button: event.button, altKey: event.altKey, shiftKey: event.shiftKey};
}
type Props = {
  label: string;
  canvas: RefObject<HTMLCanvasElement | null>;
  camera: RefObject<Camera>;
  grid: number;
  maxZoom: number;
  minZoom: number;
  twoStep: boolean;
  down: (p: EditPointer) => void;
  move: (p: EditPointer) => void;
  up: (p: EditPointer) => void;
  cancel: () => void;
};

/** Mouse edits stream immediately. A touch edit commits on release, so a second
 * finger can always turn the gesture into a camera move without placing a part. */
export function EditorSurface({label, canvas, camera, grid, maxZoom, minZoom, twoStep, down, move, up, cancel}: Props) {
  const [pan, setPan] = useState(false);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [linking, setLinking] = useState(false);
  const [trail, setTrail] = useState<{start: Point; end: Point} | null>(null);
  const session = useRef({ touches: new Map<number, Point>(), path: [] as EditPointer[], cameraGesture: false });
  const pointerPan = useRef<Point | null>(null);
  const help = useId();
  const bounds = () => canvas.current!.getBoundingClientRect();
  const clampZoom = (value: number) => Math.min(maxZoom, Math.max(Math.min(minZoom, camera.current.zoom), value));
  const zoom = (factor: number) => { camera.current.zoom = clampZoom(camera.current.zoom * factor); setCursor(null); };
  const panBy = (dx: number, dy: number) => { camera.current.x -= dx / camera.current.zoom; camera.current.y += dy / camera.current.zoom; };
  const screenPoint = (p: Point) => {
    const r = bounds();
    return {x: p.x - r.left, y: p.y - r.top};
  };
  const start = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.focus({preventScroll: true});
    e.currentTarget.setPointerCapture(e.pointerId);
    setCursor(null);
    if (linking) { cancel(); setLinking(false); }
    const point = {x: e.clientX, y: e.clientY};
    if (e.pointerType !== 'touch') {
      if (pan && e.button === 0) pointerPan.current = point; else down(e);
      return;
    }
    const state = session.current;
    state.touches.set(e.pointerId, point);
    if (state.touches.size === 1) {
      state.path = [e]; state.cameraGesture = pan;
    } else {
      state.cameraGesture = true; state.path = []; setTrail(null);
    }
  };
  const drag = (e: PointerEvent<HTMLCanvasElement>) => {
    const point = {x: e.clientX, y: e.clientY};
    if (e.pointerType !== 'touch') {
      if (pointerPan.current) {
        panBy(point.x - pointerPan.current.x, point.y - pointerPan.current.y); pointerPan.current = point;
      } else move(e);
      return;
    }
    const state = session.current;
    const last = state.touches.get(e.pointerId);
    if (!last) return;
    const other = [...state.touches.entries()].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const oldCenter = screenPoint({x: (other.x + last.x)/2, y: (other.y + last.y)/2});
      const newCenter = screenPoint({x: (other.x + point.x)/2, y: (other.y + point.y)/2});
      const r = bounds();
      const oldWorld = screenToWorld(camera.current, r.width, r.height, oldCenter.x, oldCenter.y);
      const before = Math.hypot(last.x-other.x, last.y-other.y);
      if (before > 1) camera.current.zoom = clampZoom(camera.current.zoom * Math.hypot(point.x-other.x, point.y-other.y)/before);
      const after = screenToWorld(camera.current, r.width, r.height, newCenter.x, newCenter.y);
      camera.current.x += oldWorld.x - after.x; camera.current.y += oldWorld.y - after.y;
    } else if (state.cameraGesture) {
      panBy(point.x-last.x, point.y-last.y);
    } else if (state.path.length) {
      state.path.push(e);
      const first = state.path[0];
      setTrail({start: screenPoint({x:first.clientX, y:first.clientY}), end: screenPoint(point)});
    }
    state.touches.set(e.pointerId, point);
  };
  const end = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType !== 'touch') {
      if (!pointerPan.current) up(e);
      pointerPan.current = null; return;
    }
    const state = session.current;
    if (!state.touches.delete(e.pointerId)) return;
    if (!state.cameraGesture && state.path.length) {
      const release = touchReleasePoint(e, state.path[state.path.length - 1]);
      down(state.path[0]);
      for (const p of state.path.slice(1)) move(p);
      if (state.path.length > 1 || release.clientX !== state.path[0].clientX || release.clientY !== state.path[0].clientY) move(release);
      up(release);
    }
    state.path = []; setTrail(null);
    if (!state.touches.size) state.cameraGesture = false;
  };
  const abort = () => {
    session.current.touches.clear(); session.current.path = []; pointerPan.current = null;
    setTrail(null); setLinking(false); cancel();
  };
  const key = (e: KeyboardEvent<HTMLCanvasElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const r = bounds();
    const position = cursor ?? {x: Math.round(camera.current.x/grid)*grid, y: Math.round(camera.current.y/grid)*grid};
    const toEvent = (p: Point): EditPointer => {
      const at = worldToScreen(camera.current,r.width,r.height,p.x,p.y);
      return {clientX:r.left+at.x, clientY:r.top+at.y, button:0, altKey:false, shiftKey:e.shiftKey};
    };
    const arrows: Record<string, Point> = {ArrowLeft:{x:-1,y:0},ArrowRight:{x:1,y:0},ArrowUp:{x:0,y:1},ArrowDown:{x:0,y:-1}};
    if (arrows[e.key]) {
      e.preventDefault();
      const delta = arrows[e.key], step = grid*(e.shiftKey?5:1);
      const next = {x:position.x+delta.x*step,y:position.y+delta.y*step};
      const at = worldToScreen(camera.current,r.width,r.height,next.x,next.y);
      if (at.x < 14 || at.x > r.width-14) camera.current.x += delta.x*step;
      if (at.y < 14 || at.y > r.height-14) camera.current.y += delta.y*step;
      setCursor(next); if (linking) move(toEvent(next));
    } else if (e.key === 'Enter' && !e.repeat) {
      e.preventDefault(); setCursor(position);
      const p = toEvent(position);
      if (linking) { move(p); up(p); setLinking(false); }
      else { down(p); if (twoStep) setLinking(true); else up(p); }
    } else if (e.key === 'Escape') { abort(); setCursor(null); }
  };
  const rect = cursor && canvas.current?.getBoundingClientRect();
  const cross = cursor && rect && worldToScreen(camera.current,rect.width,rect.height,cursor.x,cursor.y);
  return <>
    <canvas ref={canvas} className="viewport-canvas" tabIndex={0} aria-label={label} aria-describedby={help}
      onKeyDown={key} onPointerDown={start} onPointerMove={drag} onPointerUp={end} onPointerCancel={abort}
      onBlur={() => { if (linking) abort(); setCursor(null); }} onContextMenu={e => e.preventDefault()} />
    <div className="studio-view-controls" role="group" aria-label="Canvas view">
      <button type="button" aria-label="Zoom out" onClick={() => zoom(1/1.3)}>−</button>
      <button type="button" aria-label="Zoom in" onClick={() => zoom(1.3)}>+</button>
      <button type="button" aria-pressed={pan} onClick={() => setPan(v => !v)}>Pan</button>
    </div>
    <span id={help} className="studio-sr">Arrow keys move the cursor. Enter selects or places. For a link, press Enter at each end. Use two fingers to move or zoom the view.</span>
    {cross && <span className="studio-cross" aria-hidden="true" style={{left:cross.x,top:cross.y}}>+</span>}
    {cursor && <span className="studio-sr" role="status">{cursor.x}, {cursor.y}{linking ? ', choose the endpoint' : ''}</span>}
    {trail && <div className="studio-drag-line" aria-hidden="true" style={{left:trail.start.x,top:trail.start.y,
      width:Math.hypot(trail.end.x-trail.start.x,trail.end.y-trail.start.y),
      transform:`rotate(${Math.atan2(trail.end.y-trail.start.y,trail.end.x-trail.start.x)}rad)`}}/>}
  </>;
}
