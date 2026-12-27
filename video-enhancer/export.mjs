import { spawn } from "node:child_process";
import { access, constants } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PRESETS = Object.freeze({
  natural: { brightness: 0.01, contrast: 1.08, saturation: 1.08, sharpen: 0.45 },
  vivid: { brightness: 0.02, contrast: 1.16, saturation: 1.28, sharpen: 0.65 },
  cinematic: { brightness: -0.02, contrast: 1.2, saturation: 0.86, sharpen: 0.35 },
  monochrome: { brightness: 0, contrast: 1.12, saturation: 0, sharpen: 0.4 }
});

export function buildFfmpegArgs(input, output, preset = "natural") {
  if (typeof input !== "string" || !input.trim()) throw new TypeError("Input path is required.");
  if (typeof output !== "string" || !output.trim()) throw new TypeError("Output path is required.");
  if (path.resolve(input) === path.resolve(output)) throw new Error("Output must not overwrite the source video.");
  if (!Object.hasOwn(PRESETS, preset)) throw new Error(`Unknown preset: ${preset}`);

  const p = PRESETS[preset];
  const filters = [
    `eq=brightness=${p.brightness}:contrast=${p.contrast}:saturation=${p.saturation}`,
    `unsharp=5:5:${p.sharpen}:3:3:0`
  ].join(",");

  return [
    "-hide_banner", "-nostdin", "-n",
    "-i", input,
    "-map", "0:v:0", "-map", "0:a?",
    "-vf", filters,
    "-c:v", "libx264", "-preset", "medium", "-crf", "18",
    "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "192k",
    "-movflags", "+faststart",
    output
  ];
}

export async function exportVideo({ input, output, preset = "natural", ffmpegPath = process.env.FFMPEG_PATH || "ffmpeg" }) {
  await access(input, constants.R_OK);
  const args = buildFfmpegArgs(input, output, preset);

  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { shell: false, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-12000); });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve({ input: path.resolve(input), output: path.resolve(output), preset });
      else reject(new Error(`FFmpeg exited with code ${code}.\n${stderr}`));
    });
  });
}

function parseArgs(argv) {
  const [input, output, ...rest] = argv;
  let preset = "natural";
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === "--preset" && rest[i + 1]) {
      preset = rest[i + 1];
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${rest[i]}`);
    }
  }
  return { input, output, preset };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (!options.input || !options.output || options.input === "--help") {
      console.log("Usage: node export.mjs <input-video> <output.mp4> [--preset natural|vivid|cinematic|monochrome]");
      process.exitCode = options.input === "--help" ? 0 : 2;
    } else {
      const result = await exportVideo(options);
      console.log(`Export complete: ${result.output} (preset: ${result.preset})`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}