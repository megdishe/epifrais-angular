// Run from the repository root. Reuse an existing D1 database on subsequent deploys.
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
const cli = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const config = '.wrangler.epifrais.json';
function wrangler(args, capture = false) {
  const proc = spawnSync(cli,['--yes','wrangler@4.170.0',...args],{encoding:'utf8',stdio:capture?['inherit','pipe','inherit']:'inherit'});
  if (proc.error) throw proc.error;
  if (proc.status !== 0) throw Error('Wrangler a interrompu le déploiement.');
  return proc.stdout;
}
const base = JSON.parse(fs.readFileSync('wrangler.json','utf8'));
const binding = base.d1_databases[0];
const args = process.argv.slice(2);
if (args.length) {
  if (args.length !== 1 || args[0] !== '--dev') throw Error('Option attendue : --dev');
  base.name += '-dev';
  binding.database_name += '-dev';
}
function lookup() {
  const list = JSON.parse(wrangler(['d1','list','--json'],true));
  return list.find(db => db.name === binding.database_name)?.uuid;
}
let id = lookup();
if (!id) {
  wrangler(['d1','create',binding.database_name,'--no-update-config']);
  id = lookup();
}
if (!id) throw Error('Base D1 introuvable.');
binding.database_id = id;
fs.writeFileSync(config,JSON.stringify(base,null,2));
try {
  wrangler(['d1','migrations','apply',binding.binding,'--remote','--config',config]);
  wrangler(['deploy','--keep-vars','--config',config]);
} finally { fs.rmSync(config,{force:true}); }
