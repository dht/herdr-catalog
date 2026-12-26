---
name: react-flow-scenes
description: Build or refine interactive React Flow (@xyflow/react) scenes such as decision maps, workflow diagrams and agent dependency views. Use for custom nodes, connected state, responsive layouts, viewport controls and accessible graph interactions.
---

# React Flow scenes

Start with the question the diagram should answer. For a decision, show what informs it, which choice is active, and what follows. For a dependency view, show what is blocked and which upstream action would unblock it. Name the relationship represented by each edge. If elapsed time is the primary signal, show the time scale explicitly.

## Choose a starting point

- In Herdr Catalog, the fictional Atlas example is a test fixture. Inspect `DecisionFlow.tsx`, `flowModel.ts` and `decisionFlow.css` together under `projects/scene/src/archive/`. Keep this fixture out of live navigation. For a new scene, follow `projects/scene/src/entry.tsx` for routing and `mount.tsx` for root reuse. Update `Gallery.tsx` if the requested scene belongs in the gallery.
- For a compact fan-in or fan-out diagram, copy [BranchMap.tsx](assets/BranchMap.tsx) and [branchMap.css](assets/branchMap.css) beside each other in the target React project. The starter targets TypeScript and `@xyflow/react` 13.1. Check the host's installed types before adapting it to another version. It has no Herdr runtime dependencies.
- For an editor, use the project's controlled nodes and edges, handle position and connection changes, validate connections, and persist authorized edits through the existing model. The starter intentionally disables editing.

### Using the starter

Each item takes a stable string ID, a short title, and a compact detail. IDs must be unique within each list. Keep explanations in a companion panel. The parent supplies the state and callbacks.

```tsx
<BranchMap
  topic="Release plan"
  evidence={[{id:'errors', title:'Error rate', detail:'0.04%'}]}
  outcomes={[
    {id:'pilot', title:'Pilot', detail:'10% of traffic'},
    {id:'hold', title:'Hold', detail:'Keep current release'},
  ]}
  inspected={metric} inspect={setMetric}
  selected={state.choice} locked={state.stage !== 'select'}
  choose={id => dispatch({type:'choose', id})}
/>
```

Adapt the action to the host reducer. In the Atlas example, validate the ID against `options` and send the `choice` field. Replace the starter's hub detail if the scene distinguishes review from completion. Set `data-theme="dark"` on an ancestor for the dark palette.

## Design the interaction

1. Derive the graph and detail panel from one domain state. Keep inspection, selection, and commitment separate. Inspecting evidence should leave the pending choice intact. For review flows, freeze the reviewed choice until edit, permit confirmation only for that choice and revision, and show a result after acceptance. Keep side effects outside reducers. Label simulations clearly and keep them local.
2. Use stable domain IDs for nodes and deterministic IDs for edges. Define `nodeTypes` outside render. With live updates, preserve unchanged node references and the user's viewport. For replay, rebuild the graph from the selected snapshot and disable commands while viewing history.
3. Give the canvas a measurable height and set `min-width:0` and `min-height:0` on shrinking grid or flex ancestors. Import React Flow's base stylesheet before scoped scene styles. Use explicit dimensions when card content is bounded. For variable content, measure before fitting.
4. Lay out related nodes in ranks. Center each rank independently using `(index - (count - 1) / 2) * stride`. Rotate both the coordinates and the handles on portrait layouts. Keep declared handle coordinates aligned with the rendered ports. When a rank grows beyond readable scale, group or filter it, or provide a focused initial viewport.
5. Fit on first layout and meaningful geometry changes. Observe the actual pane so sidebar resizing works. Keep the user's pan and zoom through selections and status updates. Reserve fit padding for controls, offer an explicit Fit action, and allow the page to scroll when the diagram sits above a stacked panel.
6. Give interactive cards real buttons with `nodrag nopan`, visible keyboard focus, and text or shape cues for selection. With non-draggable, non-selectable nodes, explicitly set wrapper `pointerEvents: 'auto'`. Keep decorative handles clear of clicks. Use a stronger continuous path for the chosen route and quieter dashed alternatives. Scope motion to meaningful transitions and honor reduced motion.

## Verify the result

- Check a wide pane and a narrow portrait pane, including a resize without reloading. Inspect port alignment, card collisions, clipping, controls and readable labels at the initial fit.
- Select with pointer and keyboard, inspect another input, and confirm the graph and panel agree. Pan or zoom, change the selection and verify the camera stays put. Test Fit separately.
- For consequential actions, test edit, stale confirmation, duplicate confirmation, and recovery after rejection. Exercise live dispatch only when authorized. Keep keyboard access to details when controls move below the graph.
- In Herdr Catalog, run `pnpm --filter scratchpad-scene typecheck` and `node --experimental-strip-types --test projects/scene/test/flow-model.test.mjs projects/scene/test/routes.test.mjs`. Exercise the new view separately from the archived fixture. Report browser simulation separately from visual checks in a running renderer.
