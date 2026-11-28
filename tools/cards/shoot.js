const { chromium } = require('playwright'); const fs=require('fs');
(async()=>{ const b=await chromium.launch(); const p0=JSON.parse(fs.readFileSync('people.json'));
 // digital cards: 1012x638 css px at 2x
 let ctx=await b.newContext({viewport:{width:1012,height:638},deviceScaleFactor:2}); let p=await ctx.newPage(); const boxes={};
 for(let i=0;i<p0.length;i++){ const nm=p0[i].name.replace(' (Alias)','');
  await p.goto('file://'+process.cwd()+`/card${i+1}.html`); await p.waitForLoadState('load');
  const f=`CodaCode-Card-${String(i+1).padStart(2,'0')}-${nm}.png`;
  await p.screenshot({path:f, omitBackground:true});
  boxes[f]=await p.evaluate(()=>{const r=document.getElementById('bars').getBoundingClientRect();return [r.left,r.top,r.width,r.height]}); }
 fs.writeFileSync('boxes.json',JSON.stringify(boxes)); await ctx.close();
 // print cards: 3.375 x 2.125 in = 324x204 css px; 6.25x scale = 2025x1275 px = 600 dpi
 ctx=await b.newContext({viewport:{width:324,height:204},deviceScaleFactor:6.25}); p=await ctx.newPage();
 for(let i=0;i<p0.length;i++){ const nm=p0[i].name.replace(' (Alias)','');
  await p.goto('file://'+process.cwd()+`/print${i+1}.html`); await p.waitForLoadState('load');
  const f=`CodaCode-Print-${String(i+1).padStart(2,'0')}-${nm}.png`;
  await p.screenshot({path:f});
  const over=await p.evaluate(()=>{const m=document.querySelector('.main');return m.scrollHeight>m.clientHeight+1||m.scrollWidth>m.clientWidth+1});
  if(over) console.log('WARNING: content overflows on print card for '+nm); }
 await b.close(); })();
