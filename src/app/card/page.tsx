// ABOUTME: Where a shared card's link lands — the other couple's film, and one tap to start a game.
// ABOUTME: Built from the link alone, so it works after the evening it came from is deleted.
import type { Metadata } from "next";
import { headers } from "next/headers";
import { requestOrigin } from "@/app/card/origin";
import { EveningCard } from "@/components/evening-card";
import { StartEvening } from "@/components/evening/start-evening";
import { cardMessage, readCard } from "@/lib/card-link";
import { guestFilmView } from "@/lib/guest-films";
import { gapSentence } from "@/lib/taste-gap";
import type { FilmView, TasteGap } from "@/types/evening";

interface CardPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The card a link names, or null when it names none the app knows. */
async function sharedCard({ searchParams }: CardPageProps): Promise<{ film: FilmView; gap: TasteGap } | null> {
  const card = readCard(await searchParams);
  const film = card && guestFilmView(card.filmId);
  return film ? { film, gap: card.gap } : null;
}

const INVITATION = "Two phones, four questions each, one film. No sign-up.";

export async function generateMetadata(props: CardPageProps): Promise<Metadata> {
  const card = await sharedCard(props);
  const title = card ? cardMessage(card.film.title) : "Your turn";
  const description = card ? `${gapSentence(card.gap)} ${INVITATION}` : INVITATION;
  const image = {
    url: "/card-preview.png",
    width: 1200,
    height: 630,
    alt: "Two beams of light crossing on a dark screen, and the words: Your turn.",
  };
  return {
    metadataBase: requestOrigin(await headers()),
    title,
    description,
    openGraph: { type: "website", siteName: "Movie Night", title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
    robots: { index: false, follow: false },
  };
}

export default async function CardPage(props: CardPageProps) {
  const card = await sharedCard(props);
  return (
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[680px] px-md pb-3xl sm:pt-2xl">
      <div className={card ? "grid items-end gap-md sm:grid-cols-2 sm:gap-2xl" : undefined}>
        {card && (
          // Narrower on a short screen, so the button below is in reach without scrolling.
          <div className="w-full max-w-[max(17rem,46dvh)] sm:max-w-none">
            <EveningCard film={card.film} gap={card.gap} />
          </div>
        )}
        <div>
          <h1
            className={`mb-md font-display font-extrabold text-balance text-warm-white sm:text-[2.5rem]/[1.15] ${
              card ? "text-xl" : "mt-2xl text-[2.5rem]/[1.15] sm:mt-0"
            }`}
          >
            What will you two watch?
          </h1>
          <StartEvening />
          <p className="mt-md max-w-[42ch] text-base/relaxed text-ash">{INVITATION}</p>
        </div>
      </div>
    </main>
  );
}
