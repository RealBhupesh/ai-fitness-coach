"use client";

import { Fragment } from "react";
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

const COLUMN_COUNT = 10;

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

      <div className="space-y-2 lg:hidden">
        {analysis.reps.map(rep => (
          <article key={rep.repNumber} className="rounded-xl border border-zinc-800 bg-zinc-950/50 p-3 text-xs text-zinc-300">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-zinc-100">Rep {rep.repNumber}</span>
              <span className="font-mono text-cyan-200">Score {rep.score}</span>
              <Badge variant="outline" className={cn("uppercase", VERDICT_STYLE[rep.verdict])}>{rep.verdict}</Badge>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
              <div><dt className="text-zinc-500">{travelLabel}</dt><dd className="font-mono">{rep.travelIn === null ? "--" : `${num(rep.travelIn)} in`}</dd></div>
              <div><dt className="text-zinc-500">Top speed</dt><dd className="font-mono">{rep.topSpeedInPerS === null ? "--" : `${num(rep.topSpeedInPerS)} in/s`}</dd></div>
              <div><dt className="text-zinc-500">Average speed</dt><dd className="font-mono">{rep.avgSpeedInPerS === null ? "--" : `${num(rep.avgSpeedInPerS)} in/s`}</dd></div>
              <div><dt className="text-zinc-500">Rep time</dt><dd className="font-mono">{num(rep.durationS)} s</dd></div>
              <div><dt className="text-zinc-500">Knee bottom / top</dt><dd className="font-mono">{deg(rep.kneeAngleBottom)} / {deg(rep.kneeAngleTop)}</dd></div>
              <div><dt className="text-zinc-500">Elbow bottom / top</dt><dd className="font-mono">{deg(rep.elbowAngleBottom)} / {deg(rep.elbowAngleTop)}</dd></div>
              <div><dt className="text-zinc-500">Back lean</dt><dd className="font-mono">{deg(rep.backLeanDeg)}</dd></div>
            </dl>
            <p className="mt-3 border-t border-zinc-800 pt-2 text-zinc-400"><span className="text-zinc-500">Biggest fault: </span>{rep.biggestFault && rep.failedChecks.includes(rep.biggestFault.key) ? rep.biggestFault.cue : "None"}</p>
          </article>
        ))}
        <div className="rounded-xl border border-zinc-700 bg-zinc-950/60 p-3 text-xs text-zinc-300">
          <span className="text-zinc-500">Speed loss first to last</span>
          <p className="mt-1 font-mono text-zinc-100">{analysis.speedLossPercent === null ? "--" : `${analysis.speedLossPercent.toFixed(1)}%`}</p>
        </div>
      </div>

      <div className="hidden lg:block">
      <Table className="w-full table-fixed text-[10px] text-zinc-200">
        <TableHeader>
          <TableRow className="border-zinc-800 hover:bg-transparent">
            {["Rep", "Score", "Verdict", travelLabel, "Top speed", "Avg speed", "Rep time", "Knee bottom/top", "Elbow bottom/top", "Back lean"].map(heading => (
              <TableHead key={heading} className="whitespace-normal px-1 py-2 text-zinc-400">
                {heading}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {analysis.reps.map(rep => (
            <Fragment key={rep.repNumber}>
            <TableRow key={rep.repNumber} className="border-zinc-800 hover:bg-zinc-900">
              <TableCell className="whitespace-nowrap px-1 py-2 font-mono">{rep.repNumber}</TableCell>
              <TableCell className="whitespace-nowrap px-1 py-2 font-mono">{rep.score}</TableCell>
              <TableCell className="px-1 py-2">
                <Badge variant="outline" className={cn("uppercase", VERDICT_STYLE[rep.verdict])}>
                  {rep.verdict}
                </Badge>
              </TableCell>
              <TableCell className="whitespace-nowrap px-1 py-2 font-mono">{rep.travelIn === null ? "--" : `${num(rep.travelIn)} in`}</TableCell>
              <TableCell className="whitespace-nowrap px-1 py-2 font-mono">{rep.topSpeedInPerS === null ? "--" : `${num(rep.topSpeedInPerS)} in/s`}</TableCell>
              <TableCell className="whitespace-nowrap px-1 py-2 font-mono">{rep.avgSpeedInPerS === null ? "--" : `${num(rep.avgSpeedInPerS)} in/s`}</TableCell>
              <TableCell className="whitespace-nowrap px-1 py-2 font-mono">{num(rep.durationS)} s</TableCell>
              <TableCell className="whitespace-nowrap px-1 py-2 font-mono">{deg(rep.kneeAngleBottom)} / {deg(rep.kneeAngleTop)}</TableCell>
              <TableCell className="whitespace-nowrap px-1 py-2 font-mono">{deg(rep.elbowAngleBottom)} / {deg(rep.elbowAngleTop)}</TableCell>
              <TableCell className="whitespace-nowrap px-1 py-2 font-mono">{deg(rep.backLeanDeg)}</TableCell>
            </TableRow>
            <TableRow className="border-zinc-800 hover:bg-zinc-900">
              <TableCell colSpan={COLUMN_COUNT} className="whitespace-normal break-words px-2 py-2 text-zinc-400">
                <span className="mr-2 text-[9px] font-semibold uppercase tracking-wide text-zinc-500">Fault</span>
                {rep.biggestFault && rep.failedChecks.includes(rep.biggestFault.key) ? rep.biggestFault.cue : "None"}
              </TableCell>
            </TableRow>
            </Fragment>
          ))}
          <TableRow className="border-zinc-700 bg-zinc-950/60 hover:bg-zinc-950/60">
            <TableCell colSpan={3} className="px-1 py-2 font-semibold">Speed loss first to last</TableCell>
            <TableCell colSpan={COLUMN_COUNT - 3} className="px-1 py-2 font-mono">
              {analysis.speedLossPercent === null ? "--" : `${analysis.speedLossPercent.toFixed(1)}%`}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
      </div>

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
