export interface Camera {
  x: number;
  y: number;
  zoom: number;
  /**
   * Screen pixels reserved at the bottom (e.g. train dock).
   * Shifts the optical center upward so world framing stays above chrome.
   */
  insetBottom?: number;
}

/** Creature editor / play default (px per world unit). */
export const CREATURE_CAM_ZOOM_DEFAULT = 48;
/** Play / editor zoom-out floor (half the previous 20 so the course fits). */
export const CREATURE_CAM_ZOOM_MIN = 10;
/**
 * Screen gap from the framing bottom to the ground horizon.
 * Keeps the 22 px distance ruler (plus a small gutter) below ground-level
 * scenery instead of laying it over the creature and course.
 */
export const GROUND_SCREEN_PAD_PX = 30;
/** Vertical screen position used once a followed creature climbs above view. */
export const FOLLOW_FOCUS_SCREEN_FRACTION = 0.42;
/** Hard top margin retained during unusually fast launch-pad acceleration. */
export const FOLLOW_FOCUS_TOP_MARGIN_FRACTION = 0.12;

/**
 * Environment Studio default — 5× wider framing than the creature builder
 * (same world units; lower zoom shows more course).
 */
export const ENV_CAM_ZOOM_DEFAULT = CREATURE_CAM_ZOOM_DEFAULT / 5;
export const ENV_CAM_ZOOM_MIN = 2;
export const ENV_CAM_ZOOM_MAX = 140;
export const ENV_CAM_Y_DEFAULT = 40;

export function createCamera(): Camera {
  // Y is overwritten in SimCanvas so world y=0 sits near the frame bottom.
  return { x: 0, y: 4.2, zoom: CREATURE_CAM_ZOOM_DEFAULT, insetBottom: 0 };
}

export function createEnvCamera(): Camera {
  return {
    x: 100,
    y: ENV_CAM_Y_DEFAULT,
    zoom: ENV_CAM_ZOOM_DEFAULT,
    insetBottom: 0,
  };
}

function framingHeight(canvasH: number, insetBottom: number | undefined): number {
  const inset = Math.max(0, insetBottom ?? 0);
  return Math.max(1, canvasH - inset);
}

/**
 * Camera Y that puts world y=0 at `padPx` above the framing bottom
 * (dock inset already excluded). Does not follow the creature vertically.
 */
export function camYForGroundAtBottom(
  canvasH: number,
  zoom: number,
  insetBottom = 0,
  padPx = GROUND_SCREEN_PAD_PX,
): number {
  const h = framingHeight(canvasH, insetBottom);
  const pad = Math.max(0, Math.min(padPx, h / 2 - 1));
  return (h / 2 - pad) / Math.max(1e-6, zoom);
}

/**
 * Preserve the ground-level composition while the creature is low, then lift
 * the camera enough to keep a climbing or airborne creature in frame.
 */
export function camYForVerticalFollow(
  canvasH: number,
  zoom: number,
  focusY: number,
  insetBottom = 0,
): number {
  const h = framingHeight(canvasH, insetBottom);
  const safeZoom = Math.max(1e-6, zoom);
  const groundY = camYForGroundAtBottom(canvasH, zoom, insetBottom);
  const focusYAtFollowLine =
    focusY - (0.5 - FOLLOW_FOCUS_SCREEN_FRACTION) * h / safeZoom;
  return Math.max(groundY, focusYAtFollowLine);
}

/** Lowest camera Y that keeps the followed point below the top safety margin. */
export function minCamYForVisibleFocus(
  canvasH: number,
  zoom: number,
  focusY: number,
  insetBottom = 0,
): number {
  const h = framingHeight(canvasH, insetBottom);
  return focusY -
    (0.5 - FOLLOW_FOCUS_TOP_MARGIN_FRACTION) * h /
      Math.max(1e-6, zoom);
}

export function worldToScreen(
  cam: Camera,
  canvasW: number,
  canvasH: number,
  wx: number,
  wy: number,
): { x: number; y: number } {
  const out = { x: 0, y: 0 };
  writeWorldToScreen(cam, canvasW, canvasH, wx, wy, out);
  return out;
}

/** Hot-path variant — writes into `out` to avoid per-call allocations. */
export function writeWorldToScreen(
  cam: Camera,
  canvasW: number,
  canvasH: number,
  wx: number,
  wy: number,
  out: { x: number; y: number },
): void {
  const h = framingHeight(canvasH, cam.insetBottom);
  out.x = canvasW / 2 + (wx - cam.x) * cam.zoom;
  out.y = h / 2 - (wy - cam.y) * cam.zoom;
}

export function screenToWorld(
  cam: Camera,
  canvasW: number,
  canvasH: number,
  sx: number,
  sy: number,
): { x: number; y: number } {
  const h = framingHeight(canvasH, cam.insetBottom);
  return {
    x: cam.x + (sx - canvasW / 2) / cam.zoom,
    y: cam.y - (sy - h / 2) / cam.zoom,
  };
}
