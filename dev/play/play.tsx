// ABOUTME: The play page: two phones side by side running the app's own screens and evening rules, with
// ABOUTME: the card's two versions above them. Nothing on it reaches a server.

import { useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import Link from "next/link";
import Home from "@/app/page";
import { AuthContext, type AuthState } from "@/components/auth-provider";
import { EveningCard } from "@/components/evening-card";
import { Evening } from "@/components/evening/evening";
import { JoinScreen } from "@/components/evening/join-screen";
import { Nav } from "@/components/nav";
import { guestFilmView } from "@/lib/guest-films";
import type { EveningView } from "@/types/evening";
import guestEvenings from "../../migrations/0006_guest_evenings.sql?raw";
import initialSchema from "../../migrations/0001_initial_schema.sql?raw";
import { createBrowserD1, type SqlJs } from "./browser-d1";
import { AddressContext } from "./next-navigation";
import { PhoneContext } from "./phone-context";
import { PlayPhone } from "./play-phone";
import { StartEvening } from "./start-evening";
import "./play.css";

const EXAMPLE_FILM = "Q184843";

function Screen({ phone }: { phone: PlayPhone }) {
  const { url, user } = useSyncExternalStore(phone.subscribe, phone.getState);
  switch (url.pathname) {
    case "/":
      return <Home />;
    case "/join":
      return (
        <main>
          <JoinScreen
            key={url.hash}
            client={phone.client}
            arrivedWith={url.hash.slice(1) || null}
            onJoined={() => phone.visit("/evening")}
          >
            <StartEvening secondary label="Start your own" />
          </JoinScreen>
        </main>
      );
    case "/evening":
      return (
        <main>
          <Evening
            sharesPage
            client={phone.client}
            account={user === null ? "signed-out" : "signed-in"}
            keepOnArrival={url.searchParams.get("keep") === "1"}
            onSignIn={() => void phone.signIn("/evening?keep=1")}
            onUseAccount={() => phone.visit("/tonight")}
            onLeave={() => phone.visit("/")}
          />
        </main>
      );
    default:
      return (
        <main className="px-md py-2xl">
          <p className="text-xl text-cream">The signed-in app opens here. It isn&apos;t part of this page.</p>
          <Link href="/" className="mt-md inline-flex min-h-11 items-center text-amber underline">
            Back to the start
          </Link>
        </main>
      );
  }
}

function Phone({ phone, children }: { phone: PlayPhone; children?: React.ReactNode }) {
  const { url, user, offline, loads, taps, filmAt, replies } = useSyncExternalStore(phone.subscribe, phone.getState);
  const auth: AuthState = {
    user,
    loading: false,
    failed: false,
    retry: () => {},
    signIn: () => phone.visit("/tonight"),
    signOut: async () => null,
  };

  const onClickCapture = (event: React.MouseEvent) => {
    const control = (event.target as Element).closest("a, button");
    if (control === null) return;
    phone.countTap();
    const href = control.getAttribute("href");
    if (href?.startsWith("/")) {
      event.preventDefault();
      phone.visit(href);
    }
  };

  return (
    <section aria-label={`Phone ${phone.name}`} className="phone">
      <div className="phone-head">
        <h3>Phone {phone.name}</h3>
        <p>
          {taps} {taps === 1 ? "tap" : "taps"}
          {filmAt === null ? "" : " to the film"}
        </p>
      </div>
      <div className="phone-screen" onClickCapture={onClickCapture}>
        <PhoneContext value={phone}>
          <AddressContext value={{ url, visit: phone.visit }}>
            <AuthContext value={auth}>
              <Nav />
              <Screen key={`${loads} ${url.pathname}`} phone={phone} />
            </AuthContext>
          </AddressContext>
        </PhoneContext>
      </div>
      <div className="phone-tools">
        {children}
        <button type="button" onClick={phone.reload}>
          Reload
        </button>
        <button type="button" aria-pressed={offline} onClick={() => phone.setOffline(!offline)}>
          {offline ? "Offline: reconnect" : "Go offline"}
        </button>
      </div>
      <details>
        <summary>Every reply this phone was sent ({replies.length})</summary>
        <ol>
          {replies.map((reply, index) => (
            <li key={index}>
              <code>{reply}</code>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}

/** The code on phone A's screen, taken from the last thing the app told it. */
function openCode(phone: PlayPhone): string | null {
  const last = phone.getState().replies.at(-1);
  const view = last === undefined ? null : (JSON.parse(last) as EveningView);
  return view?.stage === "inviting" ? view.code : null;
}

function Phones({ db }: { db: D1Database }) {
  const [[a, b], setPhones] = useState(() => [new PlayPhone("A", db), new PlayPhone("B", db)]);
  const [scannedAt, setScannedAt] = useState<number | null>(null);
  const first = useSyncExternalStore(a.subscribe, a.getState);
  const second = useSyncExternalStore(b.subscribe, b.getState);
  const code = openCode(a);
  const bothAt = first.filmAt !== null && second.filmAt !== null ? Math.max(first.filmAt, second.filmAt) : null;

  const again = () => {
    setPhones([new PlayPhone("A", db), new PlayPhone("B", db)]);
    setScannedAt(null);
  };

  return (
    <>
      <p role="status" className="result">
        {bothAt !== null && scannedAt !== null
          ? `Film on both phones ${((bothAt - scannedAt) / 1000).toFixed(1)} seconds after the scan, in ${first.taps + second.taps} taps.`
          : code !== null
            ? "Now scan it with phone B."
            : "Start on phone A."}
      </p>
      <div className="phones">
        <Phone key={`A${a.name}`} phone={a}>
          <button type="button" onClick={again}>
            New pair
          </button>
        </Phone>
        <Phone phone={b}>
          <button
            type="button"
            className="scan"
            disabled={code === null}
            onClick={() => {
              setScannedAt(performance.now());
              b.visit(`/join#${code}`);
            }}
          >
            Scan phone A
          </button>
        </Phone>
      </div>
    </>
  );
}

function Cards() {
  const film = guestFilmView(EXAMPLE_FILM);
  if (film === null) return null;
  return (
    <div className="cards">
      <figure>
        <EveningCard film={film} gap="mood" />
        <figcaption>Without a number. This is the version in the branch.</figcaption>
      </figure>
      <figure>
        <EveningCard film={film} gap="mood" apart={2} />
        <figcaption>With a number.</figcaption>
      </figure>
    </div>
  );
}

function Play() {
  const [db, setDb] = useState<D1Database | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const load = (window as unknown as { initSqlJs?: () => Promise<SqlJs> }).initSqlJs;
    if (load === undefined) {
      queueMicrotask(() => setFailed(true));
      return;
    }
    load().then(
      (sqlJs) => setDb(createBrowserD1(sqlJs, [initialSchema, guestEvenings])),
      () => setFailed(true)
    );
  }, []);
  if (failed) return <p role="alert">The phones need a file from cdnjs.cloudflare.com that did not load. Reload to try again.</p>;
  return db === null ? <p>Setting up the phones…</p> : <Phones db={db} />;
}

createRoot(document.getElementById("cards")!).render(<Cards />);
createRoot(document.getElementById("phones")!).render(<Play />);
