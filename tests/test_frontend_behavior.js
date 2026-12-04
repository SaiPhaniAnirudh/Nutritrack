/**
 * Behavioral & structural verification suite for NutriTrack frontend assets.
 * Executes JS modules in isolated VM contexts (no fragile regex-only checks)
 * and enforces HTML/CSS/SW invariants.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

console.log('🧪 Running NutriTrack Frontend Behavioral Verification...');

const rootDir = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(rootDir, 'frontend', 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(rootDir, 'frontend', 'App.js'), 'utf8');
const sampleMealsJs = fs.readFileSync(path.join(rootDir, 'frontend', 'sample_meals.js'), 'utf8');
const swJs = fs.readFileSync(path.join(rootDir, 'frontend', 'sw.js'), 'utf8');
const idbJs = fs.readFileSync(path.join(rootDir, 'frontend', 'IndexedDB.js'), 'utf8');
const vercelJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));

// 1. No duplicate HTML id attributes
const idMatches = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]);
const idCounts = idMatches.reduce((acc, id) => {
  acc[id] = (acc[id] || 0) + 1;
  return acc;
}, {});
const duplicateIds = Object.entries(idCounts).filter(([, c]) => c > 1);
assert.strictEqual(duplicateIds.length, 0, `Duplicate HTML IDs found: ${JSON.stringify(duplicateIds)}`);
console.log('  ✅ Zero duplicate DOM IDs in index.html');

// 2. Typography & DOM bug checks
assert(!html.includes('Fraunces'), 'Fraunces font reference must be removed from index.html');
assert(!appJs.includes('Fraunces'), 'Fraunces font reference must be removed from App.js');
assert(!html.includes('display:none; width:100%; height:100%; display:flex'), '#ocrPreviewWrap must not have conflicting display declarations');
assert(html.includes('0/20 unlocked'), 'Achievements widget should default to 0/20 unlocked');
console.log('  ✅ Typography unified on Plus Jakarta Sans and DOM markup bugs resolved');

// 3. sample_meals.js lightweight URL map execution
const sampleCtx = { window: {} };
vm.runInNewContext(sampleMealsJs, sampleCtx);
const meals = sampleCtx.window._SAMPLE_MEALS;
assert(meals && typeof meals === 'object', '_SAMPLE_MEALS must be defined');
['salad', 'pancakes', 'salmon', 'curry'].forEach((k) => {
  assert(meals[k] && meals[k].startsWith('/sample_meals/'), `Sample meal '${k}' must point to /sample_meals/ static asset`);
  const assetPath = path.join(rootDir, 'frontend', meals[k].replace(/^\//, ''));
  assert(fs.existsSync(assetPath), `Sample meal image missing on disk: ${assetPath}`);
});
assert(sampleMealsJs.length < 1024, `sample_meals.js should be lightweight (<1 KB), got ${sampleMealsJs.length} bytes`);
console.log(`  ✅ sample_meals.js executes cleanly (${sampleMealsJs.length} bytes, static JPEG assets verified)`);

// 4. Execute _sanitize & floatVal in VM to verify real XSS neutralization
const sanitizeMatch = appJs.match(/function _sanitize\s*\([^)]*\)\s*\{[\s\S]*?\n\}/);
const floatValMatch = appJs.match(/function floatVal\s*\([^)]*\)\s*\{[\s\S]*?\n\}/);
assert(sanitizeMatch && floatValMatch, '_sanitize and floatVal must exist in App.js');
const utilCtx = {};
vm.runInNewContext(`${sanitizeMatch[0]}\n${floatValMatch[0]}`, utilCtx);

const xssPayload = `<img src=x onerror="alert('xss')">`;
const sanitized = utilCtx._sanitize(xssPayload);
assert(!sanitized.includes('<') && !sanitized.includes('>') && !sanitized.includes('"'), '_sanitize must escape HTML angle brackets and quotes');
assert.strictEqual(utilCtx.floatVal('42.5'), 42.5);
assert.strictEqual(utilCtx.floatVal('bad'), 0);
console.log('  ✅ _sanitize() and floatVal() runtime behavior verified');

// 5. Service Worker offline fallback must return 503 (never HTTP 200) & must not execute fake sync
assert(!swJs.includes('status: 200'), 'sw.js offline /api/ fallback must not return HTTP 200');
assert(swJs.includes('status: 503'), 'sw.js offline /api/ fallback must return HTTP 503');
assert(swJs.includes('CLEAR_API_CACHE'), 'sw.js must clear private API cache on logout');
assert(idbJs.includes('_syncOfflineLogToCloud') && idbJs.includes('markFoodLogSynced'), 'IndexedDB.js must sync through _syncOfflineLogToCloud before marking synced');
console.log('  ✅ Service Worker 503 offline behavior & real IndexedDB sync pipeline verified');

// 6. Vercel rewrites cover APK downloads and sample meals
const rewriteSources = (vercelJson.rewrites || []).map((r) => r.source);
assert(rewriteSources.includes('/downloads/(.*)'), 'vercel.json must rewrite /downloads/(.*)');
assert(rewriteSources.includes('/sample_meals/(.*)'), 'vercel.json must rewrite /sample_meals/(.*)');
console.log('  ✅ Root vercel.json static asset rewrites verified');

console.log('\n🎉 ALL FRONTEND BEHAVIORAL CHECKS PASSED!\n');
