// ABOUTME: The faint starfield and amber glow behind the landing hero and the film reveal.
// ABOUTME: Decoration only; the parent supplies `relative overflow-hidden` and the height.

const STARFIELD = {
  backgroundImage: [
    "radial-gradient(ellipse 60% 40% at 70% 0%, var(--amber-glow), transparent 70%)",
    "radial-gradient(1px 1px at 12% 18%, rgba(245, 240, 232, 0.28), transparent 100%)",
    "radial-gradient(1px 1px at 34% 62%, rgba(245, 240, 232, 0.16), transparent 100%)",
    "radial-gradient(1.5px 1.5px at 58% 31%, rgba(245, 240, 232, 0.22), transparent 100%)",
    "radial-gradient(1px 1px at 79% 74%, rgba(245, 240, 232, 0.18), transparent 100%)",
    "radial-gradient(1px 1px at 91% 12%, rgba(245, 240, 232, 0.24), transparent 100%)",
    "radial-gradient(1.5px 1.5px at 22% 88%, rgba(245, 240, 232, 0.14), transparent 100%)",
    "radial-gradient(1px 1px at 47% 8%, rgba(245, 240, 232, 0.2), transparent 100%)",
  ].join(", "),
};

export function Starfield() {
  return <div aria-hidden="true" className="absolute inset-0" style={STARFIELD} />;
}
