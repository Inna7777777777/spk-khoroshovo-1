import assert from 'node:assert/strict';
import { readFile, stat, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const webRoot=fileURLToPath(new URL('../',import.meta.url));
const css=await readFile(join(webRoot,'src/styles.css'),'utf8');
const tokens={'--ink':'#173F3A','--ink-muted':'#60746E','--link':'#176B67','--link-hover':'#0F5753','--primary':'#176B67','--cta':'#C79A45','--cta-deep':'#A8782E','--page':'#F6F5EF','--page-warm':'#F4F0E6','--surface':'#FFFFFF','--border':'#D7DDD3'};
const root=css.match(/:root\\s*\\{([\\s\\S]*?)\\}/)?.[1]??'';
assert.ok(root,'canonical :root token block must exist');
for(const [name,value] of Object.entries(tokens))assert.ok(root.includes(name+':'+value),'theme token mismatch: '+name);
assert.equal((css.match(/:root\\s*\\{/g)??[]).length,1,'styles.css must have one canonical root block');
assert.doesNotMatch(css,/!important/i,'avoid global override wars');
const styles=[];async function walk(dir){for(const entry of await readdir(dir,{withFileTypes:true})){const path=join(dir,entry.name);if(entry.isDirectory())await walk(path);else if(/\\.(?:css|scss)$/.test(entry.name))styles.push(path);}}
await walk(join(webRoot,'src'));assert.equal(styles.filter(p=>p.endsWith('styles.css')).length,1);
await stat(join(webRoot,'public/images/logo-khoroshovo-1.png'));await stat(join(webRoot,'scripts/generate-brand-icons.sh'));
const html=await readFile(join(webRoot,'index.html'),'utf8');assert.match(html,/favicon\\.svg/);assert.match(html,/СПК «ХОРОШОВО-1»/);
const manifest=JSON.parse(await readFile(join(webRoot,'public/manifest.webmanifest'),'utf8'));assert.equal(manifest.theme_color,'#176B67');assert.equal(manifest.background_color,'#F6F5EF');
console.log('DESIGN_LOCK_OK: current teal/ochre tokens, single theme, logo source and PWA metadata');
