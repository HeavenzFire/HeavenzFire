# Counts contract

| Metric | Definition | Status before live run |
|---|---|---|
| online registered | remote worker IDs registered | UNMEASURED; target <= 10,000 |
| online active | remote workers assigned a task | UNMEASURED |
| online idle | remote workers with live lease and no task | UNMEASURED |
| online failed | remote workers with expired lease or failed task | UNMEASURED |
| local registered | admitted local workers | UNMEASURED; hard cap 8 |
| local active | executing local workers | UNMEASURED; hard cap 4 |
| local cap | maximum local registrations | CONFIGURED TARGET 8 |
| local rejected-by-cap | denied local registration attempts | UNMEASURED cumulative counter |
| tabs read | successful visible-text reads | UNMEASURED browser-local counter |
| tabs navigated | successful navigations | UNMEASURED browser-local counter |
| tabs denied | unsupported URL / inaccessible tab attempts | UNMEASURED browser-local counter |
| test counts | passed / failed / skipped by suite | UNMEASURED until npm test executes |

Do not show fabricated zero values. The 10k is an online capacity target, not an observed live population. Browser counters are stored locally in extension storage; fleet counters are returned by GET /v1/metrics.
