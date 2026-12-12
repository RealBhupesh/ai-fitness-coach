import { strict as assert } from "node:assert";
import { describe, it } from "vitest";
import { heightCmToText, heightTextToCm } from "@/components/coach/SetAnalysisPanel";

describe("SetAnalysisPanel height input", () => {
  it("maps a null stored height to empty text", () => {
    assert.equal(heightCmToText(null), "");
  });

  it("maps a valid stored height to its text", () => {
    assert.equal(heightCmToText(180), "180");
  });

  it("maps empty input to null", () => {
    assert.equal(heightTextToCm(""), null);
  });

  it("maps out-of-range input to null", () => {
    assert.equal(heightTextToCm("9"), null);
  });

  it("maps non-numeric input to null", () => {
    assert.equal(heightTextToCm("tall"), null);
  });
});
