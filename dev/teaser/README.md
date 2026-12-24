# Eddo teaser

## Outputs

- `runtime/eddo-teaser.mp4`: 38-second, 1920×1080, 30 fps H.264 film with original stereo AAC music.
- `runtime/render/picture.mp4`: silent picture master.
- `runtime/render/scene-*.mp4`: editable scene clips.
- `runtime/soundtrack.wav`: unmastered original score.
- `runtime/screens/`: authentic browser captures from the disposable CouchDB setup.
- `runtime/render/final-contact.jpg`: final encoded overview.
- `production-brief.md`: reference analysis, art direction, and initial storyboard.

Generated assets and temporary demo configuration stay outside git.

## Capture provenance

`provision.ts` starts CouchDB 3.5 through Testcontainers, registers a demo user, installs real design documents and indexes, and inserts invented work.
The provisioning process retains container ownership. Its termination stops its container.
The application servers run separately under user control.

Run from the repository root:

```bash
pnpm exec tsx dev/teaser/provision.ts
```

Then, in separate terminals:

```bash
source dev/teaser/runtime/app.env
pnpm dev:web-api
```

```bash
source dev/teaser/runtime/app.env
pnpm dev:web-client
```

Log into `http://localhost:3100` with the isolated demo account recorded in `runtime/provenance.json`.
Use a dedicated browser session. Enable dark appearance through Profile → Preferences.
Capture the expanded project table, task details, expanded time session, and fitted graph at 1600×1000.
Store captures using the filenames referenced by `motion.js`.
The time entries and agent-session metadata are invented fixtures, not evidence of live agent execution.

## Rendering

Prerequisites: Chrome, FFmpeg, uv, and the screenshot assets.
The renderer currently uses the standard macOS Google Chrome installation path.
Download the website's Press Start 2P font into the ignored runtime directory:

```bash
curl -fL https://fonts.gstatic.com/s/pressstart2p/v16/e3t4euO8T-267oIAQAu6jDQyK0nS.ttf \
  -o dev/teaser/runtime/press-start.ttf
```

Press Start 2P uses the SIL Open Font License; obtain its license before redistributing font files.
The video uses rendered lettering and does not distribute the font file.

```bash
uv run --with playwright python dev/teaser/render.py stills
uv run --with playwright python dev/teaser/render.py preview
uv run --with playwright python dev/teaser/render.py
uv run --with numpy --with scipy python dev/teaser/soundtrack.py
ffmpeg -y -i dev/teaser/runtime/render/picture.mp4 \
  -i dev/teaser/runtime/soundtrack.wav -map 0:v -map 1:a -c:v copy \
  -af loudnorm=I=-15:TP=-1.5:LRA=7 -ar 48000 -c:a aac -b:a 192k \
  -shortest -movflags +faststart dev/teaser/runtime/eddo-teaser.mp4
```

`timeline.json` controls rendering duration, scene boundaries, and score section cues.
`motion.js` controls deterministic screenshot crops, camera movement, typography, and the ASCII field.
The rapid recap uses 0.75-second cards; the pre-logo withdrawal lasts 0.5 seconds.

## Review record

Technical checks passed: ten seek-return screenshot comparisons, Python compilation, scoped ESLint, and Prettier.
FFprobe verified 38 seconds, 1920×1080, 30 fps, and 48 kHz stereo AAC.
Final encoded audio measured −14.78 LUFS integrated, −1.21 dBTP true peak, and 6.2 LU loudness range.

Two frame-review passes covered source stills and encoded contact sheets.
The second pass corrected graph-edge cropping and replaced an unfocused time-detail composition with a tighter crop.
An asynchronous image-decode race initially failed seeking checks; awaiting image decoding resolved all ten comparisons.

Remaining limitations:

- Review used frame sequences, not real-time playback or listening.
- Table text remains secondary at phone size; captions carry the primary message.
- The six-second time-detail section holds a static authentic capture rather than demonstrating live interaction.
- Transitions use cuts and screenshot camera moves, not a task-to-node shared-object morph.
- Source screenshots appear softer when enlarged; no interface content was reconstructed.

Require playback and listening review before publication. No repository-wide application tests ran for these standalone production tools.
