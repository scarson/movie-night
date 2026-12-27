# Privacy page: draft wording for evenings on two phones

**Status: draft.** The wording is on the branch in `src/app/privacy/page.tsx`. Sam approves it before release.
Each sentence was checked against the code and `dev/research/2026-12-27-guest-evening-cloudflare-facts.md`
(Cloudflare limits, logs and prices). The 30-day database history was checked in Cloudflare's
[D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) page on 2026-12-27.

## New section: "Evenings on two phones"

> Two people can choose a film on their own phones without an account. This is what happens to that evening.
>
> - **What we store** — each person's answers to four questions, the short code that joins the two phones, and
>   the times things happened. Then the film, the alternatives, and one line about where your tastes differ. We
>   keep these so both phones can show the same result. There is no name or email address with them.
> - **Your answers** — never shown to the other person, who can only see whether you have finished. They are
>   erased in the same step that saves the film. If someone leaves before there is a film, they are erased then.
>   The film and the line about taste are made from both sets of answers, so they can hint at what each of you
>   said.
> - **On your phone** — one cookie tells the app which evening your phone is in, and it lasts 24 hours. So that a
>   reload does not lose your place, your browser also holds the answers you have tapped until the app has them
>   all, the code while you are joining, and the time the evening ends.
> - **How long it lasts** — after 24 hours neither phone can open the evening. A job that runs every hour then
>   deletes it, with any answers still in it, unless one of you has kept it.
> - **Keeping an evening** — if you sign in and keep one, its date, the film, the alternatives, and the line
>   about taste are saved to your account until you delete your account.
> - **Choosing the film** — the app does this itself, from its own list of films. No AI company is involved.
>   These evenings do not contact TMDB or send it anything.
> - **Sharing a card** — the link contains the film and the line about taste. Anyone who has the link can see
>   both.

## "Where your data goes": the Cloudflare entry, whole

> **Cloudflare** — hosts the app and its database, so every request passes through it. Its logs keep the address
> of each page and request for seven days, and that can include words you search for, group invite codes, and the
> film on a shared card. They can also hold your IP address. The code that joins two phones and the answers you
> give there are never part of an address. For evenings on two phones, Cloudflare also counts requests by IP
> address to limit abuse; we don't save those addresses in our database. Cloudflare keeps a history of the
> database for 30 days so it can be restored, so anything erased or deleted can stay in that history until then.

## "Deleting your account": new second paragraph

> Evenings you kept from two phones leave your account, and the phone you kept them on can no longer open them.
> If the other person kept the evening too, it stays in their account. If they didn't, their phone can open it
> until its 24 hours are up, and then it is deleted.

The explanation beside the delete button on the profile page gained one sentence:

> Evenings you kept from two phones leave your account, which doesn't take them away from the other person.

## Points for Sam to decide

1. **The 30-day database history.** It is always on and cannot be turned off, so "erased" is not immediate in
   the strict sense. It applies to every account deletion as well, and the page did not say so before. The draft
   says it. Recommended: keep the sentence.
2. **Logs and traces.** Cloudflare's traces record database queries. Its documentation does not say whether they
   include the values, which here would be codes and answers. The draft therefore says only that codes and answers
   are never part of an address, and does not say that no log can hold them. Recommended: set `traces.enabled` to
   `false` in `wrangler.jsonc`, or look at one production trace, before promising more.
3. **IP addresses in logs.** The draft says logs can hold them. The alternative is to turn off invocation logs,
   which also removes the CPU and timing figures used to run the app.
4. **No way to remove one kept evening.** The only way out is to delete the account, and the draft says so.
   Decide whether that is acceptable for release or whether the list needs a remove button.
5. **Deleting an account does not delete the other person's copy.** Their copy has the film and the shared line
   about taste, and nothing that names the person who left. This matches how group evenings already work.
6. **The hint sentence.** "They can hint at what each of you said" is true of any joint choice. It is less
   comfortable to read than silence. Recommended: keep it.

**Check before release:** the TMDB sentence is true only once the guest pages stop opening a connection to
`image.tmdb.org` in advance, which the root layout did for every page when this was written.
