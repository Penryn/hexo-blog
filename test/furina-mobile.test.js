const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function mount(config = {}, small = false) {
  const timers = new Map(), classes = new Set(), nodes = {}, frames = [], storage = new Map();
  const target = () => ({style:{}, addEventListener(name, fn) { this[name] = fn; }});
  const find = key => nodes[key] ??= target();
  const canvas = find('canvas');
  canvas.parentElement = target();
  canvas.getContext = () => ({
    clearRect() {}, drawImage(_, x, y) { frames.push(y / 208); }
  });
  const portraits = [];
  find('#wake canvas').getContext = () => ({
    clearRect(){}, drawImage(_, x) { portraits.push((x-6)/192); }
  });
  const host = Object.assign(target(), {
    attachShadow: () => ({querySelector:find}), offsetWidth:88, offsetHeight:96,
    classList:{add:k=>classes.add(k), remove:k=>classes.delete(k),
      contains:k=>classes.has(k), toggle:(k,on)=>on?classes.add(k):classes.delete(k)}
  });
  Object.defineProperties(host, {
    offsetLeft:{get:()=>parseFloat(host.style.left)||294},
    offsetTop:{get:()=>parseFloat(host.style.top)||600}
  });
  const window = target();
  let now = 0, pending;
  function step(dt) {
    now += dt;
    const next = pending;
    pending = null;
    next?.(now);
  }
  const mobile = {...target(),matches:small};
  const context = {window, AbortController, performance:{now:()=>now}, scrollY:0, innerWidth:390, innerHeight:800,
    document:{...target(),createElement:()=>host,querySelector:()=>null,body:{appendChild(){host.isConnected=true;}}},
    matchMedia:q=>q.includes('max-width') ? mobile : {...target(),matches:false},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    setTimeout(fn,ms){timers.set(ms,fn);return ms;},clearTimeout:k=>timers.delete(k),
    setInterval(fn,ms){timers.set(ms,fn);return ms;},clearInterval:k=>timers.delete(k),requestAnimationFrame(fn){pending=fn; return 1;},cancelAnimationFrame(){pending=null;}
  };
  vm.runInNewContext(fs.readFileSync('source/js/furina-pet.js','utf8'), context);
  window.mountFurina({},'status',config);
  return {portraits,step,find,mobile,frames,classes,host,timers,storage,context};
}

test('mobile stays on the left edge with no controls or page gesture handlers',()=>{
  const {host,classes,find,frames,portraits,context,timers,mobile,step}=mount({},true);
  assert.ok(classes.has('mobile') && classes.has('left-edge') && classes.has('peeking'));
  assert.equal(find('#wake').disabled,true);
  assert.equal(find('canvas').touchstart,undefined);
  context.window.scroll();
  find('#wake').onclick();
  step(1000);
  context.document.copy();
  context.window.resize();
  assert.deepEqual(frames,[]);
  assert.deepEqual(portraits,[4]);
  assert.equal(timers.size,2);
  mobile.matches=false;
  mobile.change();
  assert.ok(!classes.has('peeking'));
  assert.equal(find('#wake').disabled,false);
  assert.equal(frames[0],3);
  mobile.matches=true;
  mobile.change();
  assert.ok(classes.has('peeking'));
  assert.equal(timers.size,2);
});

test('disabled controls do not schedule their timers',()=>{
  const {find,timers}=mount({behavior:{roam:false},dialogue:{enabled:false}});
  assert.ok(find('#roam').hidden && find('#quote').hidden);
  assert.ok(!timers.has(5000) && !timers.has(60000));
});

test('manual dialogue respects custom intervals',()=>{
  const {find,timers,step}=mount({dialogue:{interval:31000}});
  assert.ok(timers.has(31000));
  const seen = new Set();
  for (let i=0;i<10;i++) {
    seen.add(find('aside').textContent);
    find('#quote').onclick();
  }
  assert.equal(seen.size,10);
  find('#sleep').onclick();
  step(1000);
  find('#wake').onclick();
  step(1000);
  assert.match(find('aside').textContent,/第二幕|幕布/);
});

test('mobile off hides the pet and skips animation timers', () => {
  const {host,timers} = mount({mobile:false},true);
  assert.ok(host.hidden);
  assert.equal(timers.size,0);
});

test('copy and gift reactions use local lines and honor dialogue.enabled', () => {
  const {context,find}=mount();
  context.document.copy();
  assert.match(find('aside').textContent,/台词|排练|提词本/);
  const click = find('canvas').parentElement.onclick;
  click({detail:1});
  click({detail:1});
  assert.match(find('aside').textContent,/奶油|首演|勋章/);
  const silent = mount({dialogue:{enabled:false}});
  silent.context.document.copy();
  assert.equal(silent.find('aside').hidden,true);
});

test('a flick keeps momentum across a noisy last sample and lands consistently',()=>{
  function simulate(hz) {
    const {step,find,context,host}=mount();
    const canvas=find('canvas');
    canvas.setPointerCapture=()=>{};
    const pointer=(clientX,clientY,timeStamp)=>({clientX,clientY,timeStamp,pointerId:1,pointerType:'mouse'});
    canvas.onpointerdown(pointer(320,650,390));
    context.window.pointermove(pointer(300,610,400));
    context.window.pointermove(pointer(278,580,420));
    context.window.pointermove(pointer(256,550,440));
    context.window.pointermove(pointer(256,550,442));
    canvas.onpointerup(pointer(256,550,448));
    canvas.onlostpointercapture();
    step(1000/hz);

    for(let i=1;i<hz/2;i++) step(1000/hz);
    const pos=host.style.translate.split(' ').map(parseFloat);
    assert.ok(pos[1] < -250);
    for(let i=0;i<hz*4;i++) step(1000/hz);
    assert.equal(host.style.top,'700px');
    assert.equal(host.style.translate,'');
    return pos;
  }
  const a=simulate(60), b=simulate(120);
  assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])<2);
});

test('mouse release survives hover and can be caught mid-flight',()=>{
  const {find,host,context,step}=mount();
  const canvas=find('canvas');
  canvas.setPointerCapture=()=>{};
  const pointer=(x,t)=>({pointerType:'mouse',pointerId:1,clientX:x,clientY:650,timeStamp:t});
  canvas.onpointerdown(pointer(320,0));
  context.window.pointermove(pointer(300,20));
  context.window.pointermove(pointer(280,40));
  canvas.onpointerup(pointer(280,44));
  canvas.onlostpointercapture();
  step(16);
  const before=parseFloat(host.style.translate);
  host.pointerenter();
  step(16);
  assert.ok(parseFloat(host.style.translate)<before);
  canvas.onpointerdown(pointer(250,80));
  assert.equal(host.style.translate,'');
  const x=host.style.left;
  step(16);
  assert.equal(host.style.left,x);
});

test('sleep peeks from the nearest edge and wake restores the character',()=>{
  const {host,classes,find,storage,step}=mount();
  host.style.left='4px';
  find('#sleep').onclick();
  step(1000);
  assert.ok(classes.has('peeking') && classes.has('left-edge'));
  assert.equal(find('#wake').hidden,false);
  assert.equal(storage.get('status'),'sleep');
  find('#wake').onclick();
  step(1000);
  assert.equal(find('#wake').hidden,true);
  assert.equal(host.style.left,'4px');
  assert.equal(storage.get('status'),'active');
});

test('edge portrait uses the matching side and cancels blinking on wake',()=>{
  const {portraits,find,timers,step}=mount();
  find('#sleep').onclick();
  step(1000);
  const delay = [...timers.keys()].find(ms=>ms>=2300 && ms<4100);
  timers.get(delay)();
  assert.deepEqual(portraits,[6,7]);
  timers.get(150)();
  assert.equal(portraits.at(-1),6);
  find('#wake').onclick();
  step(1000);
  assert.ok(find('#wake').hidden);
});

test('mobile chat waits for scrolling to stop, hides and never plays full-body actions',()=>{
  const {timers,context,find,frames,step}=mount({},true);
  const next=()=>[...timers.keys()].find(ms=>ms>=60000 && ms<=120000);
  const fire=ms=>{ const fn=timers.get(ms); timers.delete(ms); fn(); };
  const bubble=find('aside');
  context.window.scroll();
  fire(next());
  assert.equal(bubble.hidden,true);
  step(1800);
  fire(1800);
  assert.equal(bubble.hidden,false);
  const first=bubble.textContent;
  assert.ok(first);
  fire(5000);
  assert.equal(bubble.hidden,true);
  fire(next());
  assert.notEqual(bubble.textContent,first);
  context.window.scroll();
  assert.equal(bubble.hidden,true);
  assert.deepEqual(frames,[]);
  context.document.hidden=true;
  context.document.visibilitychange();
  assert.equal(next(),undefined);
  assert.equal(mount({dialogue:{enabled:false}},true).timers.size,1);
});

test('desktop sleep and wake traverse the same edge without moving the anchor',()=>{
  const {host,find,step,classes,frames}=mount();
  const canvas=find('canvas');
  host.style.left='60px';
  find('#sleep').onclick();
  step(140);
  assert.ok(classes.has('switching'));
  assert.match(canvas.style.transform,/translate3d\(-/);
  assert.equal(frames.at(-1),2);
  step(600);
  assert.ok(!classes.has('switching') && classes.has('peeking'));
  find('#wake').onclick();
  step(260);
  assert.equal(frames.at(-1),1);
  assert.ok(find('aside').hidden);
  step(600);
  assert.equal(host.style.left,'60px');
  assert.equal(canvas.style.transform,'');
  assert.equal(find('aside').hidden,false);
});

test("resizing mid-switch settles the requested state and cancels stale frames",()=>{
  const {context,find,step,classes}=mount();
  for (const sleeping of [true,false]) {
    find(sleeping ? "#sleep" : "#wake").onclick();
    step(80);
    context.window.resize();
    step(1000);
    assert.equal(classes.has("switching"),false);
    assert.equal(classes.has("peeking"),sleeping);
    assert.equal(find("canvas").style.transform,"");
  }
});
