// ABOUTME: Types for the files the play page's build turns into modules.
// ABOUTME: SQL migrations arrive as text and stylesheets for their side effect.
declare module "*.sql?raw" {
  const text: string;
  export default text;
}
declare module "*.css";
