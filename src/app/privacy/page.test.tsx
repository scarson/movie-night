// @vitest-environment jsdom
// ABOUTME: Tests for the privacy policy page — required disclosures are present.
// ABOUTME: Static content; asserts the design-doc privacy principles appear in the page.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import PrivacyPage from "@/app/privacy/page";

describe("PrivacyPage", () => {
  it("discloses Anthropic processing with the no-training note", () => {
    render(<PrivacyPage />);
    const disclosure = screen.getByText(/not used to train their models/i);
    expect(disclosure.textContent).toMatch(/Anthropic/);
  });

  it("covers deletion as anonymization of shared records", () => {
    render(<PrivacyPage />);
    expect(screen.getByText(/\[deleted user\]/)).toBeDefined();
  });

  it("lists the contact address", () => {
    render(<PrivacyPage />);
    expect(screen.getByText(/samuel\.carson@gmail\.com/)).toBeDefined();
  });

  /** The list item whose bold lead is `lead`. */
  function item(lead: string): string {
    const strong = screen.getAllByText(lead).find((el) => el.tagName === "STRONG")!;
    return strong.closest("li")!.textContent ?? "";
  }

  it("says who sees a name and avatar, not that they only sign you in", () => {
    render(<PrivacyPage />);
    expect(item("Google account basics")).toMatch(/shown to people in your groups/i);
    expect(item("Google account basics")).not.toMatch(/avatar, used only/i);
  });

  it("names everything a match sends to Anthropic", () => {
    render(<PrivacyPage />);
    for (const sent of [/names/, /taste profiles/, /mood/, /rough-day/, /feedback/]) {
      expect(item("Anthropic")).toMatch(sent);
    }
  });

  it("admits what reaches TMDB: search words, and the browser that loads its posters", () => {
    render(<PrivacyPage />);
    expect(item("TMDB")).toMatch(/words you typed are usually sent/i);
    expect(item("TMDB")).not.toMatch(/something we don't have/i);
    expect(item("TMDB")).toMatch(/IP address/);
    expect(document.body.textContent).not.toMatch(/no user data/i);
  });

  it("discloses the host and what its request logs hold, and for how long", () => {
    render(<PrivacyPage />);
    expect(item("Cloudflare")).toMatch(/words you search for/i);
    expect(item("Cloudflare")).toMatch(/invite codes/i);
    expect(item("Cloudflare")).toMatch(/seven days/i);
  });

  it("says what survives deletion instead of claiming everything goes", () => {
    render(<PrivacyPage />);
    const section = screen.getByRole("heading", { name: /deleting your account/i }).closest("section")!;
    expect(section.textContent).not.toMatch(/all of your personal data/i);
    expect(section.textContent).toMatch(/evenings you ran with .Just me tonight./i);
    expect(section.textContent).toMatch(/even if you were the only one in it/i);
    expect(section.textContent).toMatch(/feedback typed on the picks is erased from all of them/i);
  });

  it("marks the contact link by more than its color", () => {
    render(<PrivacyPage />);
    const classes = screen.getByRole("link", { name: /samuel\.carson/ }).className.split(" ");
    expect(classes).toContain("underline");
  });
});
