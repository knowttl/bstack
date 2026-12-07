# Changelog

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
