// ABOUTME: Privacy policy — plain-English static page covering the design-doc privacy principles.
// ABOUTME: What's collected and why, who else handles it (Anthropic, TMDB, Google, Cloudflare), deletion, contact.
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Movie Night collects, why, and where it goes.",
};

export default function PrivacyPage() {
  return (
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[680px] px-md pb-3xl pt-2xl">
      <h1 className="font-display text-[2.5rem]/[1.15] font-extrabold text-warm-white">
        Privacy
      </h1>
      <p className="mt-lg text-xl/relaxed text-ash">
        Movie Night knows what you like to watch, which is more personal than
        it sounds. Here is what the app collects, why it collects it, and where
        it goes — in plain English.
      </p>

      <section className="mt-2xl">
        <h2 className="font-display text-[1.75rem]/snug font-bold text-cream">
          What we collect, and why
        </h2>
        <ul className="mt-md list-disc space-y-md pl-lg text-base/relaxed text-cream marker:text-slate">
          <li>
            <strong className="font-semibold">Google account basics</strong>{" — "}
            your name, email address, and avatar. Your email is used only to
            sign you in. Your name and avatar are shown to people in your
            groups, and your name is used in the write-up of each match. We
            never touch your contacts, calendar, or anything else in your
            Google account.
          </li>
          <li>
            <strong className="font-semibold">Your taste profile</strong>{" — "}
            comfort movies, watchlist, vibes, dealbreakers, and streaming
            services. This is the raw material the product runs on. The people
            you match with don&apos;t see the lists themselves; they see what
            the AI writes about your taste, which can mention anything in them
            (that is the point).
          </li>
          <li>
            <strong className="font-semibold">Session data</strong>{" — "}mood
            selections, anything you type about the evening or the picks,
            rough-day toggles, and the recommendations you receive, kept so the
            refinement loop and your group&apos;s history work.
          </li>
        </ul>
      </section>

      <section className="mt-2xl">
        <h2 className="font-display text-[1.75rem]/snug font-bold text-cream">
          Evenings on two phones
        </h2>
        <p className="mt-md text-base/relaxed text-cream">
          Two people can choose a film on their own phones without an account.
          This is what happens to that evening.
        </p>
        <ul className="mt-md list-disc space-y-md pl-lg text-base/relaxed text-cream marker:text-slate">
          <li>
            <strong className="font-semibold">What we store</strong>{" — "}
            each person&apos;s answers to four questions, the short code that
            joins the two phones, and the times things happened. Then the film,
            the alternatives, and one line about where your tastes differ. We
            keep these so both phones can show the same result. There is no name
            or email address with them.
          </li>
          <li>
            <strong className="font-semibold">Your answers</strong>{" — "}never
            shown to the other person, who can only see whether you have
            finished. They are erased in the same step that saves the film. If
            someone leaves before there is a film, they are erased then. The film
            and the line about taste are made from both sets of answers, so they
            can hint at what each of you said.
          </li>
          <li>
            <strong className="font-semibold">On your phone</strong>{" — "}one
            cookie tells the app which evening your phone is in, and it lasts 24
            hours. So that a reload does not lose your place, your browser also
            holds the answers you have tapped until the app has them all, the code
            while you are joining, and the time the evening ends.
          </li>
          <li>
            <strong className="font-semibold">How long it lasts</strong>{" — "}
            after 24 hours neither phone can open the evening. A job that runs
            every hour then deletes it, with any answers still in it, unless one
            of you has kept it.
          </li>
          <li>
            <strong className="font-semibold">Keeping an evening</strong>{" — "}
            if you sign in and keep one, its date, the film, the alternatives,
            and the line about taste are saved to your account until you delete
            your account.
          </li>
          <li>
            <strong className="font-semibold">Choosing the film</strong>{" — "}
            the app does this itself, from its own list of films. No AI company
            is involved. These evenings do not contact TMDB or send it anything.
          </li>
          <li>
            <strong className="font-semibold">Sharing a card</strong>{" — "}the
            link contains the film and the line about taste. Anyone who has the
            link can see both.
          </li>
        </ul>
      </section>

      <section className="mt-2xl">
        <h2 className="font-display text-[1.75rem]/snug font-bold text-cream">
          What we never do
        </h2>
        <ul className="mt-md list-disc space-y-md pl-lg text-base/relaxed text-cream marker:text-slate">
          <li>
            No third-party analytics, no tracking pixels, no ad profiling, and
            no ads at all.
          </li>
          <li>
            No selling your data. Ever. The only companies that handle it are
            the ones listed below.
          </li>
        </ul>
      </section>

      <section className="mt-2xl">
        <h2 className="font-display text-[1.75rem]/snug font-bold text-cream">
          Where your data goes
        </h2>
        <ul className="mt-md list-disc space-y-md pl-lg text-base/relaxed text-cream marker:text-slate">
          <li>
            <strong className="font-semibold">Anthropic</strong>{" — "}when you ask
            for a match, the names and taste profiles of everyone in it,
            tonight&apos;s mood, any rough-day toggles, and your feedback on the
            picks are sent to Claude, the AI that reasons about the overlap.
            Under Anthropic&apos;s commercial terms, this data is not used to
            train their models.
          </li>
          <li>
            <strong className="font-semibold">TMDB</strong>{" — "}The Movie
            Database supplies the titles and posters. When you search for
            a title, the words you typed are usually sent to it, without saying
            who typed them. Posters load straight from its
            servers, so it can see your IP address, your browser details, and
            which posters you were shown.
          </li>
          <li>
            <strong className="font-semibold">Google</strong>{" — "}handles
            sign-in. Avatars load straight from its servers, so it can see the
            same things about whoever is looking at one.
          </li>
          <li>
            <strong className="font-semibold">Cloudflare</strong>{" — "}hosts
            the app and its database, so every request passes through it. Its
            logs keep the address of each page and request for seven days, and
            that can include words you search for, group invite codes, and the
            film on a shared card. They can also hold your IP address. The code
            that joins two phones and the answers you give there are never part
            of an address. For evenings on two phones, Cloudflare also counts
            requests by IP address to limit abuse; we don&apos;t save those
            addresses in our database. Cloudflare keeps a history of the database
            for 30 days so it can be restored, so anything erased or deleted can
            stay in that history until then.
          </li>
        </ul>
      </section>

      <section className="mt-2xl">
        <h2 className="font-display text-[1.75rem]/snug font-bold text-cream">
          Deleting your account
        </h2>
        <p className="mt-md text-base/relaxed text-cream">
          Deleting your account removes your Google details, your taste
          profile, your sign-ins, your place in your groups, and any evenings
          you ran with &ldquo;Just me tonight&rdquo;. Evenings you ran with a
          group stay in that group&apos;s history without you in it, even if
          you were the only one in it: your name is replaced with
          &ldquo;[deleted user]&rdquo;, and whatever was typed about the mood is
          erased from the ones you started. Feedback typed on the picks is erased
          from all of them, whoever typed it. What the AI wrote about those
          evenings stays.
        </p>
        <p className="mt-md text-base/relaxed text-cream">
          Evenings you kept from two phones leave your account, and the phone you
          kept them on can no longer open them. If the other person kept the
          evening too, it stays in their account. If they didn&apos;t, their
          phone can open it until its 24 hours are up, and then it is deleted.
        </p>
      </section>

      <section className="mt-2xl">
        <h2 className="font-display text-[1.75rem]/snug font-bold text-cream">
          Questions
        </h2>
        <p className="mt-md text-base/relaxed text-cream">
          Write to{" "}
          <a
            href="mailto:samuel.carson@gmail.com"
            className="text-amber underline underline-offset-4 hover:text-warm-white"
          >
            samuel.carson@gmail.com
          </a>
          .
        </p>
      </section>
    </main>
  );
}
