import { execFile } from 'child_process';
import { promisify } from 'util';
import { createTempMediaPath, safeUnlink } from '../media/vkVideoProbe';
import { VkStoryResizeMode } from './vkStoriesConfig';

const execFileAsync = promisify(execFile);

function buildVerticalFilter(mode: VkStoryResizeMode): string {
  if (mode === 'fill_crop') {
    return '[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[vout]';
  }
  if (mode === 'fit_bars') {
    return '[0:v]scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=#fdf2f8,setsar=1[vout]';
  }
  // Default: centered full-frame with scaled blurred background
  return (
    '[0:v]split=2[bg][fg];' +
    '[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=25:5[bgb];' +
    '[fg]scale=1080:1920:force_original_aspect_ratio=decrease[fg2];' +
    '[bgb][fg2]overlay=(W-w)/2:(H-h)/2,setsar=1[vout]'
  );
}

async function hasAudioStream(inputPath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v', 'error',
        '-select_streams', 'a:0',
        '-show_entries', 'stream=codec_type',
        '-of', 'csv=p=0',
        inputPath
      ],
      { timeout: 15_000 }
    );
    return String(stdout || '').trim().toLowerCase().includes('audio');
  } catch {
    return false;
  }
}

/**
 * Converts and trims any video file into a 1080x1920 (9:16) H.264/AAC MP4 ready for VK Stories.
 * Uses execFile with explicit argument arrays (no shell interpolation).
 */
export async function prepareVideoForVkStory(params: {
  inputPath: string;
  resizeMode: VkStoryResizeMode;
  maxDurationSec: number;
}): Promise<string> {
  const durationSec = Math.max(5, Math.min(60, Math.floor(params.maxDurationSec || 15)));
  const outputPath = createTempMediaPath('.mp4');
  const filterComplex = buildVerticalFilter(params.resizeMode);
  const withAudio = await hasAudioStream(params.inputPath);

  const args: string[] = [
    '-y',
    '-i', params.inputPath,
    '-t', String(durationSec),
    '-filter_complex', filterComplex,
    '-map', '[vout]'
  ];

  if (withAudio) {
    args.push('-map', '0:a:0?', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100');
  } else {
    args.push('-an');
  }

  args.push(
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '23',
    '-r', '30',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    outputPath
  );

  try {
    await execFileAsync('ffmpeg', args, {
      timeout: 180_000,
      maxBuffer: 8 * 1024 * 1024
    });
    return outputPath;
  } catch (err) {
    await safeUnlink(outputPath);
    throw new Error(
      `Не удалось подготовить видео для истории ВК: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}

/**
 * Converts any photo file into a 1080x1920 (9:16) JPEG ready for VK Stories.
 */
export async function preparePhotoForVkStory(params: {
  inputPath: string;
  resizeMode: VkStoryResizeMode;
}): Promise<string> {
  const outputPath = createTempMediaPath('.jpg');
  const filterComplex = buildVerticalFilter(params.resizeMode);

  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i', params.inputPath,
        '-filter_complex', filterComplex,
        '-map', '[vout]',
        '-frames:v', '1',
        '-q:v', '2',
        outputPath
      ],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }
    );
    return outputPath;
  } catch (err) {
    await safeUnlink(outputPath);
    throw new Error(
      `Не удалось подготовить фото для истории ВК: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}
