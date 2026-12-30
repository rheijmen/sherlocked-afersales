import { soloSteps, type ReaderLive, type SoloProblem } from "@/lib/solo-light";

/** The Solo help steps (one source: card reader modal, payment error, Help). */
export function SoloSteps({ problem, live, L }: { problem: SoloProblem; live?: ReaderLive; L: (nl: string, en: string) => string }) {
  return (
    <ol className="helpsteps solosteps">
      {soloSteps(problem, live, L).map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ol>
  );
}
