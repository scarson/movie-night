// @vitest-environment jsdom
// ABOUTME: Tests for the auth context — what a failed identity check shows on every gated
// ABOUTME: page, and what a sign-out that did not work tells the person who asked for it.
import { Suspense } from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { AuthProvider } from "@/components/auth-provider";
import { Nav } from "@/components/nav";
import { landingNotice } from "@/lib/landing-notice";

const replace = vi.fn();
let search = "";
let pathname = "/tonight";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => pathname,
}));

import Tonight from "@/app/tonight/page";
import Groups from "@/app/groups/page";
import Profile from "@/app/profile/page";
import Quick from "@/app/quick/page";
import Ritual from "@/app/ritual/page";
import Results from "@/app/results/[sessionId]/page";
import Join from "@/app/groups/join/[code]/page";
import Home from "@/app/page";

const ALICE = { userId: "u1", email: "alice@example.com", name: "Alice Chen", avatarUrl: null };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Answers each URL from `routes`; a function is called per request, so it can fail once. */
function stubApi(routes: Record<string, () => Response>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const route = routes[String(input)];
      if (!route) throw new TypeError("Failed to fetch");
      return route();
    })
  );
}

/** Stands in for the browser's own navigation, which jsdom does not implement. */
function stubLocation() {
  const location = { href: "https://app.example/tonight", pathname: "/tonight", origin: "https://app.example", search: "" };
  vi.stubGlobal("location", location);
  return location;
}

async function renderIn(page: React.ReactNode) {
  await act(async () => {
    render(
      <AuthProvider>
        <Nav />
        <Suspense fallback={null}>{page}</Suspense>
      </AuthProvider>
    );
  });
}

beforeEach(() => {
  search = "";
  pathname = "/tonight";
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("an identity check that fails", () => {
  const gated: [string, () => React.ReactNode][] = [
    ["/tonight", () => <Tonight />],
    ["/groups", () => <Groups />],
    ["/profile", () => <Profile />],
    ["/quick", () => <Quick />],
    ["/ritual", () => <Ritual />],
    ["/results", () => <Results params={Promise.resolve({ sessionId: "s1" })} />],
  ];

  it.each(gated)("keeps %s in place and offers a retry", async (_path, page) => {
    stubApi({ "/api/auth/me": () => json({ error: "Failed to fetch user" }, 500) });
    await renderIn(page());

    expect(screen.getByRole("alert").textContent).toMatch(/connection blip/i);
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
    // Nothing on screen may claim the person is signed out.
    expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
  });

  it.each(gated)("still sends a signed-out visitor to %s home", async (_path, page) => {
    stubApi({ "/api/auth/me": () => json({ error: "Unauthorized" }, 401) });
    await renderIn(page());

    expect(replace).toHaveBeenCalledWith("/");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("treats a dropped connection the same way", async () => {
    stubApi({});
    await renderIn(<Tonight />);
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows the page once a retry gets through", async () => {
    let up = false;
    stubApi({
      "/api/auth/me": () => (up ? json(ALICE) : json({ error: "nope" }, 500)),
      "/api/groups": () => json({ groups: [] }),
    });
    await renderIn(<Tonight />);

    up = true;
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Alice");
    expect(replace).not.toHaveBeenCalled();
    // The button that had focus is gone, so focus goes to the page it opened.
    expect(document.activeElement).toBe(document.getElementById("main"));
  });

  it("does not ask an invited member to sign in again", async () => {
    stubApi({ "/api/auth/me": () => json({ error: "nope" }, 500) });
    await renderIn(<Join params={Promise.resolve({ code: "AB23CDEF" })} />);

    expect(screen.queryByText(/sign in first/i)).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("signing in again after a failed attempt", () => {
  it.each(["Sign in", "Sign in with Google"])("%s still leads to the invite", async (button) => {
    const location = Object.assign(stubLocation(), {
      pathname: "/",
      search: "?error=code_exchange&returnTo=%2Fgroups%2Fjoin%2FAB23CDEF",
    });
    stubApi({ "/api/auth/me": () => json({ error: "Unauthorized" }, 401) });
    await renderIn(<Home />);

    fireEvent.click(screen.getByRole("button", { name: button }));

    expect(location.href).toBe("/api/auth/google?returnTo=%2Fgroups%2Fjoin%2FAB23CDEF");
  });
});

describe("signing out", () => {
  async function signOutFromMenu() {
    fireEvent.click(screen.getByRole("button", { name: /Alice Chen/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    });
  }

  it("leaves with a full page load", async () => {
    const location = stubLocation();
    stubApi({ "/api/auth/me": () => json(ALICE), "/api/auth/logout": () => json({ ok: true }) });
    await renderIn(null);
    await signOutFromMenu();

    expect(location.href).toBe("/");
  });

  it("says so, and stays, when the request never got through", async () => {
    const location = stubLocation();
    stubApi({ "/api/auth/me": () => json(ALICE) });
    await renderIn(null);
    await signOutFromMenu();

    expect(screen.getByRole("alert").textContent).toMatch(/couldn't sign you out/i);
    expect(location.href).toBe("https://app.example/tonight");
    // The menu item that was focused is gone, so focus goes back to its trigger.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Alice Chen/ }));
  });

  it("clears the complaint when a second attempt starts", async () => {
    stubLocation();
    stubApi({ "/api/auth/me": () => json(ALICE) });
    await renderIn(null);
    await signOutFromMenu();
    expect(screen.getByRole("alert")).toBeTruthy();

    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    await signOutFromMenu();

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves the complaint behind when they move to another page", async () => {
    stubLocation();
    stubApi({ "/api/auth/me": () => json(ALICE) });
    const { rerender } = render(
      <AuthProvider>
        <Nav />
      </AuthProvider>
    );
    await screen.findByRole("button", { name: /Alice Chen/ });
    await signOutFromMenu();
    expect(screen.getByRole("alert")).toBeTruthy();

    pathname = "/profile";
    rerender(
      <AuthProvider>
        <Nav />
      </AuthProvider>
    );

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("carries the half-finished case to the landing page, which explains it", async () => {
    const location = stubLocation();
    stubApi({
      "/api/auth/me": () => json(ALICE),
      "/api/auth/logout": () => json({ error: "Failed to end the session", kind: "session_not_ended" }, 500),
    });
    await renderIn(null);
    await signOutFromMenu();

    expect(location.href).toBe("/?error=session_not_ended");
    expect(landingNotice("session_not_ended")).toMatch(/signed out/i);
  });

  it("reports a failure beside the profile page's own button", async () => {
    stubLocation();
    stubApi({ "/api/auth/me": () => json(ALICE) });
    await renderIn(<Profile />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    });

    const account = screen.getByRole("region", { name: "Account" });
    expect(account.querySelector('[role="alert"]')?.textContent).toMatch(/couldn't sign you out/i);
  });
});
