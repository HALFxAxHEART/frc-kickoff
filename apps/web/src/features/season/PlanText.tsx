import { parseBold } from "@frckickoff/shared";

/** Plan text from the season data, with its <b> pieces shown bold (no raw HTML is ever inserted). */
export function PlanText({ text }: { text: string }) {
  return (
    <>
      {parseBold(text).map((p, i) => (p.bold ? <strong key={i}>{p.text}</strong> : <span key={i}>{p.text}</span>))}
    </>
  );
}
