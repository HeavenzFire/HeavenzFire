# Unified Field counts contract

| Metric | Definition | Target / measurement |
|---|---|---|
| online registered | unique remote worker IDs with current registry records | Target <= 10,000; measured live value from GET /v1/metrics |
| online active | online workers currently assigned a task | measured live value |
| online idle | online workers with valid lease and no active task | measured live value |
| online failed | workers whose lease expired or whose task was marked failed | measured live value |
| local registered | local workers admitted to local pool | hard cap 8; measured live value in WorkerFleet |
| local active | local workers currently executing | hard cap 4; measured live value |
| local cap | configured maximum local registrations | fixed target 8 |
| local rejected-by-cap | local registration attempts refused at cap | measured cumulative counter |
| tabs read | successful visible-text reads | measured browser-local counter |
| tabs navigated | successful navigations | measured browser-local counter |
| tabs denied | unsupported URL / denied tab operations | measured browser-local counter |
| tests passed / failed / skipped | Node test runner suite counts | measured only after npm test |

Never populate operational dashboards with invented zeros. Display UNMEASURED until the relevant process reports a value. Distinguish configured caps and targets from observed live values.
