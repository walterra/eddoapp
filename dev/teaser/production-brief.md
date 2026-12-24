# Eddo teaser production brief

## Sources and captured evidence

- Reference page: https://prompt-motion.com/lexnlin-f9b3bd8
- Downloaded media: https://media.prompt-motion.com/lexnlin-f9b3bd8/video.576f3289.mp4
- Local reference: `/tmp/eddo-teaser-reference/reference.mp4`
- Style reference: https://eddoapp.com/
- Website screenshot and extracted CSS: `/tmp/eddo-teaser-reference/website.png` and `site-style.json`.
- Reference contact sheets: `/tmp/eddo-teaser-reference/contact-01.jpg` through `contact-03.jpg`.

Temporary evidence files are not durable repository assets. Preserve them before clearing temporary storage.

## Reference analysis

The reference runs 47.061 seconds at 1920×1080, 60 fps, with stereo AAC audio at 48 kHz.
Analysis covers frame sequences sampled every 0.5 seconds across the complete clip, not real-time playback or listening.
Timings below are approximate; transition choreography requires denser sampling before final production.

### Style

Off-white and near-black sections alternate. Orange marks selected words, small measurement labels, bounding-box corners, and insertion cursors.
Large interface captures carry the narrative. Camera crops move from complete dashboards into meaningful details.
Peripheral content becomes soft or dim while the selected element remains legible.
Short, centered statements establish each claim; miniature technical annotations add a design-inspection vocabulary.
The film varies composition through tilted windows, edge-cropped charts, phone framing, and full-screen typography.

### Content and pacing

| Approximate time | Content                                       | Editorial role                                                    |
| ---------------- | --------------------------------------------- | ----------------------------------------------------------------- |
| 0–2s             | Portfolio-tracker prompt types into an input  | Establishes the originating request                               |
| 2–4s             | “Now it builds dashboards.”                   | States the new capability                                         |
| 4–10s            | Dark investing dashboard and annotated chart  | Moves from overview to evidence; “Charts that say what happened.” |
| 10–13s           | Light forecast screen                         | Highlights a conclusion; “The finding, first.”                    |
| 13–17s           | Shop takings dashboard                        | Connects totals and chart; “Numbers that add up.”                 |
| 17–20s           | Loading, empty, error, and populated states   | Demonstrates completeness; “Every state.”                         |
| 20–23s           | Desktop-to-phone composition                  | Demonstrates responsiveness; “Every screen.”                      |
| 23–26s           | Dark monitoring dashboard, then “Same brief.” | Changes visual density before a comparison                        |
| 26–33s           | First budget interface versus revised layout  | Demonstrates hierarchy and refinement                             |
| 33–36s           | Coffee website and spacing annotations        | Extends evidence beyond dashboards                                |
| 36–39s           | “One skill.” and installation command         | Unifies examples around one product                               |
| 39–42s           | Rapid recap of interfaces                     | Compresses breadth before brand resolution                        |
| 42–47s           | Logo, tagline, command, destination           | Settled conversion hold                                           |

Most evidence sections last roughly 3–6 seconds. Motion changes inside sections prevent static-slide pacing.
The rapid recap arrives late; the entire piece does not run at montage speed.
The transferable structure is claim → visible evidence → variation → breadth → resolved CTA.
Do not copy the reference's branding, orange inspection graphics, UI, or soundtrack.

### Audio measurements

FFmpeg measured the original encoded stream at −14.33 LUFS integrated, +0.65 dBTP true peak, and 9.5 LU loudness range.
The positive true peak indicates intersample overshoot; it is not a mastering target for the Eddo version.
No listening assessment, instrumentation identification, or confirmed tempo has been performed.

## Eddo art direction

Use the website's near-black gradient: `#080808` → `#121212` → `#0a0a0a`.
Use white primary text, `#9ca3af` secondary text, and restrained greys for supporting labels.
Use Press Start 2P for the wordmark and Courier New for editorial captions.
Retain the website's low-opacity ASCII field; keep it subordinate to product captures.
Use 16px rounded screen frames and soft black shadows, matching the site's media container.
Take semantic accent colors from the real application rather than importing the reference's orange.

## Proposed film

Audience: developers coordinating their own work with coding agents.
Placement: website and social launch teaser. Action: visit `eddoapp.com`.
Format: 1920×1080, 30 fps, approximately 38 seconds.
Mode: connected product showcase using authentic app screenshots, not reconstructed UI.

| Time   | Caption                         | Authentic evidence and movement                                                          |
| ------ | ------------------------------- | ---------------------------------------------------------------------------------------- |
| 0–3s   | “one place for the work.”       | Begin on a populated task list; establish the Eddo identity within the action            |
| 3–9s   | “todos. with context.”          | Move from week overview into project, subtasks, and GTD tags                             |
| 9–15s  | “humans. and agents.”           | Carry a seeded task identity into its real graph view; emphasize relationships           |
| 15–21s | “see where the time goes.”      | Show genuine tracked-time entries and the available summary interface                    |
| 21–27s | “everything has a next action.” | Show real next, blocked, and completed states with intentional crops                     |
| 27–32s | “shared memory. less overhead.” | Accelerate through three previously established views, not unsupported integration demos |
| 32–38s | “eddo”                          | Resolve into pixel wordmark, “todos. humans. agents. that's it.” and `eddoapp.com`       |

Confirm actual available screens before locking the shot list. Use fewer claims when a feature cannot be demonstrated authentically.
Do not imply seeded external-source tasks prove live GitHub, RSS, email, or model integration.

## Real screenshot environment

Required: disposable CouchDB through the repository's installed `@testcontainers/couchdb`, isolated demo credentials, and invented data.
Use the actual application, authentication, database writes, and rendering; do not mock network responses or substitute website screenshots.
Keep all production credentials and existing databases outside this setup.
Seed a coherent project with subtasks, GTD tags, blocked relationships, completed work, and tracked time.
Capture populated screens through a dedicated browser session. Preserve screenshot provenance and seeded document identifiers.
The repository requires the user to start application development servers; production tooling must not launch or stop them automatically.

### Production status

Docker became available and the isolated CouchDB 3.5 environment was provisioned successfully.
The user started the application servers with isolated connection settings.
Authentic captures and the completed 38-second film are available under `runtime/`.
See `README.md` for reproduction commands, measured output properties, and review limitations.

## Original production checklist

1. Provision and seed the isolated database after Docker becomes available.
2. Ask the user to run the app with the generated isolated configuration.
3. Capture real screens and inspect busy-state crops at output and phone sizes.
4. Implement a deterministic HTML timeline with screenshot pan/zoom and shared-object transitions.
5. Produce an original soundtrack; do not reuse reference audio.
6. Review style frames, low-cost motion preview, and the final encoded frame sequences.
7. Verify duration, resolution, frame rate, deterministic seeking, and final AAC loudness.
8. Record limits explicitly; listening and real-time playback remain separate review requirements.
