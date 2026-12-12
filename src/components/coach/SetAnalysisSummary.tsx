"use client";

import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isMeasuredExercise } from "@/lib/analysis/checks";
import type { RepMeasurement, SetAnalysis } from "@/lib/analysis/types";
import { cn } from "@/lib/utils";

const VERDICT_STYLE: Record<RepMeasurement["verdict"], string> = {
  pass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200",
  warning: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  fail: "border-rose-500/40 bg-rose-500/15 text-rose-200",
};

const COLUMN_COUNT = 11;

const num = (value: number | null, digits = 1) => (value === null ? "--" : value.toFixed(digits));
const deg = (value: number | null) => (value === null ? "--" : `${Math.round(value)}°`);

export function SetAnalysisSummary({ analysis }: { analysis: SetAnalysis | null }) {
  if (!analysis || !isMeasuredExercise(analysis.exerciseId) || !analysis.reps.length) return null;

  const travelLabel = analysis.exerciseId === "squat" || analysis.exerciseId === "bicep_curl" ? "Bar travel" : "Travel";
  const mix = (["pass", "warning", "fail"] as const).map(verdict => ({ verdict, count: analysis.reps.filter(rep => rep.verdict === verdict).length }));

  return (
    <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4" aria-label="Set analysis">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <p className="text-xs font-bold uppercase tracking-[0.24em] text-cyan-300">Set analysis</p>
        <span className="text-zinc-300">Average score <strong className="font-mono text-cyan-200">{analysis.averageRepScore}</strong></span>
        <span className="text-zinc-300">Reps <strong className="font-mono text-cyan-200">{analysis.repCount}</strong></span>
        <span className="flex items-center gap-2">
          {mix.map(({ verdict, count }) => (
            <Badge key={verdict} variant="outline" className={cn("uppercase", VERDICT_STYLE[verdict])}>
              {count} {verdict}
            </Badge>
          ))}
        </span>
      </div>

      <Table className="text-xs text-zinc-200">
        <TableHeader>
          <TableRow className="border-zinc-800 hover:bg-transparent">
            {["Rep", "Score", "Verdict", travelLabel, "Top speed", "Avg speed", "Rep time", "Knee bottom/top", "Elbow bottom/top", "Back lean", "Biggest fault"].map(heading => (
              <TableHead key={heading} className="whitespace-nowrap text-zinc-400">
                {heading}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {analysis.reps.map(rep => (
            <TableRow key={rep.repNumber} className="border-zinc-800 hover:bg-zinc-900">
              <TableCell className="font-mono">{rep.repNumber}</TableCell>
              <TableCell className="font-mono">{rep.score}</TableCell>
              <TableCell>
                <Badge variant="outline" className={cn("uppercase", VERDICT_STYLE[rep.verdict])}>
                  {rep.verdict}
                </Badge>
              </TableCell>
              <TableCell className="font-mono whitespace-nowrap">{rep.travelIn === null ? "--" : `${num(rep.travelIn)} in`}</TableCell>
              <TableCell className="font-mono whitespace-nowrap">{rep.topSpeedInPerS === null ? "--" : `${num(rep.topSpeedInPerS)} in/s`}</TableCell>
              <TableCell className="font-mono whitespace-nowrap">{rep.avgSpeedInPerS === null ? "--" : `${num(rep.avgSpeedInPerS)} in/s`}</TableCell>
              <TableCell className="font-mono whitespace-nowrap">{num(rep.durationS)} s</TableCell>
              <TableCell className="font-mono whitespace-nowrap">{deg(rep.kneeAngleBottom)} / {deg(rep.kneeAngleTop)}</TableCell>
              <TableCell className="font-mono whitespace-nowrap">{deg(rep.elbowAngleBottom)} / {deg(rep.elbowAngleTop)}</TableCell>
              <TableCell className="font-mono">{deg(rep.backLeanDeg)}</TableCell>
              <TableCell className="min-w-48 whitespace-normal">{rep.biggestFault && rep.failedChecks.includes(rep.biggestFault.key) ? rep.biggestFault.cue : "None"}</TableCell>
            </TableRow>
          ))}
          <TableRow className="border-zinc-700 bg-zinc-950/60 hover:bg-zinc-950/60">
            <TableCell colSpan={3} className="font-semibold">Speed loss first to last</TableCell>
            <TableCell colSpan={COLUMN_COUNT - 3} className="font-mono">
              {analysis.speedLossPercent === null ? "--" : `${analysis.speedLossPercent.toFixed(1)}%`}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
          <p className="text-xs uppercase tracking-[0.24em] text-emerald-200/70">Strongest points</p>
          <ul className="mt-2 space-y-1 text-sm text-zinc-200">
            {analysis.strongPoints.length ? analysis.strongPoints.map(point => <li key={point}>{point}</li>) : <li>No reliable checks to rank.</li>}
          </ul>
        </div>
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3">
          <p className="text-xs uppercase tracking-[0.24em] text-rose-200/70">Fix this first</p>
          <p className="mt-2 text-sm text-zinc-200">{analysis.fixes[0] ?? "No reliable checks to rank."}</p>
        </div>
      </div>

      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-zinc-500">Limitations</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-zinc-400">
          {analysis.limitations.map(limitation => <li key={limitation}>{limitation}</li>)}
        </ul>
      </div>
    </section>
  );
}
