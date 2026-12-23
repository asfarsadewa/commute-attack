/**
 * Commute Attack — Generative Media Pipeline
 * Models (all strictly v1beta):
 *  - Visuals : gemini-nano-banana-3 (Nano Banana 3, native RGBA transparency + 1K/2K)
 *  - Music   : lyria-4 (Lyria 4, 48 kHz stereo full-length commute tracks)
 *  - Voice   : gemini-3.8-flash-tts (Gemini 3.8 Flash TTS, Station PA Conductor)
 *
 * Post-processes audio with ffmpeg for compact, loudness-normalized (-16 LUFS) mobile delivery.
 *
 * Usage:
 *   GEMINI_API_KEY=... node scripts/generate-assets.mjs [all|art|bgm|voice]
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const API_KEY = (
  process.env.GEMINI_RAW_API_KEY ||
  process.env.GEMINI_APi_KEY2 ||
  process.env.GEMINI_API_KEY2 ||
  process.env.GEMINI_API_KEY ||
  ''
).trim();
if (!API_KEY) {
  console.error('ERROR: No Gemini API key env var is set.');
  process.exit(1);
}

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const API_REVISION = '2026-05-20';

const ART_DIR = path.join(ROOT, 'public/assets/art');
const BGM_DIR = path.join(ROOT, 'public/assets/bgm');
const VOICE_DIR = path.join(ROOT, 'public/assets/voice');
const RAW_DIR = path.join(ROOT, 'scripts/raw_assets');

for (const dir of [ART_DIR, BGM_DIR, VOICE_DIR, RAW_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

async function callInteractions(body, timeoutMs = 300_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Api-Revision': API_REVISION,
        'x-goog-api-key': API_KEY,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${text.slice(0, 600)}`);
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

function extractMediaFromSteps(interaction, type) {
  const steps = interaction.steps || [];
  let found = null;
  for (const step of steps) {
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block.type === type && block.data) {
          found = block;
        }
      }
    }
  }
  if (!found && Array.isArray(interaction.outputs)) {
    for (const out of interaction.outputs) {
      if (out.type === type && out.data) found = out;
    }
  }
  return found;
}

// =========================================================================
// 1. NANO BANANA 3 (gemini-nano-banana-3) VISUALS
// =========================================================================
const ART_JOBS = [
  {
    file: 'hero_cover.png',
    transparent: false,
    aspectRatio: '16:9',
    prompt:
      'Stylized modern editorial illustration for a sleek mobile puzzle game set on an Australian coastal metro express train gliding over a sunlit harbour bridge at twilight, crisp Teenage Engineering and Japanese transit poster aesthetic, bold geometric lighting, cyan and warm coral highlights, deep midnight slate shadows, ultra-clean architectural illustration, NO text, NO letters, NO numbers, NO watermarks.',
  },
  {
    file: 'app-icon.png',
    transparent: false,
    aspectRatio: '1:1',
    prompt:
      'Minimalist luxury mobile game app icon on a dark anodized slate rounded-square tile background: two glowing magnetic geometric rail cores (luminous cyan and warm amber ceramic) snapping together with a crisp electric arc shockwave in the center, tactile 3D industrial design inspired by Teenage Engineering hardware, centered composition, NO text, NO letters, NO numbers.',
  },
  {
    file: 'zone1_dawn.png',
    transparent: false,
    aspectRatio: '16:9',
    prompt:
      'Wide panoramic stylized architectural illustration of a serene Australian suburban train platform at crisp golden dawn, sleek silver commuter train arriving, warm sunrise amber light reflecting off ocean mist and eucalyptus silhouettes, clean vector-painted transit poster style, deep navy shadows at bottom for UI readability, NO text, NO letters.',
  },
  {
    file: 'zone2_city.png',
    transparent: false,
    aspectRatio: '16:9',
    prompt:
      'Wide panoramic stylized architectural illustration of a bright modern harbour viaduct and turquoise bay water with a sleek commuter metro train crossing in crisp midday coastal light, turquoise teal and sky blue palette, clean geometric transit poster aesthetic, NO text, NO letters.',
  },
  {
    file: 'zone3_sunset.png',
    transparent: false,
    aspectRatio: '16:9',
    prompt:
      'Wide panoramic stylized architectural illustration of an elevated city rail interchange and river overpass during vivid Australian golden hour sunset, burnt orange and magenta sky reflecting on train windows, kinetic light streaks, sleek editorial transit illustration, NO text, NO letters.',
  },
  {
    file: 'zone4_neon.png',
    transparent: false,
    aspectRatio: '16:9',
    prompt:
      'Wide panoramic stylized architectural illustration of a futuristic midnight metro express gliding through an illuminated city skyline and neon-lit subterranean station archways, deep indigo, electric violet, and cyan rail glows, crisp modern design, NO text, NO letters.',
  },
  {
    file: 'emblem_256.png',
    transparent: true,
    aspectRatio: '1:1',
    prompt:
      'Minimalist geometric holographic rail crest icon, sleek violet metallic double-chevron magnetic core symbol, crisp industrial vector finish on a completely transparent background, centered, NO text, NO letters, NO numbers.',
  },
  {
    file: 'emblem_512.png',
    transparent: true,
    aspectRatio: '1:1',
    prompt:
      'Minimalist geometric luminous magenta-silver magnetic turbine emblem icon, sleek precision machined radial motif on a completely transparent background, centered, NO text, NO letters, NO numbers.',
  },
  {
    file: 'emblem_1024.png',
    transparent: true,
    aspectRatio: '1:1',
    prompt:
      'Minimalist geometric radiant gold sunburst transit star emblem icon, crisp Swiss architectural linework with subtle metallic sheen on a completely transparent background, centered, NO text, NO letters, NO numbers.',
  },
  {
    file: 'emblem_2048.png',
    transparent: true,
    aspectRatio: '1:1',
    prompt:
      'Minimalist geometric prismatic diamond-crown express rail emblem icon, luminous white and electric cyan crystalline core on a completely transparent background, centered, NO text, NO letters, NO numbers.',
  },
];

async function generateArt() {
  console.log('\n🎨 Generating visual assets with Nano Banana 3 (gemini-nano-banana-3)...');
  for (const job of ART_JOBS) {
    const outPath = path.join(ART_DIR, job.file);
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 5000) {
      console.log(`  ✓ Cached: ${job.file}`);
      continue;
    }
    console.log(`  → Generating ${job.file}...`);
    const body = {
      model: 'gemini-nano-banana-3',
      input: [{ type: 'text', text: job.prompt }],
      response_format: {
        type: 'image',
        ...(job.transparent ? { background: 'transparent' } : { background: 'opaque' }),
      },
      generation_config: {
        image_config: {
          aspect_ratio: job.aspectRatio,
          image_size: '1K',
        },
      },
    };
    const interaction = await callInteractions(body, 180_000);
    const img = extractMediaFromSteps(interaction, 'image');
    if (!img) {
      throw new Error(`No image returned for ${job.file}`);
    }
    fs.writeFileSync(outPath, Buffer.from(img.data, 'base64'));
    console.log(`  ✓ Saved ${job.file} (${Math.round(fs.statSync(outPath).size / 1024)} KB)`);
  }
}

// =========================================================================
// 2. LYRIA 4 (lyria-4) FULL-LENGTH COMMUTE SOUNDTRACK (48 kHz STEREO)
// =========================================================================
const BGM_JOBS = [
  {
    file: 'zone1_dawn.mp3',
    prompt:
      'Create a 2-minute 30-second instrumental video game background music track at 98 BPM in D major. Warm sunny Australian morning train commute vibe: Rhodes electric piano chords, silky muted electric bass, soft brushed lo-fi jazz drums, gentle glassy marimba arpeggios, and subtle warm analog synth pads. Seamless steady groove with smooth phrasing suitable for looping during a relaxing puzzle game. Strictly instrumental, no vocals, no singing, no speech.',
  },
  {
    file: 'zone2_city.mp3',
    prompt:
      'Create a 2-minute 30-second instrumental video game background music track at 114 BPM in D major. Stylish cosmopolitan city metro groove inspired by Shibuya-kei and sunlit acid jazz: tight funky slap-muted bassline, crisp hi-hats, playful clavinet and Fender Rhodes stabs, sparkling vibraphone counter-melody, upbeat focused flow state energy. Strictly instrumental, no vocals, no singing, no speech.',
  },
  {
    file: 'zone3_sunset.mp3',
    prompt:
      'Create a 2-minute 30-second instrumental video game background music track at 122 BPM in B minor resolving warmly to D major. Golden hour coastal express train energy: lush French-house inspired filtered synth chords, driving warm bass pulse, crisp four-on-the-floor kick with percussive shakers, shimmering arpeggiated bell lead, exhilarating yet smooth commute momentum. Strictly instrumental, no vocals, no singing, no speech.',
  },
  {
    file: 'zone4_neon.mp3',
    prompt:
      'Create a 2-minute 30-second instrumental video game background music track at 130 BPM in D major / B minor. Sleek midnight neon express train climax: crisp liquid drum and bass breakbeats softened for focus, deep rolling sub-bass, gleaming crystal synth arpeggios, soaring atmospheric pads, euphoric high-velocity puzzle mastery energy. Strictly instrumental, no vocals, no singing, no speech.',
  },
];

async function generateBgm() {
  console.log('\n🎵 Generating 4 full-length BGM tracks with Lyria 4 (lyria-4)...');
  for (const job of BGM_JOBS) {
    const outPath = path.join(BGM_DIR, job.file);
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 50_000) {
      console.log(`  ✓ Cached: ${job.file}`);
      continue;
    }
    console.log(`  → Composing ${job.file} with lyria-4 (this takes ~30-90s)...`);
    const interaction = await callInteractions(
      {
        model: 'lyria-4',
        input: job.prompt,
      },
      300_000
    );
    const audio = extractMediaFromSteps(interaction, 'audio');
    if (!audio) {
      throw new Error(`No audio returned from lyria-4 for ${job.file}`);
    }
    const rawPath = path.join(RAW_DIR, `raw_${job.file}`);
    fs.writeFileSync(rawPath, Buffer.from(audio.data, 'base64'));

    // Normalize loudness (-16 LUFS), trim leading/trailing silence, add gentle loop fade, encode compact 128k 48kHz stereo MP3 for fast mobile commute streaming
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-i',
        rawPath,
        '-af',
        'silenceremove=start_periods=1:start_threshold=-45dB,loudnorm=I=-16:TP=-1.5:LRA=9,afade=t=in:st=0:d=0.6',
        '-ar',
        '48000',
        '-b:a',
        '128k',
        outPath,
      ],
      { stdio: 'pipe' }
    );
    console.log(`  ✓ Saved optimized ${job.file} (${Math.round(fs.statSync(outPath).size / 1024)} KB)`);
  }
}

// =========================================================================
// 3. GEMINI 3.8 FLASH TTS (gemini-3.8-flash-tts) STATION PA CONDUCTOR
// =========================================================================
const VOICE_STYLE =
  'Calm, crisp, stylish modern Australian metropolitan train announcer with a warm upbeat edge, clear broadcast diction, concise and polished';

const VOICE_JOBS = [
  { file: 'start.mp3', text: 'All aboard. Express service now departing.' },
  { file: 'chain2.mp3', text: 'Double snap!' },
  { file: 'chain3.mp3', text: 'Express chain! Free turn!' },
  { file: 'chain4.mp3', text: 'Overdrive surge! Unstoppable!' },
  { file: 'overdrive.mp3', text: 'Overdrive fully charged.' },
  { file: 'station_clear.mp3', text: 'Station cleared. Next stop approaching.' },
  { file: 'milestone_512.mp3', text: 'Apex core five-twelve online.' },
  { file: 'milestone_1024.mp3', text: 'Nova core ten-twenty-four achieved!' },
  { file: 'milestone_2048.mp3', text: 'Attention commuters: Terminal twenty forty-eight achieved!' },
  { file: 'game_over.mp3', text: 'End of the line. Ready for the next service?' },
];

async function generateVoice() {
  console.log('\n🎙️ Generating Station PA voice lines with Gemini 3.8 Flash TTS (gemini-3.8-flash-tts)...');
  for (const job of VOICE_JOBS) {
    const outPath = path.join(VOICE_DIR, job.file);
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 2000) {
      console.log(`  ✓ Cached: ${job.file}`);
      continue;
    }
    console.log(`  → Synthesizing ${job.file}...`);
    const interaction = await callInteractions(
      {
        model: 'gemini-3.8-flash-tts',
        input: [
          {
            type: 'user_input',
            content: [
              {
                type: 'text',
                text: job.text,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: VOICE_STYLE,
                  },
                ],
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice: 'Kore' }],
        },
      },
      120_000
    );
    const audio = extractMediaFromSteps(interaction, 'audio');
    if (!audio) {
      throw new Error(`No audio returned from gemini-3.8-flash-tts for ${job.file}`);
    }
    const rawWav = path.join(RAW_DIR, `raw_${job.file}.wav`);
    fs.writeFileSync(rawWav, Buffer.from(audio.data, 'base64'));

    // Subtle crisp transit-PA polish (gentle high-pass + presence + loudness norm) & compact MP3
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-i',
        rawWav,
        '-af',
        'highpass=f=180,equalizer=f=2800:t=q:w=1.2:g=2.5,loudnorm=I=-15:TP=-1.5',
        '-ar',
        '44100',
        '-b:a',
        '96k',
        outPath,
      ],
      { stdio: 'pipe' }
    );
    console.log(`  ✓ Saved ${job.file} (${Math.round(fs.statSync(outPath).size / 1024)} KB)`);
  }
}

const target = (process.argv[2] || 'all').toLowerCase();
try {
  if (target === 'all' || target === 'art') await generateArt();
  if (target === 'all' || target === 'bgm') await generateBgm();
  if (target === 'all' || target === 'voice') await generateVoice();
  console.log('\n✅ All requested Commute Attack assets generated successfully!');
} catch (err) {
  console.error('\n❌ Asset generation failed:', err.message);
  process.exit(1);
}
