"use client";

import { SetAnalysisPanel } from "@/components/coach/SetAnalysisPanel";
import { SetAnalysisSummary } from "@/components/coach/SetAnalysisSummary";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { LiveSetSnapshot, RepMeasurement, SetAnalysis } from "@/lib/analysis/types";

type Props = {
  snapshot: LiveSetSnapshot;
  lastRep: RepMeasurement;
  analysis: SetAnalysis;
};

export default function SetAnalysisPreviewClient({ snapshot, lastRep, analysis }: Props) {
  return (
    <main className="min-h-screen bg-zinc-950 px-4 py-8 text-zinc-100 sm:px-6">
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-6">
        <Card className="border-zinc-800 bg-zinc-900/60">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium">Live set panel</CardTitle>
          </CardHeader>
          <CardContent>
            <SetAnalysisPanel
              exerciseId="squat"
              snapshot={snapshot}
              lastRep={lastRep}
              heightCm={180}
              heightFromProfile={true}
            />
          </CardContent>
        </Card>

        <Card className="border-zinc-800 bg-zinc-900/60">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium">Completed set summary</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <SetAnalysisSummary analysis={analysis} />
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
