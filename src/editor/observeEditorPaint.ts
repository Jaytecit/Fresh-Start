/** Coalesce input, layout and image changes into a single canvas paint. */
export function observeEditorPaint(canvas: HTMLCanvasElement, paint: () => void) {
  let frame = 0;
  const request = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; paint(); });
  };
  const surface = canvas.parentElement ?? canvas;
  const events = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'keydown', 'focusout', 'wheel', 'click'];
  for (const event of events) surface.addEventListener(event, request, true);
  const resize = new ResizeObserver(request);
  resize.observe(canvas);
  window.addEventListener('resize', request);
  window.addEventListener('solemn:body-part-image', request);
  request();
  return {
    request,
    disconnect() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      for (const event of events) surface.removeEventListener(event, request, true);
      window.removeEventListener('resize', request);
      window.removeEventListener('solemn:body-part-image', request);
    },
  };
}
