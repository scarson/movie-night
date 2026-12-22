// ABOUTME: The rows behind scripts/local-fixture.mts — four accounts in the states worth opening
// ABOUTME: (couple, partner, solo, brand new), their group, and an invented film catalog.
import { sqlQuote, titleToInsertStatement, type SeedTitle } from "./seed-lib";

/** Clear of any real TMDB id, so a fixture row can never be mistaken for a catalog one. */
const FIRST_FIXTURE_TMDB_ID = 990_000_001;
const CATALOG_SIZE = 60;

export const FIXTURE_GROUP_ID = "fixture-group";

export const FIXTURE_USERS = [
  { id: "fixture-alex", name: "Alexandra Featherstonehaugh", email: "alexandra@example.test" },
  { id: "fixture-jordan", name: "Jordan", email: "jordan@example.test" },
  { id: "fixture-sol", name: "Sol", email: "sol@example.test" },
  { id: "fixture-new", name: "Newcomer", email: "newcomer@example.test" },
] as const;

const GENRES = ["Drama", "Comedy", "Thriller", "Science Fiction", "Romance", "Horror", "Animation", "Mystery"];
const FIRST_WORDS = ["Midnight", "Paper", "Quiet", "Borrowed", "Salt", "Winter", "Hollow", "Second", "Copper", "Distant"];
const SECOND_WORDS = ["Orchard", "Signal", "Harbour", "Letters", "Meridian", "Parade"];
const PROVIDERS = ["Netflix", "HBO Max", "Hulu", "Disney Plus"];

export function fixtureCatalog(): SeedTitle[] {
  return Array.from({ length: CATALOG_SIZE }, (_, i) => ({
    tmdbId: FIRST_FIXTURE_TMDB_ID + i,
    title: `${FIRST_WORDS[i % FIRST_WORDS.length]} ${SECOND_WORDS[Math.floor(i / FIRST_WORDS.length)]}`,
    year: 1975 + (i % 50),
    genres: [GENRES[i % GENRES.length], GENRES[(i + 3) % GENRES.length]],
    synopsis: "Two people who agree on nothing are stuck with each other until morning. It helps.",
    posterPath: null,
    voteCount: 5000 - i,
    voteAverage: 7.5,
    popularity: 500 - i,
    topCast: ["A. Player", "B. Player"],
    keywords: ["fixture"],
    streaming: i % 5 === 0 ? { rent: ["Apple TV"] } : { flatrate: [PROVIDERS[i % PROVIDERS.length]] },
  }));
}

interface FixtureProfile {
  userId: string;
  comfortTitles: number[];
  watchlist: number[];
  vibes: string[];
  dealbreakers: string[];
  streamingServices: string[];
}

function profiles(): FixtureProfile[] {
  const id = (offset: number) => FIRST_FIXTURE_TMDB_ID + offset;
  return [
    {
      userId: "fixture-alex",
      comfortTitles: [id(0), id(8), id(17)],
      watchlist: [id(30)],
      vibes: ["Cozy", "Cerebral", "Slow-Burn", "Mind-Bending"],
      dealbreakers: ["Horror"],
      streamingServices: ["Netflix", "HBO Max"],
    },
    {
      userId: "fixture-jordan",
      comfortTitles: [id(2), id(9)],
      watchlist: [id(41), id(42)],
      vibes: ["Thrilling", "Funny", "Adventurous"],
      dealbreakers: ["Musical"],
      streamingServices: ["Netflix", "Hulu"],
    },
    {
      userId: "fixture-sol",
      comfortTitles: [id(4)],
      watchlist: [],
      vibes: ["Dark"],
      dealbreakers: [],
      streamingServices: [],
    },
  ];
}

/**
 * Every statement needed to put a migrated local database into the fixture
 * state. Rows the fixture owns are removed first, including the sessions its
 * people created while someone was clicking around, so it can be re-run.
 */
export function fixtureStatements(now: Date): string[] {
  const at = sqlQuote(now.toISOString());
  const userIds = FIXTURE_USERS.map((user) => sqlQuote(user.id)).join(", ");
  const ownedSessions = `SELECT id FROM movie_sessions WHERE initiated_by_user_id IN (${userIds})`;

  return [
    `DELETE FROM recommendations WHERE session_id IN (${ownedSessions});`,
    `DELETE FROM session_members WHERE session_id IN (${ownedSessions});`,
    `DELETE FROM movie_sessions WHERE initiated_by_user_id IN (${userIds});`,
    `DELETE FROM groups WHERE id IN (SELECT group_id FROM group_members WHERE user_id IN (${userIds}));`,
    `DELETE FROM group_members WHERE user_id IN (${userIds});`,
    `DELETE FROM rate_limit_log WHERE key IN (${userIds});`,
    `DELETE FROM sessions WHERE user_id IN (${userIds});`,
    `DELETE FROM profiles WHERE user_id IN (${userIds});`,
    `DELETE FROM users WHERE id IN (${userIds});`,
    ...FIXTURE_USERS.map(
      (user) =>
        `INSERT INTO users (id, google_id, email, name, avatar_url, created_at) VALUES (${sqlQuote(user.id)}, ${sqlQuote(`google-${user.id}`)}, ${sqlQuote(user.email)}, ${sqlQuote(user.name)}, NULL, ${at});`
    ),
    ...profiles().map(
      (profile) =>
        `INSERT INTO profiles (user_id, comfort_titles, watchlist, vibes, dealbreakers, streaming_services, updated_at) VALUES (${[
          profile.userId,
          JSON.stringify(profile.comfortTitles),
          JSON.stringify(profile.watchlist),
          JSON.stringify(profile.vibes),
          JSON.stringify(profile.dealbreakers),
          JSON.stringify(profile.streamingServices),
        ]
          .map(sqlQuote)
          .join(", ")}, ${at});`
    ),
    `INSERT INTO groups (id, name, invite_code, created_at) VALUES (${sqlQuote(FIXTURE_GROUP_ID)}, 'Sunday Nights on the Extremely Long Couch', 'aB3dK9mQ', ${at});`,
    `INSERT INTO group_members (id, group_id, user_id, joined_at) VALUES ('fixture-gm-1', ${sqlQuote(FIXTURE_GROUP_ID)}, 'fixture-alex', ${at}), ('fixture-gm-2', ${sqlQuote(FIXTURE_GROUP_ID)}, 'fixture-jordan', ${at});`,
    ...fixtureCatalog().map((title) => titleToInsertStatement(title, now.toISOString())),
  ];
}
