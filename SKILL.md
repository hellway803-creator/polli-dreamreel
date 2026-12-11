---
name: polli-dreamreel
description: Turn a one-line idea into a narrated, illustrated mini-film with Pollinations. Use when the user asks for a dream reel, storyboard, illustrated story, micro-film, comic-style sequence, or a multi-scene creative pack with generated images, narration, music and a browser player.
allowed-tools: Bash(polli *), Bash(node *), Bash(python3 -m http.server *)
---

# Polli Dreamreel

Turn a single sentence into a short, shareable film: a coherent storyboard, a
consistent set of cinematic frames, spoken narration, an optional instrumental
theme, and a self-contained `player.html` that plays the whole thing.

The skill is deliberately **one command**. It uses the `polli` CLI for every
model call, so the person running it signs in with Pollinations and spends from
their own balance. Nothing in this repository stores a key.

## When to use this skill

Use it when the user says things like:

- "turn this idea into a mini-film / dream reel / illustrated story"
- "make a storyboard with pictures and narration"
- "I want a short video-like sequence from one prompt"
- "make something creative with Pollinations"

It is also a good fit for a quick demo, a moodboard with a story, or a
narrated visual pitch.

## Quick start

```bash
# one-time
npm i -g @pollinations/cli@latest
polli auth login

# make the film
node scripts/dreamreel.mjs --idea "a lighthouse keeper finds a galaxy in the lantern" --scenes 5
```

Open the result:

```bash
cd dreamreel-out
python3 -m http.server 8080
# http://localhost:8080/player.html
```

Or pipe the idea in:

```bash
echo "a street cat rides a paper boat through flooded neon streets" \
  | node scripts/dreamreel.mjs --scenes 4 --style "ink wash, neon reflections"
```

## What it produces

```
dreamreel-out/
  player.html          # the film: frames + narration + music, no build step
  story.md             # title, logline, scene text and image prompts
  manifest.json        # machine-readable metadata
  scenes/scene-01.jpg  # one frame per scene
  audio/scene-01.mp3   # narration per scene
  audio/theme.mp3      # optional 30s theme (with --music)
```

The player is a single HTML file with no external JavaScript. It autoplays the
narration scene by scene, loops the theme quietly under the voice, supports
`←`/`→`, space to pause, and `f` for fullscreen.

## Options

| Flag | Default | What it does |
|---|---|---|
| `--idea <text>` | stdin | The seed idea. |
| `--scenes <n>` | `5` | Number of scenes, clamped to 3–8. |
| `--style <text>` | auto | Visual direction, e.g. `paper-cut collage`, `ink wash`. |
| `--language <code>` | same as idea | Narration language. |
| `--out <dir>` | `dreamreel-out` | Output directory. |
| `--text-model <id>` | `openai/gpt-5.4-nano` | Storyboard model. |
| `--image-model <id>` | `tongyi-mai/z-image-turbo` | Frame model. |
| `--tts-model <id>` | `openai/tts-1` | Narration model. |
| `--voice <name>` | `nova` | Narration voice. |
| `--music-model <id>` | `elevenlabs/music-v2` | Soundtrack model. |
| `--music` | off | Add a 30-second soundtrack. Music models bill against paid balance; Quest-only keys may be refused. |
| `--no-audio` | off | Skip narration. |
| `--no-music` | default | Skip the soundtrack. |
| `--dry-run` | off | Print the storyboard prompt and plan; spend nothing. |
| `--json` | off | Machine-readable result on stdout. |

## How it works

1. A text model writes a strict-JSON storyboard: title, logline, a reusable
   character sheet, a reusable visual style, and one beat per scene.
2. Every scene gets an image prompt built from the beat + character sheet +
   style, so the protagonist and palette stay recognizable.
3. The script generates a 1280×720 frame per scene with the image model.
4. Each narration line is synthesized to its own MP3, so the player can stay in
   sync without a timeline editor.
5. When `--music` is set, a 30-second instrumental theme is generated and
   looped at low volume; it ducks under the voice.
6. The script writes `player.html`, `story.md` and `manifest.json`. No ffmpeg,
   no database, no build step.

The script retries an image once on a fallback model and degrades gracefully:
if narration or music fails, the film still plays with captions and frames.

## Requirements

- Node.js 18 or newer.
- `polli` CLI: `npm i -g @pollinations/cli@latest`.
- A Pollinations account with a little balance: `polli auth login`.
  `polli auth status --json` should say `"authenticated": true`.

The default image model is cheap and fast; a five-scene reel usually costs a
few cents. Check `polli usage --history` after a run.

Music is **off by default** because the music models bill against paid balance;
a key that only spends Quest balance will refuse them. Add `--music` only when
the key has paid balance enabled.

## Publishing

The output directory is static. Publish it with the CLI:

```bash
polli sites deploy dreamreel-out --name my-dreamreel
```

Or host it anywhere that serves static files. The player only needs the
`scenes/` and `audio/` folders next to it.

## Troubleshooting

- **"Not signed in"** — run `polli auth login`, or export a key as
  `POLLINATIONS_API_KEY` for a one-off run.
- **`polli: command not found`** — install the CLI globally, then reopen the
  shell.
- **A scene image fails** — the script writes a caption placeholder and keeps
  going; rerun just that scene by generating again with the same idea.
- **Narration is silent** — some voices belong to specific models. Try
  `--tts-model elevenlabs/eleven-multilingual-v2 --voice rachel`, or check
  `polli models --type audio --voices`.
- **Player shows a blank frame** — serve the folder over HTTP; opening
  `player.html` via `file://` can block media loading in some browsers.

## Design notes

- **Consistency beats novelty.** The character sheet and visual style are
  reused in every image prompt; that is what makes the reel feel like one film.
- **One audio file per scene.** It avoids timing code and makes re-generation
  cheap: a bad line can be replaced without re-rendering the whole reel.
- **The player is the deliverable.** A folder of images is not a film. The
  HTML player turns the assets into something a person can press play on.
- **No keys, no backend.** `polli` owns auth and billing; the skill owns the
  creative pipeline.
