(() => {
  const tabButtons=[...document.querySelectorAll('[data-step]')];
  const scenes=[...document.querySelectorAll('[data-scene]')];
  const story=document.querySelector('#arena');
  const pin=document.querySelector('.story-pin');
  const hero=document.querySelector('.hero');
  const heroVisual=document.querySelector('.hero-visual');
  const visual=document.querySelector('#visual-space');
  const title=document.querySelector('#story-title');
  const description=document.querySelector('#story-description');
  const label=document.querySelector('#story-label');
  const stepData=[
    {title:'An entire island.\nAll yours to explore.',description:'Cross the river, move through towns and forests, and find the supplies you need to stay in the match.',label:'Arena model · Promotional visualization'},
    {title:'The circle\nkeeps closing.',description:'The safe area contracts in stages. Keep ahead of the ring—outside it, your health drains. The minimap and timer show where to go.',label:'Original game map · Safe-zone illustration'},
    {title:'Make every\nfight count.',description:'Move, aim, and use your surroundings. Fight for supplies and space until you are the last fighter standing.',label:'Actual gameplay · Angled top-down camera'}
  ];
  const responsive=window.matchMedia('(max-width:900px), (max-height:720px), (prefers-reduced-motion:reduce)');
  const reduced=window.matchMedia('(prefers-reduced-motion:reduce)');
  let current=0, ticking=false;
  const root=document.documentElement;
  const themeToggle=document.querySelector('#theme-toggle');
  const heroImage=document.querySelector('.studio-fighters');
  const islandImage=document.querySelector('[data-scene="0"] img');
  const gameName=document.querySelector('.game-name');
  const themeMeta=document.querySelector('meta[name="theme-color"]');
  const winter=()=>root.dataset.theme==='winter';
  const sceneLabel=step=>step===0&&winter()?'Winter concept art · Promotional visualization':stepData[step].label;
  function setTheme(useWinter,remember=true){
    if(useWinter) root.dataset.theme='winter';
    else delete root.dataset.theme;
    themeToggle.setAttribute('aria-checked',String(useWinter));
    const suffix=useWinter?'-winter':'';
    heroImage.src=useWinter?'/overrun/assets/fighter-studio-winter-roster.webp':'/overrun/assets/fighter-studio.webp';
    heroImage.alt=useWinter?'Winter promotional artwork featuring Winter Scout Elf, Santa Commander and Reindeer Courier':'Promotional studio render of OVERRUN’s Phantom, Ranger and Cluck fighters';
    islandImage.src='/overrun/assets/island-diorama'+suffix+'.webp';
    islandImage.alt=useWinter?'Snow-covered promotional concept of the OVERRUN island':'Promotional miniature model inspired by the original arena';
    gameName.textContent=useWinter?'OVERRUN · WINTER THEME':'OVERRUN';
    label.textContent=sceneLabel(current);
    themeMeta.content=useWinter?'#f7fbfc':'#ffffff';
    const edition=useWinter?'winter':'classic';
    const roster=document.querySelector('.fighter-roster');
    roster.prepend(roster.querySelector('[data-roster="'+edition+'"]'));
    selectFighter(selectedFighter,edition);
    if(remember)try{localStorage.setItem('overrun-theme',useWinter?'winter':'classic')}catch(e){}
  }
  themeToggle.addEventListener('click',()=>setTheme(!winter()));
  // The alternative images are small local assets; warm the cache after the page loads.
  window.addEventListener('load',()=>{
    const preloadSuffix=winter()?'':'-winter';
    for(const name of [winter()?'fighter-studio.webp':'fighter-studio-winter-roster.webp','island-diorama'+preloadSuffix+'.webp']){const img=new Image();img.src='/overrun/assets/'+name}
  },{once:true});
  const snow=document.querySelector('.hero-snow');
  for(let i=0;i<25;i++){
    const flake=document.createElement('i');
    flake.style.setProperty('--x',((i*37+11)%100)+'%');
    flake.style.setProperty('--size',(2+i%4)+'px');
    flake.style.setProperty('--duration',(9+i%7)+'s');
    flake.style.setProperty('--delay',(-i*.67)+'s');
    flake.style.setProperty('--drift',((i%2?1:-1)*(16+i%5*7))+'px');
    snow.append(flake);
  }
  function renderStep(step, focus=false){
    current=step;
    const d=stepData[step];
    title.replaceChildren(...d.title.split('\n').flatMap((line,i)=>i?[document.createElement('br'),document.createTextNode(line)]:[document.createTextNode(line)]));
    description.textContent=d.description;label.textContent=sceneLabel(step);
    scenes.forEach((el,i)=>{el.classList.toggle('active',i===step);if(i===step)el.removeAttribute('aria-hidden');else el.setAttribute('aria-hidden','true')});
    tabButtons.forEach((tab,i)=>{tab.setAttribute('aria-selected',String(i===step));tab.tabIndex=i===step?0:-1});
    visual.setAttribute('aria-labelledby',tabButtons[step].id);
    if(focus)tabButtons[step].focus({preventScroll:true});
  }
  function getMetrics(){
    const header=document.querySelector('.topbar').getBoundingClientRect().height;
    const rect=story.getBoundingClientRect();
    const total=Math.max(1,story.offsetHeight-pin.offsetHeight);
    return {header,rect,total};
  }
  function choose(step,focus=false){
    renderStep(step,focus);
    if(responsive.matches)return;
    const {rect,total,header}=getMetrics();
    const points=[.11,.50,.89];
    const base=window.scrollY+rect.top-header;
    window.scrollTo({top:base+total*points[step],behavior:reduced.matches?'auto':'smooth'});
  }
  tabButtons.forEach((button,i)=>{
    button.addEventListener('click',()=>choose(i));
    button.addEventListener('keydown',e=>{
      let target;
      if(e.key==='ArrowRight')target=(i+1)%tabButtons.length;
      else if(e.key==='ArrowLeft')target=(i+tabButtons.length-1)%tabButtons.length;
      else if(e.key==='Home')target=0;
      else if(e.key==='End')target=tabButtons.length-1;
      if(target!==undefined){e.preventDefault();choose(target,true)}
    });
  });
  function scrollFrame(){
    ticking=false;
    if(!reduced.matches&&window.innerWidth>760){
      const hp=Math.max(0,Math.min(1,-hero.getBoundingClientRect().top/(hero.offsetHeight*.85)));
      heroVisual.style.setProperty('--hero-y',(hp*33).toFixed(1)+'px');
      heroVisual.style.setProperty('--hero-scale',(1-hp*.055).toFixed(3));
    }
    if(responsive.matches){
      story.style.setProperty('--progress',String((current+1)*100/3)+'%');
      return;
    }
    const {rect,total,header}=getMetrics();
    const progress=Math.max(0,Math.min(1,(header-rect.top)/total));
    const step=Math.min(2,Math.floor(progress*3));
    if(step!==current)renderStep(step);
    const local=progress*3-step;
    // Each view subtly changes its camera-like angle as it follows the scroll.
    const angle=(local-.5)*8;
    const lift=Math.sin(local*Math.PI)*-9;
    const scale=.95+Math.sin(local*Math.PI)*.045;
    story.style.setProperty('--tilt',angle.toFixed(2)+'deg');
    story.style.setProperty('--lift',lift.toFixed(2)+'px');
    story.style.setProperty('--scale',scale.toFixed(3));
    story.style.setProperty('--progress',(progress*100).toFixed(1)+'%');
  }
  function schedule(){if(!ticking){ticking=true;requestAnimationFrame(scrollFrame)}}
  window.addEventListener('scroll',schedule,{passive:true});
  window.addEventListener('resize',schedule,{passive:true});
  responsive.addEventListener('change',schedule);
  scrollFrame();
  const fighters={
    ranger:['Ranger.','Classic tactical gear with a golden-haired look.'],
    rogue:['Rogue.','Pink hair, goggles, and a bright purple outfit.'],
    cluck:['Cluck.','A yellow chicken hood, dark sunglasses and a tactical vest.'],
    phantom:['Phantom.','A black and red armored look with a glowing visor.'],
    boss:['Boss.','A sharp suit, red tie, beret and dark shades.'],
    hopper:['Hopper.','A green frog costume with colorful sneakers.']
  };
  const winterFighters={
    ranger:['Winter Scout Elf.','Ranger trades the battlefield uniform for a green elf outfit, pointed hat and red scarf.'],
    rogue:['Gingerbread Outlaw.','Rogue brings gingerbread-inspired gear, a red scarf and colorful candy details.'],
    cluck:['Festive Cluck.','Cluck wears a festive chicken hood, holly-like trim, a red scarf and sunglasses.'],
    phantom:['Midnight Frost.','Phantom takes on an icy crown, glowing cyan visor and frosted armor.'],
    boss:['Santa Commander.','Boss suits up in red and white, with a full Santa beard, dark shades and gold belt buckle.'],
    hopper:['Reindeer Courier.','Hopper dons a reindeer hood with antlers, a red nose and a warm brown outfit.']
  };
  const selectors=[...document.querySelectorAll('[data-fighter]')];
  const stage=document.querySelector('.fighter-stage');
  let selectedFighter='ranger';
  function selectFighter(key,edition){
    selectedFighter=key;
    const isWinter=edition==='winter';
    const data=isWinter?winterFighters[key]:fighters[key];
    selectors.forEach(b=>{
      const match=b.dataset.fighter===key&&b.dataset.edition===edition;
      b.classList.toggle('selected',match);
      b.setAttribute('aria-pressed',String(match));
    });
    stage.dataset.variant=edition;
    stage.style.setProperty('--winter-portrait',isWinter?'url(/overrun/assets/winter-'+key+'.webp)':'none');
    const image=document.querySelector('#profile-img');
    image.src='/overrun/assets/'+(isWinter?'winter-':'')+key+'.webp';
    image.alt=isWinter?'Actual in-game winter preview: '+data[0].slice(0,-1):'Original '+data[0].slice(0,-1)+' game character portrait';
    document.querySelector('#profile-edition').textContent=isWinter?'Winter edition · '+fighters[key][0].slice(0,-1):'Classic';
    document.querySelector('#profile-name').textContent=data[0];
    document.querySelector('#profile-copy').textContent=data[1];
  }
  selectors.forEach(button=>button.addEventListener('click',()=>{
    selectFighter(button.dataset.fighter,button.dataset.edition);
    const bounds=stage.getBoundingClientRect();
    const navHeight=document.querySelector('.topbar').offsetHeight;
    if(bounds.top<navHeight||bounds.bottom>window.innerHeight)
      stage.scrollIntoView({behavior:reduced.matches?'auto':'smooth',block:'start'});
  }));
  setTheme(winter(),false);
  const personalities={
    aggressive:'Pushes toward opponents and fights.',
    tactical:'Looks for cover and favorable angles.',
    survivor:'Avoids risky fights and stays ahead of the zone.',
    opportunist:'Targets nearby weakened fighters.',
    scavenger:'Prioritizes weapons, supplies and armor.',
    balanced:'Adapts between looting, fighting and survival.'
  };
  const personalityButtons=[...document.querySelectorAll('[data-personality]')];
  personalityButtons.forEach(button=>button.addEventListener('click',()=>{
    personalityButtons.forEach(b=>b.setAttribute('aria-pressed',String(button===b)));
    document.querySelector('#personality-detail').textContent=personalities[button.dataset.personality];
  }));
  const menu=document.querySelector('#menu'),nav=document.querySelector('#site-nav');
  function closeMenu(){nav.classList.remove('open');menu.setAttribute('aria-expanded','false');menu.setAttribute('aria-label','Open navigation')}
  menu.addEventListener('click',()=>{const open=nav.classList.toggle('open');menu.setAttribute('aria-expanded',String(open));menu.setAttribute('aria-label',open?'Close navigation':'Open navigation')});
  nav.querySelectorAll('a').forEach(a=>a.addEventListener('click',closeMenu));
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMenu()});
  const caCopy=document.querySelector('#ca-copy');
  if(caCopy){
    const caStatus=document.querySelector('#ca-status');
    let caTimer=0;
    const fallbackCopy=text=>{const ta=document.createElement('textarea');ta.value=text;ta.setAttribute('readonly','');ta.style.cssText='position:fixed;top:0;left:0;opacity:0';document.body.appendChild(ta);ta.select();ta.setSelectionRange(0,text.length);let ok=false;try{ok=document.execCommand('copy')}catch(e){}ta.remove();return ok};
    caCopy.addEventListener('click',async()=>{
      const text=caCopy.dataset.ca||'';
      let ok=false;
      try{await navigator.clipboard.writeText(text);ok=true}catch(e){ok=fallbackCopy(text)}
      if(!ok)ok=fallbackCopy(text);
      caCopy.textContent=ok?'Copied!':'Copy failed';
      caCopy.dataset.copied=String(ok);
      if(caStatus)caStatus.textContent=ok?'Contract address copied':'Could not copy contract address';
      clearTimeout(caTimer);
      caTimer=setTimeout(()=>{caCopy.textContent='Copy';delete caCopy.dataset.copied;if(caStatus)caStatus.textContent=''},1800);
    });
  }
})();
