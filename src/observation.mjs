import { LANDMARK as P, tuneThresholds } from "./postureEngine.mjs";

export const NOTES = Object.freeze({
  lowHead: {label:"低头", title:"抬头看一眼", note:"把视线轻轻抬回屏幕。"},
  sideLean: {label:"偏头", title:"头往中间收一点", note:"看向屏幕中间，慢慢把头摆正。"},
  shoulderTilt: {label:"肩膀歪斜", title:"放松两边肩膀", note:"松开抬起的那边肩膀。"},
  forwardLean: {label:"前倾", title:"向后坐一点", note:"头有点靠近屏幕了，轻轻往回收一点。"},
  slump: {label:"头肩下沉", title:"坐回靠背处", note:"头和肩膀一起往下滑了，坐回刚才的高度。"}
});
export const CALIBRATION_MS=3000;
export const MAX_GAP=1600;
const POINTS=[P.nose,P.leftShoulder,P.rightShoulder];
const reliable=p=>p && [p.x,p.y].every(n=>Number.isFinite(n)&&n>0.01&&n<0.99) &&
  (p.visibility??1)>=0.65 && (p.presence??1)>=0.65;

// Keep shoulder quality independent of face quality. Never infer a shoulder
// position from the face, or confuse a missing shoulder with an empty seat.
export function shoulderProblem(lm){
  if(!POINTS.every(i=>reliable(lm?.[i])))return "unclear";
  const width=Math.abs(lm[11].x-lm[12].x);
  return width<0.09?"far":width>0.94?"near":null;
}
export function headMetrics(lm,aspect=1){
  if(![0,2,5].every(i=>reliable(lm?.[i])) || !Number.isFinite(aspect) || aspect<=0)return null;
  const [a,b]=lm[2].x<lm[5].x?[lm[2],lm[5]]:[lm[5],lm[2]];
  const dx=b.x-a.x,dy=(b.y-a.y)/aspect;
  const face=Math.hypot(dx,dy);
  // A turned profile, almost coincident eyes or an implausible triangle
  // cannot provide a stable scale for a close-up.
  if(dx<.031 || face>.55 || Math.abs(dy)>dx*.85)return null;
  const x=lm[0].x-(a.x+b.x)/2,y=(lm[0].y-(a.y+b.y)/2)/aspect;
  const pitch=(dx*y-dy*x)/(face*face);
  if(Math.abs(dx*x+dy*y)>.72*face*face || pitch<-.08 || pitch>1.48)return null;
  return {face,roll:Math.atan2(dy,dx),pitch,noseY:lm[0].y,aspect};
}
export function frameProblem(lm,aspect=1) {
  const problem=shoulderProblem(lm);
  return problem && problem!=="far" && headMetrics(lm,aspect)?null:problem;
}

export function measure(lm,aspect=1) {
  if(!Number.isFinite(aspect)||aspect<=0)return null;
  const problem=shoulderProblem(lm);
  if(problem)return problem==="far"?null:headMetrics(lm,aspect);
  const [nose,l,r]=POINTS.map(i=>lm[i]);
  const width=Math.abs(l.x-r.x);
  const eyeWidth=reliable(lm[2])&&reliable(lm[5])?Math.abs(lm[2].x-lm[5].x):0;
  return {
    face:eyeWidth>=.016?eyeWidth:0,...headMetrics(lm,aspect),
    width,aspect,noseY:nose.y,shouldersY:(l.y+r.y)/2,
    drop:(nose.y-(l.y+r.y)/2)/(width*aspect),
    offset:(nose.x-(l.x+r.x)/2)/width,
    slope:(l.y-r.y)/(width*aspect)
  };
}
const hasHead=m=>m?.face>0 && Number.isFinite(m.roll) && Number.isFinite(m.pitch);
const headKeys=["face","pitch","roll"];
const bodyKeys=["width","shouldersY","slope","drop","offset"];
function median(samples,key){
  const values=samples.map(s=>s.metrics[key]).filter(Number.isFinite).sort((a,b)=>a-b);
  const i=values.length>>1;
  return values.length%2 ? values[i] : (values[i-1]+values[i])/2;
}
function center(samples,calibration=false) {
  // An occluded eye is missing data. Never let a zero or the last sample
  // decide which independent groups can be used for the whole session.
  const head=samples.filter(s=>hasHead(s.metrics));
  const body=samples.filter(s=>s.metrics.width);
  const min=calibration?Math.max(6,Math.ceil(samples.length*.7)):1;
  const result={aspect:median(samples,"aspect"),noseY:median(samples,"noseY")};
  if(head.length>=min)for(const key of headKeys)result[key]=median(head,key);
  if(body.length===samples.length)for(const key of bodyKeys)result[key]=median(body,key);
  if(!result.face && body.length===samples.length){
    const eyes=body.filter(s=>s.metrics.face>0);
    if(eyes.length>=min)result.face=median(eyes,"face");
  }
  return result;
}

// Compare short groups, not one noisy first frame. Calibration must settle
// more tightly than the subsequent reminder threshold, even on low sensitivity.
function drifting(series){
  const length=series.length;
  if(length<2)return false;
  const n=Math.min(3,Math.floor(length/2));
  const a=center(series.slice(0,n)),b=center(series.slice(-n));
  if(!hasHead(a)||!hasHead(b)){
    if(!a.width||!b.width)return true;
  }
  if(length<6)return changed(a,b);
  return Math.abs(a.noseY-b.noseY)>.055 ||
    (hasHead(a) && hasHead(b) && (
      Math.abs(b.face/a.face-1)>.085 || Math.abs(a.pitch-b.pitch)>.12 || Math.abs(a.roll-b.roll)>.09)) ||
    (a.width && b.width && (
      Math.abs(b.width/a.width-1)>.075 || Math.abs(a.drop-b.drop)>.10 ||
      Math.abs(a.offset-b.offset)>.085 || Math.abs(a.slope-b.slope)>.075));
}
function addStable(series,metrics,now){
  series.push({metrics,now});
  if(!drifting(series))return false;
  series.splice(0,series.length-1);
  return true;
}
function ratios(base,now,sensitivity) {
  const t=tuneThresholds(sensitivity);
  const head=hasHead(base)&&hasHead(now);
  const scale=head?now.face/base.face:1;
  // A sideways glance narrows the projected eye span. A shorter divisor
  // alone cannot be evidence that the nose dropped.
  const pitch=head?Math.min(scale,1)*now.pitch-base.pitch:0;
  const forward=(scale-1)/(2.25*t.forwardLean);
  const nod=pitch/(1.5*t.lowHead);
  if(!base.width || !now.width){
    if(!head)return {};
    return {
      forwardLean:forward,
      sideLean:Math.abs(now.roll-base.roll)/(1.35*t.sideLean),
      lowHead:nod
    };
  }
  const width=now.width/base.width-1;
  // A shoulder moving up, or a wider estimated shoulder box with a still
  // face, is not a nod. Confirm a drop with independent vertical motion.
  const drop=(now.drop-base.drop)/t.lowHead;
  const nose=(now.noseY-base.noseY)/(base.width*base.aspect*t.lowHead);
  const supportedDrop=Math.min(drop,Math.max(nose*2,nod));
  const slide=Math.abs(width)<.15
    ? Math.min(now.noseY-base.noseY,now.shouldersY-base.shouldersY):0;
  // A weaker scale change counts only if both estimates agree. Without
  // reliable facial geometry keep the shoulder-only path available.
  const both=head ? Math.min(width,scale-1)/t.forwardLean : 0;
  const body=width/((head?2.25:1.4)*t.forwardLean);
  const eyes=!hasHead(base)&&!hasHead(now)&&base.face&&now.face ? (now.face/base.face-1)/(2.25*t.forwardLean) : 0;
  return {
    lowHead:Math.max(supportedDrop,Math.min(nod,nose*3)),
    sideLean:Math.abs(now.offset-base.offset)/t.sideLean,
    shoulderTilt:Math.abs(now.slope-base.slope)/t.shoulderTilt,
    forwardLean:Math.max(body,both,forward,eyes),
    slump:slide/Math.max(.05,base.width*base.aspect*t.lowHead*1.15)
  };
}
export function compare(base,now,sensitivity) {
  return Object.entries(ratios(base,now,sensitivity))
    .filter(([,v])=>v>=1).sort((a,b)=>b[1]-a[1]).map(([key])=>key);
}
const changed=(a,b)=>compare(a,b,3).length>0||compare(b,a,3).length>0;
const enough=(series,now,ms)=>series.length>=6 && now-series[0].now>=ms;

// All raw measurements and references live in memory only. The face and
// shoulder references can be acquired independently whenever framing changes.
export function observer({calibrationMs=CALIBRATION_MS}={}) {
  let reference=null,calibrating=false,sample=[],extra=[],recent=[],last=null,lastVisible=null;
  let lastPing=-Infinity,quietUntil=0,neutralSince=null,alerted=null;
  let validMs=0,alerts=0,recovered=0;
  const since=new Map();
  function interrupt(brief=false){
    since.clear();
    sample=[];recent=[];extra=[];
    neutralSince=null;
    last=null;
    if(!brief){alerted=null;lastVisible=null;}
  }
  function calibrate(){
    interrupt();
    reference=null;
    calibrating=true;
    lastPing=-Infinity;
    alerts=0;recovered=0;validMs=0;
  }
  function frame(lm,now,settings,aspect=1) {
    const metrics=measure(lm,aspect);
    const gap=last===null?0:now-last;
    const stale=lastVisible!==null && (now-lastVisible>MAX_GAP || now<lastVisible);
    if(!metrics || stale)interrupt(!stale && lastVisible!==null);
    const common={validMs,alerts,recovered,elapsed:0,quiet:now<quietUntil};
    if(!metrics)return {...common,mode:"lost",reason:frameProblem(lm,aspect),calibrating,ready:!!reference};
    const elapsed=last===null || sample.length?0:gap;
    last=lastVisible=now;
    if(!reference&&!calibrating)return {...common,mode:"ready"};
    // If the original calibration had no reliable eyes, don't compare a new
    // face-only view against invented values. Acquire that missing reference.
    const needsFace=!metrics.width && reference && !hasHead(reference);
    const needsBody=metrics.width && reference && !reference.width && !hasHead(metrics);
    if(calibrating || needsFace || needsBody) {
      if(!calibrating && !sample.length){
        since.clear();recent=[];extra=[];neutralSince=null;alerted=null;
      }
      // Supplement a missing reference without losing the previously
      // calibrated head when the eyes become briefly obscured.
      const moved=addStable(sample,metrics,now);
      const span=now-sample[0].now;
      const coverage=metrics.width?"full":"face";
      if(!enough(sample,now,calibrationMs))return {
        ...common,mode:"calibrating",coverage,moved:!!moved,left:Math.max(0,calibrationMs-span),fraction:Math.min(1,span/calibrationMs)
      };
      const baseline=center(sample,true);
      if(!baseline.width && !hasHead(baseline)){
        sample=[];
        return {...common,mode:"calibrating",coverage,moved:true,left:calibrationMs,fraction:0};
      }
      if(needsBody){
        for(const k of headKeys)delete baseline[k];
      }
      if(needsFace && reference.width)delete baseline.noseY;
      reference={...reference,...baseline};
      sample=[];recent=[];extra=[];since.clear();neutralSince=null;alerted=null;
      calibrating=false;
      return {...common,mode:"watch",coverage:reference.width&&metrics.width?"full":"face",active:[],calibrated:true,ping:false,restored:false};
    }
    if(sample.length)sample=[];
    let full=!!(reference.width&&metrics.width);
    if(!reference.width && metrics.width){
      // Continue tracking the face during this warm-up. An ongoing lean must
      // not turn into the new normal just because shoulders have reappeared.
      // Pulling back far enough to reveal the shoulders is expected.
      // Only a currently active deviation should block the new baseline.
      if(compare(reference,metrics,3).length || !Number.isFinite(metrics.roll))extra=[];
      else{
        addStable(extra,metrics,now);
        if(enough(extra,now,calibrationMs)){
          const base=center(extra,true);
          reference={...base,face:reference.face,pitch:reference.pitch,roll:reference.roll};
          full=true;extra=[];recent=[];
        }
      }
    }else extra=[];
    validMs+=elapsed;
    const previous=recent.at(-1)?.metrics;
    if(previous && (!!previous.width!==!!metrics.width || hasHead(previous)!==hasHead(metrics)))recent=[];
    recent.push({metrics,now});
    recent=recent.filter(s=>now-s.now<700);
    const current=ratios(reference,center(recent),settings.sensitivity);
    const active=Object.keys(current).filter(k=>current[k]>=(alerted===k?0.8:1))
      .sort((a,b)=>current[b]-current[a]);
    for(const k of since.keys())if(!active.includes(k))since.delete(k);
    for(const k of active)if(!since.has(k))since.set(k,now);
    const issue=active.find(k=>now-since.get(k)>=settings.delay*1000);
    let restored=false;
    if(alerted && !Object.hasOwn(current,alerted)){alerted=null;neutralSince=null;}
    if(!active.length){
      neutralSince??=now;
      if(alerted && now-neutralSince>=2500){
        restored=true;alerted=null;recovered++;
      }
    }else neutralSince=null;
    const repeat=!!settings.repeat && now-lastPing>=settings.repeat*1000;
    // The softer recovery boundary must never qualify a repeat cue.
    const stillChanged=issue && current[issue]>=1 && ratios(reference,metrics,settings.sensitivity)[issue]>=1;
    const ping=!!stillChanged && !common.quiet && now-lastPing>=30000 && (!alerted||repeat);
    if(ping){lastPing=now;alerted=issue;alerts++;}
    const pending=active.length?Math.max(...active.map(k=>now-since.get(k))):0;
    const pendingIssue=active.find(k=>now-since.get(k)===pending);
    return {mode:"watch",coverage:full?"full":"face",active,issue,elapsed,validMs,pending,pendingIssue,alerts,recovered,restored,ping,quiet:common.quiet};
  }
  return {calibrate,frame,interrupt,
    silence(now,ms=120000){quietUntil=now+ms;},
    unmute(){quietUntil=0;}
  };
}
