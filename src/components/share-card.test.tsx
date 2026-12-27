// @vitest-environment jsdom
// ABOUTME: Tests for sending the card — what the phone's share sheet is handed, and each step down
// ABOUTME: from picture and link, to link alone, to a copied link, to a link to copy by hand.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { EveningResult } from "@/types/evening";

// The picture needs a real canvas; card-image.test.ts covers how it is drawn.
const cardImage = vi.hoisted(() => vi.fn<(contents: unknown) => Promise<Blob | null>>());
vi.mock("@/lib/card-image", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/card-image")>()),
  cardImage,
}));

import { ShareCard } from "@/components/share-card";

const RESULT: EveningResult = {
  film: {
    id: "Q3521099",
    title: "The Grand Budapest Hotel",
    year: 2014,
    minutes: 100,
    genres: ["comedy"],
    directors: ["Wes Anderson"],
    reason: "A comedy that is over in 100 minutes.",
  },
  alternatives: [],
  gap: "mood",
};
const LINK = `${location.origin}/card?film=Q3521099&gap=mood`;
const TEXT = "We're watching The Grand Budapest Hotel tonight. Your turn.";

const aborted = () => new DOMException("Share canceled", "AbortError");
const refused = () => new DOMException("Not allowed", "NotAllowedError");

/** Gives this browser some of the sharing features, and takes away the rest. */
function browserWith(features: { share?: unknown; canShare?: unknown; clipboard?: unknown }) {
  for (const name of ["share", "canShare", "clipboard"] as const) {
    Object.defineProperty(navigator, name, { configurable: true, value: features[name] });
  }
}

async function renderReady() {
  const view = render(<ShareCard result={RESULT} />);
  await act(async () => {});
  return view;
}

const send = () => fireEvent.click(screen.getByRole("button", { name: "Send the card" }));
const status = () => screen.getByRole("status").textContent;
const field = () => screen.queryByRole<HTMLTextAreaElement>("textbox", { name: "Link to the card" });

beforeEach(() => {
  cardImage.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
});

afterEach(() => {
  for (const name of ["share", "canShare", "clipboard"]) Reflect.deleteProperty(navigator, name);
  cardImage.mockReset();
});

describe("ShareCard", () => {
  it("shows the card that will be sent", async () => {
    await renderReady();
    expect(screen.getByText("The Grand Budapest Hotel")).toBeTruthy();
    expect(screen.getByText("Your turn.")).toBeTruthy();
  });

  it("draws the picture before the tap, with this site's address on it", async () => {
    await renderReady();
    expect(cardImage).toHaveBeenCalledExactlyOnceWith({
      film: RESULT.film,
      gap: "mood",
      address: location.host,
    });
  });

  it("hands over the picture, with the link in the words so an app that takes both keeps it", async () => {
    const share = vi.fn(async () => {});
    browserWith({ share, canShare: () => true });
    await renderReady();
    send();
    // Called within the tap itself: a phone refuses a share that comes later.
    expect(share).toHaveBeenCalledTimes(1);
    const [data] = share.mock.calls[0] as unknown as [ShareData];
    expect(data.text).toBe(`${TEXT} ${LINK}`);
    expect(data.files).toHaveLength(1);
    expect(data.files![0].name).toBe("movie-night.png");
    expect(data.files![0].type).toBe("image/png");
    await waitFor(() => expect(status()).toBe("Card shared."));
  });

  it("shares the link alone when the phone does not take pictures", async () => {
    const share = vi.fn(async () => {});
    browserWith({ share, canShare: () => false });
    await renderReady();
    send();
    expect(share).toHaveBeenCalledExactlyOnceWith({ text: TEXT, url: LINK });
    await waitFor(() => expect(status()).toBe("Card shared."));
  });

  it.each([
    ["is not ready yet", () => new Promise<null>(() => {})],
    ["could not be drawn", async () => null],
    ["failed to draw", async () => Promise.reject(new Error("canvas"))],
  ])("shares the link at once when the picture %s", async (_what, draw) => {
    cardImage.mockImplementation(draw);
    const share = vi.fn(async () => {});
    browserWith({ share, canShare: () => true });
    await renderReady();
    send();
    expect(share).toHaveBeenCalledExactlyOnceWith({ text: TEXT, url: LINK });
    await waitFor(() => expect(status()).toBe("Card shared."));
  });

  it("tries again without the picture when sharing it is refused", async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>().mockRejectedValueOnce(refused()).mockResolvedValue();
    browserWith({ share, canShare: () => true });
    await renderReady();
    send();
    await waitFor(() => expect(status()).toBe("Card shared."));
    expect(share).toHaveBeenLastCalledWith({ text: TEXT, url: LINK });
  });

  it("says nothing when the person closes the share sheet", async () => {
    const share = vi.fn(async () => Promise.reject(aborted()));
    const writeText = vi.fn(async () => {});
    browserWith({ share, canShare: () => true, clipboard: { writeText } });
    await renderReady();
    send();
    await act(async () => {});
    expect(share).toHaveBeenCalledTimes(1);
    expect(writeText).not.toHaveBeenCalled();
    expect(status()).toBe("");
    expect(field()).toBeNull();
  });

  it("can be used again after the share sheet is closed", async () => {
    const share = vi.fn<() => Promise<void>>().mockRejectedValueOnce(aborted()).mockResolvedValue();
    browserWith({ share });
    await renderReady();
    send();
    await act(async () => {});
    send();
    await waitFor(() => expect(status()).toBe("Card shared."));
  });

  it("ignores a second tap while the share sheet is open", async () => {
    const share = vi.fn(() => new Promise<void>(() => {}));
    browserWith({ share });
    await renderReady();
    send();
    send();
    expect(share).toHaveBeenCalledTimes(1);
  });

  it("copies the link where there is no share sheet, and says so", async () => {
    const writeText = vi.fn(async () => {});
    browserWith({ clipboard: { writeText } });
    await renderReady();
    send();
    await waitFor(() => expect(status()).toBe("Link copied. Paste it to another couple."));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(LINK);
    expect(field()).toBeNull();
  });

  it("copies the link when every way of sharing is refused", async () => {
    const writeText = vi.fn(async () => {});
    browserWith({ share: async () => Promise.reject(refused()), canShare: () => true, clipboard: { writeText } });
    await renderReady();
    send();
    await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(LINK));
  });

  it.each([
    ["has no clipboard, as on a plain-HTTP page", undefined],
    ["refuses the clipboard", { writeText: async () => Promise.reject(refused()) }],
  ])("shows the link, selected, when the browser %s", async (_what, clipboard) => {
    browserWith({ clipboard });
    await renderReady();
    send();
    await waitFor(() => expect(field()).not.toBeNull());
    const link = field()!;
    expect(link.value).toBe(LINK);
    expect(link.readOnly).toBe(true);
    expect(document.activeElement).toBe(link);
    expect(link.value.slice(link.selectionStart, link.selectionEnd)).toBe(LINK);
    expect(status()).toBe("Copy this link and send it to another couple.");
  });

  it("offers the link by itself, for an app that drops it from a shared picture", async () => {
    const share = vi.fn(async () => {});
    const writeText = vi.fn(async () => {});
    browserWith({ share, clipboard: { writeText } });
    await renderReady();
    fireEvent.click(screen.getByRole("button", { name: "Copy the link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(LINK));
    expect(share).not.toHaveBeenCalled();
  });

  it("draws nothing into a screen that has gone", async () => {
    let finish: (png: Blob) => void = () => {};
    cardImage.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const { unmount } = render(<ShareCard result={RESULT} />);
    unmount();
    await act(async () => finish(new Blob(["png"])));
  });
});
