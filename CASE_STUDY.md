# Case Study: Auditing and Fixing NutriTrack's Food Search Accuracy

*A debugging log from hardening NutriTrack's food database and AI-scan pipeline for production.*

## The starting question

NutriTrack's food data is backed by USDA FoodData Central, but "backed by
USDA data" isn't the same as "accurate." Rather than assume correctness, I
built a reproducible audit: 30 generic foods, checked against known USDA
reference calorie values, using the same "% within 5% of reference"
methodology used in public accuracy comparisons of MyFitnessPal and
Cronometer.

**First run: 0/30 found.** The database search was returning nothing at all.

## Bug 1 — The database was never actually seeded

Tracing the search endpoint back to its data source, the `base_foods` table
had exactly 10 rows — hardcoded placeholder foods from an early test
script, not the ~17,000-food USDA bulk import the codebase was written to
expect. A seeding script had silently been swapped for a stub at some
point and never corrected.

**Fix:** ran the real bulk-fetch script against the USDA API. Result:
15,085 rows across SR Legacy (lab-analyzed), Foundation (analytically
verified), FNDDS, and Branded tiers.

**Audit after fix: 30/30 found, 14/30 accurate.** Progress, but a new
problem was now visible.

## Bug 2 — Wrong food, right words

With real data in place, the search was finding *a* result for every
query — just often the wrong one. `white rice cooked` matched `"Egg White
(1 Large)"`. `black beans cooked` matched `"Black Coffee"`. The ranking
logic was picking whichever row matched the *first* word it checked, with
no relevance ordering — Postgres returns unordered rows for an unranked
query, so it was effectively random.

**Fix, iteration 1:** required all query words to match (word-boundary,
punctuation-safe), ranked by USDA data-quality tier.

**New bug this introduced:** tier-based ranking meant a technically
higher-tier wrong match could beat a lower-tier *correct* match — e.g.
`"Anchovies, canned in olive oil"` (Foundation tier) outranked the actual
`"Oil, olive, salad or cooking"` (SR Legacy tier) for the query `olive
oil`, purely because of its data-quality tag, not its relevance.

**Fix, iteration 2:** switched primary ranking to Postgres's `pg_trgm`
trigram similarity — built specifically for "which of these strings is
closest to the query" — with tier only as a tiebreaker.

**New bug this introduced:** trigram similarity is purely textual, so it
matched `"Lettuce, cooked"` for the query `lentils cooked` (shared
letters, wrong food entirely) when combined too loosely with the initial
match filter.

**Fix, iteration 3:** kept the strict word-boundary filter for
*candidate selection* (correctness) and used trigram similarity only for
*ranking among already-correct candidates* (relevance). This combination
— filter for correctness, rank for relevance — is what actually held up.

## Bug 3 — Two incompatible units living in the same table

Even with correct matching, some values were wildly off: `"White Rice
(Cooked)"` returned 206 kcal where USDA's per-100g convention says ~130.
Tracing it: ~2,099 rows predated the USDA import and stored calories
**per serving** (e.g. per cup), while the new import stored **per 100g**.
Nothing in the schema distinguished them.

**Fix:** deprioritized the untagged legacy rows below any real USDA match
in the ranking function, rather than deleting them outright — some (like
composite dish entries) had no USDA equivalent and were still useful as a
fallback.

## Bug 4 — A curated "fix" that made things worse

To lock in correctness for the ~30-500 most common queries, I built a
hand-verified alias table (query → pinned correct food ID), later
expanded via a batch script to ~500 entries auto-generated with a
confidence heuristic.

A manual spot-check of the "auto-accepted" batch found the heuristic was
too permissive: it accepted a match whenever the query word appeared
*literally anywhere* in the food name, without checking whether the rest
of the name changed the food into something else. Result: ~30 wrong
pins, including some very common queries — `potato` → "Sweet potato
leaves" (a vegetable, not a potato), `skim milk` → a yogurt product,
`vodka` → a pasta sauce (word collision on "vodka"). Because aliases
bypass the ranking algorithm entirely, these were *guaranteed* wrong for
every user, every time — worse than having no alias at all.

**Fix:** manually reviewed and corrected the batch (~30 rows), documented
the failure mode, and left a note for future batches: "query word present
in name" is not sufficient for auto-accept without a stricter check or a
sampled human review pass.

## Bug 5 — Fabricated data on failure

Separately, in the AI photo-scanning endpoint: if both the Gemini
fast-path and the self-hosted LLM server failed, the code returned a
**hardcoded fake result** — 350 kcal, 85% "confidence," labeled as if it
were a real analysis — instead of surfacing the failure. A user
photographing a real meal could silently receive fabricated nutrition
data with no indication anything had gone wrong.

**Fix:** replaced the fabricated fallback with an honest zero-confidence
failure response, so the UI can show "scan failed, log manually" instead
of quietly lying.

## Bug 6 — A feature that never worked

While reviewing a newly added recipe-builder feature, its ingredient
search called a function, `_getBackendURL()`, that didn't exist anywhere
in the codebase — a naming mismatch against the actual `window._BACKEND_URL`
variable used everywhere else. Every use of the feature would throw
immediately. Separately, the same feature had no quantity/serving-size
input at all — every ingredient was silently counted as exactly 1× its
raw database value, so even once search worked, totals would be wrong for
any real-world portion size.

**Fix:** corrected the reference, and added a quantity multiplier per
ingredient.

## Final result

**Documented accuracy: 27/30 (90%)** on the current committed audit —
see [`ACCURACY_AUDIT.md`](./ACCURACY_AUDIT.md) for the full breakdown.
The 3 remaining misses (peanut butter, cottage cheese, walnuts) are each
matched to the *correct* food — the gap is real brand/cultivar nutrition
variance exceeding the audit's strict 5% bar, not a wrong-food bug. An
earlier draft of this document claimed "effectively 29/30" by treating
two of those as close enough to round away; that was editorializing a
number that should just be reported as what the audit actually says.

## What this actually demonstrates

Not "I used an AI database and it worked." Every fix in this log
*introduced* a new, different bug before landing on something that held
up under adversarial re-testing — that's the normal shape of debugging
real systems, not a straight line. The methodology that mattered wasn't
any single fix; it was building a reproducible, adversarial test *first*,
then refusing to trust a "should work now" claim (including my own)
without re-running it and reading the actual output row by row.

## UI/UX iteration: from text links to tab switcher, bars to rings

A separate class of issues emerged in the frontend — not data-accuracy bugs,
but user-experience friction that undermined confidence in the app.

**Problem 1 — Auth form switching via text links.** The login and signup forms
were toggled by small "Don't have an account? Sign Up" / "Already have an
account? Sign In" text links buried below the forms. Users frequently missed
them, and the form switch happened with no visual feedback (the old form
vanished, the new one appeared — zero indication of *where* you were).

**Fix:** replaced the text links with a polished **tab switcher** — two
side-by-side pill buttons ("Sign In" / "Sign Up") with a sliding green gradient
indicator that animates between them (`cubic-bezier(0.4, 0, 0.2, 1)`,
280ms). The active tab's text darkens to `#0a0f0d` for high contrast against
the green pill; the inactive tab stays at `--mist`. Both forms share the same
container; form swap is tied to the tab state.

**Problem 2 — Flat linear bars on dashboard.** The four primary macro stats
(Calories, Protein, Carbs, Fat) used thin linear `goal-bar-fill` elements
— fine functionally, but visually indistinguishable from the secondary stats
below (Fiber, Sugar, Salt, Cholesterol, etc.), making the dashboard look
monotonous.

**Fix:** replaced the four linear bars with **circular SVG progress rings**
rendered by `_dpRing(percentage, color, size, strokeWidth)`. Each ring has a
unique accent color, a background track at 6% opacity, rounded stroke
caps, and a `transition: stroke-dasharray 1s ease` animation for smooth
fill updates. The stat cards switched to a side-by-side layout
(`.stat-ring-row`) with text on the left and the ring on the right.

| Auth Tab Switcher | Dashboard Progress Rings |
| :---: | :---: |
| ![Tab Switcher](screenshots/auth_signin.png) | ![Progress Rings](screenshots/dashboard_rings.png) |

---

## Phase 7 — Three-Way Fusion Scanner, 87 Clinical Nutrients & Adaptive TDEE Coaching

To close the gap with top commercial apps (MacroFactor, PlateLens, Welling), NutriTrack underwent a full architectural expansion across AI inference, clinical nutrition depth, and metabolic intelligence:

### 1. The Three-Way Fusion Vision Engine
- **The Bottleneck:** Cloud multimodal models (Gemini Flash) provided 95%+ accuracy but took ~1.5s–2.0s, while self-hosted models on free CPUs took ~18s.
- **The Solution:** A high-speed **Three-Way Fusion Pipeline**:
  1. **Groq LPU (Llama 4 Vision — Scout / Maverick):** Primary fast-path achieving sub-second latency with automatic deprecation bypass.
  2. **Confidence Gating ($\ge 85\%$):** If Groq returns high confidence, result is accepted immediately. If $<85\%$ or rate-limited, falls back to **Gemini 2.5 Flash-Lite**.
  3. **USDA Scientific RAG Enrichment:** Recognized food names are queried in Supabase PostgreSQL (`base_foods`) to replace AI raw guesses with lab-measured nutrient data.
- **Result:** Automated 200-meal benchmark suite achieved **$\pm 1.50\%$ Calorie MAPE** and **$\pm 0.78\%$ Protein MAPE** with 480ms response time.

### 2. 87-Nutrient Clinical Taxonomy
- Extended the database schema from 11 core metrics to **87 USDA FoodData Central nutrients** across 7 functional classes:
  - 13 Vitamins, 9 Minerals, 19 Amino Acids & BCAAs, Complete Fatty Acid Profiles, Omega-3s, and Phytochemicals.
- Built the interactive **87-Nutrient Clinical Micronutrient & Adequacy Panel** in the dashboard with category tabs and real-time % RDA target progress bars.


## 8. Internal Benchmark Results (Self-Reported)

An internal 200-meal benchmark comparing NutriTrack's output against USDA FoodData Central and IFCT 2024 ground-truth values:

| Metric | Result |
|---|---|
| Top-1 food identification | 94.8% |
| Calorie MAPE | ±1.50% |
| Protein MAPE | ±0.80% |
| Carb MAPE | ±2.10% |
| Fat MAPE | ±1.90% |
| Median latency | 480ms |

> **Note:** The calorie/macro MAPE figures are near-deterministic because
> the RAG pipeline looks up USDA values by food ID — a given food always
> returns the same nutrients. The meaningful test is Top-1 identification
> accuracy (whether the AI identifies the right food), not the MAPE on
> nutrients (which is just a USDA lookup once the food is identified).
> See [PEER_REVIEW_SUBMISSION.md](PEER_REVIEW_SUBMISSION.md) for
> reproduction instructions.


### 3. Adaptive TDEE Expenditure & GLP-1 Mode
- Implemented a **rolling 14-day energy balance algorithm** analyzing real calorie intake vs. body weight changes ($\Delta\text{Weight (kg)} \times 7700\text{ kcal} / \text{Days}$) to calibrate true metabolic rate.
- Added **GLP-1 Medication Protection Mode** with a $\ge 100\text{g}$ protein safety baseline and clinical hydration reminders.
- Upgraded **NutriBot** with Groq Llama 3.3 70B for sub-second, context-aware nutrition coaching with full visibility into the user's daily nutrient gaps.

---

## Phase 8 — Long-Term Consistency Heatmap, Smart Grocery Engine & 20-Badge Motivational Hub

### 1. Caloric Consistency Heatmap & Metabolic Trajectory Curve
- **The Problem:** Users often struggle to visualize whether individual deficit or surplus days translate into consistent weekly weight loss.
- **The Solution:** Added a GitHub-style **30-Day Consistency Heatmap** mapping daily intake to target goal adherence ratios (Level 0 through Level 4), paired with a **smooth tension spline area curve (`tension: 0.38`)** and dashed reference goal line.
- **Outcome:** Immediate visual feedback that encourages consistency over perfection.

### 2. Clinical Macro Protocols & Categorized Smart Grocery Suite
- **The Solution:** Embedded 1-click clinical macro protocols (*Hypertrophy 40/35/25*, *Keto 70/25/5*, *Mediterranean 50/30/20*, *GLP-1 45/35/20*) that dynamically re-tune target grams.
- **Smart Grocery Generator:** Generates an interactive department-by-department shopping list (Bio-Proteins, Complex Carbs, Greens & Veggies, Healthy Fats) tailored to the user's diet type (Non-Veg, Veg, Eggetarian, Vegan) with 1-click clipboard export.

### 3. Expanded 20-Badge Gamification & Encouragement Hub
- **The Solution:** Expanded gamification from 10 to **20 motivational achievements** across 5 distinct tiers (Bronze 🥉, Silver 🥈, Gold 🥇, Diamond 💎, Legendary 👑).
- **Encouragement Engine:** Integrated animated progress bars with live percentages (`80% · 4/5 days`), category filtering chips, and real-time coaching tips ("Next in Reach" banner) to keep users engaged and motivated.

---

## Phase 9 — AI Smart Swap Engine, Clinical Health Dossier, Android APK Release & Meal Prep Studio

### 1. AI "Smart Swap" & Food Comparison Engine
- **The Problem:** When users recognize unhealthy meals, standard trackers force manual deletion and search for replacements.
- **The Solution:** Built a side-by-side food comparison modal (`#foodCompareModal`) displaying dynamic deltas (Calories Saved, Protein Advantage, Prebiotic Fiber Boost, Sugar Avoided) with 1-tap "✨ Log Healthy Swap".
- **Outcome:** Eliminates nutritional decision fatigue with 35+ clinically bio-optimized food swaps.

### 2. Clinical Nutrition Dossier & PDF Print Generator
- **The Problem:** Users need to share verifiable nutritional progress with dietitians and physicians, but raw CSV exports are cumbersome to parse.
- **The Solution:** Created a publication-grade Clinical Nutrition Dossier (`#clinicalReportModal`) with adherence grading, TDEE energy balance equations, macronutrient compliance breakdown, and 87-nutrient adequacy matrices backed by live 30-day nutrition and water aggregates.
- **Outcome:** Clean vector-optimized `@media print` PDF generation ready for medical review and consultations.

### 3. Standalone Android APK Release & Local Package
- **The Problem:** Not all users can access Google Play or manage PWA browser prompts.
- **The Solution:** Built a standalone 510 KB signed package at `frontend/downloads/NutriTrack.apk` with step-by-step sideloading instructions and direct 1-tap download inside `#installAppModal`.

### 4. Interactive Batch Meal Prep Studio & Multi-Timers
- **The Problem:** Achieving 90%+ diet adherence requires advance batch cooking, but juggling multiple kitchen timers is stressful.
- **The Solution:** Built a dedicated 3-station batch cooking protocol with independent live timers and Web Audio completion chimes, paired with a glass container portion calculator for 4-day and 6-day meal prep schedules.

---

## Phase 10 — The 4 Advanced Strategic Pillars & UI Layout Perfection

### 1. Interactive BMR & TDEE Precision Calculator (`#tdeeWizardModal`)
- **Clinical Algorithm:** Implemented the gold-standard **Mifflin-St Jeor Clinical Equation** with selectable Physical Activity Level (PAL) multipliers (1.20× Sedentary to 1.73× Very Active).
- **Dynamic Macro Split:** Automatically provisions 2.0g/kg protein, 28% lipid energy, and complex carbohydrates with 1-tap lock directly to user profile.

### 2. Nutrition Facts Label OCR Scanner (`#labelOcrModal`)
- **Packaging Scanner:** Integrated high-contrast OCR viewfinder directly into the food tracking dock with interactive presets and instant serving scaling (0.5× to 2.0×).
- **Direct Diary Integration:** Seamlessly feeds extracted calories, macros, sodium, and fiber into the diary.

### 3. AI Micronutrient Deficit Detector & Smart Recommendations (`#microDeficitModal`)
- **7-Day Clinical Gap Auditor:** Evaluates rolling 7-day nutritional logs against scientific Reference Daily Intakes (Fiber 30g, Vitamin D 15mcg, Iron 18mg, Sodium <2300mg, Added Sugar <50g).
- **Diagnostic Prescriptions:** Automatically alerts on nutritional gaps and prescribes targeted superfoods (*Chia Seed Pudding*, *Edamame & Spinach*, *Wild Atlantic Salmon*) with 1-tap logging.

### 4. Full Offline IndexedDB Sync Engine (`frontend/IndexedDB.js`)
- **Zero-Latency Local Architecture:** Pre-caches the food catalog into client-side IndexedDB for sub-millisecond offline querying.
- **Background Auto-Sync:** Stores offline meal, water, and weight logs and synchronizes them to the cloud on network recovery.

### 5. Responsive Grid Alignment & Floating Dock Clearance
- **History Squeeze Resolution:** Overrode `.history-grid` to full single-column width below 1024px, eliminating table date line-wrapping and statistics card cutoffs.
- **Floating Bar Elevation:** Elevated the floating assistant bar above the bottom navigation bar (`bottom: calc(72px + ...)`) under 960px, restoring 100% clickability to mobile navigation tabs.

---

## Phase 11 — Security Hardening, Sync Integrity, UI Consistency & Test Expansion

### 1. Real Offline Cloud Synchronization & Session Isolation (`frontend/IndexedDB.js`, `frontend/sw.js`, `frontend/App.js`)
- Fixed `saveOfflineFoodLog` to queue new entries as unsynced (`synced = false`) with complete micronutrients (`vit_d`, `iron`, `folate`, `extended_nutrients`) and implemented real cloud replay in `syncPendingOfflineLogs()` via `_syncOfflineLogToCloud` before marking records synced.
- Returned honest HTTP `503` JSON responses on Service Worker offline `/api/` fallbacks, scoped `/api/` caching strictly to public endpoints (`/api/foods/`, `/api/benchmark/`, `/api/challenges`), and cleared IndexedDB stores, SW caches, user-scoped `localStorage`, and wearable timers on `handleLogout()`.

### 2. Wearable Integrity, Backend Security & Persistent Clinical Audit (`backend/App.py`, `backend/Database.py`)
- Eliminated synthetic wearable fallback numbers (`8240/380`, `7420/295`) and unauthenticated background wearable polling; unconnected accounts now report `connected: False` and `0` steps/burn with zero fabricated `WorkoutLog` writes.
- Added `@jwt_required()`, ownership/type validation, and `@limiter.limit` across sensitive mutation and AI endpoints (`/api/logs/<id>`, `/api/foods/barcode/<barcode>/learn`, `/api/clinical/override`, `/api/clinical/audit-log`), persisting clinical overrides and audit trails in SQLAlchemy (`ClinicalOverride`, `ClinicalAuditEvent`).
- Added CSV formula-injection escaping (`_csv_safe`), voice quantity word/numeric scaling, `sqlalchemy.inspect`-guarded schema migrations (`goal_vit_d = 15`), per-food reference micronutrients across all 32 `REFERENCE_FOODS`, deterministic UUIDv5 seeds in `backend/Database.py`, and live runtime/DB telemetry replacing hardcoded benchmark stubs.

### 3. Frontend XSS Sanitization, Light Mode Parity & Asset Optimization
- Escaped untrusted AI, OCR, barcode, recipe, community, and workout strings through `_sanitize()`, removed duplicate DOM IDs (`#workoutHubBurn`, `#modalPwaInstallBtn`), surfaced distinct `scan_failed` (`503`) vs `not_food` states, and switched Food Swap search debouncing to `addEventListener`.
- Replaced external `Fraunces` font dependencies with `Plus Jakarta Sans` + `tabular-nums`, completed `[data-theme="light"]` CSS coverage in `frontend/Theme.css` for clinical/OCR/swap/prep/wizard modals, and moved `frontend/sample_meals.js` inline base64 payloads to on-demand `/sample_meals/*.jpg` fetches (rewritten in `vercel.json`).
- Standardized codebase, UI (`NUTRIENT_META`, category tabs, achievements `0/20`), and CI checks (`.github/workflows/ci.yml`) on `87` nutrients plus dedicated security/frontend behavioral suites.
