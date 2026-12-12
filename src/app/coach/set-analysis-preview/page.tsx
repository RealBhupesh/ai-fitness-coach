import { notFound } from "next/navigation";
import { createSyntheticSetPreview } from "@/lib/analysis/__fixtures__/syntheticSet";
import SetAnalysisPreviewClient from "./SetAnalysisPreviewClient";

export default function SetAnalysisPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return <SetAnalysisPreviewClient {...createSyntheticSetPreview()} />;
}
