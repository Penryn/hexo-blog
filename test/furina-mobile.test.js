const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function mount(config = {}) {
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
  const context = {window, AbortController, performance:{now:()=>now}, scrollY:0, innerWidth:390, innerHeight:800,
    document:{...target(),createElement:()=>host,querySelector:()=>null,body:{appendChild(){host.isConnected=true;}}},
    matchMedia:q=>({...target(),matches:q.includes('max-width')}),
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
    setTimeout(fn,ms){timers.set(ms,fn);return ms;},clearTimeout:k=>timers.delete(k),
    setInterval(fn,ms){timers.set(ms,fn);return ms;},clearInterval:k=>timers.delete(k),requestAnimationFrame(fn){pending=fn; return 1;},cancelAnimationFrame(){pending=null;}
  };
  vm.runInNewContext(fs.readFileSync('source/js/furina-pet.js','utf8'), context);
  window.mountFurina({},'status',config);
  function fire(name,x,time=0,y=650) {
    let prevented=false;
    canvas[name]({touches:[{clientX:x,clientY:y}], timeStamp:time,cancelable:true,
      preventDefault(){prevented=true;}});
    return prevented;
  }
  return {portraits,step,find,fire,frames,classes,host,timers,storage,context};
}

test('swiping before the hold threshold leaves native scrolling enabled',()=>{
  const {fire,timers,context,classes,find}=mount();
  fire('touchstart',320);
  assert.equal(fire('touchmove',290),false);
  assert.equal(timers.has(380),false);
  context.scrollY=100;
  context.window.scroll();
  assert.ok(classes.has('peeking'));
  assert.ok(!classes.has('left-edge'));
  assert.equal(find('#wake').hidden,false);
  timers.get(550)();
  assert.ok(!classes.has('peeking'));
  assert.equal(find('#wake').hidden,true);
});

test('long press opens controls and a slow drag docks on the chosen side',()=>{
  const {step,fire,timers,classes,host,storage}=mount();
  fire('touchstart',320);
  timers.get(380)();
  assert.ok(classes.has('menu'));
  assert.equal(fire('touchmove',95,750),true);
  assert.ok(!classes.has('menu'));
  fire('touchend',95,950);
  for(let i=0;i<16;i++) step(16);
  assert.equal(host.style.left,'4px');
  assert.ok(JSON.parse(storage.get('furina:mobile')).left);
});

test('single tap jumps and a double tap replaces the pending jump with a gift',()=>{
  const {fire,frames,timers}=mount();
  function tap(){fire('touchstart',320);fire('touchend',320);}
  tap(); timers.get(260)();
  assert.equal(frames.at(-1),4);
  tap(); tap();
  assert.equal(frames.at(-1),6);
  assert.equal(timers.has(260),false);
});

test('disabled behaviors keep the menu usable without timers or dragging', () => {
  const {find,fire,classes,timers,host} = mount({
    behavior:{roam:false,draggable:false,quietAfter:0},
    dialogue:{enabled:false}
  });
  assert.ok(find('#roam').hidden && find('#quote').hidden);
  for (const delay of [5000,60000,90000]) assert.ok(!timers.has(delay));
  fire('touchstart',320);
  timers.get(380)();
  assert.ok(classes.has('menu'));
  assert.equal(fire('touchmove',95,750),false);
  fire('touchend',95,950);
  assert.equal(host.style.left,undefined);
});

test('manual quote closes the long-press menu and respects custom intervals', async () => {
  const {find,context,fire,timers,classes} = mount({
    behavior:{quietAfter:12000}, dialogue:{interval:31000}
  });
  assert.ok(timers.has(12000) && timers.has(31000));
  fire('touchstart',320);
  timers.get(380)();
  fire('touchend',320,500);
  await find('#quote').onclick();
  assert.ok(!classes.has('menu'));
  const seen = new Set();
  for (let i=0;i<10;i++) {
    seen.add(find('aside').textContent);
    find('#quote').onclick();
  }
  assert.equal(seen.size,10);
  find('#sleep').onclick();
  find('#wake').onclick();
  assert.match(find('aside').textContent,/第二幕|幕布/);
});

test('mobile off hides the pet and skips animation timers', () => {
  const {host,timers} = mount({mobile:false});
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
    const {step,fire,timers,host}=mount();
    fire('touchstart',320);
    timers.get(380)();
    fire('touchmove',300,400,610);
    fire('touchmove',278,420,580);
    fire('touchmove',256,440,550);
    fire('touchmove',256,442,550);
    fire('touchend',256,448);
    step(1000/hz);
    host.pointerenter();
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
  const {host,classes,find,storage}=mount();
  host.style.left='4px';
  find('#sleep').onclick();
  assert.ok(classes.has('peeking') && classes.has('left-edge'));
  assert.equal(find('#wake').hidden,false);
  assert.equal(storage.get('status'),'sleep');
  find('#wake').onclick();
  assert.equal(find('#wake').hidden,true);
  assert.equal(host.style.left,'4px');
  assert.equal(storage.get('status'),'active');
});

test('edge portrait uses the matching side and cancels blinking on wake',()=>{
  const {portraits,find,timers}=mount();
  find('#sleep').onclick();
  const delay = [...timers.keys()].find(ms=>ms>=2300 && ms<4100);
  timers.get(delay)();
  assert.deepEqual(portraits,[6,7]);
  timers.get(150)();
  assert.equal(portraits.at(-1),6);
  find('#wake').onclick();
  assert.ok(find('#wake').hidden);
});
