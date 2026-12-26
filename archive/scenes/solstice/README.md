# Solstice post-processing reference

Solstice was a Three.js lighting study with a split-screen comparison. Its source is archived outside the live gallery. The useful part for Company is a way to compare two treatments of **the same rendered frame** while the camera and subjects move.

[solstice.ts](solstice.ts) contains the renderer and shaders. [Effects.tsx](Effects.tsx) contains the presets, keyboard slider and draggable divider. [effects.css](effects.css) styles the control panel.

## How the comparison works

1. Render the scene once with `RenderPass`. The sun shader emits values above 1 so bright regions can bloom before tone mapping.
2. In **Split** mode, `SavePass` copies the unprocessed frame into a texture. Feed that texture to the `original` uniform of the finishing shader. Disable the copy in both other modes.
3. Apply `UnrealBloomPass` when bloom is enabled. Radius is 0.55, threshold is 0.88 and strength is the 0–100 slider value multiplied by 0.023.
4. In `ShaderPass(finish)`, pixels left of the divider sample the saved image and return immediately. The right side applies radial RGB separation, a rotated halftone screen, edge darkening and grain. Divide each of those four sliders by 100. The noise seed changes 24 times per second of scene time, so pausing freezes the grain.
5. Send both halves through a single `OutputPass`. The archived renderer uses ACES filmic tone mapping and exposure 1.1. **Original** bypasses bloom and the finishing shader while retaining this output conversion.

## Presets

| Look | Bloom | RGB shift | Grain | Halftone | Vignette |
| --- | ---: | ---: | ---: | ---: | ---: |
| Solar | 46 | 17 | 15 | 0 | 52 |
| Analog | 23 | 79 | 68 | 0 | 91 |
| Print | 12 | 9 | 11 | 94 | 16 |

## Trying this in Company

Start with all sliders at zero, pause the scene and set the split to 50%. The two halves should meet without a brightness jump. Raise bloom first and check the robot eyes and project signs at both zoom limits. Keep text labels, captions and controls outside the compositor so they stay readable. Compare the same camera position with the effect enabled and disabled before choosing a default.

Reuse the React Three Fiber renderer, scene and camera. Run the composer as the single frame renderer and let Fiber manage the canvas. The archived `studio()` function owns a separate renderer and animation loop, so extract its passes for this use. Preserve the host's tone mapping for the baseline comparison.

For larger windows, Solstice caps pixel ratio at the smallest of the device ratio, 1.65 and `sqrt(2_200_000 / (width * height))` using CSS pixel dimensions. Resize the composer with the renderer and pass CSS dimensions to the finishing shader so the dot pattern keeps its apparent size. Count main scene draws with [sceneFPS.ts](../../../projects/scene/src/sceneFPS.ts). Dispose the passes and composer on unmount.

## Restoring the study locally

Copy the three source files into `projects/scene/src/` beside the shared `sceneFPS.ts` and add a temporary route that imports `./Effects` in `entry.tsx`. The study uses the scene workspace's React and Three.js dependencies and requires WebGL 2. Select **Split**, pause the animation, then drag the divider or adjust it with the arrow keys. Remove the temporary route after the comparison.
