import assert from "node:assert/strict";
import { ReportGenerator } from "./src/core/ReportGenerator.js";

const plan = {
  id: "plan-001",
  goal: "Test research report evidence collection",
  results: {},
  subtasks: [
    {
      id: "subtask-001",
      title: "First research task",
      type: "web_search",
      status: "completed"
    },
    {
      id: "subtask-002",
      title: "Second research task",
      type: "research",
      status: "completed",
      results: {
        answer: "Fallback subtask answer",
        sources: [{ sourceId: "S2", title: "Fallback source" }],
        citationReview: { overallStatus: "needs_review" }
      }
    }
  ]
};

const firstResult = {
  answer: "First research answer",
  sources: [
    { sourceId: "S1", title: "First source", url: "https://example.com/1" }
  ],
  citationReview: {
    status: "completed",
    overallStatus: "all_supported",
    claims: [
      { claim: "Test claim", sourceIds: ["S1"], status: "supported" }
    ]
  }
};

const memorySystem = {
  getShortTerm(key) {
    return key === "task_plan-001" ? plan : null;
  },

  getLongTerm(key) {
    if (key === "completed_task_subtask-001") {
      return {
        task: { status: "completed" },
        result: firstResult
      };
    }
    return null;
  },

  retrieveContext() {
    return {
      episodes: [],
      longTerm: []
    };
  }
};

const generator = new ReportGenerator(memorySystem, null);
const data = await generator._gatherTaskData("plan-001");

assert.equal(data.task.id, "plan-001");
assert.equal(data.subtaskResults.length, 2);

const first = data.subtaskResults[0];
assert.equal(first.subtaskId, "subtask-001");
assert.equal(first.result.answer, "First research answer");
assert.equal(first.result.sources[0].sourceId, "S1");
assert.equal(first.result.citationReview.overallStatus, "all_supported");

const second = data.subtaskResults[1];
assert.equal(second.subtaskId, "subtask-002");
assert.equal(second.result.answer, "Fallback subtask answer");
assert.equal(second.result.citationReview.overallStatus, "needs_review");

console.log("\n========== REPORT DATA COLLECTION TEST ==========");
console.log("PLAN LOADED: PASSED");
console.log("COMPLETED SUBTASK RESULT: PASSED");
console.log("FALLBACK SUBTASK RESULT: PASSED");
console.log("ANSWER PRESERVED: PASSED");
console.log("SOURCES PRESERVED: PASSED");
console.log("CITATION REVIEW PRESERVED: PASSED");
console.log("SUBTASK COUNT:", data.subtaskResults.length);
console.log("ALL REPORT DATA COLLECTION TESTS PASSED");
