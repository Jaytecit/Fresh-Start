/** Run against a local Vite server, e.g. EDITOR_TEST_URL=http://127.0.0.1:3001. */
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import { frameCourse } from '../src/env/frameCourse.ts';
import { flatGroundEnv, resolveSpawn } from '../src/env/types.ts';
import { worldToScreen } from '../src/sim/Camera.ts';

const origin = process.env.EDITOR_TEST_URL ?? 'http://127.0.0.1:3001';
const browser = await chromium.launch({channel: 'chrome', headless: true});
const bodyKey = 'solemn.draft.body.v1';
const courseKey = 'solemn.draft.course.v1';
const tab = (page: Page, name: string) => page.getByRole('tab', {name, exact:true});
const button = (page: Page, name: string) => page.getByRole('button', {name, exact:true});
const draft = (page: Page, key: string) => page.evaluate(k => JSON.parse(localStorage.getItem(k)!), key);
async function count(page: Page, key: string, field: 'joints' | 'obstacles', size: number) {
  await page.waitForFunction(({key, field, size}) => {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null');
    return (data?.design ?? data?.environment)?.[field]?.length === size;
  }, {key, field, size});
}
async function dismiss(page: Page) { await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click(); }
try {
  const context = await browser.newContext({viewport:{width:1280,height:720}});
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto(origin);
  await button(page,'Draw a body').click();
  const bodyCanvas = page.getByLabel('Body editor', {exact:true});
  await bodyCanvas.press('Enter');
  await bodyCanvas.press('Shift+ArrowRight');
  await bodyCanvas.press('Enter');
  await count(page,bodyKey,'joints',2);
  const original = (await draft(page,bodyKey)).design;
  for (const room of ['Library','Tutorial','Trophies']) {
    await tab(page,room).click();
    await page.keyboard.press('Control+a'); await page.keyboard.press('Delete');
    assert.deepEqual((await draft(page,bodyKey)).design, original, room+' scoped shortcuts');
  }
  await page.reload(); await bodyCanvas.waitFor();
  assert.deepEqual((await draft(page,bodyKey)).design, original, 'body reload');
  await tab(page,'Build').focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await tab(page,'Train').getAttribute('aria-selected'), 'true');
  const tip = await tab(page,'Train').getAttribute('aria-describedby');
  assert(tip && await page.evaluate(id=>!!document.getElementById(id),tip), 'linked tooltip');

  await tab(page,'Course').click();
  const courseCanvas = page.getByLabel('Course editor',{exact:true});
  await page.getByLabel('Course tool').selectOption('box'); await courseCanvas.press('Enter');
  await count(page,courseKey,'obstacles',1); const course = await draft(page,courseKey);
  await button(page,'Change setup').click();
  const picker = page.getByLabel('Environment for the sim / training course');
  const gauntlet = await picker.locator('option').filter({hasText:'Gauntlet'}).getAttribute('value');
  await picker.selectOption(gauntlet!); await count(page,courseKey,'obstacles',7); await dismiss(page);
  await button(page,'Undo').click(); await count(page,courseKey,'obstacles',1);
  assert.deepEqual(await draft(page,courseKey),course,'1 → 7 → 1 restores the course and source');
  await page.reload(); await courseCanvas.waitFor(); assert.deepEqual(await draft(page,courseKey),course);
  await button(page,'Frame').click();
  const fullCourse = flatGroundEnv();
  fullCourse.obstacles.push({kind:'box', id:'distant', x:270, y:15, w:6, h:4});
  for(const [w,h] of [[390,310],[1000,400]]) for(const world of [flatGroundEnv(),fullCourse]) {
    const camera=frameCourse(world,w,h);
    for (const point of [resolveSpawn(world), ...world.obstacles.flatMap(o=>[{x:o.x-o.w/2,y:o.y-o.h/2},{x:o.x+o.w/2,y:o.y+o.h/2}])]) {
      const xy = worldToScreen(camera,w,h,point.x,point.y);
      assert(xy.x>=0 && xy.x<=w && xy.y>=0 && xy.y<=h,'course framing');
    }
  }
  await context.close();
  const fresh = await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  const phone = await fresh.newPage(); phone.setDefaultTimeout(7500); phone.on('pageerror',e=>errors.push(e.message));
  phone.on('dialog',d=>d.accept()); await phone.goto(origin);
  await button(phone,'Draw a body').click();
  const target=await phone.getByLabel('Body editor',{exact:true}).boundingBox(); assert(target);
  const cdp=await fresh.newCDPSession(phone);
  const a={x:170,y:target.y+100,id:1}, b={x:235,y:a.y,id:2};
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[a]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[a,b]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{...a,x:120},{...b,x:280}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert.equal((await draft(phone,bodyKey)).design.joints.length,0,'two fingers do not place a part');
  await tab(phone,'Train').click(); await button(phone,'Import body').waitFor();
  await button(phone,'Try Pipit').click();
  await phone.waitForFunction(k=>JSON.parse(localStorage.getItem(k) ?? '{}').brain?.genome?.weights?.float32,bodyKey);
  const originalPipit=await draft(phone,bodyKey);
  await tab(phone,'Build').click(); await button(phone,'Inspector').click(); await button(phone,'Clear body').click();
  await count(phone,bodyKey,'joints',0); await phone.getByRole('dialog').getByRole('button',{name:'Undo',exact:true}).click();
  await count(phone,bodyKey,'joints',originalPipit.design.joints.length);
  assert.deepEqual(await draft(phone,bodyKey),originalPipit,'Undo restores design, full controller, replay, binding and label');
  await phone.evaluate(()=>{const set=Storage.prototype.setItem; Storage.prototype.setItem=function(key,value){
    if(key==='freshstart_creature_packages_v1') throw new DOMException('Full','QuotaExceededError'); set.call(this,key,value);
  };});
  await button(phone,'Save body').click();
  await phone.getByRole('dialog').getByRole('status').getByRole('button',{name:'Export body'}).waitFor();
  const download=phone.waitForEvent('download');
  await phone.getByRole('dialog').getByRole('status').getByRole('button',{name:'Export body'}).click();
  const exported=JSON.parse(await readFile((await (await download).path())!,'utf8'));
  assert.deepEqual(exported.design.joints,originalPipit.design.joints,'export after quota');
  await dismiss(phone); await phone.reload();
  await phone.getByLabel('Body editor',{exact:true}).waitFor(); assert.deepEqual((await draft(phone,bodyKey)).brain,originalPipit.brain,'reloaded controller bytes');
  assert.deepEqual(errors,[],'client errors'); console.log('workspace editor: shortcuts, both drafts, course Undo and framing, touch, exact controller and quota export passed');
} finally { await browser.close(); }
