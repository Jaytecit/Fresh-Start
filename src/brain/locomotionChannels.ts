/** Stable slot order. A null bound denotes an unclipped physical reading. */
export const LOCOMOTION_CHANNELS = [
  ['body:min-clearance', 'Lowest joint clearance above the local surface', 'meters / HEIGHT_SCALE', null, null],
  ['body:mean-vx', 'Mean horizontal joint velocity', 'meters per second / VEL_SCALE', null, null],
  ['body:mean-vy', 'Mean vertical joint velocity', 'meters per second / VEL_SCALE', null, null],
  ['body:mean-angular-velocity', 'Mean bone angular velocity', 'radians per second / ANG_VEL_SCALE', null, null],
  ['body:mean-angle', 'Mean bone rotation', 'radians / pi', -1, 1],
  ['body:joint-contact', 'Fraction of joints touching or near a supporting surface', 'fraction', 0, 1],
  ['body:foot-contact', 'Fraction of marked feet touching or near a supporting surface', 'fraction', 0, 1],
  ['body:foot-clearance', 'Mean marked-foot clearance above the local surface', 'meters / FOOT_CLEARANCE_SCALE', null, null],
  ['world:terrain-grade', 'Local supporting surface slope', 'slope / TERRAIN_GRADE_SCALE', null, null],
  ['body:head-height', 'Highest marked-head clearance above the local surface', 'meters / HEIGHT_SCALE', null, null],
  ['clock:phase-sin', 'Sine of the controller phase', 'sine', -1, 1],
  ['clock:phase-cos', 'Cosine of the controller phase', 'cosine', -1, 1],
] as const;

type ChannelKey = typeof LOCOMOTION_CHANNELS[number][0];
export const LOCOMOTION_SLOT = Object.fromEntries(LOCOMOTION_CHANNELS.map(([key], slot) => [key, slot])) as Record<ChannelKey, number>;
