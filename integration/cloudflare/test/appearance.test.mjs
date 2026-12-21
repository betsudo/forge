import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {appearanceControl,themeScript} from '../appearance.mjs';
import {documentPage,guidePage,errorPage,welcomePage} from '../ui.mjs';

function browser({saved='system',dark=false,denied=false}={}) {
 const events={},store=new Map([['forge-theme',saved]]),root={dataset:{}};
 let mediaChange,writes=0;
 const scheme={matches:dark,addEventListener(name,fn){assert.equal(name,'change');mediaChange=fn;}};
 const buttons=Object.fromEntries(['system','light','dark'].map(mode=>[mode,{dataset:{themeChoice:mode},attrs:{},setAttribute(k,v){this.attrs[k]=v;},addEventListener(name,fn){assert.equal(name,'click');this.click=fn;}}]));
 vm.runInNewContext(themeScript,{document:{documentElement:root,querySelectorAll:()=>Object.values(buttons)},window:{addEventListener:(name,fn)=>events[name]=fn},matchMedia:()=>scheme,localStorage:{getItem(k){if(denied)throw Error('blocked');return store.get(k);},setItem(k,v){if(denied)throw Error('blocked');writes++;store.set(k,v);}}});
 return {root,buttons,events,scheme,store,writes:()=>writes,mediaChange:()=>mediaChange(),selected:()=>Object.keys(buttons).filter(k=>buttons[k].attrs['aria-pressed']==='true')};
}

test('three named native icon buttons expose one selected theme without a dropdown',()=>{
 assert.equal((appearanceControl.match(/<button\b/g)||[]).length,3);
 assert.equal((appearanceControl.match(/type="button"/g)||[]).length,3);
 for(const label of ['System','Light','Dark'])assert.ok(appearanceControl.includes(`aria-label="${label} theme"`));
 assert.equal((appearanceControl.match(/aria-hidden="true" focusable="false"/g)||[]).length,3);
 assert.doesNotMatch(appearanceControl,/<select|onclick|https?:/);
});
test('stored explicit mode survives opposite OS changes; System follows the current OS',()=>{
 const b=browser({saved:'light',dark:true});assert.equal(b.root.dataset.theme,'light');assert.deepEqual(b.selected(),['light']);
 b.scheme.matches=false;b.mediaChange();assert.equal(b.root.dataset.theme,'light');
 b.buttons.system.click();assert.equal(b.root.dataset.theme,'light');assert.deepEqual(b.selected(),['system']);
 b.scheme.matches=true;b.mediaChange();assert.equal(b.root.dataset.theme,'dark');assert.deepEqual(b.selected(),['system']);
 b.buttons.dark.click();assert.equal(b.store.get('forge-theme'),'dark');b.scheme.matches=false;b.mediaChange();assert.equal(b.root.dataset.theme,'dark');assert.deepEqual(b.selected(),['dark']);assert.equal(b.store.size,1);
});
test('missing, invalid and prototype-like saved values safely select System',()=>{
 for(const saved of [null,'','constructor','__proto__','not-a-theme']){const b=browser({saved,dark:true});assert.equal(b.root.dataset.theme,'dark');assert.deepEqual(b.selected(),['system']);assert.equal(b.writes(),0);}
});
test('cross-tab updates validate values without writing or touching unrelated storage',()=>{
 const b=browser();b.events.storage({key:'forge-theme',newValue:'dark'});assert.equal(b.root.dataset.theme,'dark');assert.deepEqual(b.selected(),['dark']);
 b.events.storage({key:'unrelated',newValue:'light'});assert.equal(b.root.dataset.theme,'dark');
 b.events.storage({key:'forge-theme',newValue:null});assert.equal(b.root.dataset.theme,'light');assert.deepEqual(b.selected(),['system']);
 b.events.storage({key:'forge-theme',newValue:'javascript:bad'});assert.deepEqual(b.selected(),['system']);assert.equal(b.writes(),0);
});
test('denied storage leaves every choice usable and no secret or new persistence channel',()=>{
 const b=browser({denied:true,dark:true});assert.deepEqual(b.selected(),['system']);b.buttons.light.click();assert.equal(b.root.dataset.theme,'light');assert.deepEqual(b.selected(),['light']);b.buttons.dark.click();assert.equal(b.root.dataset.theme,'dark');assert.equal(b.writes(),0);
});
test('missing theme controls do not alter other pages or require browser storage',()=>{
 assert.doesNotThrow(()=>vm.runInNewContext(themeScript,{document:{querySelectorAll:()=>[]}}));
});
test('all shells omit admin navigation and retain GitHub labels and POST-CSRF logout',async()=>{
 for(const admin of [false,true]){
  const html=await documentPage('account content',{csrf:'synthetic-csrf',admin}).text();const header=html.match(/<header\b[^>]*>([\s\S]*?)<\/header>/)[1];
  assert.doesNotMatch(header,/href="\/admin"|>Admin</);assert.match(header,/href="\/\?view=keys"/);assert.match(header,/<form class="signout" method="post" action="\/auth\/logout">/);assert.match(header,/name="csrf" value="synthetic-csrf"/);assert.match(header,/<button class="text-button auth-action" type="submit"><svg[^>]+aria-hidden="true"[\s\S]*?<span>Sign out<\/span>/);assert.ok(header.includes(appearanceControl));
 }
 for(const response of [welcomePage(),guidePage({origin:'https://zkir.download'}),errorPage({status:401,code:'session_required'})]){
  const html=await response.text();assert.match(html,/<a[^>]*class="[^"]*auth-action[^"]*"[^>]*href="\/auth\/github\/start"><svg/);assert.doesNotMatch(html.match(/<header\b[^>]*>([\s\S]*?)<\/header>/)[1],/href="\/admin"/);assert.ok(html.includes(appearanceControl));
 }
});
