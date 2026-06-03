import type { ImageVisionConfig } from './config.js';
import { ApiError } from './errors.js';

type DownsampleConfig = ImageVisionConfig['image']['downsample'];

type SharpInstance = {
  metadata(): Promise<{ width?: number; height?: number; format?: string }>;
  resize(width: number, height: number, options?: { fit?: string; withoutEnlargement?: boolean }): SharpInstance;
  jpeg(options?: { quality?: number }): SharpInstance;
  png(options?: { compressionLevel?: number; palette?: boolean; colors?: number }): SharpInstance;
  webp(options?: { quality?: number }): SharpInstance;
  toBuffer(): Promise<Buffer>;
};

type SharpFunction = (input: Buffer) => SharpInstance;

type ImageMediaType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' | 'application/octet-stream';

export interface DownsampleResult {
  buffer: Buffer;
  mediaType: string;
  downsampled: boolean;
  originalSize: number;
  finalSize: number;
  originalWidth?: number;
  originalHeight?: number;
  finalWidth?: number;
  finalHeight?: number;
  skippedReason?: string;
}

const JPEG_QUALITIES = [80, 60, 40, 20] as const;

export async function downsampleImageIfNeeded(
  buffer: Buffer,
  mediaType: string,
  config: DownsampleConfig,
): Promise<DownsampleResult> {
  const detectedMediaType = detectImageFormatFromBuffer(buffer);
  const inputMediaType = detectedMediaType === 'application/octet-stream' ? mediaType : detectedMediaType;
  const originalSize = buffer.byteLength;
  const skipped = (reason: string): DownsampleResult => ({
    buffer,
    mediaType: inputMediaType,
    downsampled: false,
    originalSize,
    finalSize: originalSize,
    skippedReason: reason,
  });

  if (!config.enabled) {
    return skipped('disabled');
  }

  if (!isProcessableMediaType(inputMediaType)) {
    return skipped('unsupported-media-type');
  }

  try {
    const sharp = await loadSharp();
    const metadata = await sharp(buffer).metadata();
    const originalWidth = metadata.width;
    const originalHeight = metadata.height;
    const format = normalizeFormat(metadata.format ?? inputMediaType.split('/')[1] ?? 'png');

    if (!originalWidth || !originalHeight) {
      if (originalSize <= config.targetBytes) {
        return skipped('missing-dimensions');
      }

      const compressed = await sharp(buffer).jpeg({ quality: 80 }).toBuffer();
      return downsampledResult(compressed, 'image/jpeg', originalSize, originalWidth, originalHeight);
    }

    if (
      originalSize <= config.targetBytes &&
      originalWidth <= config.maxWidth &&
      originalHeight <= config.maxHeight
    ) {
      return {
        buffer,
        mediaType: inputMediaType,
        downsampled: false,
        originalSize,
        finalSize: originalSize,
        originalWidth,
        originalHeight,
        finalWidth: originalWidth,
        finalHeight: originalHeight,
        skippedReason: 'within-limits',
      };
    }

    const needsDimensionResize = originalWidth > config.maxWidth || originalHeight > config.maxHeight;
    const isPng = format === 'png';

    if (!needsDimensionResize && originalSize > config.targetBytes) {
      const compressed = await compressWithoutResizing(sharp, buffer, format, config.targetBytes);
      if (compressed) {
        return downsampledResult(compressed.buffer, compressed.mediaType, originalSize, originalWidth, originalHeight, originalWidth, originalHeight);
      }
    }

    const dimensions = constrainDimensions(originalWidth, originalHeight, config.maxWidth, config.maxHeight);
    const resized = await sharp(buffer)
      .resize(dimensions.width, dimensions.height, { fit: 'inside', withoutEnlargement: true })
      .toBuffer();

    if (resized.byteLength <= config.targetBytes) {
      return downsampledResult(resized, `image/${format}`, originalSize, originalWidth, originalHeight, dimensions.width, dimensions.height);
    }

    if (isPng) {
      const pngCompressed = await sharp(buffer)
        .resize(dimensions.width, dimensions.height, { fit: 'inside', withoutEnlargement: true })
        .png({ compressionLevel: 9, palette: true })
        .toBuffer();
      if (pngCompressed.byteLength <= config.targetBytes) {
        return downsampledResult(pngCompressed, 'image/png', originalSize, originalWidth, originalHeight, dimensions.width, dimensions.height);
      }
    }

    for (const quality of JPEG_QUALITIES) {
      const jpegCompressed = await sharp(buffer)
        .resize(dimensions.width, dimensions.height, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality })
        .toBuffer();
      if (jpegCompressed.byteLength <= config.targetBytes) {
        return downsampledResult(jpegCompressed, 'image/jpeg', originalSize, originalWidth, originalHeight, dimensions.width, dimensions.height);
      }
    }

    const smallerWidth = Math.min(dimensions.width, 1_000);
    const smallerHeight = Math.round((dimensions.height * smallerWidth) / Math.max(dimensions.width, 1));
    const finalBuffer = await sharp(buffer)
      .resize(smallerWidth, smallerHeight, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 20 })
      .toBuffer();

    if (finalBuffer.byteLength > config.targetBytes) {
      throw new ApiError(
        'IMAGE_READ_FAILED',
        `Unable to downsample image below ${config.targetBytes} bytes; final size is ${finalBuffer.byteLength} bytes`,
      );
    }

    return downsampledResult(finalBuffer, 'image/jpeg', originalSize, originalWidth, originalHeight, smallerWidth, smallerHeight);
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }

    if (originalSize <= config.targetBytes && !pngDimensionsExceedLimits(buffer, config)) {
      return skipped('processor-error-fallback');
    }

    throw new ApiError('IMAGE_READ_FAILED', 'Image downsampling failed', error);
  }
}

async function compressWithoutResizing(
  sharp: SharpFunction,
  buffer: Buffer,
  format: string,
  targetBytes: number,
): Promise<{ buffer: Buffer; mediaType: string } | null> {
  if (format === 'png') {
    const pngCompressed = await sharp(buffer).png({ compressionLevel: 9, palette: true }).toBuffer();
    if (pngCompressed.byteLength <= targetBytes) {
      return { buffer: pngCompressed, mediaType: 'image/png' };
    }
  }

  if (format === 'webp') {
    const webpCompressed = await sharp(buffer).webp({ quality: 80 }).toBuffer();
    if (webpCompressed.byteLength <= targetBytes) {
      return { buffer: webpCompressed, mediaType: 'image/webp' };
    }
  }

  for (const quality of JPEG_QUALITIES) {
    const jpegCompressed = await sharp(buffer).jpeg({ quality }).toBuffer();
    if (jpegCompressed.byteLength <= targetBytes) {
      return { buffer: jpegCompressed, mediaType: 'image/jpeg' };
    }
  }

  return null;
}

function downsampledResult(
  buffer: Buffer,
  mediaType: string,
  originalSize: number,
  originalWidth?: number,
  originalHeight?: number,
  finalWidth?: number,
  finalHeight?: number,
): DownsampleResult {
  return {
    buffer,
    mediaType,
    downsampled: true,
    originalSize,
    finalSize: buffer.byteLength,
    originalWidth,
    originalHeight,
    finalWidth,
    finalHeight,
  };
}

function constrainDimensions(
  originalWidth: number,
  originalHeight: number,
  maxWidth: number,
  maxHeight: number,
): { width: number; height: number } {
  let width = originalWidth;
  let height = originalHeight;

  if (width > maxWidth) {
    height = Math.round((height * maxWidth) / width);
    width = maxWidth;
  }

  if (height > maxHeight) {
    width = Math.round((width * maxHeight) / height);
    height = maxHeight;
  }

  return { width, height };
}

function normalizeFormat(format: string): string {
  return format === 'jpg' ? 'jpeg' : format;
}

function isProcessableMediaType(mediaType: string): boolean {
  return mediaType === 'image/png' || mediaType === 'image/jpeg' || mediaType === 'image/webp';
}

function pngDimensionsExceedLimits(buffer: Buffer, config: DownsampleConfig): boolean {
  return (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    (buffer.readUInt32BE(16) > config.maxWidth || buffer.readUInt32BE(20) > config.maxHeight)
  );
}

async function loadSharp(): Promise<SharpFunction> {
  const imported = (await import('sharp')) as unknown as SharpFunction | { default: SharpFunction };
  return typeof imported === 'function' ? imported : imported.default;
}

export function detectImageFormatFromBuffer(buffer: Buffer): ImageMediaType {
  if (buffer.length < 4) {
    return 'application/octet-stream';
  }

  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
    return 'image/gif';
  }

  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'image/webp';
  }

  return 'application/octet-stream';
}
