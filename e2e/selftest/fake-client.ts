// ABOUTME: The page script of the stand-in app, kept as text because it runs only in the browser.
// ABOUTME: It polls for state, queues answers while there is no signal, and draws one screen at a time.

export const CLIENT = String.raw`
const defects = __DEFECTS__;
const has = (d) => defects.includes(d);
const main = document.querySelector("main");
const holder = document.querySelector("[data-evening]");
let code = holder && holder.dataset.evening;
let state = null, mine = 0, queue = [], drawn = "", rough = false, closed = false, readyToAnswer = !has("extra-taps");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");
const call = (path, body) => fetch(path + (code ? "?code=" + encodeURIComponent(code) : ""), { method: body ? "POST" : "GET", body: body && JSON.stringify(body) });

function draw(key, html) {
  if (key === drawn) return;
  drawn = key;
  main.innerHTML = html;
  const h = main.querySelector("h1");
  if (h) { h.tabIndex = -1; h.focus(); }
}

function show() {
  if (!state || closed) return;
  const leave = '<button data-do="leave">Leave this evening</button>';
  if (state.ended) { closed = true; return draw("ended", '<h1>This evening has ended</h1><button data-do="start">Start a new evening</button>'); }
  if (state.ranOut) { closed = true; return draw("ranout", '<h1>That code has run out</h1><button data-do="start">Start again</button>'); }
  if (state.film) {
    const wait = state.film.revealAt - Date.now();
    if (wait > 0) setTimeout(show, wait);
    else {
      const f = state.film;
      closed = true;
      if (has("console")) console.log("partner said", JSON.stringify(state.partner));
      draw("film", "<h1>" + esc(f.title) + "</h1><p>" + esc(f.reason) + "</p><h2>Or, if you've seen it</h2><ul>" + f.alternatives.map((a) => "<li><h3>" + esc(a) + "</h3></li>").join("") +
        '</ul><section aria-label="Send it to another couple"><p>We are watching ' + esc(f.title) + '</p><button data-do="share-card">Send the card</button><button data-do="copy-card">Copy the link</button></section><a class="b" href="/api/auth/google?returnTo=' + encodeURIComponent("/e/" + code + "?keep=1") + '">Keep this evening</a>' + (has("poster") ? '<img alt="" src="https://image.tmdb.org/t/p/w500/x.jpg">' : ""));
      return;
    }
  }
  const at = has("loses-answers") ? mine : Math.max(mine, state.mine);
  const q = state.questions[at];
  const host = !state.otherIsHere;
  const invite = host ? '<img role="img" alt="QR code that opens this evening on the other phone" src="/api/qr?code=' + code + '" width="220" height="220"><p>Code: ' + esc(code) + '</p><button data-do="copy-invite">Copy link</button>' : "";
  if (host) return draw("invite", "<h1>Ask them to scan this</h1>" + invite + leave);
  if (!readyToAnswer) return draw("intro", '<h1>Four quick questions</h1><button data-do="ready">Continue</button>');
  if (q) {
    return draw("q" + at, "<h1>" + esc(q.text) + '</h1><div role="group" aria-label="' + esc(q.text) + '">' + Object.entries(q.options).map(([v, l]) => '<button data-q="' + q.id + '" data-v="' + v + '">' + esc(l) + "</button>").join("") + "</div>" +
      (at === 0 ? '<button role="switch" aria-checked="' + rough + '" data-do="rough">I had a rough day</button>' : "") + (has("sign-in-early") ? '<a class="b" href="/api/auth/google">Sign in with Google</a>' : "") + leave);
  }
  draw("wait", '<h1>Your part is done</h1><p role="status" class="dots">Waiting: the other person is still answering</p>' + leave);
}

async function flush() {
  while (queue.length) {
    const r = await call("/api/answer", queue[0]);
    queue.shift();
    state = await r.json();
  }
}
async function poll() {
  try {
    await flush();
    const r = await call("/api/state");
    if (r.ok) state = await r.json(); else return refuse((await r.json()).why);
  } catch {}
  show();
  if (!closed) setTimeout(poll, 250);
}
function refuse(why) {
  closed = true;
  const words = { full: "This evening already has two people", expired: "That code has expired", unknown: "We could not find that evening: not a code we know" };
  draw("closed", "<h1>" + words[why] + '</h1><button data-do="start">Start your own evening</button>');
}
async function enter() {
  const r = await call("/api/join", {});
  if (!r.ok) return refuse((await r.json()).why);
  state = await r.json();
  mine = has("loses-answers") ? 0 : state.mine;
  if (has("loses-answers")) state.mine = 0;
  if (new URLSearchParams(location.search).has("keep")) await call("/api/keep", {});
  show();
  poll();
}
const actions = {
  start: async () => { if (actions.busy) return; actions.busy = true; const r = await fetch("/api/start", { method: "POST" }); location.href = "/e/" + (await r.json()).code; },
  ready: () => { readyToAnswer = true; show(); },
  rough: (b) => { rough = !rough; b.setAttribute("aria-checked", rough); },
  leave: async () => { await call("/api/leave", {}); state = { ended: true }; show(); },
  "copy-card": () => navigator.clipboard.writeText(location.origin + state.film.card),
  "share-card": () => navigator.share ? navigator.share({ url: location.origin + state.film.card }) : actions["copy-card"](),
  copy: () => navigator.clipboard.writeText(location.href),
  "copy-invite": () => navigator.clipboard.writeText(location.origin + "/e/" + code),
  share: () => navigator.share ? navigator.share({ title: document.title, url: location.href }) : actions.copy(),
  "ask-delete": () => { main.innerHTML = '<h1>Delete account</h1><label>Type delete to confirm <input></label><button data-do="delete">Delete my account</button>'; },
  delete: async () => { await fetch("/api/delete", { method: "POST", body: "{}" }); location.href = "/"; },
};
document.addEventListener("click", (event) => {
  const b = event.target.closest("button");
  if (!b) return;
  // A second tap of a double tap must not land on whatever took the first one's place.
  if (!has("double-tap") && event.detail && Date.now() - (window.lastAnswer || 0) < 350) return;
  if (b.dataset.q) {
    if (b.dataset.used) return;
    window.lastAnswer = Date.now();
    b.dataset.used = "1";
    queue.push({ question: b.dataset.q, choice: b.dataset.v, rough });
    mine = (has("loses-answers") ? mine : Math.max(mine, state.mine)) + 1;
    flush().catch(() => {});
    show();
  } else if (actions[b.dataset.do]) actions[b.dataset.do](b);
});
const form = document.querySelector("form");
if (form) form.addEventListener("submit", async (event) => {
  event.preventDefault();
  code = new FormData(form).get("code").trim().toUpperCase();
  const r = await call("/api/join", {});
  if (r.ok) location.href = "/e/" + code;
  else form.querySelector("[role=alert]").textContent = { full: "That evening already has two people", expired: "That code has expired. Start a new evening.", unknown: "That is not a code we know. Check it and try again." }[(await r.json()).why];
});
if (code && holder) enter();
`;
