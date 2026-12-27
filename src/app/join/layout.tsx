// ABOUTME: Names the join page for 2.4.2 and keeps it out of search results — the page below is a
// ABOUTME: client component, which cannot export metadata, so both live in this server layout.
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Join an evening",
  robots: { index: false },
};

export default function JoinEveningLayout({ children }: { children: React.ReactNode }) {
  return children;
}
