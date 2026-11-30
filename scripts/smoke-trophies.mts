import assert from 'node:assert/strict';
import { scoreTaskPerformance } from '../src/brain/taskScore.ts';
import { emptyCourseMarkerAccum, updateCourseMarkerAccum } from '../src/brain/courseMarkers.ts';
import { emptyScoreRegionAccum, updateScoreRegionAccum } from '../src/brain/scoreRegions.ts';
import { avgJointX } from '../src/brain/observations.ts';
import type { TaskId } from '../src/brain/types.ts';
import { SIMPLE_HOPPER } from '../src/creature/presets.ts';
import { cloneDesign } from '../src/creature/types.ts';
import type { EnvCourseMarker, EnvScoreRegion } from '../src/env/types.ts';
import { freeWheelDenialForGoal } from '../src/goals/bodyFit.ts';
import { spawnCreature } from '../src/physics/spawn.ts';
import { createWorld, initRapier } from '../src/physics/world.ts';
import { SECRET_GOALS } from '../src/secrets/definitions.ts';
import { evaluateSecretGoals } from '../src/secrets/eval.ts';
import {
  clearSecretDiscoveries, listDiscoveries, pendingDiscoveryCount,
  recordDiscoveries, recordDiscovery, retryPendingDiscoveries, type SecretGoalDiscovery,
} from '../src/secrets/progress.ts';

const storage = new Map<string,string>();
let full = false;
Object.defineProperty(globalThis, 'localStorage', {value:{
  getItem: (key:string) => storage.get(key) ?? null,
  removeItem: (key:string) => storage.delete(key),
  setItem: (key:string, value:string) => { if(full) throw new Error('Quota exceeded'); storage.set(key,value); },
}, configurable:true});
const ledgerKey = 'freshstart_secret_discoveries_v1';
const design = cloneDesign(SIMPLE_HOPPER);
design.joints[0] = {...design.joints[0],isWheel:true,wheelDrive:'motor'};
design.bones[0] = {...design.bones[0],aeroArea:1,aeroType:'wing'};
const markers: EnvCourseMarker[] = ['start','checkpoint','checkpoint','checkpoint','finish'].map((kind,i)=>({
  kind:kind as EnvCourseMarker['kind'], id:'gate'+i, x:i*3, y:1.5, w:1, h:4, order:i-1,
}));
const regions: EnvScoreRegion[] = [
  {id:'reward',kind:'reward',x:3,y:1.5,w:1,h:4,rate:2},
  {id:'penalty',kind:'hazard',x:6,y:1.5,w:1,h:4,rate:3},
];
type Trial = Partial<{
  distance:number; lifts:number; fall:boolean; peak:number; air:number;
  meanAir:number; speed:number; upright:number; clean:boolean;
}>;
const strong: Trial = {distance:13, lifts:22, peak:5, air:4.5, meanAir:2.1, speed:6, upright:1};
const book = new Map<string,string>();
await initRapier();
const world = createWorld();
try {
  const body = spawnCreature(world,design);
  const baseline = avgJointX(body);
  const coords = body.joints.map(j=>({...j.body.translation()}));
  function exercise(task: TaskId, trial: Trial) {
    assert.equal(freeWheelDenialForGoal(design,task),null);
    const distance=trial.distance ?? 0;
    let gates = emptyCourseMarkerAccum(markers), zones = emptyScoreRegionAccum();
    const visible = trial.clean ? regions.slice(0,1) : regions;
    // Sample a controlled finish pose and ordered traversal through actual marker and zone code.
    for(let i=0;i<=30;i++) {
      body.joints.forEach((j,k)=>j.body.setTranslation({x:coords[k].x+distance*i/30,y:coords[k].y},true));
      gates = updateCourseMarkerAccum(body,markers,.4*i,gates);
      zones = updateScoreRegionAccum(body,visible,.4,zones);
    }
    const metrics = scoreTaskPerformance(task,body,baseline,trial.fall ?? false,trial.lifts ?? 0,
      trial.peak ?? 0,trial.air ?? 0,trial.upright ?? 1,trial.meanAir ?? 0,zones,gates,trial.speed ?? 0,12);
    const input={task,design,metrics,episodeSeconds:12};
    const prior=listDiscoveries().length;
    const ids=evaluateSecretGoals(input);
    if(ids.includes('meta_completionist')) assert.equal(prior,99,'completion requires 99 genuine earlier awards');
    const entries = ids.map(secretGoalId=>({secretGoalId,discoveredAt:new Date().toISOString(),
      modelName:design.name,activeTask:task,context:'replay' as const}));
    for(const entry of recordDiscoveries(entries)) book.set(entry.secretGoalId,task);
    return input;
  }
  const sprint = exercise('sprint',strong);
  assert(sprint.metrics.finished && sprint.metrics.checkpointsHit===3);
  assert(book.has('precision_all_checkpoints') && !book.has('precision_off_task_finish'));
  for(const task of ['run','rough','speed','stay','jump','hang','longjump','flight','climb','motor'] as const) {
    exercise(task,strong);
  }
  exercise('run',{lifts:24}); exercise('run',{distance:-3}); exercise('run',{distance:3,fall:true});
  exercise('run',{...strong,clean:true}); exercise('stay',{peak:1.5});
  exercise('speed',{speed:4.2,distance:5}); exercise('longjump',{distance:7,air:1,peak:2});
  exercise('jump',{}); exercise('jump',{peak:1,air:.5});
  exercise('jump',{air:1,peak:1.2,upright:.1,fall:true}); exercise('hang',{air:1.2,peak:2});
  exercise('flight',{}); exercise('flight',{air:1.3,peak:1.2,meanAir:1,speed:.7,fall:true});
  exercise('climb',{peak:2.8,distance:.1,fall:true});
  exercise('motor',{distance:-3}); exercise('motor',{distance:3,peak:1,fall:true,upright:.1});
  exercise('run',{}); exercise('run',{});
  assert.deepEqual(SECRET_GOALS.filter(g=>!book.has(g.id)).map(g=>g.id),[], 'missing positive evaluator witnesses');
  assert.equal(book.size,100); assert.equal(Object.keys(JSON.parse(storage.get(ledgerKey)!)).length,100);

  clearSecretDiscoveries(); full=true;
  const entry: SecretGoalDiscovery={secretGoalId:'run_zero_hero',modelName:'Pending body',activeTask:'run',
    discoveredAt:'2026-01-01',context:'replay'};
  assert(recordDiscovery(entry)); assert(!recordDiscovery(entry),'only the first discovery can reveal');
  assert.deepEqual(listDiscoveries(),[entry]); assert.equal(pendingDiscoveryCount(),1);
  assert.equal(retryPendingDiscoveries(),false); assert(!storage.has(ledgerKey));
  full=false; assert(retryPendingDiscoveries()); assert.equal(pendingDiscoveryCount(),0);
  assert.deepEqual(JSON.parse(storage.get(ledgerKey)!),{run_zero_hero:entry}); assert(!recordDiscovery(entry));
  console.log('100 positive trophy witnesses, 99 genuine prior awards before Completionist, and pending session/retry passed');
} finally { world.free(); }
