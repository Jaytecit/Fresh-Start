import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { createRng, gaussian } from '../../src/brain/network.ts';
import { exportModelJson } from '../../src/library/jsonIO.ts';
import { FIXED_DT } from '../../src/physics/constants.ts';
import { openSandbox } from '../../src/sim/openSandbox.ts';
import { brain, clockHz, randomGenes, runTrial, shape } from './trials.mts';
import { lessons, walker, workshop } from './workshop.mts';

const { values } = parseArgs({ options: {
  seed: { type: 'string', default: '49' },
  generations: { type: 'string', default: '120' },
  out: { type: 'string', default: '.data/pipit-trained.json' },
} });
const seed = Number(values.seed);
const generations = Number(values.generations);
if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(generations) || generations < 1)
  throw Error('Expected integer seed and positive generations');
const rng = createRng(seed);
const neutral = new Array(randomGenes(rng).length).fill(0);
let champion = neutral;
for (let lesson = 0; lesson < lessons.length; lesson++) {
  const evaluate = async (genes: number[]) => ({ genes, result: await runTrial(brain(genes), lesson) });
  let elite = await evaluate(champion);
  const baseline = elite.result;
  let parents = [elite];
  let trials = 1;
  for (let gen = 0; gen < generations && !elite.result.completed; gen++) {
    const candidates = [...parents];
    for (let k = 0; k < 12; k++) {
      const parent = parents[k % parents.length].genes;
      const genes = k < 3 || (lesson === 0 && gen === 0) ? randomGenes(rng) :
        parent.map(g => g + gaussian(rng, [0.008, 0.035, 0.15, 0.45, 0.95][k % 5]));
      const candidate = await evaluate(genes);
      trials++;
      if (candidate.result.completed) {
        // Protect each earlier lesson when a later mutation is promoted.
        let retained = true;
        for (let i = 0; retained && i < lesson; i++)
          retained = (await runTrial(brain(genes), i)).completed;
        if (!retained) continue;
        elite = candidate;
        break;
      }
      candidates.push(candidate);
    }
    if (!elite.result.completed) {
      parents = candidates.sort((a, b) => b.result.score - a.result.score).slice(0, 4);
      elite = parents[0];
    }
    if (gen % 5 === 0) console.log(lessons[lesson].id, 'generation', gen + 1, JSON.stringify(elite.result));
  }
  console.log(JSON.stringify({ lesson: lessons[lesson].id, trials, before: baseline, after: elite.result }));
  if (!elite.result.completed) throw Error('Training budget exhausted on ' + lessons[lesson].label);
  champion = elite.genes;
}
const weights = brain(champion);
// Store native Sprint fitness so the Train dock can compare subsequent elites.
const environment = workshop();
const sim = await openSandbox({ design: walker, environment, task: 'sprint',
  phaseClockHz: clockHz, brain: { shape, weights } });
let fitness: number;
try {
  sim.beginSoloEpisodeWatch(20);
  for (let i = 0; i <= Math.ceil(20 / FIXED_DT); i++) sim.step(FIXED_DT);
  const metrics = sim.snapshot().lastEpisodeMetrics;
  if (!metrics?.finished) throw Error('Final native Sprint replay did not finish.');
  fitness = metrics.fitness;
} finally {
  sim.world!.free();
}
const output = values.out!;
mkdirSync(dirname(output), { recursive: true });
const draft = output + '.' + randomUUID() + '.tmp';
try {
  writeFileSync(draft, exportModelJson({ name: 'Pipit · Proving ground', task: 'sprint',
    design: walker, environment, phaseClockHz: clockHz, shape, weights, fitness }));
  renameSync(draft, output);
} finally {
  rmSync(draft, { force: true });
}
console.log('Saved', values.out);
