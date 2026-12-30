/* LangBlue New Year 2027 — local-device-time synchronized celebration. */
(() => {
  'use strict';
  const START = new Date(2026, 11, 31, 23, 58, 59, 0).getTime();
  const VERSE = new Date(2026, 11, 31, 23, 59, 29, 0).getTime();
  const NATIVITY = new Date(2026, 11, 31, 23, 59, 30, 0).getTime();
  const MIDNIGHT = new Date(2027, 0, 1, 0, 0, 0, 0).getTime();
  const END = new Date(2027, 0, 7, 23, 59, 59, 999).getTime();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let overlay, canvas, ctx, flakes = [], ground = [], raf = 0, last = 0, phase = '';
  let windX = 0, windY = 0, pointerX = innerWidth / 2, pointerY = innerHeight / 2;
  const random = (a,b) => a + Math.random() * (b-a);
  const active = () => { const t = Date.now(); return t >= START && t <= END; };
  function makeFlake(w,h) {
    return {x:random(0,w), y:random(-h,h), r:random(1.2,3.2), vy:random(.45,1.6), vx:random(-.25,.25), rot:random(0,Math.PI), spin:random(-.025,.025), crystal:Math.random()>.48};
  }
  function buildScene() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.id = 'lbNY27Scene';
    overlay.className = 'lb-ny27-scene';
    overlay.innerHTML = `
      <canvas class="lb-ny27-canvas" aria-hidden="true"></canvas>
      <div class="lb-ny27-vignette" aria-hidden="true"></div>
      <div class="lb-ny27-content" aria-live="polite">
        <div class="lb-ny27-brand">LANGBLUE · WINTER CELEBRATION</div>
        <section class="lb-ny27-panel lb-ny27-countdown">
          <div class="lb-ny27-kicker">A NEW YEAR IS APPROACHING</div>
          <div class="lb-ny27-clock" id="lbNY27Clock">00:00</div>
          <p>در سکوت زمستان، به استقبال آغازی تازه می‌رویم.</p>
          <div class="lb-ny27-hint">با حرکت اشاره‌گر یا لمس صفحه، کولاکی از برف بسازید</div>
        </section>
        <section class="lb-ny27-panel lb-ny27-verse" hidden>
          <div class="lb-ny27-cross">✧</div>
          <p class="lb-ny27-verse-text">جلال بر خدا در اعلی‌علیین، و صلح و سلامتی بر زمین، در میان مردمانی که مورد پسند اویند.</p>
          <small>انجیل لوقا، ۲:۱۴</small>
        </section>
        <section class="lb-ny27-panel lb-ny27-nativity" hidden>
          <div class="lb-ny27-halo"></div>
          <div class="lb-ny27-mary" aria-hidden="true"><i class="lb-ny27-mary-head"></i><i class="lb-ny27-mary-veil"></i><i class="lb-ny27-mary-body"></i><i class="lb-ny27-child-halo"></i><i class="lb-ny27-child"></i></div>
          <div class="lb-ny27-sacred-caption">صلح و روشنایی بر جهان</div>
        </section>
        <section class="lb-ny27-panel lb-ny27-newyear" hidden>
          <div class="lb-ny27-lights" aria-hidden="true">✦ · ✧ · ✦ · ✧ · ✦ · ✧ · ✦</div>
          <div class="lb-ny27-tree" aria-hidden="true"><i>✦</i><b></b><b></b><b></b><em></em></div>
          <div class="lb-ny27-garland" aria-hidden="true">✧ ✦ ✧ ✦ ✧ ✦ ✧</div>
          <h1>HAPPY NEW YEAR</h1>
          <p>۲۰۲۷ · سالی برای ساختن و فراتر رفتن</p>
          <button type="button" class="lb-ny27-enter">ورود به لنگ‌بلو</button>
        </section>
      </div>`;
    document.body.appendChild(overlay);
    canvas = overlay.querySelector('canvas');
    ctx = canvas.getContext('2d', {alpha:true});
    resize();
    const onMove = e => {
      const p = e.touches ? e.touches[0] : e;
      const dx = p.clientX - pointerX, dy = p.clientY - pointerY;
      pointerX = p.clientX; pointerY = p.clientY;
      windX = Math.max(-18, Math.min(18, windX + dx * .045));
      windY = Math.max(-8, Math.min(8, windY + dy * .025));
    };
    overlay.addEventListener('pointermove', onMove, {passive:true});
    overlay.addEventListener('touchmove', onMove, {passive:true});
    overlay.querySelector('.lb-ny27-enter').addEventListener('click', () => {
      overlay.classList.add('lb-ny27-minimized');
      document.body.classList.remove('lb-ny27-paused');
    });
    window.addEventListener('resize', resize);
    if (!reduced) {
      flakes = Array.from({length:Math.min(170,Math.round(innerWidth/7))}, () => makeFlake(innerWidth,innerHeight));
      raf = requestAnimationFrame(draw);
    }
  }
  function resize() {
    if (!canvas) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth*dpr); canvas.height = Math.round(innerHeight*dpr);
    canvas.style.width = innerWidth+'px'; canvas.style.height = innerHeight+'px';
    ctx.setTransform(dpr,0,0,dpr,0,0);
    if (!flakes.length && !reduced) flakes = Array.from({length:Math.min(170,Math.round(innerWidth/7))}, () => makeFlake(innerWidth,innerHeight));
  }
  function drawCrystal(f) {
    ctx.save(); ctx.translate(f.x,f.y); ctx.rotate(f.rot);
    ctx.strokeStyle = 'rgba(226,245,255,.88)'; ctx.lineWidth = .8;
    ctx.shadowColor = 'rgba(160,220,255,.8)'; ctx.shadowBlur = 8;
    const r = f.r*2.1;
    for(let k=0;k<6;k++){ctx.rotate(Math.PI/3);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-r);ctx.moveTo(0,-r*.55);ctx.lineTo(-r*.22,-r*.78);ctx.moveTo(0,-r*.55);ctx.lineTo(r*.22,-r*.78);ctx.stroke();}
    ctx.restore();
  }
  function draw(now) {
    if (!canvas || !active()) return;
    const dt = Math.min(2,(now-last)/16.67 || 1); last = now;
    ctx.clearRect(0,0,innerWidth,innerHeight);
    windX *= .985; windY *= .985;
    for(const f of flakes){
      f.x += (f.vx + windX*.22)*dt; f.y += (f.vy + windY*.12)*dt; f.rot += f.spin*dt;
      if(f.crystal) drawCrystal(f); else {ctx.fillStyle='rgba(239,249,255,.86)';ctx.beginPath();ctx.arc(f.x,f.y,f.r,0,Math.PI*2);ctx.fill();}
      if(f.y > innerHeight-12){ground.push({x:f.x,r:f.r}); if(ground.length>950)ground.shift(); f.y=random(-90,-8); f.x=random(0,innerWidth);}
      if(f.x < -20) f.x=innerWidth+20; if(f.x>innerWidth+20) f.x=-20;
    }
    ctx.fillStyle='rgba(225,242,255,.72)';
    for(const g of ground){ctx.beginPath();ctx.arc(g.x,innerHeight-random(2,8),g.r*1.8,0,Math.PI*2);ctx.fill();}
    ctx.fillStyle='rgba(215,235,250,.10)';ctx.fillRect(0,innerHeight-8,innerWidth,8);
    raf=requestAnimationFrame(draw);
  }
  function setPhase(next) {
    if (phase===next) return;
    phase=next;
    if(!overlay) buildScene();
    overlay.classList.toggle('lb-ny27-lock', next==='countdown'||next==='verse'||next==='nativity');
    document.body.classList.toggle('lb-ny27-paused', next==='countdown'||next==='verse'||next==='nativity');
    for(const name of ['countdown','verse','nativity','newyear']) overlay.querySelector('.lb-ny27-'+name).hidden = name!==next;
    if(next==='newyear') overlay.classList.add('lb-ny27-after-midnight');
    else overlay.classList.remove('lb-ny27-after-midnight');
  }
  function tick() {
    const now=Date.now();
    if(now<START || now>END){ if(overlay){overlay.remove();overlay=null;canvas=null;phase='';document.body.classList.remove('lb-ny27-paused');} return; }
    if(now<MIDNIGHT){
      if(now<NATIVITY) setPhase(now>=VERSE?'verse':'countdown');
      else setPhase('nativity');
      const remain=Math.max(0,MIDNIGHT-now);
      const el=overlay?.querySelector('#lbNY27Clock');
      if(el) el.textContent=String(Math.floor(remain/1000)).padStart(2,'0');
    } else setPhase('newyear');
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick();});
  tick();
  window.setInterval(tick,100);
})();