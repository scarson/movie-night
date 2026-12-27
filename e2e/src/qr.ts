// ABOUTME: Reads a QR code the way a phone camera does: from the pixels on the other phone's screen.
// ABOUTME: Uses a decoder unrelated to the library the app draws with, so a shared bug cannot hide.
import jsQRModule from "jsqr";
import { PNG } from "pngjs";
import type { Page } from "playwright";

const decode = (jsQRModule as unknown as { default?: typeof jsQRModule }).default ?? jsQRModule;

export function decodeQr(png: Buffer): string | null {
  const image = PNG.sync.read(png);
  const pixels = new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, image.data.length);
  return (decode as unknown as (d: Uint8ClampedArray, w: number, h: number) => { data: string } | null)(pixels, image.width, image.height)?.data ?? null;
}

/** Photographs the whole screen, not the element, so a code cut off by the screen edge fails as it would in life. */
export async function scanFrom(page: Page): Promise<string | null> {
  return decodeQr(await page.screenshot());
}
