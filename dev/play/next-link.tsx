// ABOUTME: Stands in for next/link on the play page. The phone frame catches clicks on links and
// ABOUTME: moves that phone's own address, so a plain anchor is enough.
import type { ComponentProps } from "react";

export default function Link(props: ComponentProps<"a">) {
  return <a {...props} />;
}
