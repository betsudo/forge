// Local decorative SVGs and appearance preferences; no account or auth state.
const paths = new Map(Object.entries({
  arrow: '<path d="M7 17 17 7M7 7h10v10"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  key: '<circle cx="8" cy="8" r="5"/><path d="m12 12 9 9m-4-4 3-3m-6 0 3-3"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  github: '<path d="M9 19c-4 1-4-2-6-2m12 5v-4c0-1 .1-1.6-.5-2 3-.3 6-1.5 6-6a5 5 0 0 0-1.3-3.5 5 5 0 0 0-.1-3.5s-1.1-.4-3.6 1.3a12 12 0 0 0-6.5 0C6.5 1.6 5.4 2 5.4 2a5 5 0 0 0-.1 3.5A5 5 0 0 0 4 9c0 4.5 3 5.7 6 6-.6.4-.7 1.2-.7 2v5"/>',
  system: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  dark: '<path d="M20.5 13.1A8.6 8.6 0 0 1 10.9 3.5 8.6 8.6 0 1 0 20.5 13.1Z"/>',
}));

export const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths.get(name) ?? ''}</svg>`;

export const appearanceControl = `<div class="appearance-switch" role="group" aria-label="Color theme">${['system', 'light', 'dark'].map(mode => `<button type="button" data-theme-choice="${mode}" aria-label="${mode === 'system' ? 'System' : mode === 'light' ? 'Light' : 'Dark'} theme" title="${mode === 'system' ? 'System' : mode === 'light' ? 'Light' : 'Dark'} theme" aria-pressed="${mode === 'system'}">${icon(mode)}</button>`).join('')}</div>`;

export const themeScript = `
(()=>{
 const buttons=[...document.querySelectorAll('[data-theme-choice]')];
 if(!buttons.length)return;
 const root=document.documentElement,scheme=matchMedia('(prefers-color-scheme: dark)');
 const choices=new Set(['system','light','dark']);
 let selected='system';
 function apply(value,persist=false){
  selected=choices.has(value)?value:'system';
  root.dataset.appearance=selected;
  root.dataset.theme=selected==='system'?(scheme.matches?'dark':'light'):selected;
  for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.themeChoice===selected));
  if(persist)try{localStorage.setItem('forge-theme',selected);}catch{}
 }
 let saved='system';try{saved=localStorage.getItem('forge-theme');}catch{}
 apply(saved);
 for(const button of buttons)button.addEventListener('click',()=>apply(button.dataset.themeChoice,true));
 scheme.addEventListener('change',()=>{if(selected==='system')apply('system');});
 window.addEventListener('storage',event=>{if(event.key==='forge-theme')apply(event.newValue);});
})();
`;

export const appearanceStyles = `
.appearance-switch{display:inline-flex;align-items:center;flex-shrink:0;gap:2px;padding:3px;border:1px solid var(--line);border-radius:11px;background:var(--soft,var(--bg))}
.appearance-switch button{display:grid;place-items:center;width:32px;height:32px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--muted);cursor:pointer}
.appearance-switch .icon,.auth-action .icon{width:17px;height:17px;flex-shrink:0}
.appearance-switch button:hover{color:var(--ink)}
.appearance-switch button[aria-pressed=true]{background:var(--surface,var(--paper));color:var(--ink);box-shadow:0 1px 3px #00000012}
.appearance-switch button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.auth-action{display:inline-flex;align-items:center;justify-content:center;gap:8px}
`;
