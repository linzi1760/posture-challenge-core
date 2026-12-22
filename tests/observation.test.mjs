import test from "node:test";
import assert from "node:assert/strict";
import { createDemoLandmarks } from "../src/postureEngine.mjs";
import { measure, compare, observer } from "../src/observation.mjs";
const s={sensitivity:3,delay:10};
const seated=createDemoLandmarks();
seated[23]=seated[24]=null;
const low=createDemoLandmarks("lowHead");
// Preserve the two-second reference used in the original timing fixtures.
function ready() {
  const c=observer({calibrationMs:2000});
  c.calibrate();
  let state;
  for(let i=0;i<=20;i++) state=c.frame(seated,i*100,s);
  assert.equal(state.mode,"watch");
  return c;
}
test("desk crops are usable without hips, low-confidence or off-camera shoulders are not",()=>{
  assert.ok(measure(seated,16/9));
  for(const bad of [{x:1.01},{y:NaN},{visibility:0.2},{presence:0.1}]) {
    const f=structuredClone(seated);
    Object.assign(f[11],bad);
    assert.equal(measure(f),null);
  }
  assert.equal(measure(null),null);
});
test("stable reference requires a sequence, no single-frame or gap calibration",()=>{
  const c=observer({calibrationMs:2000});
  assert.equal(c.frame(seated,1,s).mode,"ready");
  c.calibrate();
  assert.equal(c.frame(seated,100,s).mode,"calibrating");
  assert.equal(c.frame(null,1300,s).mode,"lost");
  assert.equal(c.frame(seated,2200,s).left,2000);
  assert.equal(c.frame(low,2350,s).left,2000);
});
test("all four illustrated changes compare with the participant's own reference",()=>{
  const base=measure(seated);
  for(const kind of ["lowHead","sideLean","shoulderTilt","forwardLean"]) {
    const current=measure(createDemoLandmarks(kind));
    assert.ok(compare(base,current,3).includes(kind));
    assert.deepEqual(compare(current,current,3),[]);
  }
});
test("lost frames and long gaps cannot trigger a reminder or add watch time",()=>{
  const c=ready();
  for(let t=2200;t<12000;t+=200) assert.equal(c.frame(low,t,s).ping,false);
  const lost=c.frame(null,12000,s);
  assert.equal(lost.mode,"lost");
  const back=c.frame(low,65000,s);
  assert.equal(back.validMs,lost.validMs);
  assert.equal(back.ping,false);
  assert.equal(back.issue,undefined);
  assert.equal(c.frame(low,85000,s).ping,false);
});
test("a sustained change emits a single cue until stable recovery; short movements are ignored",()=>{
  const c=ready();
  let count=0;
  for(let t=2200;t<90000;t+=200) {
    const f=c.frame(low,t,s);
    if (f.ping) count++;
    if(t<12200) assert.equal(count,0);
  }
  assert.equal(count,1);
  for(let t=90000;t<=95000;t+=200)c.frame(seated,t,s);
  for(let t=95200;t<=110000;t+=200)if(c.frame(low,t,s).ping) count++;
  assert.equal(count,2);
});
test("muting cues for two minutes and recalibrating both work",()=>{
  const c=ready();
  c.silence(2000);
  let f;
  for(let t=2200;t<=122000;t+=200) {
    f=c.frame(low,t,s);
    if(t<122000)assert.equal(f.ping,false);
  }
  assert.equal(f.ping,true);
  c.calibrate();
  for(let t=122100;t<=124200;t+=100)f=c.frame(low,t,s);
  assert.deepEqual(f.active,[]);
  assert.equal(f.alerts,0);
});
