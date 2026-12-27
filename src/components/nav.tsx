// ABOUTME: Top navigation bar — Fraunces italic wordmark plus auth area.
// ABOUTME: Signed out: amber sign-in link. Signed in: avatar/name menu (Profile, Sign out).
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/hooks/use-auth";

/** Nobody is asked to sign in before the film, so these two pages do not offer it up here. */
const GUEST_ROUTES = ["/evening", "/join"];

export function Nav() {
  const { user, loading, failed, signIn, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  // Kept with the page it happened on: the header outlives the page, and the
  // message would otherwise follow the person around the app.
  const [signOutError, setSignOutError] = useState<{ message: string; pathname: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const leave = async () => {
    setMenuOpen(false);
    // The item just pressed unmounts with the menu; if the sign-out fails, the
    // keyboard user is still on this page and needs somewhere to be.
    menuButtonRef.current?.focus();
    setSignOutError(null);
    const message = await signOut();
    if (message !== null) setSignOutError({ message, pathname });
  };

  const displayName = user?.name.trim() || "You";

  return (
    <>
      <header className="mx-auto flex h-16 w-full max-w-[680px] items-center justify-between px-md">
        <Link
          href="/"
          className="flex min-h-11 shrink-0 items-center font-display text-xl font-semibold italic text-cream"
        >
          Movie Night
        </Link>

        {loading || failed ? null : user ? (
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              ref={menuButtonRef}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
              className="flex min-h-11 items-center gap-sm rounded-control px-sm text-sm font-medium text-cream hover:text-warm-white"
            >
              {user.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- Google avatar URL; no image optimization on Workers
                <img
                  src={user.avatarUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 shrink-0 rounded-pill"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-pill bg-charcoal text-sm text-ash"
                >
                  {displayName.charAt(0)}
                </span>
              )}
              {displayName}
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full z-10 mt-xs w-44 rounded-panel border border-slate bg-charcoal py-sm"
              >
                <Link
                  href="/profile"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-11 items-center px-md text-sm text-cream hover:bg-slate/50"
                >
                  Profile
                </Link>
                <Link
                  href="/evenings"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-11 items-center px-md text-sm text-cream hover:bg-slate/50"
                >
                  Kept evenings
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void leave()}
                  className="flex min-h-11 w-full items-center px-md text-left text-sm text-cream hover:bg-slate/50"
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        ) : GUEST_ROUTES.includes(pathname) ? null : (
          <button
            type="button"
            onClick={() => signIn()}
            className="flex min-h-11 min-w-11 items-center justify-end text-sm font-medium text-amber hover:text-warm-white"
          >
            Sign in
          </button>
        )}
      </header>
      {signOutError !== null && signOutError.pathname === pathname && (
        <p role="alert" className="mx-auto w-full max-w-[680px] px-md text-sm text-ember">
          {signOutError.message}
        </p>
      )}
    </>
  );
}
