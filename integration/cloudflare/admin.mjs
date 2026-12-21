import {ACCOUNT_STORAGE_LIMIT} from './quota.mjs';
import {documentPage,escape} from './ui.mjs';
import {icon} from './appearance.mjs';

const clock="CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const githubID=id=>typeof id==='string'&&/^[1-9]\d*$/.test(id)&&Number.isSafeInteger(Number(id))&&String(Number(id))===id;
export const isAdminSession=(who,env)=>Boolean(who?.session&&githubID(env.ADMIN_GITHUB_ID)&&who.id===env.ADMIN_GITHUB_ID);
const json=(status,body)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
class AdminUnavailable extends Error {}
const unavailable=()=>new AdminUnavailable('admin_unavailable');
function results(row){if(row?.success!==true||!Array.isArray(row.results))throw unavailable();return row.results;}
function number(row,key){if(!integer(row?.[key]))throw unavailable();return row[key];}
function one(rows){if(rows.length!==1)throw unavailable();return rows[0];}
function label(value){if(typeof value!=='string'||value.length>320)throw unavailable();return value;}
function timestamp(value){if(!integer(value)||!Number.isFinite(new Date(value).getTime()))throw unavailable();return value;}

async function overview(db,who){
 const batch=await db.batch([
  // A real table read pins the read snapshot BEFORE the observed clock.
  db.prepare('SELECT count(*) AS accounts FROM accounts'),
  db.prepare(`WITH observed(now) AS (SELECT ${clock}) SELECT observed.now AS as_of_ms,
   (SELECT count(*) FROM accounts) AS accounts,
   (SELECT COALESCE(SUM(bytes),0) FROM storage_usage) AS used_bytes,
   (SELECT count(*) FROM storage_usage u WHERE bytes IS NULL OR typeof(bytes)<>'integer' OR bytes<0 OR bytes>9007199254740991 OR NOT EXISTS(SELECT 1 FROM accounts a WHERE a.id=u.account_id)) AS invalid_usage,
   (SELECT count(*) FROM contract_publications WHERE state='published') AS contract_publications,
   (SELECT count(*) FROM contract_publications WHERE state='draft') AS contract_drafts,
   (SELECT count(*) FROM publications) AS legacy_sets,
   (SELECT count(*) FROM api_keys WHERE revoked_at IS NULL AND typeof(expires_at)='integer' AND expires_at>observed.now) AS active_keys
   FROM observed`),
  db.prepare(`SELECT a.id,substr(a.label,1,80) AS label,a.created_at,
   COALESCE((SELECT SUM(u.bytes) FROM storage_usage u WHERE u.account_id=a.id),0) AS used_bytes,
   (SELECT count(*) FROM contract_publications p WHERE p.account_id=a.id AND p.state='published') AS publications,
   (SELECT count(*) FROM contract_publications p WHERE p.account_id=a.id AND p.state='draft') AS drafts,
   (SELECT count(*) FROM publications p WHERE p.account_id=a.id) AS legacy_sets
   FROM accounts a ORDER BY a.created_at DESC,a.id DESC LIMIT 21`),
  db.prepare(`SELECT p.id,p.account_id,substr(p.name,1,80) AS name,substr(p.version,1,80) AS version,
   substr(p.zkir_version,1,32) AS profile,p.state,'contract' AS kind,
   COALESCE(p.published_at,p.created_at) AS observed_at,u.bytes
   FROM contract_publications p LEFT JOIN storage_usage u ON u.kind='contract' AND u.object_id=p.id
   UNION ALL SELECT p.id,p.account_id,substr(p.name,1,80),'',substr(p.selector,1,32),'published','legacy',p.created_at,u.bytes
   FROM publications p LEFT JOIN storage_usage u ON u.kind='set' AND u.object_id=p.id
   ORDER BY observed_at DESC,id DESC,kind DESC LIMIT 21`),
 ]);
 if(!Array.isArray(batch)||batch.length!==4)throw unavailable();
 const pinned=one(results(batch[0])),summary=one(results(batch[1]));
 for(const key of ['accounts','used_bytes','invalid_usage','contract_publications','contract_drafts','legacy_sets','active_keys'])number(summary,key);
 if(number(pinned,'accounts')!==summary.accounts||summary.invalid_usage!==0)throw unavailable();
 timestamp(summary.as_of_ms);
 const accounts=results(batch[2]),publications=results(batch[3]);
 if(accounts.length>21||publications.length>21)throw unavailable();
 const accountRows=accounts.slice(0,20).map(row=>{
  if(!githubID(row.id))throw unavailable();
  return {id:row.id,label:label(row.label),created_at:timestamp(row.created_at),used_bytes:number(row,'used_bytes'),publications:number(row,'publications'),drafts:number(row,'drafts'),legacy_sets:number(row,'legacy_sets')};
 });
 const publicationRows=publications.slice(0,20).map(row=>{
  if(!/^[0-9a-f]{64}$/.test(row.id)||!githubID(row.account_id)||!['draft','published'].includes(row.state)||!['contract','legacy'].includes(row.kind))throw unavailable();
  return {id:row.id,account_id:row.account_id,name:label(row.name),version:label(row.version),profile:label(row.profile),state:row.state,kind:row.kind,observed_at:timestamp(row.observed_at),bytes:number(row,'bytes')};
 });
 // Outside the completed snapshot: a logout/rotation before this SQL admission
 // must not disclose a snapshot collected under the old browser session.
 const live=await db.prepare(`SELECT 1 AS valid FROM sessions s JOIN accounts a ON a.id=s.account_id
  WHERE s.token_hash=? AND s.account_id=? AND s.csrf=? AND s.expires_at>${clock}`)
  .bind(who.session.token_hash,who.id,who.session.csrf).first();
 if(!live)return null;
 if(live.valid!==1)throw unavailable();
 return {schema:1,as_of_ms:summary.as_of_ms,accounts:summary.accounts,account_limit:15,
  used_bytes:summary.used_bytes,account_storage_limit_bytes:ACCOUNT_STORAGE_LIMIT,
  storage_metric:'logical_retained_artifact_inventory_bytes',contract_publications:summary.contract_publications,
  contract_drafts:summary.contract_drafts,legacy_sets:summary.legacy_sets,active_keys:summary.active_keys,
  account_rows:accountRows,account_rows_truncated:accounts.length>20,
  publication_rows:publicationRows,publication_rows_truncated:publications.length>20};
}

const size=n=>n>=1e9?(n/1e9).toFixed(2)+' GB':n>=1e6?(n/1e6).toFixed(1)+' MB':n>=1e3?(n/1e3).toFixed(1)+' kB':n+' B';
const date=n=>new Date(n).toISOString().replace('T',' ').replace(/\.\d{3}Z$/,' UTC');
function errorPage(status,code,who){
 const details={admin_session_required:['Sign in to continue.','Administration requires your current browser session.','/auth/github/start','Sign in with GitHub'],admin_required:['This area is for administrators.','Your publications and CLI access are available in your workspace.','/','Return to publications'],admin_unavailable:['Administration is temporarily unavailable.','No data was changed. Try again in a moment.','/admin','Try again'],method_not_allowed:['Administration is read-only.','Use the overview to inspect the current service.','/admin','View overview']};
 const [title,copy,href,action]=details[code];
 const page=documentPage(`<section class="recovery-page"><p class="eyebrow">Administration</p><h1>${escape(title)}</h1><p class="page-description">${escape(copy)}</p><a class="button primary${href==='/auth/github/start'?' auth-action':''}" href="${href}">${href==='/auth/github/start'?icon('github'):''}${action}</a></section>`,{csrf:who?.session?.csrf??null,title:title+' · Forge'});
 return new Response(page.body,{status,headers:page.headers});
}
function page(data,who){
 const card=(name,value,detail)=>`<article class="admin-stat"><p>${name}</p><strong>${escape(value)}</strong><span>${detail}</span></article>`;
 const accountRows=data.account_rows.map(a=>`<tr><th scope="row">${escape(a.label||'GitHub account')}<code>${escape(a.id)}</code></th><td>${escape(size(a.used_bytes))}</td><td>${a.publications}</td><td>${a.drafts}</td><td>${a.legacy_sets}</td></tr>`).join('');
 const publicationRows=data.publication_rows.map(p=>`<tr><th scope="row">${escape(p.name)}${p.version?` <span class="release-badge">${escape(p.version)}</span>`:''}<code>${escape(p.id)}</code></th><td>${escape(p.account_id)}</td><td>${p.kind==='contract'?'Contract':'Legacy set'}</td><td>${p.state==='published'?'Published':'Draft'}</td><td>${escape(size(p.bytes))}</td></tr>`).join('');
 return documentPage(`<section class="page-heading admin-page-heading"><div><p class="eyebrow">Administration · read-only</p><h1>Service overview</h1><p class="page-description">A small view of the Forge preview.</p></div><a class="button" href="/">Return to publications</a></section><div data-admin-content><p class="detail-note">Snapshot observed ${escape(date(data.as_of_ms))}. <a href="/admin">Refresh</a></p><section class="admin-stats" aria-label="Service statistics">${card('Accounts',data.accounts+' / '+data.account_limit,'Durable preview memberships')}${card('Retained inventory',size(data.used_bytes),'50 GB per account · logical bytes')}${card('Contract publications',data.contract_publications,data.contract_drafts+(data.contract_drafts===1?' draft retained':' drafts retained'))}${card('Active CLI keys',data.active_keys,data.legacy_sets+(data.legacy_sets===1?' legacy set retained':' legacy sets retained'))}</section><section class="admin-section"><h2 id="admin-accounts-heading">Accounts</h2><div class="table-wrap admin-table" tabindex="0" role="region" aria-labelledby="admin-accounts-heading"><table><caption class="sr-only">Account storage and publication counts</caption><thead><tr><th scope="col">Account</th><th scope="col">Logical bytes</th><th scope="col">Published</th><th scope="col">Drafts</th><th scope="col">Legacy sets</th></tr></thead><tbody>${accountRows||'<tr><td colspan="5">No accounts yet.</td></tr>'}</tbody></table></div>${data.account_rows_truncated?'<p class="detail-note">Showing the 20 most recently created accounts.</p>':''}</section><section class="admin-section"><h2 id="admin-publications-heading">Recent publications</h2><div class="table-wrap admin-table" tabindex="0" role="region" aria-labelledby="admin-publications-heading"><table><caption class="sr-only">Recently observed contract publications and legacy sets</caption><thead><tr><th scope="col">Publication</th><th scope="col">Account ID</th><th scope="col">Kind</th><th scope="col">State</th><th scope="col">Logical bytes</th></tr></thead><tbody>${publicationRows||'<tr><td colspan="5">No publications yet.</td></tr>'}</tbody></table></div>${data.publication_rows_truncated?'<p class="detail-note">Showing the 20 most recent records.</p>':''}</section><p class="admin-footnote">Logical inventory includes drafts and retained revisions. It excludes metadata overhead and unreferenced objects; it is not physical R2 storage or a billing estimate. Administration does not change publication ownership or user quotas.</p></div>`,{csrf:who.session.csrf,admin:true,view:'admin',title:'Administration · Forge'});
}

export async function handleAdmin(request,env,authenticate){
 let who=null;
 const path=new URL(request.url).pathname;
 if(path!=='/admin'&&path!=='/v1/admin/overview')return null;
 const api=path.startsWith('/v1/');
 const refuse=(status,code)=>api?json(status,{error:code}):errorPage(status,code,who);
 if(request.headers.has('authorization'))return refuse(401,'admin_session_required');
 try{who=await authenticate();}catch{return refuse(503,'admin_unavailable');}
 if(!who?.session)return refuse(401,'admin_session_required');
 if(!githubID(env.ADMIN_GITHUB_ID))return refuse(503,'admin_unavailable');
 if(!isAdminSession(who,env))return refuse(403,'admin_required');
 if(request.method!=='GET'){const response=refuse(405,'method_not_allowed');response.headers.set('allow','GET');return response;}
 try{
  const data=await overview(env.DB,who);
  if(!data)return refuse(401,'admin_session_required');
  return api?json(200,data):page(data,who);
 }catch{return refuse(503,'admin_unavailable');}
}

export const adminStyles=`
.admin-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin:24px 0 40px}.admin-stat{min-width:0;padding:22px;border:1px solid var(--line);border-radius:12px;background:var(--surface)}.admin-stat p{font-size:14px;color:var(--muted)}.admin-stat strong{display:block;margin:8px 0;font-size:28px;font-weight:580;letter-spacing:-.7px}.admin-stat span{font-size:13px;color:var(--muted)}.admin-section{margin:32px 0}.admin-section>h2{font-size:18px;margin-bottom:14px}.admin-table{position:relative;overflow:auto;max-width:100%;border:1px solid var(--line);border-radius:10px}.admin-table:focus-visible{outline:2px solid var(--accent);outline-offset:3px}.admin-table table{border-collapse:collapse;min-width:660px;width:100%;text-align:left;font-size:14px}.admin-table th,.admin-table td{padding:14px 16px;border-bottom:1px solid var(--line);vertical-align:top}.admin-table thead{color:var(--muted);background:var(--soft)}.admin-table tbody th{font-weight:500;max-width:310px;overflow-wrap:anywhere}.admin-table code{display:block;font-size:11px;color:var(--muted);white-space:normal;overflow-wrap:anywhere;margin-top:5px}.admin-table td{white-space:nowrap}.admin-footnote{font-size:13px;color:var(--muted);margin:28px 0;max-width:76ch}@media(max-width:800px){.admin-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:600px){.admin-page-heading{flex-direction:column;align-items:flex-start;gap:16px}}@media(max-width:480px){.navigation-admin{flex-wrap:wrap}.navigation-admin a{padding-left:5px;padding-right:5px}}@media(max-width:440px){.admin-stats{gap:10px}.admin-stat{padding:15px}.admin-stat strong{font-size:24px}.admin-stat span{font-size:12px}}`;

// Back/forward restoration must reauthorize instead of redisplaying a private
// administrator snapshot after sign-out or a different account signs in.
export const adminScript=`(()=>{const root=document.querySelector('[data-admin-content]');if(!root)return;window.addEventListener('pagehide',()=>{root.replaceChildren(document.createTextNode('Rechecking administrator access…'));});window.addEventListener('pageshow',event=>{if(event.persisted)window.location.reload();});})();`;
