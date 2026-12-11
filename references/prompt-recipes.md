# Prompt recipes for better dreamreels

## The shape of a good five-scene reel

A short film needs a turn, not five pretty pictures.

1. **Ordinary world** — establish the protagonist and one concrete detail.
2. **Discovery** — the thing that should not be there.
3. **Complication** — it grows, escapes, or asks for something.
4. **Choice** — the protagonist acts, and the cost is visible.
5. **New normal** — a changed image that mirrors scene 1.

Ask for a "turn" in the storyboard prompt if the default is too flat.

## Visual styles that hold together

- `dreamy paper-cut collage, deep navy and warm gold, soft grain`
- `1970s science-fiction paperback cover, airbrush, limited palette`
- `ink wash and rice paper, one vermilion accent, negative space`
- `stop-motion felt diorama, macro lens, warm practical lights`
- `brutalist concrete and wildflowers, overcast light, muted green`
- `art nouveau stained glass, jewel tones, thick outlines`

Avoid styles that imply text, UI or typography: the image model will try to
render words and usually fails.

## Character sheets

A character sheet should be short but specific:

> Mira, a 60-year-old lighthouse keeper with silver braids, a mustard oilskin
> coat, round brass spectacles, and a lantern that glows violet.

Repeat it verbatim in every image prompt. Do not let the storyboard model
"improve" it per scene.

## Narration

- One or two sentences per scene.
- Present tense, spoken aloud.
- No camera directions ("we see", "the camera pans").
- Leave a little silence; the player waits for the clip to finish.
- Match the language of the idea unless the user asks otherwise.

## Scene count

- **3 scenes** — a teaser or a single joke.
- **5 scenes** — the default; enough for a turn and an ending.
- **7–8 scenes** — a longer mood piece. Watch the cost and the render time.

## Model notes

- `openai/gpt-5.4-nano` is a good default for strict-JSON storyboards.
- `tongyi-mai/z-image-turbo` is fast and cheap; `black-forest-labs/flux.1-schnell`
  is the automatic fallback.
- `openai/tts-1` with `nova` is a reliable, inexpensive narrator. The other
  voices (`alloy`, `echo`, `fable`, `onyx`, `shimmer`) are free too.
- Music and sound-effect models on Pollinations are paid-only today, so the
  skill never calls one. Drop your own `audio/theme.mp3` into the output if you
  want a soundtrack.

## Publishing checklist

- [ ] `player.html` opens over HTTP, not `file://`.
- [ ] The first frame is legible as a thumbnail.
- [ ] Narration is audible on phone speakers.
- [ ] If you added a theme, it sits quietly under the voice.
- [ ] `story.md` credits Pollinations.
