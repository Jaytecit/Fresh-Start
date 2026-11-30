/**
 * node --expose-gc --import tsx scripts/profile-lifetimes.mjs [local-workspace-url]
 * The optional URL adds foreground Chromium renderer measurements for both editors.
 */
import assert from 'node:assert/strict';
import { setImmediate, setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { evolveRun } from '../src/brain/evolve.ts';
import { SIMPLE_HOPPER } from '../src/creature/presets.ts';
import { initRapier, RAPIER } from '../src/physics/world.ts';

if (typeof globalThis.gc !== 'function') throw Error('Run Node with --expose-gc.');
const mib = value => Number((value / 1048576).toFixed(3));
async function afterGc() {
  for (let i=0;i<3;i++) { globalThis.gc(); await setImmediate(); }
  const {heapUsed,external,arrayBuffers,rss}=process.memoryUsage();
  return {heapMiB:mib(heapUsed), externalMiB:mib(external), arraysMiB:mib(arrayBuffers), rssMiB:mib(rss)};
}

async function profileWorlds() {
  await initRapier();
  const groups = Object.fromEntries(['warmup','success','cancel','error'].map(name=>[name,{runs:0,created:0,freed:0}]));
  const seen=new WeakSet(), disposed=new WeakSet();
  let group='warmup';
  const originalBody = RAPIER.World.prototype.createRigidBody;
  const originalFree = RAPIER.World.prototype.free;
  RAPIER.World.prototype.createRigidBody = function (...args) {
    if (!seen.has(this)) { seen.add(this); groups[group].created++; }
    return originalBody.apply(this,args);
  };
  RAPIER.World.prototype.free = function (...args) {
    assert(seen.has(this) && !disposed.has(this),'world disposal must be unique');
    const result=originalFree.apply(this,args);
    disposed.add(this); groups[group].freed++;
    return result;
  };
  let runs=0;
  const modes=['success','cancel','error'];
  async function run(mode) {
    groups[group].runs++;
    const failure=new Error('planned progress exception');
    let evaluated=0, status='';
    const promise=evolveRun({design:SIMPLE_HOPPER, populationSize:2, maxGenerations:1, seed:++runs,
      onProgress(p) {
        evaluated=p.evaluated; status=p.status;
        if(mode==='error' && p.running) throw failure;
      },
      shouldContinue:()=>mode!=='cancel' || evaluated<1,
    });
    if (mode==='error') { await assert.rejects(promise,e=>e===failure); assert.equal(evaluated,1); return; }
    const result=await promise;
    assert.equal(result.history.length,mode==='cancel'?0:1);
    assert.equal(status,mode==='cancel'?'Stopped':'Done');
    assert.equal(evaluated,mode==='cancel'?1:2);
  }
  try {
    for(let i=0;i<6;i++) for(const mode of modes) await run(mode);
    const samples=[{runs:0,...await afterGc()}];
    const start=performance.now();
    for(let batch=0;batch<8;batch++) {
      for(let rep=0;rep<5;rep++) for(const mode of modes) {
        assert(performance.now()-start < 90000,'headless measurement exceeded 90 seconds');
        group=mode; await run(mode);
      }
      samples.push({runs:(batch+1)*15,...await afterGc()});
    }
    for (const [mode,counts] of Object.entries(groups)) {
      assert.equal(counts.runs,mode==='warmup'?18:40);
      assert(counts.created>=counts.runs,'each run owns a world');
      assert.equal(counts.freed,counts.created);
    }
    console.log(JSON.stringify({profile:'headless evolveRun',node:process.version,
      durationSeconds:+((performance.now()-start)/1000).toFixed(3), population:2, generations:1, groups, postGc:samples}));
  } finally { RAPIER.World.prototype.free=originalFree; RAPIER.World.prototype.createRigidBody=originalBody; }
}

async function profileEditors(origin) {
  const {chromium}=await import('playwright-core');
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:720},reducedMotion:'reduce'});
    page.setDefaultTimeout(10000);
    await page.addInitScript(()=>{
      window.sampledPaints={};
      const transform=CanvasRenderingContext2D.prototype.setTransform;
      CanvasRenderingContext2D.prototype.setTransform=function(...args) {
        const label=this.canvas.getAttribute('aria-label');
        if(label==='Body editor' || label==='Course editor') window.sampledPaints[label]=(window.sampledPaints[label]??0)+1;
        return transform.apply(this,args);
      };
    });
    const client=await page.context().newCDPSession(page);
    await client.send('Performance.enable',{timeDomain:'timeTicks'});
    const counters=async()=>Object.fromEntries((await client.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
    const url=new URL(origin); url.searchParams.set('workshop','pipit');
    await page.goto(url.href); await page.waitForFunction(()=>document.querySelector('[role=tab][aria-selected=true]')?.textContent==='Train');
    await page.bringToFront();
    for(const [room,label] of [['Build','Body editor'],['Course','Course editor']]) {
      await page.getByRole('tab',{name:room,exact:true}).click();
      await page.getByLabel(label,{exact:true}).waitFor();
      const paintCount=()=>page.evaluate(label=>window.sampledPaints[label]??0,label);
      if (room==='Course') {
        await page.getByRole('button',{name:'Change setup',exact:true}).click();
        const picker=page.getByLabel('Environment for the sim / training course');
        await picker.selectOption(await picker.locator('option').filter({hasText:'Gauntlet'}).getAttribute('value'));
        await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
      }
      const before=await paintCount();
      await page.getByRole('button',{name:'Zoom in',exact:true}).click();
      await page.waitForFunction(({label,before})=>window.sampledPaints[label]>before,{label,before});
      await page.mouse.move(1,1);
      await delay(1200);
      const paints=await paintCount(), samples=[];
      let totalSeconds=0,taskMs=0;
      for(let i=0;i<3;i++) {
        const from=await counters(); await delay(3000); const to=await counters();
        const deltaMs=(to.TaskDuration-from.TaskDuration)*1000;
        totalSeconds+=to.Timestamp-from.Timestamp; taskMs+=deltaMs;
        samples.push({taskMs:+deltaMs.toFixed(3), scriptMs:+((to.ScriptDuration-from.ScriptDuration)*1000).toFixed(3)});
      }
      const idlePaints=(await paintCount())-paints;
      console.log(JSON.stringify({profile:'idle editor',chrome:browser.version(),room,fixture:room==='Build'?'Pipit':'Gauntlet',
        idleSeconds:+totalSeconds.toFixed(3), samples, taskMs:+taskMs.toFixed(3),
        rendererTaskPercent:+(taskMs/(totalSeconds*10)).toFixed(4),idlePaints}));
    }
  } finally { await browser.close(); }
}

await profileWorlds();
if(process.argv[2]) await profileEditors(process.argv[2]);
