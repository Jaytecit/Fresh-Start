/**
 * Tab / combat scene load policy.
 * Run: npm run smoke:tab-scene
 */
import assert from 'node:assert/strict';
import { BOXOBOT } from '../src/creature/boxoBot.ts';
import { JOUSTBOT } from '../src/creature/joustBot.ts';
import { EMPTY_BODY, SIMPLE_HOPPER } from '../src/creature/presets.ts';
import {
  bodyFitsSkill,
  combatCornerLoadsIntoScene,
  defaultBodyForSkill,
  explicitLoadDenialReason,
  trainSceneBody,
} from '../src/library/tabScenePolicy.ts';

function main(): void {
  assert.equal(defaultBodyForSkill('boxing').name, BOXOBOT.name);
  assert.equal(defaultBodyForSkill('jousting').name, JOUSTBOT.name);
  assert.equal(defaultBodyForSkill('walking').name, EMPTY_BODY.name);
  assert.equal(defaultBodyForSkill('disco').name, EMPTY_BODY.name);

  assert.equal(bodyFitsSkill(BOXOBOT, 'boxing', 'upright', 'mounted'), true);
  assert.equal(bodyFitsSkill(SIMPLE_HOPPER, 'boxing', 'upright', 'mounted'), false);
  assert.equal(bodyFitsSkill(JOUSTBOT, 'jousting', 'upright', 'mounted'), true);
  assert.equal(bodyFitsSkill(SIMPLE_HOPPER, 'jousting', 'upright', 'mounted'), false);
  assert.equal(bodyFitsSkill(SIMPLE_HOPPER, 'walking', 'upright', 'mounted'), true);
  assert.equal(
    bodyFitsSkill({ name: 'Empty', joints: [], bones: [], muscles: [] }, 'walking', 'upright', 'mounted'),
    false,
  );

  assert.equal(
    trainSceneBody(SIMPLE_HOPPER, 'boxing', 'upright', 'mounted').name,
    BOXOBOT.name,
  );
  assert.equal(
    trainSceneBody(BOXOBOT, 'boxing', 'upright', 'mounted').name,
    BOXOBOT.name,
  );
  assert.equal(
    trainSceneBody(SIMPLE_HOPPER, 'walking', 'upright', 'mounted').name,
    SIMPLE_HOPPER.name,
  );

  assert.equal(
    explicitLoadDenialReason(SIMPLE_HOPPER, 'walking', 'upright', 'mounted'),
    null,
  );
  const boxingDeny = explicitLoadDenialReason(
    SIMPLE_HOPPER,
    'boxing',
    'upright',
    'mounted',
  );
  assert.ok(boxingDeny && boxingDeny.includes('cancelled'));
  assert.equal(
    explicitLoadDenialReason(BOXOBOT, 'boxing', 'upright', 'mounted'),
    null,
  );

  assert.equal(
    combatCornerLoadsIntoScene({ kind: 'workspace' }, false),
    false,
  );
  assert.equal(
    combatCornerLoadsIntoScene({ kind: 'workspace' }, true),
    true,
  );
  assert.equal(
    combatCornerLoadsIntoScene({ kind: 'saved', modelId: 'abc' }, false),
    true,
  );
  assert.equal(
    combatCornerLoadsIntoScene({ kind: 'house', id: 'dummy' }, true),
    false,
  );
  assert.equal(
    combatCornerLoadsIntoScene({ kind: 'house', id: 'joustbot' }, true),
    false,
  );

  console.log('smoke-tab-scene: ok');
}

main();
