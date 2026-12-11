#!/usr/bin/env node
/**
 * polli-dreamreel — turn a one-line idea into a narrated, illustrated mini-film.
 *
 * The only network dependency is the `polli` CLI, which signs the user in with
 * Pollinations Pay (BYOP) and spends from their own balance. No API keys are
 * stored in this repository.
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const VERSION = "1.0.0";

const HELP = `polli-dreamreel v${VERSION}

Turn a one-line idea into a narrated, illustrated mini-film you can play in a
browser. Storyboard (text) -> consistent images -> narration -> optional music
-> a self-contained player.html.

Usage:
  node scripts/dreamreel.mjs --idea "a lighthouse keeper finds a galaxy" [options]
  echo "a street cat rides a paper boat" | node scripts/dreamreel.mjs

Options:
  --idea <text>        The seed idea. Reads stdin when omitted.
  --scenes <n>         Number of scenes, 3-8 (default: 5).
  --style <text>       Optional visual direction.
  --language <code>    Narration language (default: same as the idea).
  --out <dir>          Output directory (default: dreamreel-out).
  --text-model <id>    Storyboard model (default: openai/gpt-5.4-nano).
  --image-model <id>   Image model (default: tongyi-mai/z-image-turbo).
  --tts-model <id>     Narration model (default: openai/tts-1).
  --voice <name>       Narration voice (default: nova).
  --music-model <id>   Music model (default: elevenlabs/music-v2).
  --music              Add a 30s soundtrack (paid balance; off by default).
  --no-audio           Skip narration.
  --dry-run            Print the plan without spending anything.
  --json               Machine-readable result on stdout.
  -h, --help           Show this help.

Examples:
  node scripts/dreamreel.mjs --idea "a tiny dragon opens a tea shop" --scenes 4
  node scripts/dreamreel.mjs --idea "neon Tokyo, paper boats" --style "ink wash"
  node scripts/dreamreel.mjs --idea "..." --no-music --no-audio   # images only

Requirements:
  npm i -g @pollinations/cli@latest
  polli auth login
`;

const DEFAULTS = {
  scenes: 5,
  out: "dreamreel-out",
  textModel: "openai/gpt-5.4-nano",
  imageModel: "tongyi-mai/z-image-turbo",
  ttsModel: "openai/tts-1",
  voice: "nova",
  musicModel: "elevenlabs/music-v2",
  language: "auto",
  style: "",
  idea: "",
  audio: true,
  music: false,
  dryRun: false,
  json: false,
  help: false,
};

function parseArgs(argv) {
  const opts = { ...DEFAULTS };
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };

    if (arg === "--idea") opts.idea = next();
    else if (arg === "--scenes") opts.scenes = Number(next());
    else if (arg === "--style") opts.style = next();
    else if (arg === "--language") opts.language = next();
    else if (arg === "--out") opts.out = next();
    else if (arg === "--text-model") opts.textModel = next();
    else if (arg === "--image-model") opts.imageModel = next();
    else if (arg === "--tts-model") opts.ttsModel = next();
    else if (arg === "--voice") opts.voice = next();
    else if (arg === "--music-model") opts.musicModel = next();
    else if (arg === "--no-audio") opts.audio = false;
    else if (arg === "--music") opts.music = true;
    else if (arg === "--no-music") opts.music = false;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else positional.push(arg);
  }

  if (!opts.idea && positional.length) opts.idea = positional.join(" ");
  opts.scenes = Math.max(3, Math.min(8, Number.isFinite(opts.scenes) ? opts.scenes : 5));
  return opts;
}

async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8").trim();
}

function runPolli(args, { input, allowFail = false, label = "polli" } = {}) {
  const res = spawnSync("polli", ["--json", ...args], {
    encoding: "utf8",
    input,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, NO_UPDATE_NOTIFIER: "1" },
  });

  if (res.error) {
    if (allowFail) return { ok: false, error: res.error.message };
    throw new Error(`${label}: ${res.error.message}`);
  }

  const stdout = (res.stdout || "").trim();
  let data = null;
  if (stdout) {
    try {
      data = JSON.parse(stdout);
    } catch {
      data = { raw: stdout };
    }
  }

  if (res.status !== 0) {
    const error = (res.stderr || "").trim() || stdout || `exit ${res.status}`;
    if (allowFail) return { ok: false, error, data };
    throw new Error(`${label} failed: ${error}`);
  }

  return { ok: true, data };
}

function checkAuth() {
  if (process.env.POLLINATIONS_API_KEY) return; // the CLI validates the key on first use
  const res = runPolli(["auth", "status"], { allowFail: true, label: "auth" });
  const status = res.data || {};
  if (!res.ok || status.authenticated !== true) {
    console.error(
      "Not signed in to Pollinations.\n" +
        "  Run: polli auth login\n" +
        "  Or:  export POLLINATIONS_API_KEY=sk_...\n",
    );
    process.exit(2);
  }
}

function buildStoryboardPrompt(opts) {
  const language =
    opts.language === "auto"
      ? "Use the language of the seed idea for the title, narration and captions."
      : `Write the title, narration and captions in ${opts.language}.`;

  return `Create a ${opts.scenes}-scene narrated micro-film from this seed idea:
"${opts.idea}"

${language}
${opts.style ? `Visual direction requested by the user: ${opts.style}\n` : ""}
Return ONLY a JSON object with exactly this shape:
{
  "title": "short evocative title",
  "logline": "one sentence",
  "language": "ISO code",
  "visual_style": "a reusable visual style string",
  "character_sheet": "a reusable description of the protagonist(s), wardrobe and palette",
  "music_prompt": "a description for an instrumental 30-second score",
  "scenes": [
    {
      "beat": "what happens in this scene, one line",
      "image_prompt": "rich visual description for a text-to-image model",
      "narration": "1-2 spoken sentences",
      "caption": "a short on-screen caption"
    }
  ]
}

Rules:
- Exactly ${opts.scenes} scenes, in order, with a clear beginning, turn and ending.
- The same protagonist and visual style must be recognizable in every scene.
- image_prompt must describe people, place, action, light and composition. Do not ask for text, letters, logos or watermarks in the image.
- narration is spoken aloud: present tense, natural, no camera directions, no "scene one".
- caption is at most 12 words.
- No markdown fences. No commentary outside the JSON.`;
}

function extractJson(text) {
  const raw = String(text || "").trim();
  if (!raw) throw new Error("The storyboard model returned an empty response.");

  try {
    return JSON.parse(raw);
  } catch {
    // fall through
  }

  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      // fall through
    }
  }

  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return JSON.parse(raw.slice(start, end + 1));
  }

  throw new Error("Could not parse the storyboard JSON.");
}

function normalizeStory(story, opts) {
  if (!story || typeof story !== "object") {
    throw new Error("The storyboard is not a JSON object.");
  }
  if (!Array.isArray(story.scenes) || story.scenes.length === 0) {
    throw new Error("The storyboard has no scenes.");
  }

  const scenes = story.scenes.slice(0, opts.scenes).map((scene, index) => {
    const fallback = `Scene ${index + 1}`;
    return {
      beat: String(scene.beat || fallback).trim(),
      image_prompt: String(scene.image_prompt || scene.beat || fallback).trim(),
      narration: String(scene.narration || scene.beat || fallback).trim(),
      caption: String(scene.caption || scene.narration || scene.beat || fallback)
        .trim()
        .slice(0, 90),
    };
  });

  return {
    title: String(story.title || "Untitled Dreamreel").trim(),
    logline: String(story.logline || opts.idea).trim(),
    language: String(story.language || "auto").trim(),
    visual_style: String(
      story.visual_style ||
        opts.style ||
        "cinematic storybook illustration, rich light, cohesive palette",
    ).trim(),
    character_sheet: String(
      story.character_sheet ||
        "the same protagonist, wardrobe and palette in every scene",
    ).trim(),
    music_prompt: String(
      story.music_prompt ||
        "gentle cinematic score, warm, curious, slow build, instrumental",
    ).trim(),
    scenes,
  };
}

function storyboard(opts) {
  const system =
    "You are a precise story director. You output strict JSON only, with no markdown fences and no commentary.";
  const prompt = buildStoryboardPrompt(opts);
  const base = [
    "gen",
    "text",
    prompt,
    "--model",
    opts.textModel,
    "--system",
    system,
    "--no-stream",
  ];

  let res = runPolli([...base, "--json-response"], {
    label: "storyboard",
    allowFail: true,
  });
  if (!res.ok) {
    res = runPolli(base, { label: "storyboard", allowFail: true });
  }
  if (!res.ok) throw new Error(res.error);

  const content = res.data?.content;
  if (!content) throw new Error("The storyboard model returned no content.");
  return normalizeStory(extractJson(content), opts);
}

function imagePromptFor(scene, story) {
  return [
    scene.image_prompt,
    `Visual style: ${story.visual_style}.`,
    `Characters: ${story.character_sheet}.`,
    "Cinematic composition, rich detail, no text, no letters, no watermark.",
  ].join("\n");
}

function generateImage(prompt, outPath, opts, seed) {
  const args = [
    "gen",
    "image",
    prompt,
    "--model",
    opts.imageModel,
    "--width",
    "1280",
    "--height",
    "720",
    "--seed",
    String(seed),
    "--safe",
    "--output",
    outPath,
  ];

  let res = runPolli(args, { label: "image", allowFail: true });
  if (!res.ok) {
    console.error(`    ! image retry (${firstLine(res.error)})`);
    res = runPolli(
      [
        "gen",
        "image",
        prompt,
        "--model",
        "black-forest-labs/flux.1-schnell",
        "--width",
        "1280",
        "--height",
        "720",
        "--seed",
        String(seed),
        "--output",
        outPath,
      ],
      { label: "image", allowFail: true },
    );
  }
  if (!res.ok) throw new Error(res.error);
  return res.data?.path || outPath;
}

function generateSpeech(text, outPath, opts) {
  const res = runPolli(
    [
      "gen",
      "audio",
      text,
      "--model",
      opts.ttsModel,
      "--voice",
      opts.voice,
      "--output",
      outPath,
    ],
    { label: "narration", allowFail: true },
  );
  if (!res.ok) {
    console.error(`    ! narration skipped (${firstLine(res.error)})`);
    return null;
  }
  return res.data?.path || outPath;
}

function generateMusic(prompt, outPath, opts) {
  const res = runPolli(
    [
      "gen",
      "audio",
      prompt,
      "--model",
      opts.musicModel,
      "--duration",
      "30",
      "--instrumental",
      "--output",
      outPath,
    ],
    { label: "music", allowFail: true },
  );
  if (!res.ok) {
    if (/paid balance only/i.test(res.error)) {
      console.error(
        "    ! soundtrack skipped: this key only spends Quest balance; allow paid balance or leave music off.",
      );
    } else {
      console.error(`    ! soundtrack skipped (${firstLine(res.error)})`);
    }
    return null;
  }
  return res.data?.path || outPath;
}

function firstLine(text) {
  return String(text || "").split("\n")[0].slice(0, 160);
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function writePlaceholder(path, text) {
  const safe = escapeHtml(text).slice(0, 220);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#101322"/><stop offset="1" stop-color="#2a1a3a"/>
  </linearGradient></defs>
  <rect width="1280" height="720" fill="url(#g)"/>
  <text x="640" y="330" text-anchor="middle" fill="#f5d9a8" font-family="Georgia,serif" font-size="42">A scene is missing</text>
  <text x="640" y="400" text-anchor="middle" fill="#cfc6e8" font-family="Georgia,serif" font-size="24">${safe}</text>
</svg>`;
  const svgPath = path.replace(/\.(jpg|jpeg|png|webp)$/i, ".svg");
  writeFileSync(svgPath, svg, "utf8");
  return svgPath;
}

function writeStory(story, outDir, meta) {
  const lines = [
    `# ${story.title}`,
    "",
    `> ${story.logline}`,
    "",
    `**Visual style:** ${story.visual_style}`,
    "",
    `**Generated:** ${meta.generatedAt}`,
    "",
  ];

  story.scenes.forEach((scene, index) => {
    const n = String(index + 1).padStart(2, "0");
    lines.push(
      `## Scene ${index + 1} — ${scene.beat}`,
      "",
      `![Scene ${index + 1}](scenes/scene-${n}.${scene.imageExt})`,
      "",
      `**Narration:** ${scene.narration}`,
      "",
      `**Caption:** ${scene.caption}`,
      "",
      `**Image prompt:** ${scene.image_prompt}`,
      "",
    );
  });

  if (meta.music) {
    lines.push(`## Soundtrack`, "", `[Theme](audio/theme.mp3)`, "");
  }

  lines.push(
    "---",
    "",
    "Made with [Pollinations](https://pollinations.ai). The images, narration and music were generated through the `polli` CLI and are stored next to this file.",
    "",
  );

  writeFileSync(join(outDir, "story.md"), lines.join("\n"), "utf8");
}

function writePlayer(story, outDir, meta) {
  const reel = {
    title: story.title,
    logline: story.logline,
    language: story.language,
    scenes: story.scenes.map((scene) => ({
      image: scene.imagePath,
      audio: scene.audioPath,
      caption: scene.caption,
      narration: scene.narration,
    })),
    music: meta.musicPath,
  };

  const json = JSON.stringify(reel).replaceAll("<", "\\u003c");
  const title = escapeHtml(story.title);
  const logline = escapeHtml(story.logline);

  const html = `<!doctype html>
<html lang="${escapeHtml(story.language === "auto" ? "en" : story.language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — Polli Dreamreel</title>
<style>
  :root { color-scheme: dark; --ink:#f8f1e4; --gold:#e7b96b; --bg:#07080d; }
  * { box-sizing: border-box; }
  html, body { margin:0; height:100%; background: var(--bg); color: var(--ink); overflow:hidden; }
  body { font-family: Georgia, "Times New Roman", serif; }
  #stage { position:relative; height:100%; width:100%; isolation:isolate; }
  #frame { position:absolute; inset:0; width:100%; height:100%; object-fit:cover;
    animation: drift 18s ease-in-out infinite alternate; }
  @keyframes drift { from { transform:scale(1.02) translate3d(-0.5%,0,0); } to { transform:scale(1.09) translate3d(0.5%,-1%,0); } }
  #shade { position:absolute; inset:0; background:
    linear-gradient(180deg, rgba(3,4,8,.74) 0%, rgba(3,4,8,.08) 32%, rgba(3,4,8,.10) 55%, rgba(3,4,8,.86) 100%); }
  header { position:absolute; top:clamp(18px,4vw,54px); left:clamp(18px,4vw,54px); right:clamp(18px,4vw,54px); max-width:820px; }
  h1 { margin:0; font-size:clamp(26px,5vw,64px); line-height:1.02; letter-spacing:-.02em; font-weight:600; text-shadow:0 2px 30px rgba(0,0,0,.55); }
  #logline { margin:.55rem 0 0; max-width:56ch; font-size:clamp(13px,1.6vw,18px); line-height:1.45; color:#e8dfd0; opacity:.86; }
  #caption { position:absolute; left:50%; bottom:clamp(92px,14vh,150px); transform:translateX(-50%);
    width:min(900px,88vw); text-align:center; font-size:clamp(17px,2.4vw,30px); line-height:1.35;
    text-shadow:0 2px 24px rgba(0,0,0,.8); transition:opacity .35s ease; }
  #controls { position:absolute; left:50%; bottom:clamp(18px,3vh,34px); transform:translateX(-50%);
    display:flex; align-items:center; gap:10px; padding:8px 10px; border:1px solid rgba(255,255,255,.16);
    background:rgba(6,8,14,.55); backdrop-filter:blur(12px); border-radius:999px; }
  button, #story { appearance:none; border:0; background:transparent; color:var(--ink); font:inherit;
    font-size:14px; padding:8px 11px; border-radius:999px; cursor:pointer; text-decoration:none; opacity:.9; }
  #prev, #next { font-size:20px; line-height:1; padding:4px 10px; }
  button:hover, #story:hover { background:rgba(255,255,255,.11); opacity:1; }
  #play { min-width:64px; font-weight:600; color:#1b1206; background:var(--gold); }
  #play:hover { background:#f3cd8b; }
  #dots { display:flex; gap:6px; padding:0 6px; }
  .dot { width:7px; height:7px; border-radius:50%; background:rgba(255,255,255,.28); cursor:pointer; transition:.2s; }
  .dot.on { background:var(--gold); transform:scale(1.35); }
  #start { position:absolute; inset:0; display:grid; place-items:center; background:rgba(3,4,8,.45); backdrop-filter:blur(2px); }
  #start .card { text-align:center; padding:28px 32px; }
  #start h2 { margin:0 0 6px; font-size:clamp(20px,3vw,34px); font-weight:500; }
  #start p { margin:0 0 18px; color:#d8cdbb; font-size:14px; }
  #startBtn { font-size:18px; padding:14px 26px; background:var(--gold); color:#1b1206; font-weight:700; }
  #credit { position:absolute; right:clamp(18px,3vw,34px); bottom:clamp(78px,11vh,108px);
    font-size:11px; letter-spacing:.08em; text-transform:uppercase; opacity:.6; }
  #credit a { color:var(--gold); text-decoration:none; }
  @media (max-width:640px) { #caption { bottom:120px; } #credit { display:none; } }
</style>
</head>
<body>
<div id="stage">
  <img id="frame" alt="">
  <div id="shade"></div>
  <header>
    <h1>${title}</h1>
    <p id="logline">${logline}</p>
  </header>
  <div id="caption"></div>
  <div id="controls">
    <button id="prev" aria-label="Previous scene">←</button>
    <button id="play">Play</button>
    <button id="next" aria-label="Next scene">→</button>
    <div id="dots"></div>
    <a id="story" href="story.md">Story</a>
  </div>
  <div id="start"><div class="card">
    <h2>${title}</h2>
    <p>${logline}</p>
    <button id="startBtn">▶ Play film</button>
  </div></div>
  <div id="credit">Made with <a href="https://pollinations.ai">Pollinations</a></div>
</div>
<audio id="voice" preload="auto"></audio>
<audio id="music" preload="auto" loop></audio>
<script>
const REEL = ${json};
const frame = document.getElementById("frame");
const caption = document.getElementById("caption");
const voice = document.getElementById("voice");
const music = document.getElementById("music");
const start = document.getElementById("start");
const playBtn = document.getElementById("play");
const dots = document.getElementById("dots");
const stage = document.getElementById("stage");

let index = 0;
let playing = false;
let timer = null;
let started = false;

REEL.scenes.forEach(function (_, i) {
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.addEventListener("click", function () { show(i, true); });
  dots.appendChild(dot);
});

if (REEL.music) {
  music.src = REEL.music;
  music.volume = 0.12;
}

function setDots() {
  Array.from(dots.children).forEach(function (dot, i) {
    dot.classList.toggle("on", i === index);
  });
}

function show(nextIndex, keepPlaying) {
  index = (nextIndex + REEL.scenes.length) % REEL.scenes.length;
  const scene = REEL.scenes[index];

  frame.classList.remove("drift");
  void frame.offsetWidth;
  frame.classList.add("drift");
  frame.src = scene.image;
  frame.alt = scene.caption;
  caption.textContent = scene.caption;
  setDots();

  clearTimeout(timer);
  voice.pause();
  voice.onended = null;

  if (scene.audio) {
    voice.src = scene.audio;
    voice.currentTime = 0;
    voice.onplay = function () { music.volume = 0.035; };
    voice.onended = function () {
      music.volume = 0.12;
      if (playing) show(index + 1);
    };
    if (keepPlaying || playing) {
      music.volume = 0.035;
      voice.play().catch(function () {});
    }
  } else {
    music.volume = 0.12;
    if (keepPlaying || playing) {
      timer = setTimeout(function () { if (playing) show(index + 1); }, 6500);
    }
  }
}

function play() {
  playing = true;
  started = true;
  start.style.display = "none";
  playBtn.textContent = "Pause";
  if (REEL.music) music.play().catch(function () {});
  show(index, true);
}

function pause() {
  playing = false;
  clearTimeout(timer);
  voice.pause();
  if (REEL.music) music.pause();
  playBtn.textContent = "Play";
}

playBtn.addEventListener("click", function () { playing ? pause() : play(); });
document.getElementById("startBtn").addEventListener("click", play);
document.getElementById("prev").addEventListener("click", function () { show(index - 1, true); });
document.getElementById("next").addEventListener("click", function () { show(index + 1, true); });

document.addEventListener("keydown", function (event) {
  if (event.key === "ArrowRight") show(index + 1, true);
  else if (event.key === "ArrowLeft") show(index - 1, true);
  else if (event.key === " ") { event.preventDefault(); playing ? pause() : play(); }
  else if (event.key.toLowerCase() === "f") {
    if (!document.fullscreenElement) stage.requestFullscreen && stage.requestFullscreen();
    else document.exitFullscreen && document.exitFullscreen();
  }
});

show(0, false);
</script>
</body>
</html>`;

  writeFileSync(join(outDir, "player.html"), html, "utf8");
}

function writeManifest(story, outDir, meta) {
  writeFileSync(
    join(outDir, "manifest.json"),
    JSON.stringify(
      {
        title: story.title,
        logline: story.logline,
        idea: meta.idea,
        generatedAt: meta.generatedAt,
        models: meta.models,
        scenes: story.scenes.map((scene) => ({
          beat: scene.beat,
          image: scene.imagePath,
          audio: scene.audioPath,
          caption: scene.caption,
          narration: scene.narration,
          prompt: scene.image_prompt,
        })),
        music: meta.musicPath,
        files: {
          player: "player.html",
          story: "story.md",
        },
      },
      null,
      2,
    ),
    "utf8",
  );
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\n`);
    process.stdout.write(HELP);
    process.exit(1);
  }

  if (opts.help) {
    process.stdout.write(HELP);
    return;
  }

  if (!opts.idea) opts.idea = await readStdin();
  if (!opts.idea) {
    console.error("No idea provided. Pass --idea \"...\" or pipe text on stdin.\n");
    process.stdout.write(HELP);
    process.exit(1);
  }

  const outDir = resolve(opts.out);
  if (opts.dryRun) {
    console.log("DRY RUN — nothing will be generated.\n");
    console.log(`Idea:   ${opts.idea}`);
    console.log(`Scenes: ${opts.scenes}`);
    console.log(`Output: ${outDir}`);
    console.log(`Models: ${opts.textModel} / ${opts.imageModel} / ${opts.ttsModel} / ${opts.musicModel}`);
    console.log("\nStoryboard prompt:\n");
    console.log(buildStoryboardPrompt(opts));
    return;
  }

  checkAuth();

  mkdirSync(join(outDir, "scenes"), { recursive: true });
  mkdirSync(join(outDir, "audio"), { recursive: true });

  console.error(`Storyboarding ${opts.scenes} scenes with ${opts.textModel}...`);
  const story = storyboard(opts);
  console.error(`  "${story.title}" — ${story.scenes.length} scenes`);

  const seed = Date.now() % 1000000000;
  const generatedAt = new Date().toISOString();

  for (let i = 0; i < story.scenes.length; i++) {
    const scene = story.scenes[i];
    const n = String(i + 1).padStart(2, "0");
    const imagePath = join(outDir, "scenes", `scene-${n}.jpg`);

    console.error(`Image ${i + 1}/${story.scenes.length}...`);
    try {
      const actual = generateImage(imagePromptFor(scene, story), imagePath, opts, seed + i);
      scene.imagePath = relativeTo(outDir, actual);
      scene.imageExt = scene.imagePath.split(".").pop();
    } catch (error) {
      console.error(`    ! image failed (${firstLine(error.message)})`);
      const placeholder = writePlaceholder(imagePath, scene.caption);
      scene.imagePath = relativeTo(outDir, placeholder);
      scene.imageExt = "svg";
    }

    if (opts.audio) {
      console.error(`Narration ${i + 1}/${story.scenes.length}...`);
      const audioPath = join(outDir, "audio", `scene-${n}.mp3`);
      const actual = generateSpeech(scene.narration, audioPath, opts);
      scene.audioPath = actual ? relativeTo(outDir, actual) : null;
    } else {
      scene.audioPath = null;
    }
  }

  let musicPath = null;
  if (opts.music) {
    console.error("Soundtrack...");
    const themePath = join(outDir, "audio", "theme.mp3");
    const actual = generateMusic(story.music_prompt, themePath, opts);
    musicPath = actual ? relativeTo(outDir, actual) : null;
  }

  const meta = {
    idea: opts.idea,
    generatedAt,
    models: {
      storyboard: opts.textModel,
      image: opts.imageModel,
      narration: opts.audio ? opts.ttsModel : null,
      music: opts.music && musicPath ? opts.musicModel : null,
    },
    musicPath,
  };

  writeStory(story, outDir, meta);
  writePlayer(story, outDir, meta);
  writeManifest(story, outDir, meta);

  const result = {
    ok: true,
    title: story.title,
    scenes: story.scenes.length,
    out: outDir,
    player: join(outDir, "player.html"),
    story: join(outDir, "story.md"),
    music: musicPath,
  };

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    console.error("\nDone.");
    console.error(`  ${join(outDir, "player.html")}`);
    console.error(`  ${join(outDir, "story.md")}`);
    console.error("\nPlay it:");
    console.error(`  cd ${outDir} && python3 -m http.server 8080`);
    console.error("  open http://localhost:8080/player.html");
    console.error("\nPublish it:");
    console.error(`  polli sites deploy ${outDir} --name my-dreamreel`);
  }
}

function relativeTo(base, path) {
  if (!path) return path;
  const resolved = resolve(path);
  const prefix = `${resolve(base)}/`;
  return resolved.startsWith(prefix) ? resolved.slice(prefix.length) : resolved;
}

main().catch((error) => {
  console.error(`\nError: ${error.message}`);
  process.exitCode = 1;
});
