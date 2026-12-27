// ABOUTME: The films a guest evening can end on, and what a screen is given for one of them.
// ABOUTME: Server only: a client component that imported this would ship the whole list to the browser.

import guestFilms from "@/config/guest-films.json";
import { filmReason } from "@/lib/film-reason";
import type { FilmView, GuestFilm } from "@/types/evening";

export const GUEST_FILMS: readonly GuestFilm[] = guestFilms;

const FILMS_BY_ID = new Map(GUEST_FILMS.map((film) => [film.id, film]));

/** What a screen shows of a film, or null for an id that is not on the list. */
export function guestFilmView(id: string): FilmView | null {
  const film = FILMS_BY_ID.get(id);
  if (!film) return null;
  const { title, year, minutes, genres, directors } = film;
  return { id, title, year, minutes, genres, directors, reason: filmReason(film) };
}
