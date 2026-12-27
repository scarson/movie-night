// @vitest-environment jsdom
// ABOUTME: Tests for QrCode — paints the drawn path into pixels and reads it back with a decoder,
// ABOUTME: so what a camera would see is checked rather than what was asked for.
import { render, screen } from "@testing-library/react";
import decodeQR from "qr/decode.js";
import { describe, expect, it } from "vitest";
import { QrCode } from "@/components/evening/qr-code";
import { contrastRatio, TOKENS } from "@/test/contrast";

const LINK = "https://movienight.scarson.io/join#K7M4PQ";

/** Rasterizes the SVG path's rectangles at four pixels a module. */
function paint(svg: Element) {
  const scale = 4;
  const size = Number(svg.getAttribute("viewBox")!.split(" ")[2]);
  const width = size * scale;
  const data = new Uint8Array(width * width * 4).fill(255);
  const dark = new Set<string>();
  for (const [, x, y, run] of svg.querySelector("path")!.getAttribute("d")!.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) {
    for (let i = 0; i < Number(run); i++) dark.add(`${Number(x) + i},${y}`);
  }
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      if (dark.has(`${Math.floor(x / scale)},${Math.floor(y / scale)}`)) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  return { size, dark, image: { width, height: width, data } };
}

describe("QrCode", () => {
  it("reads back as the link it was given", () => {
    render(<QrCode text={LINK} label="QR code" />);
    expect(decodeQR(paint(screen.getByRole("img", { name: "QR code" })).image)).toBe(LINK);
  });

  it("keeps four clear modules on every side", () => {
    render(<QrCode text={LINK} label="QR code" />);
    const { size, dark } = paint(screen.getByRole("img"));
    const places = [...dark].flatMap((place) => place.split(",").map(Number));
    expect(Math.min(...places)).toBe(4);
    expect(Math.max(...places)).toBe(size - 5);
  });

  it("is dark on light, which is the way round every scanner reads", () => {
    render(<QrCode text={LINK} label="QR code" />);
    expect(screen.getByRole("img").getAttribute("class")).toMatch(/bg-cream text-midnight/);
    expect(contrastRatio(TOKENS.midnight, TOKENS.cream)).toBeGreaterThan(15);
  });
});
