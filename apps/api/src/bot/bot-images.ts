import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { WxApiError } from '@wechat-bot/wx';
import { setTimeout as delay } from 'node:timers/promises';
import sharp from 'sharp';
import { WxService } from '../wx/wx.service';

const maxBytes = 8 * 1024 * 1024;
type ImageMime = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

export interface BotImage {
  type: 'image';
  mimeType: ImageMime;
  data: string;
}

export class BotImageError extends Error {
  constructor(
    readonly reason:
      'image_too_large' | 'image_format_unsupported' | 'image_unavailable',
  ) {
    super(reason);
  }
}

function format(buffer: Buffer): ImageMime {
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return 'image/png';
  if (
    buffer.length >= 4 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  )
    return 'image/jpeg';
  if (
    buffer.length >= 13 &&
    ['GIF87a', 'GIF89a'].includes(buffer.toString('ascii', 0, 6))
  )
    return 'image/gif';
  if (
    buffer.length >= 16 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  throw new BotImageError('image_format_unsupported');
}

async function imageBytes(
  response: Response,
  signal: AbortSignal,
): Promise<BotImage> {
  const reader = response.body?.getReader();
  if (!reader) throw new BotImageError('image_unavailable');
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    signal.throwIfAborted();
    if (Number(response.headers.get('content-length')) > maxBytes)
      throw new BotImageError('image_too_large');
    const chunks: Buffer[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new BotImageError('image_too_large');
      chunks.push(Buffer.from(value));
    }
    const bytes = Buffer.concat(chunks, size);
    format(bytes);
    let decoded: Buffer;
    try {
      // Decode locally to reject truncated files and send a clean, metadata-free
      // raster. Some valid WeChat containers/variants are rejected upstream.
      decoded = await sharp(bytes, {
        limitInputPixels: 24_000_000,
        failOn: 'warning',
      })
        .rotate()
        .resize({
          width: 2560,
          height: 2560,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
        .toBuffer();
    } catch {
      throw new BotImageError('image_format_unsupported');
    }
    signal.throwIfAborted();
    if (decoded.length > maxBytes) throw new BotImageError('image_too_large');
    return {
      type: 'image',
      mimeType: 'image/jpeg',
      data: decoded.toString('base64'),
    };
  } finally {
    signal.removeEventListener('abort', cancel);
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function record(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

@Injectable()
export class BotImages implements OnModuleDestroy {
  private readonly shutdown = new AbortController();
  constructor(private readonly wx: WxService) {}

  onModuleDestroy() {
    this.shutdown.abort();
  }

  async read(
    account: string,
    messageId: string,
    source: 'message' | 'quote',
  ): Promise<BotImage> {
    const signal = AbortSignal.any([
      this.shutdown.signal,
      AbortSignal.timeout(12_000),
    ]);
    const api = this.wx.api.media;
    const path = { a: account, id: messageId };
    const cached = () =>
      api.getMessageImage({
        path,
        query: { mediaQuery: { quality: 'best' } },
        timeoutMs: 3500,
        signal,
      });
    try {
      return await imageBytes(await cached(), signal);
    } catch (error) {
      if (
        !(error instanceof WxApiError) ||
        (![404, 409].includes(error.status) &&
          !(source === 'quote' && [400, 415, 422].includes(error.status)))
      )
        throw error;
    }
    // For an embedded quote, the parent reply ID is the media source.
    const reply = record(
      await api.startMediaTransfer({
        path,
        body: { messageId, quality: source === 'quote' ? 'best' : 'standard' },
        timeoutMs: 3500,
        signal,
      }),
    );
    const submitted = record(reply?.job) ?? reply;
    const jobId = submitted?.id;
    if (typeof jobId !== 'string' || !jobId || submitted.accountId !== account)
      throw new BotImageError('image_unavailable');
    let job = submitted;
    while (job.state === 'queued' || job.state === 'running') {
      await delay(500, undefined, { signal });
      job = await api.getMediaJob({
        path: { a: account, id: jobId },
        timeoutMs: 3500,
        signal,
      });
      if (job.accountId !== account || job.id !== jobId)
        throw new BotImageError('image_unavailable');
    }
    if (job.state !== 'available') throw new BotImageError('image_unavailable');
    if (typeof job.assetId !== 'string' || !job.assetId) {
      return imageBytes(await cached(), signal);
    }
    const details = record(
      await api.getMediaAsset({
        path: { a: account, id: job.assetId },
        signal,
        timeoutMs: 3500,
      }),
    );
    const asset = record(details?.asset) ?? details;
    if (
      asset?.accountId !== account ||
      asset.messageId !== messageId ||
      asset.id !== job.assetId ||
      asset.kind !== 'image'
    )
      throw new BotImageError('image_unavailable');
    if (typeof asset.byteLength === 'number' && asset.byteLength > maxBytes)
      throw new BotImageError('image_too_large');
    return imageBytes(
      await api.getMediaContent({
        path: { a: account, id: asset.id },
        signal,
        timeoutMs: 3500,
      }),
      signal,
    );
  }
}
