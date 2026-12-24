# Decision UI

Reusable React components for local decision requests. The catalog uses the official [OpenUI React renderer](https://www.openui.com/docs/surfaces/react) and [component library API](https://www.openui.com/docs/api-reference/react-lang). The scene loads its styles on the Inbox and OpenUI routes.

```tsx
import { DecisionEvidence, DecisionInput } from '@scratchpad/decision-ui'
import '@scratchpad/decision-ui/style.css'

<DecisionEvidence evidence={{
  metrics: [{ label: 'Responses', value: '24' }],
  chart: [{ label: 'A', value: 15 }, { label: 'B', value: 9 }]
}} />
<DecisionInput kind="choice" options={['A','B']} value={draft} onChange={setDraft} />
```

- **Atoms** include `MetricTile` and `Choice`.
- **Molecules** include `MetricStrip`, `Chart` and `DecisionInput`. Charts support animated bars, a line view, signed values, reduced motion and a table of exact values. Input supports a single choice, approval or rejection, and a text reply.
- **OpenUI catalog** exports `library` with `EvidencePanel`, `Metrics` and `Comparison`. Use `DecisionEvidence` to bind data to the catalog. It selects a fixed program from the presence of metrics and chart values. Request text is rendered as ordinary React content. Never pass agent text as a renderer program or attach a tool provider here.
- **Submission** belongs to the host. Selecting a radio button or editing a draft has no external effect.

The [demo](http://localhost:5173/?view=openui) uses fictional data and browser memory. See the [scene setup](../../projects/scene/README.md#inbox-and-openui) for the live Inbox and verification.
