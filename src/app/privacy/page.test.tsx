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

  describe("evenings on two phones", () => {
    it("says what is stored without an account, and why", () => {
      render(<PrivacyPage />);
      expect(item("What we store")).toMatch(/answers to four questions/i);
      expect(item("What we store")).toMatch(/both phones can show the same result/i);
      expect(item("What we store")).toMatch(/no name or email address/i);
    });

    it("says when answers go, who never sees them, and what still hints at them", () => {
      render(<PrivacyPage />);
      expect(item("Your answers")).toMatch(/never shown to the other person/i);
      expect(item("Your answers")).toMatch(/erased in the same step that saves the film/i);
      expect(item("Your answers")).toMatch(/made from both sets of answers, so they can hint/i);
    });

    it("admits that the database's history outlasts an erasure", () => {
      render(<PrivacyPage />);
      expect(item("Cloudflare")).toMatch(/history of the database for 30 days/i);
      expect(item("Cloudflare")).toMatch(/erased or deleted/i);
    });

    it("names the cookie's purpose and life, and the evening's", () => {
      render(<PrivacyPage />);
      expect(item("On your phone")).toMatch(/one cookie .* lasts 24 hours/i);
      expect(item("On your phone")).toMatch(/browser also holds the answers you have tapped/i);
      expect(item("How long it lasts")).toMatch(/after 24 hours neither phone can open/i);
      expect(item("How long it lasts")).toMatch(/every hour/i);
      expect(item("How long it lasts")).toMatch(/unless one of you has kept it/i);
    });

    it("says what keeping one saves, and what deleting the account does to it", () => {
      render(<PrivacyPage />);
      expect(item("Keeping an evening")).toMatch(/saved to your account/i);
      const section = screen.getByRole("heading", { name: /deleting your account/i }).closest("section")!;
      expect(section.textContent).toMatch(/if the other person kept the evening too, it stays in their account/i);
      expect(section.textContent).toMatch(/until its 24 hours are up/i);
    });

    it("says who is not involved, and what a shared link gives away", () => {
      render(<PrivacyPage />);
      expect(item("Choosing the film")).toMatch(/no AI company/i);
      expect(item("Choosing the film")).toMatch(/do not contact TMDB or send it anything/i);
      expect(item("Sharing a card")).toMatch(/link contains the film and the line about taste/i);
    });

    it("says what Cloudflare sees of a visitor, and what is never in an address", () => {
      render(<PrivacyPage />);
      expect(item("Cloudflare")).toMatch(/can also hold your IP address/i);
      expect(item("Cloudflare")).toMatch(/counts requests by IP address to limit abuse/i);
      expect(item("Cloudflare")).toMatch(/joins two phones and the answers.* are never part of an address/i);
    });
  });
});
