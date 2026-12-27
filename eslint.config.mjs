// ABOUTME: ESLint flat config — extends eslint-config-next, ignores build output, worktrees, e2e and mockup.jsx.
// ABOUTME: mockup.jsx is functional-spec reference material, not application code.
import nextConfig from "eslint-config-next";

const eslintConfig = [
  // .claude/worktrees/ holds whole checkouts of other branches; each lints itself.
  { ignores: [".open-next/", ".next/", ".wrangler/", "dev/play/dist/", "e2e/", ".claude/worktrees/", "mockup.jsx"] },
  ...nextConfig,
  // AI-generated text must render as text: dangerouslySetInnerHTML is banned repo-wide.
  // The only formatting honored is the **bold** marker, parsed by src/components/bold-text.tsx.
  { rules: { "react/no-danger": "error" } },
];

export default eslintConfig;
