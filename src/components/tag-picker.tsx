// ABOUTME: Tag selection surface — Moods & Tones and Genres preset chip groups
// ABOUTME: plus a custom tag input (Enter adds, 30-char cap, case-insensitive dedupe).
"use client";

import { useId, useState } from "react";
import { Chip } from "@/components/chip";
import { MOOD_TAGS, GENRE_TAGS } from "@/config/tags";
import { compactOutlinedButtonClasses } from "@/components/control-classes";

const MAX_TAG_LENGTH = 30;
const PRESETS: readonly string[] = [...MOOD_TAGS, ...GENRE_TAGS];
/** Matches the server's per-list ceiling, and the 16 mood + 14 genre presets. */
const MAX_TAGS = 30;

export interface TagPickerProps {
  selected: string[];
  onChange: (tags: string[]) => void;
  tone?: "amber" | "rose";
  customPlaceholder?: string;
  /** How many entries the receiving endpoint accepts. */
  max?: number;
}

export function TagPicker({
  selected,
  onChange,
  tone = "amber",
  customPlaceholder = "Add your own…",
  max = MAX_TAGS,
}: TagPickerProps) {
  const [input, setInput] = useState("");
  const [limitHit, setLimitHit] = useState(false);
  const labelId = useId();

  const atLimit = selected.length >= max;

  const toggle = (tag: string) => {
    if (selected.includes(tag)) {
      onChange(selected.filter((t) => t !== tag));
      setLimitHit(false);
      return;
    }
    // A tap that does nothing and says nothing reads as a broken control.
    if (atLimit) {
      setLimitHit(true);
      return;
    }
    onChange([...selected, tag]);
  };

  const addCustomTag = () => {
    const trimmed = input.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_TAG_LENGTH) return;
    const lowered = trimmed.toLowerCase();
    if (selected.some((t) => t.toLowerCase() === lowered)) return;
    if (atLimit) {
      setLimitHit(true);
      return;
    }
    // A custom entry that names a preset (any casing) is that preset — add it in
    // canonical casing so it toggles the preset chip, not a decoupled duplicate.
    const preset = PRESETS.find((p) => p.toLowerCase() === lowered);
    onChange([...selected, preset ?? trimmed]);
    setInput("");
  };

  const customTags = selected.filter((tag) => !PRESETS.includes(tag));

  const groups = [
    { label: "Moods & Tones", id: `${labelId}-moods`, tags: MOOD_TAGS },
    { label: "Genres", id: `${labelId}-genres`, tags: GENRE_TAGS },
  ];

  return (
    <div className="space-y-lg">
      {groups.map((group) => (
        <div key={group.label} role="group" aria-labelledby={group.id}>
          <p
            id={group.id}
            className="text-xs font-medium uppercase tracking-wider text-ash"
          >
            {group.label}
          </p>
          <div className="mt-sm flex flex-wrap gap-sm">
            {group.tags.map((tag) => (
              <Chip
                key={tag}
                label={tag}
                selected={selected.includes(tag)}
                onToggle={() => toggle(tag)}
                tone={tone}
              />
            ))}
          </div>
        </div>
      ))}

      {/* One live region for the whole picker, between the preset chips and the
          custom input, so a refusal from either control is in view. */}
      <p
        aria-live="polite"
        className={`text-sm tabular-nums ${limitHit ? "text-ember" : "text-ash"}`}
      >
        {limitHit
          ? `${max} is the limit — remove one first.`
          : selected.length > 0
            ? `${selected.length} of ${max} chosen`
            : ""}
      </p>

      <div>
        <div className="flex gap-sm">
          <input
            type="text"
            value={input}
            maxLength={MAX_TAG_LENGTH}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCustomTag();
              }
            }}
            placeholder={customPlaceholder}
            aria-label="Add a custom tag"
            className="min-h-11 min-w-0 flex-1 rounded-control border border-ash bg-charcoal px-md text-base text-cream placeholder:text-ash"
          />
          <button
            type="button"
            onClick={addCustomTag}
            className={compactOutlinedButtonClasses}
          >
            Add
          </button>
        </div>
        {customTags.length > 0 && (
          <div className="mt-sm flex flex-wrap gap-sm">
            {customTags.map((tag) => (
              <Chip
                key={tag}
                label={tag}
                selected={true}
                onToggle={() => toggle(tag)}
                tone={tone}
                removable
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
