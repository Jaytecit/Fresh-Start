/**
 * Smoke gates for selected task features (J1 / E6.* / P4 caps).
 * Run: npm run smoke:tasks
 */
import {
  createRng,
  randomWeights,
} from '../src/brain/network.ts';
import { evaluateTaskEpisode } from '../src/brain/tasks.ts';
import {
  CHUTE_DROPPER,
  MOTOR_CART,
  SIMPLE_FLAPPER,
  SIMPLE_GLIDER,
  SIMPLE_HOPPER,
} from '../src/creature/presets.ts';
import { cloneDesign, jointIsFreeWheel, jointIsMotorWheel, type CreatureDesign } from '../src/creature/types.ts';
import { countWings, wingPairOk } from '../src/editor/aeroValidation.ts';
import {
  bandsToActuators,
  DEFAULT_DISCO_REACTIVITY,
  DEFAULT_DISCO_ROUTING,
  type AudioBands,
} from '../src/audio/audioAnalysis.ts';
import { discoFloorEnv } from '../src/env/discoEnv.ts';
import {
  ANTI_SCOOT,
  ANTI_SCOOT_MAX,
  BODY_FRICTION,
  DISCO_WALL_X,
  FIXED_DT,
  FOOT_ANGULAR_DAMPING,
  FOOT_FRICTION,
  JOINT_RADIUS,
  LAUNCH_PAD_APEX_H,
  LAUNCH_PAD_APEX_MAX,
  LAUNCH_PAD_APEX_MIN,
  RAMP_FRICTION_MAX,
  WHEEL_RADIUS_MAX,
} from '../src/physics/constants.ts';
import {
  destroyCourse,
  destroyRoughCourse,
  makeRoughCourseTerrain,
  spawnClimbCourse,
  spawnRoughCourse,
} from '../src/physics/course.ts';
import {
  destroyObstacles,
  spawnStaticObstacles,
} from '../src/physics/obstacles.ts';
import { applyPlantSlideBrake } from '../src/physics/plantSlideBrake.ts';
import { destroyCreature, spawnCreature } from '../src/physics/spawn.ts';
import {
  createWorld,
  defaultColliderDesc,
  initRapier,
  RAPIER,
} from '../src/physics/world.ts';
import { rampFromTopEndpoints } from '../src/env/rampDraw.ts';
import {
  destroyTerrain,
  spawnTerrainHeightfield,
} from '../src/physics/terrain.ts';
import {
  destroyTower,
  spawnLaunchTower,
} from '../src/physics/tower.ts';
import {
  makeSineTerrain,
  paintTerrainAt,
  sampleTerrainGrade,
  sampleTerrainHeight,
  setTerrainAmplitude,
  studioSineTerrain,
} from '../src/env/terrainMath.ts';
import {
  countDesignActuatorChannels,
  countWheelActuators,
  designHasActuators,
  extractWheelDrives,
} from '../src/brain/driveGroups.ts';
import { shapeForDesign, Simulation } from '../src/sim/simulation.ts';
import { featureFlags } from '../src/port/featureFlags.ts';
import {
  CREATURE_PACKAGE_SCHEMA,
  saveNewPackage,
  loadCreaturePackages,
  deletePackage,
} from '../src/library/creaturePackages.ts';
import {
  BUILTIN_GAUNTLET_ENV_ID,
  ENVIRONMENT_PACKAGE_SCHEMA,
  saveNewEnvironmentPackage,
  loadEnvironmentPackages,
  deleteEnvironmentPackage,
  listEnvironmentsForUi,
} from '../src/library/environmentPackages.ts';
import {
  applyCourseCurriculumStage,
  curriculumForPackageId,
  GAUNTLET_CURRICULUM,
} from '../src/env/courseCurriculum.ts';
import { gauntletEnv } from '../src/env/gauntletEnv.ts';
import {
  courseRaceTime,
  emptyCourseMarkerAccum,
  updateCourseMarkerAccum,
} from '../src/brain/courseMarkers.ts';
import {
  exportEnvironmentJson,
  importEnvironmentJson,
} from '../src/library/jsonIO.ts';
import { BUNDLED_MODELS } from '../src/library/bundledModels.ts';
import {
  defaultGoalForZone,
  GOAL_CATALOG,
  goalsForZone,
} from '../src/goals/catalog.ts';
import { freeWheelDenialForGoal } from '../src/goals/bodyFit.ts';
import { SKILLS, SKILL_ORDER } from '../src/skills/skills.ts';
import {
  aeroPresenceScale,
  emptyMetrics,
  scoreTaskPerformance,
  taskScoreContextForEnvironment,
  updateJumpFlightTrackers,
} from '../src/brain/taskScore.ts';
import { buildObservations } from '../src/brain/observations.ts';
import { updateFallState } from '../src/brain/fitness.ts';
import {
  emptyScoreRegionAccum,
  shouldEndEpisodeOnLanding,
  updateScoreRegionAccum,
} from '../src/brain/scoreRegions.ts';
import { evaluateSecretGoals } from '../src/secrets/eval.ts';
import { SECRET_GOALS } from '../src/secrets/definitions.ts';
import { secretEligible } from '../src/secrets/eligibility.ts';
import {
  clearSecretDiscoveries,
  isSecretDiscovered,
  loadSecretDiscoveries,
  recordDiscovery,
} from '../src/secrets/progress.ts';
import {
  flatGroundEnv,
  ENV_THEMES,
  OBSTACLE_KINDS,
  type EnvCourseMarker,
  type EnvObstacle,
  type EnvScoreRegion,
} from '../src/env/types.ts';
import {
  MOTOR_GAP_PAST_X,
  SCORE_REGION_DEFAULT_PENALTY_RATE,
  SCORE_REGION_DEFAULT_REWARD_RATE,
  SPRINT_CHECKPOINT_BONUS,
  SPRINT_FINISH_BONUS,
} from '../src/brain/constants.ts';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

function ensureLocalStorage(): void {
  const g = globalThis as typeof globalThis & { localStorage?: Storage };
  if (typeof g.localStorage !== 'undefined') return;
  const store = new Map<string, string>();
  g.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  } as Storage;
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

async function assertClimbCourse(): Promise<void> {
  assert(featureFlags.climbCourse, 'climbCourse flag should be on');
  const sim = new Simulation();
  await sim.init();
  if (!sim.world) throw new Error('no world');
  const course = spawnClimbCourse(sim.world);
  assert(course.bodies.length >= 3, 'expected climb steps');
  destroyCourse(sim.world, course);
  console.log('climb course OK');
}

async function assertTaskCourseNotInvisible(): Promise<void> {
  const sim = new Simulation();
  await sim.init();
  sim.setEnvironment(flatGroundEnv('Empty motor'));
  sim.setTask('motor_gap');
  sim.loadDesign(cloneDesign(MOTOR_CART));
  const emptySnap = sim.snapshot();
  const courseVis = emptySnap.obstacles.filter((o) => o.taskCourse);
  assert(
    courseVis.length === 2,
    `motor_gap on empty env must draw course (got ${courseVis.length})`,
  );

  const authored = flatGroundEnv('Pit authored');
  authored.obstacles = [{ id: 'box1', kind: 'box', x: 20, y: 2, w: 8, h: 4 }];
  sim.setEnvironment(authored);
  const authoredSnap = sim.snapshot();
  assert(
    authoredSnap.obstacles.every((o) => !o.taskCourse),
    'authored env must not keep/stack task-course cuboids',
  );
  assert(
    authoredSnap.obstacles.length === 1,
    `authored env should show only Studio obstacles (got ${authoredSnap.obstacles.length})`,
  );

  sim.setEnvironment(flatGroundEnv('Empty again'));
  const restored = sim.snapshot().obstacles.filter((o) => o.taskCourse);
  assert(
    restored.length === 2,
    'empty env after authored must respawn the drawn built-in course',
  );
  console.log('task course visibility OK');
}

async function assertRoughCourse(): Promise<void> {
  assert(featureFlags.roughTerrainCourse, 'roughTerrainCourse flag should be on');
  assert(featureFlags.taskRoughTerrain, 'taskRoughTerrain flag should be on');
  const design = makeRoughCourseTerrain();
  assert(design.samples.length >= 2, 'rough course samples');
  assert(sampleTerrainHeight(design, (design.startX + design.endX) / 2) > 0, 'mid hills');

  const sim = new Simulation();
  await sim.init();
  if (!sim.world) throw new Error('no world');
  const course = spawnRoughCourse(sim.world);
  assert(!!course, 'rough course spawned');
  assert(course!.terrain.visual.points.length >= 2, 'rough polyline');
  destroyRoughCourse(sim.world, course);

  sim.setTask('rough');
  sim.loadDesign(cloneDesign(SIMPLE_HOPPER));
  sim.driveMode = 'idle';
  for (let i = 0; i < 120; i++) sim.step(FIXED_DT);
  const snap = sim.snapshot();
  assert(snap.terrain !== null && snap.terrain.points.length >= 2, 'snap rough terrain');
  assert(!!sim.activeTerrain(), 'activeTerrain from course');
  for (const j of snap.joints) {
    assert(Number.isFinite(j.x) && Number.isFinite(j.y), 'joint finite on rough');
  }
  const minY = Math.min(...snap.joints.map((j) => j.y));
  assert(minY > 0.15, `hopper should rest above ground, minY=${minY}`);
  console.log('rough course OK');
}

async function assertRoughTaskScores(): Promise<void> {
  const sim = new Simulation();
  await sim.init();
  const shape = shapeForDesign(SIMPLE_HOPPER);
  const w = randomWeights(shape, createRng(11));
  const result = evaluateTaskEpisode(
    sim,
    cloneDesign(SIMPLE_HOPPER),
    shape,
    w,
    'rough',
    4,
  );
  assert(Number.isFinite(result.fitness), 'rough fitness finite');
  assert(Number.isFinite(result.distance), 'rough distance finite');
  console.log(
    `rough task OK fitness=${result.fitness.toFixed(3)} dist=${result.distance.toFixed(3)} lifts=${result.footLifts}`,
  );
}

async function assertStaticObstacles(): Promise<void> {
  assert(featureFlags.staticObstacles, 'staticObstacles flag should be on');
  const sim = new Simulation();
  await sim.init();
  if (!sim.world) throw new Error('no world');

  const samples: EnvObstacle[] = OBSTACLE_KINDS.map((kind, i) => ({
    id: `smoke_${kind}`,
    kind,
    x: 10 + i * 20,
    y:
      kind === 'loop'
        ? 11
        : kind === 'stair' || kind === 'pit'
          ? 0
          : kind === 'pad'
            ? 0.7
            : 2.5,
    w: kind === 'ramp' || kind === 'pad' ? 15 : kind === 'loop' ? 16 : 10,
    h: kind === 'ramp' || kind === 'pad' ? 1.4 : kind === 'loop' ? 16 : 6,
    ...(kind === 'ramp' ? { rot: -0.35 } : {}),
  }));

  for (const kind of OBSTACLE_KINDS) {
    const one = samples.filter((o) => o.kind === kind);
    const handle = spawnStaticObstacles(sim.world, one);
    assert(handle.bodies.length >= 1, `${kind} should spawn bodies`);
    assert(handle.visuals.length === handle.bodies.length, `${kind} visuals`);
    destroyObstacles(sim.world, handle);
  }

  const env = flatGroundEnv('Smoke Obstacles');
  env.obstacles = [
    { id: 'box_pad', kind: 'box', x: 0, y: 3, w: 15, h: 6 },
  ];
  env.spawn = { x: 0, y: 6 };
  sim.setEnvironment(env);
  const spawnFootGrip = 7.3;
  sim.setFootGrip(spawnFootGrip);
  sim.loadDesign(cloneDesign(SIMPLE_HOPPER));
  const markedFeet = sim.creature!.joints.filter((j) => j.isFoot && !j.isWheel);
  assert(markedFeet.length > 0, 'hopper should have a marked foot');
  for (const foot of markedFeet) {
    assert(
      Math.abs(foot.body.collider(0).friction() - spawnFootGrip) < 1e-6,
      'configured foot grip should apply on spawn',
    );
  }
  sim.setFootGrip(FOOT_FRICTION);
  for (const foot of markedFeet) {
    assert(
      Math.abs(foot.body.collider(0).friction() - FOOT_FRICTION) < 1e-6,
      'foot grip should live-update spawned feet',
    );
  }
  sim.driveMode = 'idle';
  for (let i = 0; i < 120; i++) sim.step(FIXED_DT);
  const snap = sim.snapshot();
  assert(snap.obstacles.length >= 1, 'snapshot exposes obstacle visuals');
  for (const j of snap.joints) {
    assert(Number.isFinite(j.x) && Number.isFinite(j.y), 'joint finite on box');
  }
  const avgY =
    snap.joints.reduce((s, j) => s + j.y, 0) / Math.max(1, snap.joints.length);
  assert(avgY > 5.5, `hopper should rest above box pad, avgY=${avgY}`);

  // Soft CCD: high-speed impact into a tall box must not bury joints.
  {
    const { JOINT_RADIUS, SOFT_CCD_PREDICTION, SOFT_CCD_SPEED_GATE } =
      await import('../src/physics/constants.ts');
    assert(SOFT_CCD_PREDICTION > 0, 'soft CCD prediction configured');
    assert(SOFT_CCD_SPEED_GATE > 0, 'soft CCD speed gate configured');
    const wallEnv = flatGroundEnv('Smoke Wall');
    wallEnv.obstacles = [
      { id: 'wall', kind: 'box', x: 20, y: 11.25, w: 12.5, h: 22.5 },
    ];
    sim.setEnvironment(wallEnv);
    sim.loadDesign(cloneDesign(SIMPLE_HOPPER));
    const creature = sim.creature!;
    for (const j of creature.joints) {
      j.body.setLinvel({ x: 28, y: 6 }, true);
    }
    for (const b of creature.bones) {
      b.body.setLinvel({ x: 28, y: 6 }, true);
    }
    const left = 20 - 12.5 / 2;
    const right = 20 + 12.5 / 2;
    const bottom = 11.25 - 22.5 / 2;
    const top = 11.25 + 22.5 / 2;
    let maxPen = 0;
    for (let i = 0; i < 180; i++) {
      sim.step(FIXED_DT);
      for (const j of creature.joints) {
        const p = j.body.translation();
        const overlaps =
          p.x + JOINT_RADIUS > left &&
          p.x - JOINT_RADIUS < right &&
          p.y + JOINT_RADIUS > bottom &&
          p.y - JOINT_RADIUS < top;
        if (!overlaps) continue;
        const penX = Math.min(
          p.x + JOINT_RADIUS - left,
          right - (p.x - JOINT_RADIUS),
        );
        const penY = Math.min(
          p.y + JOINT_RADIUS - bottom,
          top - (p.y - JOINT_RADIUS),
        );
        maxPen = Math.max(maxPen, Math.min(penX, penY));
      }
    }
    assert(
      maxPen < JOINT_RADIUS * 0.35,
      `ballistic wall penetration too deep: ${maxPen.toFixed(3)} (soft CCD)`,
    );
  }

  sim.setEnvironment(flatGroundEnv());
  console.log('static obstacles OK');
}

/**
 * Ramp purchase: Max friction combine + plant-brake skip on ramp contacts.
 * Catches the dual bug where μ=10 still felt like ice (Average + world-X brake).
 */
async function assertRampGrip(): Promise<void> {
  assert(featureFlags.staticObstacles, 'staticObstacles flag should be on');

  // ~18° slab — steep enough to punish Average μ, holds under Max μ=10.
  const a = { x: 0.5, y: 0.1 };
  const b = { x: 6.5, y: 2.0 };
  const ramp = rampFromTopEndpoints(a, b);
  assert(ramp != null, 'ramp from top endpoints');

  await initRapier();
  const world = createWorld(RAMP_FRICTION_MAX);
  const handle = spawnStaticObstacles(world, [ramp!], RAMP_FRICTION_MAX);
  assert(handle.bodies.length >= 1, 'ramp body');
  const col = handle.bodies[0]!.collider(0);
  assert(
    Math.abs(col.friction() - RAMP_FRICTION_MAX) < 1e-6,
    `ramp μ should be ${RAMP_FRICTION_MAX}, got ${col.friction()}`,
  );
  assert(
    col.frictionCombineRule() === RAPIER.CoefficientCombineRule.Max,
    'ramp friction combine must be Max',
  );
  // Infinite ground also follows the universal grip slider.
  let groundμ = -1;
  world.forEachCollider((c) => {
    if (c.shapeType() === RAPIER.ShapeType.HalfSpace) groundμ = c.friction();
  });
  assert(
    Math.abs(groundμ - RAMP_FRICTION_MAX) < 1e-6,
    `ground μ should be ${RAMP_FRICTION_MAX}, got ${groundμ}`,
  );

  // Passive cuboid (body μ) on mid-ramp — balls roll regardless of μ; cuboid
  // isolates Coulomb grip. Must not runaway downhill under Max μ=10.
  const midX = 3.5;
  const midTopY = a.y + ((midX - a.x) / (b.x - a.x)) * (b.y - a.y);
  const pad = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(midX, midTopY + 0.12)
      .setLinearDamping(0.2)
      .setAngularDamping(1),
  );
  world.createCollider(
    defaultColliderDesc(
      RAPIER.ColliderDesc.cuboid(0.22, 0.1)
        .setMass(3)
        .setFriction(BODY_FRICTION),
    ),
    pad,
  );
  pad.setLinvel({ x: 0, y: 0 }, true);
  pad.setAngvel(0, true);
  world.timestep = FIXED_DT;
  for (let i = 0; i < 90; i++) world.step();
  const x0 = pad.translation().x;
  const y0 = pad.translation().y;
  for (let i = 0; i < 180; i++) world.step();
  const x1 = pad.translation().x;
  const y1 = pad.translation().y;
  const slideDown = x0 - x1;
  assert(
    y0 > 0.85 && y1 > 0.8,
    `pad left ramp (y0=${y0.toFixed(3)} y1=${y1.toFixed(3)})`,
  );
  assert(
    slideDown < 0.35,
    `pad slid downhill too far on μ=10 Max ramp: Δx_down=${slideDown.toFixed(3)}`,
  );
  world.removeRigidBody(pad);

  // Ramp purchase damps along-slab slip (not flat world-X). Cuboid foot
  // stays on the slab so contact classification is reliable.
  const footBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(midX, midTopY + 0.12)
      .setLinearDamping(0.2)
      .setAngularDamping(1),
  );
  const footCol = world.createCollider(
    defaultColliderDesc(
      RAPIER.ColliderDesc.cuboid(0.2, 0.1).setMass(2).setFriction(BODY_FRICTION),
    ),
    footBody,
  );
  // Match creature joint groups: collide with ground/obstacles only.
  const jointGroups = (0b0001 & 0xffff) | ((0b0100 & 0xffff) << 16);
  footCol.setCollisionGroups(jointGroups);
  footCol.setSolverGroups(jointGroups);
  const rampCreature = {
    joints: [
      {
        id: 1,
        body: footBody,
        radius: JOINT_RADIUS,
        isFoot: true as boolean | undefined,
        isHead: undefined,
        isWheel: undefined,
        motorStrength: undefined,
      },
    ],
    bones: [] as [],
    muscles: [] as [],
    impulseJoints: [] as [],
    designedHeadY: 0,
  };
  for (let i = 0; i < 60; i++) world.step();
  assert(
    footBody.translation().y > 0.85,
    'foot should rest on ramp before brake test',
  );
  const rampRot = handle.visuals[0]!.rot;
  const tx = Math.cos(rampRot);
  const ty = Math.sin(rampRot);
  // Downhill along-slab (same sign as gravity·tangent) must be cut; uphill kept.
  const downhillAlong = -2.5 * Math.sign(ty || 1);
  footBody.setLinvel(
    { x: downhillAlong * tx, y: downhillAlong * ty },
    true,
  );
  applyPlantSlideBrake(
    rampCreature,
    null,
    world,
    handle,
    ANTI_SCOOT_MAX,
  );
  const vDown = footBody.linvel();
  const alongDown = vDown.x * tx + vDown.y * ty;
  assert(
    Math.abs(alongDown) < Math.abs(downhillAlong) * 0.25,
    `ramp purchase should cut downhill slip (before=${downhillAlong.toFixed(3)} after=${alongDown.toFixed(3)})`,
  );
  const uphillAlong = 2.5 * Math.sign(ty || 1);
  footBody.setLinvel({ x: uphillAlong * tx, y: uphillAlong * ty }, true);
  applyPlantSlideBrake(
    rampCreature,
    null,
    world,
    handle,
    ANTI_SCOOT_MAX,
  );
  const vUp = footBody.linvel();
  const alongUp = vUp.x * tx + vUp.y * ty;
  assert(
    Math.abs(alongUp) > Math.abs(uphillAlong) * 0.9,
    `ramp purchase must preserve uphill scoot (before=${uphillAlong.toFixed(3)} after=${alongUp.toFixed(3)})`,
  );
  world.removeRigidBody(footBody);

  // Ball feet: sticky joint material + ramp purchase must hold at μ=10.
  const ballBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(midX, midTopY + JOINT_RADIUS + 0.02)
      .setLinearDamping(0.08)
      .setAngularDamping(FOOT_ANGULAR_DAMPING),
  );
  const ballCol = world.createCollider(
    RAPIER.ColliderDesc.ball(JOINT_RADIUS)
      .setMass(1)
      .setFriction(FOOT_FRICTION)
      .setRestitution(0.02),
    ballBody,
  );
  ballCol.setCollisionGroups(jointGroups);
  ballCol.setSolverGroups(jointGroups);
  const ballCreature = {
    joints: [
      {
        id: 1,
        body: ballBody,
        radius: JOINT_RADIUS,
        isFoot: true as boolean | undefined,
        isHead: undefined,
        isWheel: undefined,
        motorStrength: undefined,
      },
    ],
    bones: [] as [],
    muscles: [] as [],
    impulseJoints: [] as [],
    designedHeadY: 0,
  };
  for (let i = 0; i < 90; i++) {
    world.step();
    applyPlantSlideBrake(
      ballCreature,
      null,
      world,
      handle,
      ANTI_SCOOT_MAX,
    );
  }
  const ballX0 = ballBody.translation().x;
  const ballY0 = ballBody.translation().y;
  for (let i = 0; i < 180; i++) {
    world.step();
    applyPlantSlideBrake(
      ballCreature,
      null,
      world,
      handle,
      ANTI_SCOOT_MAX,
    );
  }
  const ballSlide = ballX0 - ballBody.translation().x;
  const ballY1 = ballBody.translation().y;
  assert(
    ballY0 > 0.85 && ballY1 > 0.8,
    `ball foot left ramp (y0=${ballY0.toFixed(3)} y1=${ballY1.toFixed(3)})`,
  );
  assert(
    ballSlide < 0.5,
    `ball foot slid downhill despite ramp purchase: Δx_down=${ballSlide.toFixed(3)}`,
  );
  world.removeRigidBody(ballBody);
  destroyObstacles(world, handle);

  // Ground and flat obstacles: same adverse-direction assist (brake opposite of gait).
  const groundFoot = spawnCreature(world, {
    name: 'GroundFoot',
    joints: [{ id: 1, x: 0, y: JOINT_RADIUS + 0.02, isFoot: true }],
    bones: [],
    muscles: [],
  });
  for (let i = 0; i < 45; i++) world.step();
  const vxFwd = 2.5;
  const vxBack = -2.5;
  groundFoot.joints[0]!.body.setLinvel({ x: vxFwd, y: 0 }, true);
  applyPlantSlideBrake(groundFoot, null, world, null, ANTI_SCOOT_MAX);
  const groundFwd = groundFoot.joints[0]!.body.linvel().x;
  assert(
    Math.abs(groundFwd - vxFwd) < 1e-6,
    `flat purchase must preserve +X (vx=${groundFwd.toFixed(3)})`,
  );
  groundFoot.joints[0]!.body.setLinvel({ x: vxBack, y: 0 }, true);
  applyPlantSlideBrake(groundFoot, null, world, null, ANTI_SCOOT_MAX);
  const groundBack = groundFoot.joints[0]!.body.linvel().x;
  assert(
    Math.abs(groundBack) < Math.abs(vxBack) * 0.25,
    `flat purchase should cut −X scoot (vx=${groundBack.toFixed(3)})`,
  );
  // Mirrored corner (box / joust right side): intended gait is −X.
  groundFoot.joints[0]!.body.setLinvel({ x: vxBack, y: 0 }, true);
  applyPlantSlideBrake(groundFoot, null, world, null, ANTI_SCOOT_MAX, -1);
  const mirroredFwd = groundFoot.joints[0]!.body.linvel().x;
  assert(
    Math.abs(mirroredFwd - vxBack) < 1e-6,
    `mirrored flat purchase must preserve −X (vx=${mirroredFwd.toFixed(3)})`,
  );
  groundFoot.joints[0]!.body.setLinvel({ x: vxFwd, y: 0 }, true);
  applyPlantSlideBrake(groundFoot, null, world, null, ANTI_SCOOT_MAX, -1);
  const mirroredBack = groundFoot.joints[0]!.body.linvel().x;
  assert(
    Math.abs(mirroredBack) < Math.abs(vxFwd) * 0.25,
    `mirrored flat purchase should cut +X scoot (vx=${mirroredBack.toFixed(3)})`,
  );

  const flatHandle = spawnStaticObstacles(
    world,
    [{ id: 'grip_box', kind: 'box', x: 50, y: 2.5, w: 10, h: 5 }],
    RAMP_FRICTION_MAX,
  );
  const obstacleFoot = spawnCreature(world, {
    name: 'ObstacleFoot',
    joints: [{ id: 1, x: 50, y: 5 + JOINT_RADIUS + 0.02, isFoot: true }],
    bones: [],
    muscles: [],
  });
  for (let i = 0; i < 45; i++) world.step();
  obstacleFoot.joints[0]!.body.setLinvel({ x: vxBack, y: 0 }, true);
  applyPlantSlideBrake(obstacleFoot, null, world, flatHandle, ANTI_SCOOT_MAX);
  const obstacleBack = obstacleFoot.joints[0]!.body.linvel().x;
  assert(
    Math.abs(obstacleBack - groundBack) < 1e-6,
    `ground/obstacle anti-scoot mismatch (ground=${groundBack.toFixed(3)} obstacle=${obstacleBack.toFixed(3)})`,
  );

  groundFoot.joints[0]!.body.setLinvel({ x: vxBack, y: 0 }, true);
  obstacleFoot.joints[0]!.body.setLinvel({ x: vxBack, y: 0 }, true);
  applyPlantSlideBrake(groundFoot, null, world, null, ANTI_SCOOT);
  applyPlantSlideBrake(obstacleFoot, null, world, flatHandle, ANTI_SCOOT);
  const groundDefaultBack = groundFoot.joints[0]!.body.linvel().x;
  const obstacleDefaultBack = obstacleFoot.joints[0]!.body.linvel().x;
  assert(
    Math.abs(obstacleDefaultBack - groundDefaultBack) < 1e-6,
    `default ground/obstacle anti-scoot mismatch (ground=${groundDefaultBack.toFixed(3)} obstacle=${obstacleDefaultBack.toFixed(3)})`,
  );

  // The brain must interpret an obstacle top as support, not as flight above
  // an infinitely distant ground plane.
  const obstacleObs = buildObservations(obstacleFoot, undefined, {
    world,
    surfaces: flatHandle.visuals,
  });
  assert(
    obstacleObs[6]! > 0.9,
    `obstacle-supported foot should report contact (obs=${obstacleObs[6]})`,
  );
  assert(
    obstacleObs[7]! < 1,
    `obstacle-relative foot clearance should stay local (obs=${obstacleObs[7]})`,
  );
  const groundObs = buildObservations(groundFoot, undefined, {
    world,
    surfaces: flatHandle.visuals,
  });
  assert(
    Math.abs(obstacleObs[0]! - groundObs[0]!) < 0.05,
    `body height must be support-relative (ground=${groundObs[0]} obstacle=${obstacleObs[0]})`,
  );
  const supportedTrack = updateJumpFlightTrackers(
    obstacleFoot,
    FIXED_DT,
    0,
    0,
    0,
    0.55,
    0,
    0,
    null,
    { world, surfaces: flatHandle.visuals },
  );
  assert(
    supportedTrack.airTime === 0,
    `standing on an obstacle must not score airtime (${supportedTrack.airTime})`,
  );
  // Put the probe's center below the local fall threshold. The important
  // regression is that this is measured from the box top (y=5), not world y=0.
  obstacleFoot.joints[0]!.body.setTranslation({ x: 50, y: 5.05 }, true);
  let obstacleFallTime = 0;
  let obstacleFell = false;
  for (let i = 0; i < 120 && !obstacleFell; i++) {
    const fall = updateFallState(
      obstacleFoot,
      obstacleFallTime,
      FIXED_DT,
      undefined,
      flatHandle.visuals,
    );
    obstacleFallTime = fall.fallTime;
    obstacleFell = fall.fell;
  }
  assert(
    obstacleFell,
    'a collapsed body on an elevated object must still trigger fall/next-batch logic',
  );

  // A riser/wall collision is not a planted foot. Historically the generic
  // contact check applied stance braking here and pinned models to objects.
  const sideBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(50 - 5 - JOINT_RADIUS + 0.01, 2.5)
      .setGravityScale(0),
  );
  const sideCol = world.createCollider(
    RAPIER.ColliderDesc.ball(JOINT_RADIUS).setMass(1),
    sideBody,
  );
  sideCol.setCollisionGroups(jointGroups);
  sideCol.setSolverGroups(jointGroups);
  sideBody.setLinvel({ x: 0.2, y: 0 }, true);
  for (let i = 0; i < 5; i++) world.step();
  const sideCreature = {
    joints: [{
      id: 99,
      body: sideBody,
      radius: JOINT_RADIUS,
      isFoot: true as boolean | undefined,
      isHead: undefined,
      isWheel: undefined,
      motorStrength: undefined,
    }],
    bones: [] as [],
    muscles: [] as [],
    impulseJoints: [] as [],
    guideCarriages: [] as [],
    struts: [] as [],
    designedHeadY: 0,
  };
  sideBody.setLinvel({ x: vxBack, y: 0 }, true);
  applyPlantSlideBrake(sideCreature, null, world, flatHandle, ANTI_SCOOT_MAX);
  assert(
    Math.abs(sideBody.linvel().x - vxBack) < 1e-6,
    `side contact must not engage plant brake (vx=${sideBody.linvel().x})`,
  );
  world.removeRigidBody(sideBody);

  const unmarkedHull = spawnCreature(world, {
    name: 'UnmarkedHull',
    joints: [{ id: 1, x: -9, y: JOINT_RADIUS + 0.02 }],
    bones: [],
    muscles: [],
  });
  for (let i = 0; i < 45; i++) world.step();
  unmarkedHull.joints[0]!.body.setLinvel({ x: vxBack, y: 0 }, true);
  applyPlantSlideBrake(unmarkedHull, null, world, null, ANTI_SCOOT_MAX);
  assert(
    Math.abs(unmarkedHull.joints[0]!.body.linvel().x - vxBack) < 1e-6,
    'Anti-Scoot must not guess that an unmarked hull/chassis joint is a foot',
  );
  destroyCreature(world, unmarkedHull);
  assert(
    Math.abs(groundDefaultBack) > Math.abs(groundBack),
    `default anti-scoot should brake less than max (default=${groundDefaultBack.toFixed(3)} max=${groundBack.toFixed(3)})`,
  );

  // Purchase anchors marked feet without damping the creature's body momentum.
  const tractionRig = spawnCreature(world, {
    name: 'TractionRig',
    joints: [
      { id: 1, x: -1, y: JOINT_RADIUS + 0.02, isFoot: true },
      { id: 2, x: 1, y: JOINT_RADIUS + 0.02, isFoot: true },
    ],
    bones: [{ id: 1, startJointId: 1, endJointId: 2 }],
    muscles: [],
  });
  for (let i = 0; i < 45; i++) world.step();
  for (const foot of tractionRig.joints) {
    foot.body.setLinvel({ x: vxBack, y: 0 }, true);
  }
  tractionRig.bones[0]!.body.setLinvel({ x: vxBack, y: 0 }, true);
  applyPlantSlideBrake(tractionRig, null, world, null, ANTI_SCOOT);
  assert(
    tractionRig.joints.every(
      (foot) => Math.abs(foot.body.linvel().x) < Math.abs(vxBack) * 0.7,
    ),
    'default anti-scoot should cut planted-foot −X scoot',
  );
  assert(
    Math.abs(tractionRig.bones[0]!.body.linvel().x - vxBack) < 1e-6,
    'plant purchase must not cancel body momentum',
  );
  for (const foot of tractionRig.joints) {
    foot.body.setLinvel({ x: vxBack, y: 0 }, true);
  }
  applyPlantSlideBrake(tractionRig, null, world, null, 0);
  assert(
    tractionRig.joints.every(
      (foot) => Math.abs(foot.body.linvel().x - vxBack) < 1e-6,
    ),
    'zero anti-scoot should disable plant purchase',
  );

  // A body merely near the floor is not planted until Rapier reports contact.
  const airborneFoot = spawnCreature(world, {
    name: 'AirborneFoot',
    joints: [{ id: 1, x: -5, y: 0.4, isFoot: true }],
    bones: [],
    muscles: [],
  });
  airborneFoot.joints[0]!.body.setLinvel({ x: vxBack, y: 0 }, true);
  applyPlantSlideBrake(
    airborneFoot,
    null,
    world,
    flatHandle,
    ANTI_SCOOT_MAX,
  );
  const airborneVx = airborneFoot.joints[0]!.body.linvel().x;
  assert(
    Math.abs(airborneVx - vxBack) < 1e-6,
    `near-ground non-contact should not receive anti-scoot (vx=${airborneVx.toFixed(3)})`,
  );

  destroyCreature(world, airborneFoot);
  destroyCreature(world, tractionRig);
  destroyCreature(world, obstacleFoot);
  destroyObstacles(world, flatHandle);
  destroyCreature(world, groundFoot);

  console.log(
    `ramp grip OK slideDown=${slideDown.toFixed(3)} downKeep=${(alongDown / downhillAlong).toFixed(3)} upKeep=${(alongUp / uphillAlong).toFixed(3)} ballSlide=${ballSlide.toFixed(3)} flatBackVx=${groundBack.toFixed(3)}`,
  );
}

async function assertTerrainHeightfield(): Promise<void> {
  assert(featureFlags.terrainHeightfield, 'terrainHeightfield flag should be on');
  const sine = makeSineTerrain({
    startX: 0,
    endX: 40,
    amplitude: 1.5,
    sampleCount: 41,
    waves: 2,
  });
  // Avoid peaks/troughs (zero derivative); u≈0.05 → rising flank for waves=2.
  const grade = sampleTerrainGrade(sine, 2);
  assert(Math.abs(grade) > 0.01, `expected non-zero grade, got ${grade}`);
  assert(sampleTerrainHeight(sine, 20) > 0, 'height at midspan');

  const sim = new Simulation();
  await sim.init();
  if (!sim.world) throw new Error('no world');

  const handle = spawnTerrainHeightfield(sim.world, sine);
  assert(!!handle, 'heightfield spawned');
  assert(handle!.visual.points.length >= 2, 'terrain polyline');
  destroyTerrain(sim.world, handle);

  const plateau = {
    startX: -4,
    endX: 4,
    amplitude: 1,
    samples: new Array(17).fill(1) as number[],
  };
  const env = flatGroundEnv('Smoke Terrain');
  env.terrain = plateau;
  sim.setEnvironment(env);
  sim.loadDesign(cloneDesign(SIMPLE_HOPPER));
  sim.driveMode = 'idle';
  for (let i = 0; i < 150; i++) sim.step(FIXED_DT);
  const snap = sim.snapshot();
  assert(snap.terrain !== null && snap.terrain.points.length >= 2, 'snap terrain');
  for (const j of snap.joints) {
    assert(Number.isFinite(j.x) && Number.isFinite(j.y), 'joint finite on terrain');
  }
  const minY = Math.min(...snap.joints.map((j) => j.y));
  assert(minY > 0.55, `hopper should rest on plateau, minY=${minY}`);

  sim.setEnvironment(flatGroundEnv());
  console.log('terrain heightfield OK');
}

function assertTerrainPaint(): void {
  const flat = studioSineTerrain({
    startX: 0,
    endX: 40,
    amplitude: 2,
    waves: 1,
    sampleCount: 21,
  });
  assert(flat.waves === 1, 'studio sine stores waves');
  const painted = paintTerrainAt(flat, 20, 5);
  assert(painted.waves === undefined, 'paint drops procedural waves');
  assert(painted.amplitude >= 5 - 1e-6, `paint raises amplitude, got ${painted.amplitude}`);
  const mid = sampleTerrainHeight(painted, 20);
  assert(mid > 4.5, `painted peak ~5, got ${mid}`);
  const scaled = setTerrainAmplitude(painted, 10);
  const mid2 = sampleTerrainHeight(scaled, 20);
  assert(mid2 > mid * 1.5, `difficulty scales height ${mid} → ${mid2}`);
  const rough = studioSineTerrain({ waves: 8, amplitude: 2, startX: 0, endX: 40 });
  const mild = studioSineTerrain({ waves: 1, amplitude: 2, startX: 0, endX: 40 });
  assert(rough.waves === 8 && mild.waves === 1, 'frequency stored on sine terrain');
  assert(
    rough.samples.some((s, i) => Math.abs(s - mild.samples[i]) > 0.05),
    'frequency should change the sine profile',
  );
  console.log('terrain paint / procedural OK');
}

async function assertLaunchPad(): Promise<void> {
  assert(featureFlags.launchPads, 'launchPads flag should be on');
  assert(featureFlags.staticObstacles, 'staticObstacles flag should be on');
  const sim = new Simulation();
  await sim.init();
  if (!sim.world) throw new Error('no world');

  const apex = LAUNCH_PAD_APEX_H;
  const env = flatGroundEnv('Smoke Launch Pad');
  env.obstacles = [
    {
      id: 'pad0',
      kind: 'pad',
      x: 0,
      y: 0.7,
      w: 20,
      h: 1.4,
      launchApex: apex,
    },
    {
      id: 'pad1',
      kind: 'pad',
      x: 40,
      y: 0.7,
      w: 20,
      h: 1.4,
      launchApex: apex,
    },
  ];
  env.spawn = { x: 0, y: 2.75 };
  sim.setEnvironment(env);
  sim.loadDesign(cloneDesign(SIMPLE_HOPPER));
  sim.driveMode = 'idle';

  let peakY = -Infinity;
  let launched = false;
  for (let i = 0; i < 320; i++) {
    sim.step(FIXED_DT);
    const joints = sim.creature!.joints;
    const avgY =
      joints.reduce((s, j) => s + j.body.translation().y, 0) / joints.length;
    peakY = Math.max(peakY, avgY);
    const maxVy = Math.max(...joints.map((j) => j.body.linvel().y));
    if (maxVy > 40) launched = true;
  }
  assert(launched, 'launch pad should impart upward velocity');
  assert(
    peakY >= LAUNCH_PAD_APEX_MIN * 0.45,
    `expected peak near apex ${apex}, got ${peakY.toFixed(1)}`,
  );
  assert(
    peakY <= LAUNCH_PAD_APEX_MAX * 1.25,
    `peak ${peakY.toFixed(1)} exceeds max apex band (${LAUNCH_PAD_APEX_MAX})`,
  );
  assert(
    peakY < 2500,
    `launch should not use old 10× power; peak=${peakY.toFixed(1)}`,
  );

  assert(sim.launchPadSpent(), 'pad0 should be spent after first launch');
  assert(sim.launchPadSpentCount() === 1, 'only pad0 spent so far');

  // Same pad must not re-fire while a second pad remains armed.
  for (let i = 0; i < 120; i++) sim.step(FIXED_DT);
  assert(sim.launchPadSpentCount() === 1, 'pad0 must stay spent; pad1 unused');

  // Place creature onto the second pad — it should still fire once.
  const placeOnPad = (padX: number, padY: number) => {
    const creature = sim.creature!;
    const bodies = [
      ...creature.joints.map((j) => j.body),
      ...creature.bones.map((b) => b.body),
    ];
    const cx =
      creature.joints.reduce((s, j) => s + j.body.translation().x, 0) /
      creature.joints.length;
    const cy =
      creature.joints.reduce((s, j) => s + j.body.translation().y, 0) /
      creature.joints.length;
    const dx = padX - cx;
    const dy = padY + 2.75 - cy;
    for (const b of bodies) {
      const t = b.translation();
      b.setTranslation({ x: t.x + dx, y: t.y + dy }, true);
      b.setLinvel({ x: 0, y: 0 }, true);
      b.setAngvel(0, true);
      b.wakeUp();
    }
  };

  placeOnPad(40, 0.7);
  let launched2 = false;
  let peak2 = -Infinity;
  for (let i = 0; i < 320; i++) {
    sim.step(FIXED_DT);
    const joints = sim.creature!.joints;
    const avgY =
      joints.reduce((s, j) => s + j.body.translation().y, 0) / joints.length;
    peak2 = Math.max(peak2, avgY);
    const maxVy = Math.max(...joints.map((j) => j.body.linvel().y));
    if (maxVy > 40) launched2 = true;
  }
  assert(launched2, 'second pad should still launch');
  assert(sim.launchPadSpentCount() === 2, 'both pads spent after second launch');
  assert(
    peak2 >= LAUNCH_PAD_APEX_MIN * 0.45,
    `second pad peak near apex ${apex}, got ${peak2.toFixed(1)}`,
  );

  // Returning to pad0 must not re-fire.
  placeOnPad(0, 0.7);
  for (let i = 0; i < 120; i++) sim.step(FIXED_DT);
  assert(
    sim.launchPadSpentCount() === 2,
    'returning to pad0 must not create a third fire',
  );

  for (const j of sim.snapshot().joints) {
    assert(Number.isFinite(j.x) && Number.isFinite(j.y), 'joint finite after launch');
  }
  sim.setEnvironment(flatGroundEnv());
  console.log(
    `launch pad OK peakY=${peakY.toFixed(1)} (target ~${apex}, per-pad once/run)`,
  );

  // Winged + max apex used to NaN (aero v² × boost) and panic Rapier WASM.
  const aeroSim = new Simulation();
  await aeroSim.init();
  const aeroEnv = flatGroundEnv('Smoke Launch Pad Aero');
  aeroEnv.obstacles = [
    {
      id: 'pad0',
      kind: 'pad',
      x: 0,
      y: 0.7,
      w: 30,
      h: 1.4,
      launchApex: LAUNCH_PAD_APEX_MAX,
    },
    {
      id: 'pad1',
      kind: 'pad',
      x: 40,
      y: 0.7,
      w: 30,
      h: 1.4,
      launchApex: LAUNCH_PAD_APEX_MAX,
    },
  ];
  aeroEnv.spawn = { x: 0, y: 4 };
  aeroSim.setEnvironment(aeroEnv);
  aeroSim.loadDesign(cloneDesign(SIMPLE_FLAPPER));
  aeroSim.driveMode = 'idle';
  for (let i = 0; i < 200; i++) aeroSim.step(FIXED_DT);
  assert(aeroSim.launchPadSpentCount() >= 1, 'flapper should fire pad0 at max apex');
  // Seat lowest joint just above pad1 deck (flapper has no marked feet).
  {
    const creature = aeroSim.creature!;
    const bodies = [
      ...creature.joints.map((j) => j.body),
      ...creature.bones.map((b) => b.body),
    ];
    const cx =
      creature.joints.reduce((s, j) => s + j.body.translation().x, 0) /
      creature.joints.length;
    let minY = Infinity;
    for (const j of creature.joints) {
      minY = Math.min(minY, j.body.translation().y);
    }
    const dx = 40 - cx;
    const dy = 0.7 + 1.4 / 2 + JOINT_RADIUS + 0.05 - minY;
    for (const b of bodies) {
      const t = b.translation();
      b.setTranslation({ x: t.x + dx, y: t.y + dy }, true);
      b.setLinvel({ x: 0, y: -2 }, true);
      b.setAngvel(0, true);
      b.wakeUp();
    }
  }
  let aeroLaunched2 = false;
  for (let i = 0; i < 320; i++) {
    aeroSim.step(FIXED_DT);
    const maxVy = Math.max(
      ...aeroSim.creature!.joints.map((j) => j.body.linvel().y),
    );
    if (maxVy > 40) aeroLaunched2 = true;
    for (const j of aeroSim.snapshot().joints) {
      assert(
        Number.isFinite(j.x) && Number.isFinite(j.y),
        `flapper joint finite after second max-apex pad (step ${i})`,
      );
    }
  }
  assert(aeroLaunched2, 'flapper second max-apex pad should launch');
  assert(
    aeroSim.launchPadSpentCount() === 2,
    'flapper second max-apex pad should fire once',
  );
  console.log('launch pad aero OK (flapper max-apex ×2, finite)');
}

async function assertLaunchTower(): Promise<void> {
  assert(featureFlags.launchTower, 'launchTower flag should be on');
  const sim = new Simulation();
  await sim.init();
  if (!sim.world) throw new Error('no world');

  const handle = spawnLaunchTower(sim.world, {
    x: 0,
    baseW: 3.5,
    height: 1.4,
  });
  assert(handle.bodies.length >= 2, 'stem + deck bodies');
  assert(handle.visuals.some((v) => v.part === 'stem'), 'stem visual');
  assert(handle.visuals.some((v) => v.part === 'deck'), 'deck visual');
  destroyTower(sim.world, handle);

  const env = flatGroundEnv('Smoke Tower');
  env.tower = { x: 0, baseW: 4, height: 1.3 };
  // Spawn on the deck — higher Max-combined grip can eject a ground spawn
  // that used to bounce up the stem under Averaged μ.
  env.spawn = { x: 0, y: 1.05 };
  sim.setEnvironment(env);
  sim.loadDesign(cloneDesign(SIMPLE_HOPPER));
  sim.driveMode = 'idle';
  for (let i = 0; i < 150; i++) sim.step(FIXED_DT);
  const snap = sim.snapshot();
  assert(snap.tower.length >= 2, 'snapshot tower visuals');
  for (const j of snap.joints) {
    assert(Number.isFinite(j.x) && Number.isFinite(j.y), 'joint finite on tower');
  }
  const minY = Math.min(...snap.joints.map((j) => j.y));
  assert(minY > 0.7, `hopper should rest on deck, minY=${minY}`);

  sim.setEnvironment(flatGroundEnv());
  console.log('launch tower OK');
}

async function assertJumpTaskScores(): Promise<void> {
  const sim = new Simulation();
  await sim.init();
  const shape = shapeForDesign(SIMPLE_HOPPER);
  const w = randomWeights(shape, createRng(7));
  const result = evaluateTaskEpisode(
    sim,
    cloneDesign(SIMPLE_HOPPER),
    shape,
    w,
    'jump',
    3,
  );
  assert(Number.isFinite(result.fitness), 'jump fitness finite');
  assert(result.peakHeight >= 0, 'peakHeight tracked');
  console.log(`jump task OK fitness=${result.fitness.toFixed(3)} peak=${result.peakHeight.toFixed(3)}`);
}

async function assertMotorTorqueMoves(): Promise<void> {
  assert(featureFlags.motorWheels, 'motorWheels flag should be on');
  assert(
    MOTOR_GAP_PAST_X === 36,
    'motor-gap credit starts at the landing slab (x=36), not the approach',
  );

  const wheelsOnly = cloneDesign(MOTOR_CART);
  wheelsOnly.name = 'Wheels Only Cart';
  wheelsOnly.muscles = [];
  assert(countWheelActuators(wheelsOnly.joints) === 2, 'cart has 2 wheels');
  assert(
    countDesignActuatorChannels(wheelsOnly, true) === 2,
    'wheels-only channels = 2',
  );
  assert(designHasActuators(wheelsOnly, true), 'wheels-only is trainable');
  assert(
    shapeForDesign(wheelsOnly).outputCount === 2,
    'wheels-only brain outputs = 2',
  );
  const wheelDrives = extractWheelDrives(wheelsOnly, [0.5, -0.25], true);
  assert(
    wheelDrives[0] === 0.5 && wheelDrives[1] === -0.25,
    'wheel drives are dedicated channels',
  );

  const withMuscles = cloneDesign(MOTOR_CART);
  const muscleCh =
    countDesignActuatorChannels(withMuscles, true) -
    countWheelActuators(withMuscles.joints);
  assert(
    shapeForDesign(withMuscles).outputCount ===
      muscleCh + countWheelActuators(withMuscles.joints),
    'cart shape includes muscle + wheel channels',
  );

  const sim = new Simulation();
  await sim.init();
  sim.setTask('motor');
  sim.loadDesign(wheelsOnly);
  sim.driveMode = 'manual';
  sim.setAllManual(1);
  assert(
    sim.manualDrives.length === 2,
    `wheels-only manual drives length (got ${sim.manualDrives.length})`,
  );
  const startX =
    sim.creature!.joints.reduce((s, j) => s + j.body.translation().x, 0) /
    sim.creature!.joints.length;
  for (let i = 0; i < 180; i++) sim.step(FIXED_DT);
  const endX =
    sim.creature!.joints.reduce((s, j) => s + j.body.translation().x, 0) /
    sim.creature!.joints.length;
  console.log(`wheels-only cart Δx=${(endX - startX).toFixed(3)}`);
  assert(
    endX > startX + 0.15,
    `wheels-only cart should move +X (Δx=${endX - startX})`,
  );
  console.log('motor torque OK (wheels as brain actuators)');
}

async function assertFreeWheelsRollWithoutTorqueChannels(): Promise<void> {
  assert(featureFlags.freeWheels, 'freeWheels flag should be on');

  const cart = cloneDesign(MOTOR_CART);
  cart.name = 'Free Wheel Cart';
  cart.joints = cart.joints.map((j) =>
    j.isWheel
      ? { ...j, wheelDrive: 'free' as const, motorStrength: undefined }
      : j,
  );
  assert(
    cart.joints.filter((j) => jointIsFreeWheel(j)).length === 2,
    'cart has 2 free wheels',
  );
  assert(
    cart.joints.filter((j) => jointIsMotorWheel(j)).length === 0,
    'no motor wheels on free cart',
  );
  assert(
    countWheelActuators(cart.joints) === 0,
    'free wheels are not brain actuators',
  );
  assert(
    freeWheelDenialForGoal(cart, 'run') != null,
    'run forbids free wheels',
  );
  assert(
    freeWheelDenialForGoal(cart, 'roll') == null,
    'roll allows free wheels',
  );
  assert(
    freeWheelDenialForGoal(cart, 'jump') == null,
    'jump allows free wheels',
  );

  // Free wheels-only: no actuators, so manual drive cannot motor them forward.
  const wheelsOnly = cloneDesign(cart);
  wheelsOnly.muscles = [];
  assert(
    countDesignActuatorChannels(wheelsOnly, true) === 0,
    'free wheels-only has zero actuators',
  );
  const torqueProbe = new Simulation();
  await torqueProbe.init();
  torqueProbe.setTask('roll');
  torqueProbe.loadDesign(wheelsOnly);
  torqueProbe.driveMode = 'manual';
  torqueProbe.setAllManual(1);
  const t0 =
    torqueProbe.creature!.joints.reduce((s, j) => s + j.body.translation().x, 0) /
    torqueProbe.creature!.joints.length;
  for (let i = 0; i < 120; i++) torqueProbe.step(FIXED_DT);
  const t1 =
    torqueProbe.creature!.joints.reduce((s, j) => s + j.body.translation().x, 0) /
    torqueProbe.creature!.joints.length;
  assert(
    Math.abs(t1 - t0) < 0.5,
    `free wheels-only must not motor-drive (Δx=${t1 - t0})`,
  );

  // Coasting: impart +X velocity; friction rollers should keep rolling forward.
  const coast = new Simulation();
  await coast.init();
  coast.setTask('roll');
  coast.loadDesign(wheelsOnly);
  coast.driveMode = 'idle';
  for (const j of coast.creature!.joints) {
    j.body.setLinvel({ x: 4, y: 0 }, true);
  }
  const c0 =
    coast.creature!.joints.reduce((s, j) => s + j.body.translation().x, 0) /
    coast.creature!.joints.length;
  for (let i = 0; i < 180; i++) coast.step(FIXED_DT);
  const c1 =
    coast.creature!.joints.reduce((s, j) => s + j.body.translation().x, 0) /
    coast.creature!.joints.length;
  console.log(`free-wheel coast Δx=${(c1 - c0).toFixed(3)}`);
  assert(
    c1 > c0 + 1,
    `free-wheel cart should coast on friction (Δx=${c1 - c0})`,
  );
  console.log('free wheels OK (friction rollers, Roll goal)');
}

async function assertWheelRadiusIsPhysical(): Promise<void> {
  async function restWheelY(radius: number): Promise<{
    authored: number;
    collider: number;
    y: number;
  }> {
    const design = cloneDesign(MOTOR_CART);
    design.muscles = [];
    design.wheelRadius = radius;
    const sim = new Simulation();
    await sim.init();
    sim.setTask('motor');
    sim.loadDesign(design);
    sim.driveMode = 'idle';
    const wheels = sim.creature!.joints.filter((j) => j.isWheel);
    assert(wheels.length === 2, 'cart still has 2 wheels');
    const authored = wheels[0]!.radius;
    const collider = wheels[0]!.body.collider(0).radius();
    for (let i = 0; i < 180; i++) sim.step(FIXED_DT);
    const y =
      wheels.reduce((s, j) => s + j.body.translation().y, 0) / wheels.length;
    return { authored, collider, y };
  }

  const small = await restWheelY(JOINT_RADIUS);
  const large = await restWheelY(0.84);
  console.log(
    `wheel radius small r=${small.authored.toFixed(3)} col=${small.collider.toFixed(3)} y=${small.y.toFixed(3)} ` +
      `large r=${large.authored.toFixed(3)} col=${large.collider.toFixed(3)} y=${large.y.toFixed(3)}`,
  );
  assert(
    Math.abs(small.authored - JOINT_RADIUS) < 1e-6 &&
      Math.abs(small.collider - JOINT_RADIUS) < 1e-6,
    'default wheel collider matches JOINT_RADIUS',
  );
  assert(
    Math.abs(large.authored - 0.84) < 1e-6 &&
      Math.abs(large.collider - 0.84) < 1e-6,
    'authored wheelRadius must set the Rapier ball, not just the draw radius',
  );
  assert(
    large.y > small.y + 0.3,
    `larger wheels should rest higher (Δy=${large.y - small.y})`,
  );

  const live = cloneDesign(MOTOR_CART);
  live.muscles = [];
  const sim = new Simulation();
  await sim.init();
  sim.loadDesign(live);
  sim.setWheelRadius(0.84);
  const liveWheel = sim.creature!.joints.find((j) => j.isWheel)!;
  assert(
    Math.abs(liveWheel.radius - 0.84) < 1e-6 &&
      Math.abs(liveWheel.body.collider(0).radius() - 0.84) < 1e-6,
    'setWheelRadius live-retunes the collider',
  );
  sim.setWheelRadius(99);
  assert(
    Math.abs(liveWheel.body.collider(0).radius() - WHEEL_RADIUS_MAX) < 1e-6,
    'wheel radius clamps to WHEEL_RADIUS_MAX',
  );
  console.log('wheel radius physical OK');
}

async function assertAeroSlowsFall(): Promise<void> {
  assert(featureFlags.aeroLikeForces, 'aeroLikeForces flag should be on');
  async function fallY(withAero: boolean): Promise<number> {
    const design = cloneDesign(SIMPLE_GLIDER);
    if (!withAero) {
      for (const b of design.bones) {
        b.aeroArea = 0;
        delete b.aeroType;
      }
    }
    // Drop from higher by shifting joints up
    for (const j of design.joints) j.y += 4;
    const sim = new Simulation();
    await sim.init();
    sim.setTask('flight');
    sim.loadDesign(design);
    sim.driveMode = 'idle';
    // Sample mid-air (before ground contact) so soft-CCD ground settle cannot mask drag.
    for (let i = 0; i < 45; i++) sim.step(FIXED_DT);
    const joints = sim.creature!.joints;
    return joints.reduce((s, j) => s + j.body.translation().y, 0) / joints.length;
  }
  const yAero = await fallY(true);
  const yBare = await fallY(false);
  console.log(`aero avgY=${yAero.toFixed(3)} bare avgY=${yBare.toFixed(3)}`);
  assert(yAero > yBare + 0.05, 'aero body should fall slower (higher avgY)');
  console.log('aero-like OK');
}

function assertWingPairValidation(): void {
  assert(featureFlags.structuralAeroParts, 'structuralAeroParts flag should be on');
  assert(wingPairOk(SIMPLE_FLAPPER), 'flapper should have paired wings');
  assert(countWings(SIMPLE_FLAPPER) === 2, 'flapper wing count');
  const odd = cloneDesign(SIMPLE_FLAPPER);
  odd.bones = odd.bones.filter((b) => b.id !== 2);
  assert(!wingPairOk(odd), 'odd wing count should fail pair check');
  console.log('wing pair validation OK');
}

/** High-area paired wings under sine should climb vs the same body with aero off. */
async function assertWingFlapClimb(): Promise<void> {
  assert(featureFlags.structuralAeroParts, 'structuralAeroParts flag should be on');
  const winged: CreatureDesign = {
    name: 'Smoke Flapper',
    joints: [
      { id: 1, x: -2.2, y: 2.4 },
      { id: 2, x: 2.2, y: 2.4 },
      { id: 3, x: 0.0, y: 1.8, isHead: true },
      { id: 4, x: 0.0, y: 0.9, isFoot: true },
    ],
    bones: [
      { id: 1, startJointId: 1, endJointId: 3, aeroArea: 8, aeroType: 'wing' },
      { id: 2, startJointId: 2, endJointId: 3, aeroArea: 8, aeroType: 'wing' },
      { id: 3, startJointId: 3, endJointId: 4 },
    ],
    muscles: [
      { id: 1, startBoneId: 1, endBoneId: 3, canExpand: true, strength: 400 },
      { id: 2, startBoneId: 2, endBoneId: 3, canExpand: true, strength: 400 },
      { id: 3, startBoneId: 1, endBoneId: 2, canExpand: true, strength: 220 },
    ],
  };
  const bare = cloneDesign(winged);
  for (const b of bare.bones) {
    b.aeroArea = 0;
    delete b.aeroType;
  }

  async function peakAfterFlap(design: CreatureDesign): Promise<{
    grounded: number;
    peak: number;
  }> {
    const sim = new Simulation();
    await sim.init();
    sim.setTask('flight');
    sim.loadDesign(cloneDesign(design));
    sim.driveMode = 'idle';
    for (let i = 0; i < 150; i++) sim.step(FIXED_DT);
    const joints = () => sim.creature!.joints;
    const avg = () =>
      joints().reduce((s, j) => s + j.body.translation().y, 0) / joints().length;
    const grounded = avg();
    sim.driveMode = 'sine';
    let peak = grounded;
    for (let i = 0; i < 420; i++) {
      sim.step(FIXED_DT);
      peak = Math.max(peak, avg());
    }
    return { grounded, peak };
  }

  const withWings = await peakAfterFlap(winged);
  const without = await peakAfterFlap(bare);
  const climbW = withWings.peak - withWings.grounded;
  const climbB = without.peak - without.grounded;
  console.log(
    `wing flap climbW=${climbW.toFixed(3)} climbB=${climbB.toFixed(3)} peakW=${withWings.peak.toFixed(3)} peakB=${without.peak.toFixed(3)}`,
  );
  assert(climbW > climbB + 0.35, 'winged sine flapper should climb more than bare');
  assert(climbW > 0.4, 'winged sine flapper should gain clear height');
  console.log('wing flap climb OK');
}

async function assertParachuteSlowsFall(): Promise<void> {
  assert(featureFlags.structuralAeroParts, 'structuralAeroParts flag should be on');
  async function fallY(withChute: boolean): Promise<number> {
    const design = cloneDesign(CHUTE_DROPPER);
    if (!withChute) {
      for (const b of design.bones) {
        b.aeroArea = 0;
        delete b.aeroType;
      }
    }
    for (const j of design.joints) j.y += 5;
    const sim = new Simulation();
    await sim.init();
    sim.setTask('flight');
    sim.loadDesign(design);
    sim.driveMode = 'idle';
    for (let i = 0; i < 100; i++) sim.step(FIXED_DT);
    const joints = sim.creature!.joints;
    return joints.reduce((s, j) => s + j.body.translation().y, 0) / joints.length;
  }
  const yChute = await fallY(true);
  const yBare = await fallY(false);
  console.log(`chute avgY=${yChute.toFixed(3)} bare avgY=${yBare.toFixed(3)}`);
  assert(yChute > yBare + 0.08, 'parachute should fall slower (higher avgY)');
  console.log('parachute fall OK');
}

/**
 * Horizontal coast (zero-g): chute stays deflated / streams and keeps more +X
 * than legacy always-on aero. Vertical fall: chute inflates.
 */
async function assertParachuteStreamsForward(): Promise<void> {
  assert(featureFlags.structuralAeroParts, 'structuralAeroParts flag should be on');

  async function coastEndVx(mode: 'parachute' | 'legacy'): Promise<number> {
    const design = cloneDesign(CHUTE_DROPPER);
    for (const b of design.bones) {
      if ((b.aeroArea ?? 0) <= 0) continue;
      if (mode === 'legacy') delete b.aeroType;
      else b.aeroType = 'parachute';
    }
    for (const j of design.joints) j.y += 3;
    const sim = new Simulation();
    await sim.init();
    sim.world!.gravity = { x: 0, y: 0 };
    sim.setTask('flight');
    sim.loadDesign(design);
    sim.driveMode = 'idle';
    for (const j of sim.creature!.joints) {
      j.body.setLinvel({ x: 6, y: 0 }, true);
    }
    for (const b of sim.creature!.bones) {
      b.body.setLinvel({ x: 6, y: 0 }, true);
    }
    for (let i = 0; i < 60; i++) sim.step(FIXED_DT);
    const joints = sim.creature!.joints;
    return joints.reduce((s, j) => s + j.body.linvel().x, 0) / joints.length;
  }

  async function meanInflationAfterFall(): Promise<number> {
    const design = cloneDesign(CHUTE_DROPPER);
    for (const j of design.joints) j.y += 5;
    const sim = new Simulation();
    await sim.init();
    sim.setTask('flight');
    sim.loadDesign(design);
    sim.driveMode = 'idle';
    for (let i = 0; i < 45; i++) sim.step(FIXED_DT);
    const chutes = sim.creature!.bones.filter((b) => b.aeroType === 'parachute');
    assert(chutes.length > 0, 'expected parachute bones');
    return chutes.reduce((s, b) => s + b.chuteInflation, 0) / chutes.length;
  }

  const vxPara = await coastEndVx('parachute');
  const vxLegacy = await coastEndVx('legacy');
  console.log(
    `stream vxPara=${vxPara.toFixed(3)} vxLegacy=${vxLegacy.toFixed(3)}`,
  );
  assert(
    vxPara > vxLegacy + 0.2,
    'streaming parachute should keep more forward speed than legacy aero',
  );

  const infl = await meanInflationAfterFall();
  console.log(`chute inflation after fall=${infl.toFixed(3)}`);
  assert(infl > 0.35, 'parachute should inflate while falling');
  console.log('parachute stream OK');
}

function countPngs(dir: string): number {
  let n = 0;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) n += countPngs(full);
    else if (name.toLowerCase().endsWith('.png')) n += 1;
  }
  return n;
}

function assertCatalogAndZones(): void {
  const assets = join(
    fileURLToPath(new URL('.', import.meta.url)),
    '../src/assets/bodyParts',
  );
  const pngCount = countPngs(assets);
  assert(pngCount > 50, `expected body-part PNGs, got ${pngCount}`);
  assert(SKILL_ORDER.length === 8, 'eight skills');
  assert(SKILLS.walking.defaultTask === 'run', 'walking → run');
  assert(SKILLS.jumping.defaultTask === 'jump', 'jumping → jump');
  assert(SKILLS.disco.shortLabel === 'Disco', 'disco skill present');
  assert(SKILLS.boxing.defaultTask === 'boxing', 'boxing skill present');
  assert(SKILLS.jousting.defaultTask === 'jousting', 'jousting skill present');
  assert(BUNDLED_MODELS.length === 0, 'no bundled models ship with the product');
  assert(GOAL_CATALOG.length >= 6, 'goal catalog has task families');
  assert(goalsForZone('walking').some((g) => g.id === 'run'), 'walking lists run');
  assert(goalsForZone('walking').some((g) => g.id === 'rough'), 'walking lists rough');
  assert(goalsForZone('walking').some((g) => g.id === 'roll'), 'walking lists roll');
  assert(goalsForZone('walking').length >= 6, 'walking ≥6 goals');
  assert(goalsForZone('jumping').length >= 5, 'jumping ≥5 goals');
  assert(goalsForZone('flying').length >= 5, 'flying ≥5 goals');
  assert(goalsForZone('motor').length >= 5, 'motor ≥5 goals');
  assert(
    goalsForZone('jumping').some((g) => g.id === 'clear_bar'),
    'jumping lists clear_bar',
  );
  assert(
    goalsForZone('flying').some((g) => g.id === 'flight_height'),
    'flying lists flight_height',
  );
  assert(
    goalsForZone('motor').some((g) => g.id === 'motor_ramp'),
    'motor lists motor_ramp',
  );
  assert(
    goalsForZone('free').length ===
      GOAL_CATALOG.filter(
        (g) => g.id !== 'dance' && g.id !== 'boxing' && g.id !== 'jousting',
      ).length,
    'free lists solo evolve goals (excludes dance, boxing, and jousting)',
  );
  assert(goalsForZone('disco').length === 0, 'disco has no evolve goals');
  assert(
    goalsForZone('boxing').some((g) => g.id === 'boxing'),
    'boxing lists points goal',
  );
  assert(
    goalsForZone('jousting').some((g) => g.id === 'jousting'),
    'jousting lists scorecard goal',
  );
  assert(
    GOAL_CATALOG.some((g) => g.id === 'dance'),
    'dance goal present for saved-model labeling',
  );
  assert(defaultGoalForZone('motor').task === 'motor', 'motor skill default');
  console.log(
    `catalog OK pngs=${pngCount} skills=${SKILL_ORDER.length} goals=${GOAL_CATALOG.length} bundled=${BUNDLED_MODELS.length}`,
  );
}

function assertPackages(): void {
  ensureLocalStorage();
  const saved = saveNewPackage(cloneDesign(SIMPLE_HOPPER), {
    displayName: 'Smoke Pack',
    source: 'user',
  });
  assert(saved.ok, 'save package');
  assert(saved.ok && saved.value.schemaVersion === CREATURE_PACKAGE_SCHEMA, 'schema');
  const all = loadCreaturePackages();
  assert(all.some((p) => p.displayName === 'Smoke Pack'), 'package listed');
  if (saved.ok) deletePackage(saved.value.id);
  console.log('creature packages OK');
}

function assertSecretGoals(): void {
  ensureLocalStorage();
  clearSecretDiscoveries();
  assert(featureFlags.secretGoals, 'secretGoals flag should be on');
  assert(SECRET_GOALS.length === 100, 'one hundred discoverable secrets');

  const hopper = cloneDesign(SIMPLE_HOPPER);
  const motorDef = SECRET_GOALS.find((g) => g.id === 'motor_wheelie');
  assert(!!motorDef, 'motor_wheelie defined');
  assert(!secretEligible(hopper, motorDef!), 'hopper ineligible for wheeled secret');
  assert(
    secretEligible(cloneDesign(MOTOR_CART), motorDef!),
    'motor cart eligible for wheeled secret',
  );

  const zeroHero = evaluateSecretGoals({
    task: 'run',
    metrics: { ...emptyMetrics(), distance: 0.1, fell: false },
    design: hopper,
    episodeSeconds: 10,
  });
  assert(zeroHero.includes('run_zero_hero'), `expected run_zero_hero, got ${zeroHero}`);

  const recorded = recordDiscovery({
    secretGoalId: 'run_zero_hero',
    discoveredAt: new Date().toISOString(),
    modelName: 'Smoke',
    activeTask: 'run',
    context: 'evolve',
  });
  assert(recorded, 'first discovery records');
  assert(isSecretDiscovered('run_zero_hero'), 'ledger has discovery');
  assert(
    !recordDiscovery({
      secretGoalId: 'run_zero_hero',
      discoveredAt: new Date().toISOString(),
      modelName: 'Smoke',
      activeTask: 'run',
      context: 'evolve',
    }),
    'duplicate discovery idempotent',
  );

  const again = evaluateSecretGoals({
    task: 'run',
    metrics: { ...emptyMetrics(), distance: 0.1, fell: false },
    design: hopper,
    episodeSeconds: 10,
  });
  assert(!again.includes('run_zero_hero'), 'already discovered not re-emitted');
  assert(Object.keys(loadSecretDiscoveries()).length >= 1, 'ledger non-empty');
  clearSecretDiscoveries();
  console.log('secret goals OK');
}

function assertEnvironmentPackages(): void {
  ensureLocalStorage();
  assert(featureFlags.environmentsRepo, 'environmentsRepo flag should be on');
  assert(ENV_THEMES.length === 4, 'four themes');

  const env = flatGroundEnv('Smoke Flat');
  env.theme = 'mint';
  const saved = saveNewEnvironmentPackage(env, {
    displayName: 'Smoke Env',
    source: 'user',
  });
  assert(saved.ok, 'save env package');
  assert(
    saved.ok && saved.value.schemaVersion === ENVIRONMENT_PACKAGE_SCHEMA,
    'env schema',
  );
  const listed = loadEnvironmentPackages();
  assert(listed.some((p) => p.displayName === 'Smoke Env'), 'env package listed');
  assert(
    listEnvironmentsForUi().some((p) => p.id === 'builtin_flat_ground'),
    'builtin flat ground in UI list',
  );

  const json = exportEnvironmentJson(env);
  const round = importEnvironmentJson(json);
  assert(round.ok, 'env import ok');
  assert(round.ok && round.value.theme === 'mint', 'theme round-trip');
  assert(round.ok && round.value.obstacles.length === 0, 'empty obstacles');

  env.obstacles = [
    { id: 'o1', kind: 'box', x: 5, y: 2.5, w: 10, h: 5 },
    { id: 'o2', kind: 'stair', x: 20, y: 0, w: 25, h: 10 },
  ];
  const withObs = exportEnvironmentJson(env);
  const roundObs = importEnvironmentJson(withObs);
  assert(roundObs.ok, 'env with obstacles import ok');
  assert(
    roundObs.ok && roundObs.value.obstacles.length === 2,
    'obstacles round-trip',
  );
  assert(
    !importEnvironmentJson(
      JSON.stringify({
        kind: 'freshstart-environment',
        version: 1,
        environment: {
          name: 'bad',
          theme: 'plain',
          obstacles: [{ id: 'x', kind: 'portal', x: 0, y: 0, w: 1, h: 1 }],
        },
      }),
    ).ok,
    'rejects unknown obstacle kind',
  );

  env.terrain = makeSineTerrain({ startX: 0, endX: 20, amplitude: 1 });
  const withTerrain = exportEnvironmentJson(env);
  const roundTerrain = importEnvironmentJson(withTerrain);
  assert(roundTerrain.ok, 'env with terrain import ok');
  assert(
    roundTerrain.ok &&
      !!roundTerrain.value.terrain &&
      roundTerrain.value.terrain.samples.length >= 2,
    'terrain round-trip',
  );

  env.tower = { x: 2, baseW: 3, height: 5 };
  const withTower = exportEnvironmentJson(env);
  const roundTower = importEnvironmentJson(withTower);
  assert(roundTower.ok, 'env with tower import ok');
  assert(
    roundTower.ok &&
      !!roundTower.value.tower &&
      roundTower.value.tower.height === 5,
    'tower round-trip',
  );

  env.regions = [
    {
      id: 'r1',
      kind: 'penalty',
      x: 0,
      y: 1,
      w: 4,
      h: 2,
      rate: SCORE_REGION_DEFAULT_PENALTY_RATE,
    },
    {
      id: 'r2',
      kind: 'reward',
      x: 5,
      y: 1,
      w: 2,
      h: 2,
      rate: SCORE_REGION_DEFAULT_REWARD_RATE,
    },
    {
      id: 'r3',
      kind: 'hazard',
      x: 8,
      y: 1,
      w: 2,
      h: 2,
      rate: 5,
    },
    {
      id: 'r4',
      kind: 'bonus',
      x: 11,
      y: 1,
      w: 2,
      h: 2,
      rate: 0.5,
    },
  ];
  const withRegions = exportEnvironmentJson(env);
  const roundRegions = importEnvironmentJson(withRegions);
  assert(roundRegions.ok, 'env with regions import ok');
  assert(
    roundRegions.ok && (roundRegions.value.regions?.length ?? 0) === 4,
    'regions round-trip',
  );
  assert(
    !importEnvironmentJson(
      JSON.stringify({
        kind: 'freshstart-environment',
        version: 1,
        environment: {
          name: 'bad-region',
          theme: 'plain',
          obstacles: [],
          regions: [
            { id: 'x', kind: 'lava', x: 0, y: 0, w: 1, h: 1, rate: 1 },
          ],
        },
      }),
    ).ok,
    'rejects unknown region kind',
  );

  if (saved.ok) deleteEnvironmentPackage(saved.value.id);
  console.log('environment packages OK');
}

async function assertScoreRegions(): Promise<void> {
  assert(featureFlags.scoreRegions, 'scoreRegions flag should be on');

  const shape = shapeForDesign(SIMPLE_HOPPER);
  const weights = randomWeights(shape, createRng(7));
  const episodeSeconds = 4;

  async function runWithRegions(
    regions: EnvScoreRegion[],
  ): Promise<Awaited<ReturnType<typeof evaluateTaskEpisode>>> {
    const sim = new Simulation();
    await sim.init();
    const env = flatGroundEnv('Score Region Smoke');
    env.regions = regions;
    sim.setEnvironment(env);
    return evaluateTaskEpisode(
      sim,
      cloneDesign(SIMPLE_HOPPER),
      shape,
      weights,
      'run',
      episodeSeconds,
    );
  }

  const baseline = await runWithRegions([]);
  const penaltyRegion: EnvScoreRegion = {
    id: 'pen',
    kind: 'penalty',
    x: 0,
    y: 1,
    w: 20,
    h: 6,
    rate: 2,
  };
  const withPenalty = await runWithRegions([penaltyRegion]);
  assert(withPenalty.regionPenalty > 0.2, 'penalty should accrue over time');
  assert(
    withPenalty.fitness < baseline.fitness - 0.05 ||
      withPenalty.regionPenalty > 0.5,
    'penalty should lower fitness vs baseline (or accrue meaningfully)',
  );

  const rewardRegion: EnvScoreRegion = {
    id: 'rew',
    kind: 'reward',
    x: 0,
    y: 1,
    w: 20,
    h: 6,
    rate: 1.5,
  };
  const withReward = await runWithRegions([rewardRegion]);
  assert(
    Math.abs(withReward.regionReward - 1.5) < 1e-6,
    `reward should be touch-once flat ${1.5}, got ${withReward.regionReward}`,
  );
  assert(
    withReward.fitness > baseline.fitness - 1e-6,
    'reward should not lower fitness vs baseline',
  );
  assert(
    withReward.regionReward <= rewardRegion.rate + 1e-9,
    'reward must not accumulate with time-in-zone',
  );

  // Continuous bonuses and one-shot hazards provide dense positive shaping and
  // discrete negative events without overloading the legacy region meanings.
  {
    const sim = new Simulation();
    await sim.init();
    sim.setEnvironment(flatGroundEnv('Extended Region Accum'));
    sim.loadDesign(cloneDesign(SIMPLE_HOPPER));
    for (let i = 0; i < 30; i++) sim.step(FIXED_DT);
    const creature = sim.creature!;
    const bonus: EnvScoreRegion = {
      id: 'bonus',
      kind: 'bonus',
      x: 0,
      y: 1,
      w: 20,
      h: 6,
      rate: 2,
    };
    const hazard: EnvScoreRegion = {
      id: 'hazard',
      kind: 'hazard',
      x: 0,
      y: 1,
      w: 20,
      h: 6,
      rate: 5,
    };
    let accum = emptyScoreRegionAccum();
    accum = updateScoreRegionAccum(creature, [bonus, hazard], 0.25, accum, 0);
    assert(Math.abs(accum.reward - 0.5) < 1e-6, 'bonus accrues per second');
    assert(Math.abs(accum.penalty - 5) < 1e-6, 'hazard subtracts once');
    accum = updateScoreRegionAccum(creature, [bonus, hazard], 0.25, accum, 0);
    assert(Math.abs(accum.reward - 1) < 1e-6, 'bonus keeps accruing');
    assert(Math.abs(accum.penalty - 5) < 1e-6, 'hazard does not repeat');
  }

  const landingRegion: EnvScoreRegion = {
    id: 'land',
    kind: 'landing',
    x: 0,
    y: 1,
    w: 20,
    h: 6,
    rate: 12,
  };
  // Grounded episode overlapping landing — no airtime → no credit.
  const groundedLand = await runWithRegions([landingRegion]);
  assert(
    groundedLand.regionReward === 0,
    `landing must not credit before airtime, got ${groundedLand.regionReward}`,
  );

  // Direct accum: after airtime, foot overlap credits once.
  {
    const sim = new Simulation();
    await sim.init();
    sim.setEnvironment(flatGroundEnv('Landing Accum'));
    sim.loadDesign(cloneDesign(SIMPLE_HOPPER));
    for (let i = 0; i < 30; i++) sim.step(FIXED_DT);
    const creature = sim.creature!;
    let accum = emptyScoreRegionAccum();
    accum = updateScoreRegionAccum(
      creature,
      [landingRegion],
      FIXED_DT,
      accum,
      0, sim.world,
    );
    assert(accum.landingReward === 0, 'landing blocked at airTime=0');
    accum = updateScoreRegionAccum(
      creature,
      [landingRegion],
      FIXED_DT,
      accum,
      1, sim.world,
    );
    assert(
      Math.abs(accum.landingReward - 12) < 1e-6,
      `landing should credit 12 after airtime, got ${accum.landingReward}`,
    );
    const again = updateScoreRegionAccum(
      creature,
      [landingRegion],
      FIXED_DT,
      accum,
      1, sim.world,
    );
    assert(
      Math.abs(again.landingReward - 12) < 1e-6,
      'landing must be touch-once',
    );
  }

  const flags = featureFlags as {
    scoreRegions: boolean;
    endEpisodeOnLanding: boolean;
  };
  const prev = flags.scoreRegions;
  flags.scoreRegions = false;
  try {
    const ignored = await runWithRegions([penaltyRegion, rewardRegion]);
    assert(ignored.regionPenalty === 0, 'flag off ignores penalty');
    assert(ignored.regionReward === 0, 'flag off ignores reward');
    assert(
      Math.abs(ignored.fitness - baseline.fitness) < 1e-6,
      'flag off fitness matches baseline',
    );
  } finally {
    flags.scoreRegions = prev;
  }

  // Drop from height into a landing pad — episode should end once landing credits.
  assert(flags.endEpisodeOnLanding, 'endEpisodeOnLanding flag should be on');
  {
    const dropSeconds = 12;
    const sim = new Simulation();
    await sim.init();
    const env = flatGroundEnv('Landing End Early');
    env.spawn = { x: 0, y: 8 };
    env.regions = [
      {
        id: 'land-drop',
        kind: 'landing',
        x: 0,
        y: 1,
        w: 40,
        h: 4,
        rate: 12,
      },
    ];
    sim.setEnvironment(env);
    const landed = await evaluateTaskEpisode(
      sim,
      cloneDesign(SIMPLE_HOPPER),
      shape,
      weights,
      'run',
      dropSeconds,
    );
    assert(
      landed.regionReward >= 12 - 1e-6,
      `drop should credit landing, got ${landed.regionReward}`,
    );
    assert(
      shouldEndEpisodeOnLanding({
        penalty: 0,
        reward: 0,
        landingReward: 12,
        touchedRewardIds: new Set(['land-drop']),
      }),
      'shouldEndEpisodeOnLanding true after credit',
    );
    assert(
      landed.episodeTime < dropSeconds - 0.5,
      `landing should end episode early (${landed.episodeTime}s vs ${dropSeconds}s)`,
    );
    assert(!landed.fell, 'successful landing must not count as a fall');

    const prevEnd = flags.endEpisodeOnLanding;
    flags.endEpisodeOnLanding = false;
    try {
      const simFull = new Simulation();
      await simFull.init();
      simFull.setEnvironment(env);
      const full = await evaluateTaskEpisode(
        simFull,
        cloneDesign(SIMPLE_HOPPER),
        shape,
        weights,
        'run',
        dropSeconds,
      );
      assert(
        full.regionReward >= 12 - 1e-6,
        'flag off still credits landing',
      );
      assert(
        full.episodeTime >= dropSeconds - 1e-6 || full.fell,
        `flag off should run full try or fall-stop, got t=${full.episodeTime} fell=${full.fell}`,
      );
    } finally {
      flags.endEpisodeOnLanding = prevEnd;
    }
  }

  console.log(
    `score regions OK baseline=${baseline.fitness.toFixed(3)} ` +
      `pen=${withPenalty.fitness.toFixed(3)} (Δp=${withPenalty.regionPenalty.toFixed(2)}) ` +
      `rew=${withReward.fitness.toFixed(3)} (+${withReward.regionReward.toFixed(2)}) ` +
      `landing=airborne-gated end-on-landing`,
  );
}

async function assertCourseMarkers(): Promise<void> {
  assert(featureFlags.courseMarkers, 'courseMarkers flag should be on');
  assert(
    GOAL_CATALOG.some((g) => g.id === 'sprint'),
    'sprint goal in catalog',
  );

  const shape = shapeForDesign(SIMPLE_HOPPER);
  const weights = randomWeights(shape, createRng(11));
  const episodeSeconds = 3;

  async function runSprint(
    markers: EnvCourseMarker[],
  ): Promise<Awaited<ReturnType<typeof evaluateTaskEpisode>>> {
    const sim = new Simulation();
    await sim.init();
    const env = flatGroundEnv('Course Marker Smoke');
    env.markers = markers;
    sim.setEnvironment(env);
    return evaluateTaskEpisode(
      sim,
      cloneDesign(SIMPLE_HOPPER),
      shape,
      weights,
      'sprint',
      episodeSeconds,
    );
  }

  const startFinish: EnvCourseMarker[] = [
    {
      id: 's1',
      kind: 'start',
      x: 0,
      y: 1.5,
      w: 8,
      h: 4,
    },
    {
      id: 'f1',
      kind: 'finish',
      x: 0,
      y: 1.5,
      w: 8,
      h: 4,
    },
  ];
  const finished = await runSprint(startFinish);
  assert(finished.finished, 'start+finish at spawn should complete course');
  assert(finished.courseArmed, 'course should arm at start');
  assert(
    finished.finishTime != null && finished.finishTime >= 0,
    'finishTime recorded as race elapsed',
  );
  assert(
    finished.raceTime != null && finished.raceTime >= 0,
    'raceTime exposed on metrics',
  );
  assert(
    finished.fitness >= SPRINT_FINISH_BONUS * 0.5,
    `sprint finish should score meaningfully, got ${finished.fitness}`,
  );

  const gated: EnvCourseMarker[] = [
    {
      id: 's2',
      kind: 'start',
      x: 0,
      y: 1.5,
      w: 8,
      h: 4,
    },
    {
      id: 'c0',
      kind: 'checkpoint',
      order: 0,
      x: 40,
      y: 1.5,
      w: 1,
      h: 3,
    },
    {
      id: 'f2',
      kind: 'finish',
      x: 0,
      y: 1.5,
      w: 8,
      h: 4,
    },
  ];
  const blocked = await runSprint(gated);
  assert(!blocked.finished, 'finish gated until ordered checkpoint');
  assert(blocked.checkpointsHit === 0, 'distant checkpoint not hit');

  const withCp: EnvCourseMarker[] = [
    {
      id: 's3',
      kind: 'start',
      x: 0,
      y: 1.5,
      w: 8,
      h: 4,
    },
    {
      id: 'c1',
      kind: 'checkpoint',
      order: 0,
      x: 0,
      y: 1.5,
      w: 8,
      h: 4,
    },
    {
      id: 'f3',
      kind: 'finish',
      x: 0,
      y: 1.5,
      w: 8,
      h: 4,
    },
  ];
  const cpDone = await runSprint(withCp);
  assert(cpDone.checkpointsHit >= 1, 'checkpoint at spawn credits');
  assert(cpDone.finished, 'finish after checkpoint');
  assert(
    cpDone.fitness >= SPRINT_CHECKPOINT_BONUS,
    'checkpoint contributes to fitness',
  );

  const envRound = flatGroundEnv('Marker Roundtrip');
  envRound.markers = startFinish;
  const json = exportEnvironmentJson(envRound);
  const imported = importEnvironmentJson(json);
  assert(imported.ok, 'env with markers imports');
  if (imported.ok) {
    assert(
      (imported.value.markers ?? []).length === 2,
      'markers survive roundtrip',
    );
  }
  assert(
    !importEnvironmentJson(
      JSON.stringify({
        kind: 'freshstart-environment',
        version: 1,
        environment: {
          ...flatGroundEnv('Bad'),
          markers: [{ id: 'x', kind: 'portal', x: 0, y: 0, w: 1, h: 1 }],
        },
      }),
    ).ok,
    'rejects unknown marker kind',
  );

  const flags = featureFlags as { courseMarkers: boolean };
  const prev = flags.courseMarkers;
  flags.courseMarkers = false;
  try {
    const ignored = await runSprint(startFinish);
    assert(!ignored.finished, 'flag off ignores finish');
    assert(ignored.checkpointsHit === 0, 'flag off ignores checkpoints');
  } finally {
    flags.courseMarkers = prev;
  }

  async function runGoal(
    task: 'run' | 'sprint',
    markers: EnvCourseMarker[],
  ): Promise<Awaited<ReturnType<typeof evaluateTaskEpisode>>> {
    const sim = new Simulation();
    await sim.init();
    const env = flatGroundEnv('Course Bonus Smoke');
    env.markers = markers;
    sim.setEnvironment(env);
    return evaluateTaskEpisode(
      sim,
      cloneDesign(SIMPLE_HOPPER),
      shape,
      weights,
      task,
      episodeSeconds,
    );
  }

  const runBase = await runGoal('run', []);
  const runFinished = await runGoal('run', startFinish);
  assert(runFinished.finished, 'run goal still completes start+finish');
  assert(
    Math.abs(runFinished.courseBonus - SPRINT_FINISH_BONUS) < 1e-6,
    `run on start+finish should pay finish bonus ${SPRINT_FINISH_BONUS}, got ${runFinished.courseBonus}`,
  );
  assert(
    runFinished.fitness + 1e-6 >= runBase.fitness + SPRINT_FINISH_BONUS,
    'run fitness should include the finish bonus',
  );

  const finishOnly: EnvCourseMarker[] = [
    {
      id: 'fo',
      kind: 'finish',
      x: 0,
      y: 1.5,
      w: 8,
      h: 4,
    },
  ];
  const runFinishOnly = await runGoal('run', finishOnly);
  assert(runFinishOnly.finished, 'finish-only still completes (no start gate)');
  assert(
    runFinishOnly.courseBonus === 0,
    'finish-only must not pay the shared course bonus',
  );

  const runCp = await runGoal('run', withCp);
  assert(runCp.checkpointsHit >= 1 && runCp.finished, 'run hits CP then finish');
  assert(
    Math.abs(
      runCp.courseBonus -
        (SPRINT_CHECKPOINT_BONUS + SPRINT_FINISH_BONUS),
    ) < 1e-6,
    `run should pay CP+finish, got ${runCp.courseBonus}`,
  );

  // Race clock: delayed start → finishTime is elapsed since arm, not absolute t.
  {
    const sim = new Simulation();
    await sim.init();
    sim.loadDesign(cloneDesign(SIMPLE_HOPPER));
    const creature = sim.creature;
    assert(!!creature, 'creature for race clock');
    if (!creature) throw new Error('no creature');
    const markers: EnvCourseMarker[] = [
      { id: 'rs', kind: 'start', x: 100, y: 1.5, w: 1, h: 3 },
      { id: 'rf', kind: 'finish', x: 0, y: 1.5, w: 8, h: 4 },
    ];
    let accum = emptyCourseMarkerAccum(markers);
    // t=0.5: at spawn (finish) but not armed yet
    accum = updateCourseMarkerAccum(creature, markers, 0.5, accum);
    assert(!accum.armed, 'distant start should not arm yet');
    assert(courseRaceTime(accum, 0.5) == null, 'timer null before start');
    // Move a joint onto the start gate by temporarily overlapping via marker at spawn
    const armMarkers: EnvCourseMarker[] = [
      { id: 'rs2', kind: 'start', x: 0, y: 1.5, w: 8, h: 4 },
      { id: 'rf2', kind: 'finish', x: 40, y: 1.5, w: 1, h: 3 },
    ];
    accum = emptyCourseMarkerAccum(armMarkers);
    accum = updateCourseMarkerAccum(creature, armMarkers, 1.25, accum);
    assert(accum.armed && accum.startTime === 1.25, 'startTime = arm simTime');
    assert(
      Math.abs((courseRaceTime(accum, 2.0) ?? -1) - 0.75) < 1e-6,
      'live race clock = simTime - startTime',
    );
    // Finish at spawn while armed (finish moved onto creature)
    const doneMarkers: EnvCourseMarker[] = [
      { id: 'rs3', kind: 'start', x: 0, y: 1.5, w: 8, h: 4 },
      { id: 'rf3', kind: 'finish', x: 0, y: 1.5, w: 8, h: 4 },
    ];
    accum = emptyCourseMarkerAccum(doneMarkers);
    accum = updateCourseMarkerAccum(creature, doneMarkers, 0.8, accum);
    assert(accum.finished, 'armed finish completes');
    assert(
      accum.finishTime != null && Math.abs(accum.finishTime) < 1e-6,
      'finishTime is elapsed (~0 when start+finish same step)',
    );
  }

  assert(featureFlags.courseCurriculum, 'courseCurriculum flag on');
  const curriculum = curriculumForPackageId(BUILTIN_GAUNTLET_ENV_ID);
  assert(!!curriculum, 'gauntlet curriculum registered');
  assert(
    GAUNTLET_CURRICULUM.stages.length >= 4,
    'gauntlet has progressive stages',
  );
  const gauntlet = gauntletEnv();
  const stair = gauntlet.obstacles.find((o) => o.kind === 'stair');
  const tower = gauntlet.tower;
  const pit = gauntlet.obstacles.find((o) => o.kind === 'pit');
  const courseFinish = (gauntlet.markers ?? []).find((m) => m.kind === 'finish');
  assert(!!stair && !!tower && !!pit && !!courseFinish, 'gauntlet geometry');
  const stage0 = applyCourseCurriculumStage(GAUNTLET_CURRICULUM, 0);
  const stageTower = applyCourseCurriculumStage(GAUNTLET_CURRICULUM, 1);
  const stagePit = applyCourseCurriculumStage(GAUNTLET_CURRICULUM, 2);
  const stageFull = applyCourseCurriculumStage(GAUNTLET_CURRICULUM, 3);
  const finishX = (env: typeof stage0) =>
    (env.markers ?? []).find((m) => m.kind === 'finish')?.x;
  assert(
    (finishX(stage0) ?? 0) >= stair!.x + stair!.w * 0.85,
    'stage 0 finish at top of stairs',
  );
  assert(
    Math.abs((finishX(stageTower) ?? 0) - tower!.x) < 1,
    'stage 1 finish at tower',
  );
  assert(
    (finishX(stagePit) ?? 0) > pit!.x + pit!.w / 2,
    'stage 2 finish past pit center',
  );
  assert(
    (stage0.markers ?? []).filter((m) => m.kind === 'checkpoint').length === 0,
    'stage 0 has no mid checkpoints (start→stage finish)',
  );
  assert(
    (stageFull.markers ?? []).filter((m) => m.kind === 'checkpoint').length ===
      0,
    'full stage has no mid checkpoints',
  );
  assert(
    finishX(stageFull) === courseFinish!.x,
    'full stage finish at course end',
  );
  assert(stage0.spawn?.x === 0 && stage0.spawn?.y === 0, 'stage spawn at origin');

  // Peak-progress sprint: a "fallen after climb" must outscore a short upright scoot.
  {
    const { scoreTaskPerformance: score } = await import(
      '../src/brain/taskScore.ts'
    );
    const sim = new Simulation();
    await sim.init();
    sim.loadDesign(cloneDesign(SIMPLE_HOPPER));
    const creature = sim.creature!;
    const startX = 0;
    const climber = score(
      'sprint',
      creature,
      startX,
      true,
      0,
      0,
      0,
      0.9,
      0,
      undefined,
      undefined,
      0,
      2,
      40,
    );
    const scooter = score(
      'sprint',
      creature,
      startX,
      false,
      0,
      0,
      0,
      1,
      0,
      undefined,
      undefined,
      0,
      2,
      12,
    );
    assert(
      climber.fitness > scooter.fitness,
      `peak climb after fall (${climber.fitness}) should beat short scoot (${scooter.fitness})`,
    );
  }
  assert(
    finishX(stageFull) === courseFinish!.x,
    'full stage finish at course end',
  );
  const uiEnvs = listEnvironmentsForUi();
  assert(
    uiEnvs.some((p) => p.id === BUILTIN_GAUNTLET_ENV_ID),
    'Gauntlet listed in env picker',
  );

  console.log(
    `course markers OK finish@${(finished.finishTime ?? 0).toFixed(2)}s ` +
      `fitness=${finished.fitness.toFixed(3)} gated=${blocked.finished} ` +
      `cp=${cpDone.checkpointsHit} gauntletStages=${GAUNTLET_CURRICULUM.stages.length}`,
  );
}

async function assertDiscoFloor(): Promise<void> {
  assert(featureFlags.discoMode, 'discoMode flag should be on');
  const env = discoFloorEnv();
  assert(
    env.obstacles.some((o) => o.id === 'disco-wall-l'),
    'disco left wall',
  );
  assert(
    env.obstacles.some((o) => o.id === 'disco-wall-r'),
    'disco right wall',
  );
  const left = env.obstacles.find((o) => o.id === 'disco-wall-l')!;
  const right = env.obstacles.find((o) => o.id === 'disco-wall-r')!;
  assert(left.x < -DISCO_WALL_X * 0.9, `left wall x=${left.x}`);
  assert(right.x > DISCO_WALL_X * 0.9, `right wall x=${right.x}`);

  const sim = new Simulation();
  await sim.init();
  sim.setEnvironment(env);
  sim.loadDesign(cloneDesign(SIMPLE_HOPPER));
  sim.driveMode = 'idle';
  for (let i = 0; i < 90; i++) sim.step(FIXED_DT);
  const snap = sim.snapshot();
  assert(snap.obstacles.length >= 2, 'disco walls in snapshot');
  for (const j of snap.joints) {
    assert(Number.isFinite(j.x) && Number.isFinite(j.y), 'disco joints finite');
    assert(Math.abs(j.x) < DISCO_WALL_X + 2, `joint stayed in arena x=${j.x}`);
  }
  sim.setEnvironment(flatGroundEnv());
  console.log('disco floor OK');
}

function assertDiscoBandRouting(): void {
  const design = cloneDesign(SIMPLE_HOPPER);
  const bands: AudioBands = {
    bass: 1,
    lowMid: 0,
    highMid: 0,
    treble: 0,
    onset: 0,
    energy: 0.25,
  };
  const routing = {
    ...DEFAULT_DISCO_ROUTING,
    bass: { kind: 'muscle' as const, muscleId: design.muscles[0].id },
    lowMid: { kind: 'muscle' as const, muscleId: design.muscles[1].id },
    highMid: { kind: 'auto' as const },
    treble: { kind: 'auto' as const },
    onset: { kind: 'auto' as const },
  };
  const drives = bandsToActuators(
    bands,
    design.muscles.length,
    DEFAULT_DISCO_REACTIVITY,
    { muscles: design.muscles, design, routing },
  );
  assert(drives.length === design.muscles.length, 'drive count');
  assert(Math.abs(drives[0]) > 0.2, `bass routed to muscle 0: ${drives[0]}`);
  assert(Math.abs(drives[1]) < 0.05, `lowMid silent: ${drives[1]}`);
  console.log('disco band routing OK');
}

async function assertSpecialistFlightGoals(): Promise<void> {
  for (const id of [
    'flight_wing',
    'flight_glider',
    'flight_para',
    'flight_height',
    'flight_distance',
  ] as const) {
    assert(
      GOAL_CATALOG.some((g) => g.id === id),
      `${id} should be in goal catalog`,
    );
    assert(
      goalsForZone('flying').some((g) => g.id === id),
      `${id} should appear in flying skill`,
    );
  }

  const sim = new Simulation();
  await sim.init();
  sim.setEnvironment(flatGroundEnv('Flight Specialist Smoke'));
  sim.loadDesign(cloneDesign(SIMPLE_FLAPPER));
  for (let i = 0; i < 20; i++) sim.step(FIXED_DT);
  const wingCreature = sim.creature!;
  const wingMatch = aeroPresenceScale(wingCreature, 'wing');
  const chuteMatchOnWing = aeroPresenceScale(wingCreature, 'parachute');
  assert(wingMatch > chuteMatchOnWing, 'wing body should match wing > para');

  const landingBoost = emptyScoreRegionAccum();
  landingBoost.landingReward = 12;
  const withLand = scoreTaskPerformance(
    'flight_wing',
    wingCreature,
    0,
    false,
    0,
    3,
    2,
    1,
    2,
    landingBoost,
    undefined,
    0,
    2,
    1,
    0,
    0,
  );
  const noLand = scoreTaskPerformance(
    'flight_wing',
    wingCreature,
    0,
    false,
    0,
    3,
    2,
    1,
    2,
    emptyScoreRegionAccum(),
    undefined,
    0,
    2,
    1,
    0,
    0,
  );
  assert(
    withLand.fitness > noLand.fitness + 5,
    `landing mult should boost wing flight fitness (${withLand.fitness} vs ${noLand.fitness})`,
  );
  assert(Number.isFinite(withLand.fitness), 'wing flight fitness finite');

  sim.loadDesign(cloneDesign(SIMPLE_GLIDER));
  for (let i = 0; i < 20; i++) sim.step(FIXED_DT);
  const gliderFit = scoreTaskPerformance(
    'flight_glider',
    sim.creature!,
    0,
    false,
    0,
    2,
    3,
    1,
    1.5,
    emptyScoreRegionAccum(),
    undefined,
    0,
    3,
    5,
    0,
    4,
  );
  assert(Number.isFinite(gliderFit.fitness) && gliderFit.fitness > 0, 'glider scores');

  sim.loadDesign(cloneDesign(CHUTE_DROPPER));
  for (let i = 0; i < 20; i++) sim.step(FIXED_DT);
  const soft = scoreTaskPerformance(
    'flight_para',
    sim.creature!,
    0,
    false,
    0,
    4,
    3,
    1,
    1,
    emptyScoreRegionAccum(),
    undefined,
    0,
    3,
    0,
    2,
    0,
  );
  const hard = scoreTaskPerformance(
    'flight_para',
    sim.creature!,
    0,
    false,
    0,
    4,
    3,
    1,
    1,
    emptyScoreRegionAccum(),
    undefined,
    0,
    3,
    0,
    40,
    0,
  );
  assert(
    soft.fitness > hard.fitness,
    `soft landing should score above hard impact (${soft.fitness} vs ${hard.fitness})`,
  );

  console.log(
    `specialist flight OK wingMatch=${wingMatch.toFixed(2)} ` +
      `landBoost=${(withLand.fitness - noLand.fitness).toFixed(2)}`,
  );
}

async function assertAuthoredMotorGapGoals(): Promise<void> {
  const landingEnv = flatGroundEnv('Authored gap landing');
  landingEnv.obstacles = [
    { id: 'launch', kind: 'ramp', x: 40, y: 5, w: 30, h: 1 },
  ];
  landingEnv.regions = [
    {
      id: 'landing',
      kind: 'landing',
      x: 100,
      y: 5,
      w: 20,
      h: 2,
      rate: 12,
    },
  ];
  landingEnv.markers = [
    { id: 'start', kind: 'start', x: 0, y: 5, w: 2, h: 10 },
    { id: 'finish', kind: 'finish', x: 140, y: 5, w: 2, h: 10 },
  ];
  const landingContext = taskScoreContextForEnvironment(landingEnv, 0);
  assert(
    landingContext.motorGapTarget?.kind === 'landing' &&
      Math.abs((landingContext.motorGapTarget.distance ?? 0) - 90) < 1e-6,
    `authored landing target ${JSON.stringify(landingContext.motorGapTarget)}`,
  );

  const sim = new Simulation();
  await sim.init();
  for (const design of [MOTOR_CART, SIMPLE_HOPPER, SIMPLE_GLIDER]) {
    sim.loadDesign(cloneDesign(design));
    const noLanding = scoreTaskPerformance(
      'motor_gap',
      sim.creature!,
      0,
      false,
      0,
      0,
      0,
      1,
      0,
      emptyScoreRegionAccum(),
      undefined,
      0,
      1,
      150,
      0,
      0,
      landingContext,
    );
    assert(
      noLanding.motorGapTargetReached === false &&
        noLanding.fitness <= 90 * 0.15 + 1e-6,
      `authored gap bypass locked for ${design.name}: ${noLanding.fitness}`,
    );
  }

  sim.loadDesign(cloneDesign(MOTOR_CART));
  const landingAccum = emptyScoreRegionAccum();
  landingAccum.landingReward = 12;
  const landed = scoreTaskPerformance(
    'motor_gap',
    sim.creature!,
    0,
    false,
    0,
    0,
    0,
    1,
    0,
    landingAccum,
    undefined,
    0,
    1,
    150,
    0,
    0,
    landingContext,
  );
  assert(
    landed.motorGapTargetReached === true && landed.fitness > 60,
    `authored landing unlocks past-gap score: ${landed.fitness}`,
  );

  const course = emptyCourseMarkerAccum(landingEnv.markers);
  assert(
    !shouldEndEpisodeOnLanding(landingAccum, course),
    'landing must not end an authored course before its finish',
  );
  assert(
    shouldEndEpisodeOnLanding(landingAccum, { ...course, finished: true }),
    'landing may settle an authored course after its finish',
  );

  const finishEnv = flatGroundEnv('Authored finish gate');
  finishEnv.obstacles = [
    { id: 'ramp', kind: 'ramp', x: 25, y: 3, w: 20, h: 1 },
  ];
  finishEnv.markers = [
    { id: 'start', kind: 'start', x: 0, y: 4, w: 2, h: 8 },
    { id: 'finish', kind: 'finish', x: 80, y: 4, w: 4, h: 8 },
  ];
  const finishContext = taskScoreContextForEnvironment(finishEnv, 0);
  assert(
    finishContext.motorGapTarget?.kind === 'finish' &&
      Math.abs((finishContext.motorGapTarget.distance ?? 0) - 78) < 1e-6,
    `authored finish target ${JSON.stringify(finishContext.motorGapTarget)}`,
  );

  const pitEnv = flatGroundEnv('Authored pit gate');
  pitEnv.obstacles = [
    { id: 'pit', kind: 'pit', x: 60, y: 0, w: 20, h: 8 },
  ];
  const pitContext = taskScoreContextForEnvironment(pitEnv, 0);
  assert(
    pitContext.motorGapTarget?.kind === 'pit' &&
      Math.abs((pitContext.motorGapTarget.distance ?? 0) - 70) < 1e-6,
    `authored pit target ${JSON.stringify(pitContext.motorGapTarget)}`,
  );

  const plainAuthored = flatGroundEnv('Authored without gap semantics');
  plainAuthored.obstacles = [
    { id: 'box', kind: 'box', x: 15, y: 1, w: 2, h: 2 },
  ];
  const plainContext = taskScoreContextForEnvironment(plainAuthored, 0);
  assert(
    plainContext.motorGapTarget?.kind === 'authored' &&
      plainContext.motorGapTarget.distance == null,
    'authored worlds without a gap gate must not inherit built-in x=36',
  );
  console.log('authored motor-gap goals OK (landing, finish, pit, model types)');
}

async function main(): Promise<void> {
  assertCatalogAndZones();
  assertPackages();
  assertSecretGoals();
  assertEnvironmentPackages();
  await assertScoreRegions();
  await assertCourseMarkers();
  await assertClimbCourse();
  await assertTaskCourseNotInvisible();
  await assertRoughCourse();
  await assertStaticObstacles();
  await assertRampGrip();
  await assertTerrainHeightfield();
  assertTerrainPaint();
  await assertLaunchTower();
  await assertLaunchPad();
  await assertSpecialistFlightGoals();
  await assertAuthoredMotorGapGoals();
  await assertJumpTaskScores();
  await assertRoughTaskScores();
  await assertMotorTorqueMoves();
  await assertFreeWheelsRollWithoutTorqueChannels();
  await assertWheelRadiusIsPhysical();
  await assertAeroSlowsFall();
  assertWingPairValidation();
  await assertWingFlapClimb();
  await assertParachuteSlowsFall();
  await assertParachuteStreamsForward();
  await assertDiscoFloor();
  assertDiscoBandRouting();
  console.log('smoke-tasks OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
