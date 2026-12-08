import assert from "node:assert/strict";
import { ReportGenerator } from "./src/core/ReportGenerator.js";

const generator = new ReportGenerator({}, null);

function review(status, claims = []) {
  return {
    overallStatus: status,
    claims
  };
}

function render(reviews) {
  return generator._generateCitationReviewSection({
    subtaskResults: reviews.map((item, index) => ({
      subtaskId: `task-${index + 1}`,
      title: `Research task ${index + 1}`,
      result: {
        citationReview: item
      }
    }))
  });
}

const claim = {
  claim: "Hybrid retrieval improves retrieval effectiveness",
  sourceIds: ["S1", "S2"],
  status: "supported",
  reason: "Supported by the cited evidence."
};

// 1. All supported
const allSupported = await render([
  review("all_supported", [claim]),
  review("all_supported", [claim])
]);
assert.ok(allSupported.includes("Overall review status**: all_supported"));
assert.ok(allSupported.includes("Hybrid retrieval improves retrieval effectiveness"));
assert.ok(allSupported.includes("S1, S2"));
console.log("ALL SUPPORTED: PASSED");

// 2. Needs review
const needsReview = await render([
  review("all_supported"),
  review("needs_review", [{
    claim: "An unsupported claim",
    sourceIds: [],
    status: "unsupported",
    reason: "No direct evidence found."
  }])
]);
assert.ok(needsReview.includes("Overall review status**: needs_review"));
assert.ok(needsReview.includes("No direct evidence found."));
console.log("NEEDS REVIEW: PASSED");

// 3. Invalid references
const invalid = await render([
  review("invalid_references")
]);
assert.ok(invalid.includes("Overall review status**: invalid_references"));
console.log("INVALID REFERENCES: PASSED");

// 4. Verification failed
const failed = await render([
  review("verification_failed")
]);
assert.ok(failed.includes("Overall review status**: verification_failed"));
console.log("VERIFICATION FAILED: PASSED");

// 5. No review records
const unavailable = await generator._generateCitationReviewSection({
  subtaskResults: []
});
assert.ok(unavailable.includes("Overall review status**: not_available"));
assert.ok(unavailable.includes("not been verified"));
console.log("NO REVIEW RECORDS: PASSED");

console.log("\nALL CITATION REVIEW REPORT TESTS PASSED");
