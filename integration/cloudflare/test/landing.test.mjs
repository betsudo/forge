import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {welcomePage,landingScript,landingStyles,pilotRequestURL} from '../landing.mjs';
import worker from '../worker.mjs';

function browser({saved='system',dark=false,reduced=false,hidden=false}={}){
 const callbacks={},events={},scheme={matches:dark,addEventListener:(_,fn)=>callbacks.scheme=fn},motion={matches:reduced,addEventListener:(_,fn)=>callbacks.reduced=fn};
 const store=new Map([['forge-theme',saved]]),classes=new Set(),root={dataset:{}};
 const buttons=Object.fromEntries(['system','light','dark'].map(mode=>[mode,{dataset:{themeChoice:mode},setAttribute(){},addEventListener(_,fn){this.click=fn;}}]));
 const choose=mode=>buttons[mode].click();
 const caption={textContent:''},icon={innerHTML:''};
 const toggle={disabled:false,attributes:{},setAttribute(k,v){this.attributes[k]=v},querySelector:s=>s==='span'?caption:icon,addEventListener:(_,fn)=>callbacks.toggle=fn};
 const diagram={paused:0,playing:0,pauseAnimations(){this.paused++},unpauseAnimations(){this.playing++}};
 const document={documentElement:root,hidden,body:{classList:{toggle:(key,yes)=>yes?classes.add(key):classes.delete(key)}},querySelectorAll:()=>Object.values(buttons),getElementById:id=>({'flow-lines':diagram,'motion-toggle':toggle})[id],addEventListener:(name,fn)=>events[name]=fn};
 vm.runInNewContext(landingScript,{document,window:{addEventListener:(name,fn)=>events[name]=fn},matchMedia:q=>q.includes('reduced-motion')?motion:scheme,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}});
 return{callbacks,events,scheme,motion,store,classes,root,buttons,choose,toggle,caption,diagram,document};
}

test('approved warm copy and public workflow use real routes, with no private controls or preview labels',async()=>{
 const html=await welcomePage().text();
 assert.match(html,/For Midnight builders, with love/);assert.match(html,/Smart-contract<br>artifacts live here/);
 for(const label of['Build locally or in CI','Publish to Forge','Fetch in your app','FetchZkConfigProvider'])assert.ok(html.includes(label));
 assert.match(html,/href="\/getting-started"/);assert.match(html,/href="\/auth\/github\/start"/);
 assert.match(html,/href="https:\/\/midnight.network\/developer-hub"/);
 assert.doesNotMatch(html,/Live design preview|index\.html|theme\.js|localhost|\/api\/keys|<form|<input|ZKIR 3\.[01]/);
 assert.equal((html.match(/<h1\b/g)||[]).length,1);assert.match(html,/aria-label="Pause diagram animation"/);
});
test('landing example and open preview have explicit useful destinations without capacity inventions',async()=>{
 const html=await welcomePage().text();assert.match(html,/href="\/getting-started#try-example"/);assert.doesNotMatch(html,/href="[^"]*publication\.json"/);assert.match(html,/Preview · 15 accounts/);assert.doesNotMatch(html,/invitation|invited|remaining/i);assert.ok(!html.includes('__PILOT_URL__'));
});
test('decorative motion pauses and resumes by user, visibility and reduced preference independently',()=>{
 const b=browser();assert.equal(b.classes.has('motion-paused'),false);
 b.callbacks.toggle();assert.equal(b.toggle.attributes['aria-pressed'],'true');assert.equal(b.caption.textContent,'Play motion');assert.ok(b.classes.has('motion-paused'));
 b.document.hidden=true;b.events.visibilitychange();b.callbacks.toggle();assert.ok(b.classes.has('motion-paused'));
 b.document.hidden=false;b.events.visibilitychange();assert.equal(b.classes.has('motion-paused'),false);
 b.motion.matches=true;b.callbacks.reduced();assert.equal(b.toggle.disabled,true);assert.ok(b.classes.has('motion-paused'));assert.match(b.toggle.attributes['aria-label'],/system preference/);
 b.motion.matches=false;b.callbacks.reduced();assert.equal(b.toggle.disabled,false);assert.equal(b.classes.has('motion-paused'),false);assert.ok(b.diagram.paused>0&&b.diagram.playing>0);
});
test('system appearance follows OS; explicit choices and cross-tab changes share only the existing preference',()=>{
 const b=browser({dark:true});assert.equal(b.root.dataset.theme,'dark');
 b.scheme.matches=false;b.callbacks.scheme();assert.equal(b.root.dataset.theme,'light');
 b.choose('dark');assert.equal(b.store.get('forge-theme'),'dark');
 b.scheme.matches=false;b.callbacks.scheme();assert.equal(b.root.dataset.theme,'dark');
 b.events.storage({key:'forge-theme',newValue:'light'});assert.equal(b.root.dataset.theme,'light');
 b.events.storage({key:'unrelated',newValue:'dark'});assert.equal(b.root.dataset.theme,'light');
 b.buttons.dark.dataset.themeChoice='not-a-theme';b.choose('dark');assert.equal(b.root.dataset.appearance,'system');assert.equal(b.store.get('forge-theme'),'system');assert.equal(b.store.size,1);
});
test('fresh navigation restores saved explicit appearance over an opposite OS preference',()=>{
 assert.equal(browser({saved:'light',dark:true}).root.dataset.theme,'light');
 assert.equal(browser({saved:'dark',dark:false}).root.dataset.theme,'dark');
 assert.equal(browser({saved:'untrusted',dark:true}).root.dataset.theme,'dark');
 assert.equal(browser({saved:'system',dark:false}).root.dataset.theme,'light');
});
test('storage denied and missing SVG animation methods do not prevent pause or theme changes',()=>{
 assert.doesNotThrow(()=>vm.runInNewContext(landingScript,{document:{documentElement:{dataset:{}},hidden:false,body:{classList:{toggle(){}}},querySelectorAll:()=>[{dataset:{themeChoice:'system'},setAttribute(){},addEventListener(){}}],getElementById:id=>id==='flow-lines'?{}:{setAttribute(){},addEventListener(){},querySelector(){return{}}},addEventListener(){}},window:{addEventListener(){}},matchMedia:()=>({matches:false,addEventListener(){}}),localStorage:{getItem(){throw Error('disabled')}}}));
});
test('reduced-motion styles remove CSS and SVG travelers, with no external asset dependencies',()=>{
 assert.match(landingStyles,/@media\(prefers-reduced-motion:reduce\)/);assert.match(landingStyles,/\.traveler,\.flow-highlight\{display:none!important\}/);
 assert.doesNotMatch(landingStyles,/@import|url\(/);assert.match(landingStyles,/\.workflow::after\{display:none!important\}/);
});
test('actual Worker serves only public GET landing assets under unchanged CSP/no-store without DB access',async()=>{
 const env={EXTERNAL_ORIGIN:'https://zkir.download',OWNER_GITHUB_ID:'102033808',DB:{prepare(){throw Error('unexpected DB access')}},ARTIFACTS:{},GITHUB_CLIENT_ID:'synthetic-client',GITHUB_CLIENT_SECRET:'synthetic-client-secret',SERVER_SECRET:'synthetic-server-secret-'.repeat(3)};
 for(const [path,bytes,type] of[['/landing.css',landingStyles,'text/css'],['/landing.js',landingScript,'text/javascript']]){
  const r=await worker.fetch(new Request('https://zkir.download'+path),env);assert.equal(r.status,200);assert.equal(await r.text(),bytes);assert.match(r.headers.get('content-type'),new RegExp(type));assert.equal(r.headers.get('cache-control'),'no-store');assert.match(r.headers.get('content-security-policy'),/script-src 'self'/);
  const denied=await worker.fetch(new Request('https://zkir.download'+path,{method:'POST'}),env);assert.notEqual(denied.status,200);
 }
 const r=await worker.fetch(new Request('https://zkir.download/'),env);assert.equal(r.status,200);assert.equal(await r.text(),await welcomePage().text());
});
