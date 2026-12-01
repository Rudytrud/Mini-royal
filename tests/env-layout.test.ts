// Environment-enrichment layout test: runs tools/validate-layout.ts rules on the frozen MAP.
// Usage: npx tsx tests/env-layout.test.ts
import { validateLayout, BASELINE } from '../tools/validate-layout';
import { MAP, OBSTACLES, DRESSING_REJECTS } from '../src/shared/map';
import { PROP_SPECS } from '../src/shared/props';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}
const r = validateLayout();
for (const l of r.lines) console.log('      ' + l);
check('layout validator: no errors', r.ok, r.errors.slice(0, 5).join(' | ') || `${r.total} props`);
check('solid prop volume 120–220', r.total >= 120 && r.total <= 220, `${r.total}`);
check('every PropKind is used at least once', Object.keys(PROP_SPECS).every((k) => (r.byKind[k] ?? 0) > 0),
  Object.keys(PROP_SPECS).filter((k) => !r.byKind[k]).join(',') || 'all');
check('towns/military/industrial/harbor denser than open fields', ['rivertown', 'coastal', 'military', 'industrial', 'harbor'].every((g) => (r.byRegion[g] ?? 0) > (r.byRegion.wild ?? 0) / 2), JSON.stringify(r.byRegion));
check('open fields stay sparse (<= 16 props outside regions)', (r.byRegion.wild ?? 0) <= 16, `${r.byRegion.wild ?? 0}`);
check('spawns >= 48', MAP.spawns.length >= 48, `${MAP.spawns.length}`);
check('loot spots within 10% of baseline', MAP.lootSpots.length >= BASELINE.loot * 0.9, `${MAP.lootSpots.length} vs ${BASELINE.loot}`);
check('dressing placed every composition (no rejected spots)', DRESSING_REJECTS.length === 0, DRESSING_REJECTS.map((j) => `${j.kind}@${j.region}:${j.why}`).slice(0, 5).join(' | '));
check('props are axis-aligned and match PROP_SPECS', OBSTACLES.filter((o) => o.kind in PROP_SPECS).every((o) => (o.rot === 0 || o.rot === Math.PI / 2) && o.w === PROP_SPECS[o.kind as keyof typeof PROP_SPECS].w));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
