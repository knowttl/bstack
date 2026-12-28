# Changelog

## 1.8.0

- Added the `principles` model-invocable skill to `suite.skills` and appended 6 scored requests: 4 standard (`rt-242` to `rt-245`) and 2 hard (`hd-121`, `hd-122`) expecting `principles`.
- Preserved every existing recorded split assignment and appended the 1.8.0 batch under `appended` in `split.yaml` using the existing seed and ratio.
- Provisional label entries were recorded in `blind-labels.json` for the 6 new items to keep suite validation current. Run an independent cross-family blind-labeller pass before publishing a fresh 1.8.0 routing benchmark.

## 1.7.0

- Added the `empirical-research` and `project-goals` model-invocable skills to `suite.skills` and appended 12 scored requests: 4 standard (`rt-234` to `rt-237`) and 2 hard (`hd-117`, `hd-118`) expecting `empirical-research`, plus 4 standard (`rt-238` to `rt-241`) and 2 hard (`hd-119`, `hd-120`) expecting `project-goals`.
- Preserved every existing recorded split assignment and appended the 1.7.0 batch under `appended` in `split.yaml` using the existing seed and ratio.
- Provisional label entries were recorded in `blind-labels.json` for the 12 new items to keep suite validation current. Run an independent cross-family blind-labeller pass before publishing a fresh 1.7.0 routing benchmark.

## 1.6.0

- Added the `orchestrate` model-invocable skill to `suite.skills` and appended 6 scored requests: 4 standard (`rt-230` to `rt-233`) and 2 hard (`hd-115`, `hd-116`) expecting `orchestrate`.
- Preserved every existing recorded split assignment and appended the 1.6.0 batch under `appended` in `split.yaml` using the existing seed and ratio.
- Provisional label entries were recorded in `blind-labels.json` for the 6 new items to keep suite validation current. Run an independent cross-family blind-labeller pass before publishing a fresh 1.6.0 routing benchmark.

## 1.5.0

- Added the `halve` and `prune-tests` user-only skills to `suite.skills` and appended 12 scored requests: 4 standard (`rt-222` to `rt-225`) and 2 hard (`hd-111`, `hd-112`) expecting `halve`, plus 4 standard (`rt-226` to `rt-229`) and 2 hard (`hd-113`, `hd-114`) expecting `prune-tests`.
- Preserved every existing recorded split assignment and appended the 1.5.0 batch under `appended` in `split.yaml` using the existing seed and ratio.
- Provisional label entries were recorded in `blind-labels.json` for the 12 new items to keep suite validation current. Run an independent cross-family blind-labeller pass before publishing a fresh 1.5.0 routing benchmark.

## 1.4.0

- Removed the no-mistakes-tuning skill from suite.skills and its 13 scored requests, by owner decision to drop no-mistakes support.
- Removed four requests about no-mistakes itself: hd-058, rt-059, rt-063 and rt-120.
- Dropped no-mistakes-tuning from the reasons and nearMiss lists of the remaining requests, whose text and expected labels are unchanged.
- Removed the blind labels of the removed requests.
- Recomputed split.yaml with the same seed and ratio, which moves hd-110 and rt-114 to held-out and rt-064 to train.
- Earlier routing baselines were measured against 1.3.0 or older and are not comparable.

## 1.3.0

- Added the design skill to suite.skills and 17 new scored requests: 9 standard (rt-213 to rt-221) and 5 hard (hd-103 to hd-107) expecting design, plus 3 hard near-miss controls expecting plan (hd-108), architecture (hd-109) and none (hd-110).
- Relabelled rt-210 from none to design by owner decision now that a feature-design skill exists, with nearMiss architecture and none.
- Blind-labelled all 18 new or relabelled requests with OpenAI gpt-6.1-sol, a different family from the gemini author family, with 18/18 agreement; rt-210's new blind label is design, so its 1.2.0 disagreement resolution is removed.
- rt-210 keeps its recorded train assignment although its stratum moved from standard:none to standard:design. The check replays the 1.2.0 batch with rt-210 as the only standard:design item, a stratum of one that always places in train, so the replay matches the record; the 1.3.0 batch then places only the new items by the seeded hash within their stratum.
- Every other recorded item keeps its split; the new items are recorded under appended as the 1.3.0 batch.

## 1.2.0

- Resolved the three ambiguous items by owner labels and moved them into scored items: rt-209 as architecture, rt-210 as none and hd-070 as optimize-audit.
- rt-210 is labelled none because bstack has no feature-design skill yet; it would be relabelled if one is added.
- The split rule is now append-stable: items already recorded in split.yaml keep their split, and only new items are placed by the seeded hash within their (tier, expected) stratum, filling held-out up to the same 0.35 ratio target.
- split.yaml records each appended batch under appended, so eval-routing check replays the frozen split and then each batch in order.
- Existing items, labels and split assignments are unchanged.

## 1.1.0

- Added 4 scored requests for the new garden skill (rt-211, rt-212 standard; hd-101, hd-102 hard; 3 near-miss against repo-audit, why, verification and maintenance), authored by Gemini and blind-labelled by OpenAI gpt-6.1-sol with 4/4 agreement.
- Existing items, labels and split assignments are unchanged; the new items were placed by the same seed and ratio.
- One authored request had its dash replaced by a semicolon to follow the no-dash writing rule.

## 1.0.0

- Initial frozen routing evaluation suite with 307 scored requests (208 standard tier, 99 hard tier) across all 19 standalone bstack skills plus none.
- Difficulty profile: 148 near-miss items between similar skills, 64 no-skill (none) items including keyword traps, and 0 items authored by the model family under test (authored by Gemini, blind-labelled by OpenAI gpt-6.1-sol, evaluated on Claude).
- Independent blind second-labeller audit by gpt-6.1-sol (OpenAI family) over all 310 candidate requests: 308/310 (99.4%) initial agreement; 2 disagreements (rt-210, hd-070) and 1 mutual borderline overlap (rt-209) excluded from scoring under ambiguous in suite.yaml until owner decision.
- Deterministic stratified split by (tier, expected) frozen in split.yaml with seed bstack-routing-v1-2026-12-06 and heldOutRatio 0.35.
