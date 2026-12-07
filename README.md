# How the Brain Maps the Visual Field

**Population receptive field (pRF) mapping, explained:** interactive slides that build up, click by click, how fMRI turns a flickering bar into a map of the visual field on the cortex.

**▶ Open the slides: https://dlinhardt.github.io/prf-explainer/**

![The "What Is a pRF?" slide](.github/preview.png)

Everything that moves on these slides is computed live in your browser from one real measurement: the author's own brain, one session of pRF mapping at 3 T. The slides come from a talk given at the University of Coimbra in November 2026.

## What it covers

1. **Each Hemisphere Sees Half the World:** the left visual field goes to the right hemisphere, and the right field to the left.
2. **Neighbours Stay Neighbours:** the visual field is laid out on V1 in order (retinotopy).
3. **The Centre Gets Most of the Cortex:** cortical magnification. The central 10° take up more than half of V1.
4. **Maps of the Visual Field:** the folded cortex inflates to a sphere with the measured polar-angle map, then V1, V2 and V3.
5. **From Stimulus to Map:** the six steps of a pRF measurement.
6. **What Is a pRF?:** from a single neuron's receptive field, to the many neurons in one voxel, to their sum, the pRF (position x₀, y₀ and size σ).
7. **The Stimulus:** field of view, aperture (a moving bar), carrier (a checkerboard) and fixation task.
8. **Stimulus × pRF → Prediction:** the overlap of bar and pRF, convolved with the haemodynamic response, gives the predicted fMRI signal.
9. **From Scanner to Time Course:** acquisition and preprocessing.
10. **Finding the pRF:** a coarse grid search, then a fine fit, on the measured time course.
11. **Result Maps:** eccentricity, polar angle and pRF size on both hemispheres.
12. **The Map at Work:** every point of V1–V3 answers as the bar passes its pRF, so the sweep becomes a wave over the cortex.

## Viewing

Open the link above. You can also download [`docs/index.html`](docs/index.html) and open it in any browser; it is one self-contained file and works offline.

| Key | Does |
|---|---|
| → / Space | next step: most slides build up click by click |
| ← | back |
| S | speaker notes: what to say on each slide and at each click |
| F | full screen |
| Esc | overview of all slides |

**Try it yourself:**

- *The Stimulus*: drag along the timeline.
- *Stimulus × pRF → Prediction*: drag the pRF, scroll to change its size, double-click to reset.
- *Finding the pRF*: click the map to try your own pRF.

Recent Chrome, Firefox, Safari and Edge all work. The 3D slides need WebGL.

## How it is built

The slides are written in [Quarto](https://quarto.org), a Markdown-based publishing system. Quarto renders them as a [reveal.js](https://revealjs.com) presentation, a framework for HTML slides. reveal.js comes with Quarto: **Quarto is the only thing you need to install.**

| File | What it is |
|---|---|
| `index.qmd` | the slides: text, layout, speaker notes, and the `<canvas>` tags for the live scenes |
| `js/prf.js` | all live scenes (2D canvas and WebGL), driven by reveal.js |
| `js/roadmap_data.js` | `window.ROADMAP`: the stimulus run, the measured time course of one point of V1, the HRF and the fit |
| `js/inflation_data.js` | `window.INFLATION`: the left hemisphere on three surfaces (pial, inflated, sphere) with its polar-angle map |
| `js/atlas_data.js` | `window.ATLAS`: the pRFs of both hemispheres, for the wave |
| `prf.css` | layout and colours on top of the theme |
| `figures/` | photo, brain renders, parameter maps and colour bars |
| `_extensions/muw/` | the Medical University of Vienna slide theme |
| `_extensions/quarto-ext/pointer/` | the laser-pointer plugin (press Q) |
| `references.bib`, `short-notes.csl` | references and citation style |
| `docs/index.html` | the rendered slides, served by GitHub Pages |

To change the slides:

1. Install [Quarto](https://quarto.org/docs/get-started/) (1.4 or newer).
2. Clone this repository.
3. Run `quarto preview index.qmd` to edit with a live preview in the browser.
4. Run `quarto render index.qmd --output-dir docs` to update `docs/index.html`.

The data files were exported from the analysis of the author's scan by scripts that are not part of this repository. The slides only need the exported files.

## Reusing a visualization

Each live scene is a `<canvas>` that opts in with a `data-prf` attribute. Its `width` and `height` are in slide pixels, and the slides are 1920 × 1080:

```html
<canvas data-prf="prediction" width="1080" height="620"></canvas>
```

On load, `js/prf.js` draws every such canvas. It then animates the scenes on the current slide.

- **Clicks drive the scenes.** A scene's phase is the number of fragments shown on its slide. To give a scene its steps, add empty fragments after it (`<div class="fragment"></div>`). The table below lists how many clicks each slide uses.
- **Slide attributes:**
  - `data-prf-speed`: stimulus seconds per second; the default is 6.
  - `data-prf-t0`: start time in the run.
  - `data-rail="stimulus,model,…"`: shows the six-step rail with those steps filled.
- **Order of scripts:** load the data files before `prf.js`:

  ```yaml
  include-after-body:
    - text: |
        <script src="js/roadmap_data.js"></script>
        <script src="js/inflation_data.js"></script>
        <script src="js/atlas_data.js"></script>
        <script src="js/prf.js"></script>
  ```

- **Images used inside a scene** are passed as hidden images with a class, so Quarto embeds them. For example: `![](figures/pial_hemi-L.png){.prf-pial}`. Copy the matching rule from `prf.css` too (`img.prf-pial { display: none }`).

| Slide | Scenes (`data-prf`) | Clicks | Needs besides `ROADMAP` |
|---|---|---|---|
| Each Hemisphere Sees Half the World | `hemifields` | 1 | `{.prf-field}` photo |
| Neighbours Stay Neighbours | `retinotopy` | 1 | `{.prf-field}` photo |
| The Centre Gets Most of the Cortex | `magnification` | 1 | `{.prf-field}` photo |
| Maps of the Visual Field | `inflate`, `v1-mini`, `mag-ghost` | 3 | `INFLATION`, WebGL, `{.prf-surf .prf-surf-sphere-pol}` and `{.prf-surf .prf-colorbar-pol}` |
| What Is a pRF? | `prf-intro` | 5 | `{.prf-pial}` brain |
| The Stimulus | `stimulus`, `timeline` | 4 | none |
| Stimulus × pRF → Prediction | `overlap`, `prediction` | 5 | none |
| From Scanner to Time Course | `prep-trace`, `prep-scanner`, `prep-volumes`, `prep-box`, `prep-text` | 2 | `{.prf-pial}`, `{.prf-scanner}` |
| Finding the pRF | `fit-trace`, `fit-field`, `fit-readout` | 3 | `{.prf-pial}` |
| The Map at Work | `wave-stim`, `wave-lh`, `wave-rh` | 0 | `INFLATION`, `ATLAS`, WebGL |
| rail and *Six Steps, One Map* | `thumb-stimulus`, `thumb-acquisition`, `thumb-preprocessing`, `thumb-model`, `thumb-fit` | 0 | `{.prf-pial}`, `{.prf-scanner}` |

**Limits:**

- `prf.js` needs reveal.js, either from Quarto or plain reveal.js.
- It is one large file written for these slides, not a library with an API.
- Its comments number the slides as in the original talk.
- The data come from one subject. To show your own data you would need your own export in the same format.

## Using and citing it

You are welcome to use, adapt and share these slides and their code: in teaching, in your own talks, or as a starting point for your own visualizations. The licences are below.

**If you use them, please cite them:**

> Linhardt, D. (2026). *How the Brain Maps the Visual Field: Population receptive field (pRF) mapping, explained* [Interactive slides]. https://github.com/dlinhardt/prf-explainer

```bibtex
@misc{Linhardt_2026_prf_explainer,
  author       = {Linhardt, David},
  title        = {How the Brain Maps the Visual Field: Population receptive field ({pRF}) mapping, explained},
  year         = {2026},
  howpublished = {Interactive slides},
  url          = {https://github.com/dlinhardt/prf-explainer}
}
```

GitHub's **"Cite this repository"** button (right-hand side of the repository page) gives the same citation in other formats.

Please also cite the work the slides explain:

- Dumoulin & Wandell (2008), the pRF method: [doi:10.1016/j.neuroimage.2007.09.034](https://doi.org/10.1016/j.neuroimage.2007.09.034)
- Benson & Winawer (2018), the retinotopic template behind the wave slide: [doi:10.7554/eLife.40224](https://doi.org/10.7554/eLife.40224)

## Credits

- Slides, scenes and data: David Linhardt, High Field MR Center, Medical University of Vienna. The data are the author's own scan (sub-roadmap01).
- Slide theme: Michael Woletz and David Linhardt, following the Medical University of Vienna's style guide.
- Laser pointer: [quarto-ext/pointer](https://github.com/quarto-ext/pointer).

## Licence

- **Slides, text, figures and data** (`index.qmd`, `figures/`, `js/*_data.js`, `docs/`): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). You may share and adapt them for any purpose, if you give credit.
- **Code** (`js/prf.js`, `prf.css`, `_extensions/muw/` except the logos): [MIT](LICENSE).
- **Not covered:** the Medical University of Vienna logos (`_extensions/muw/muw-logo*.svg`) are the university's trademarks. The pointer plugin keeps its own MIT licence.

See [LICENSE](LICENSE) for the full terms.
