import assert from "node:assert/strict";
import { ReportGenerator } from "./src/core/ReportGenerator.js";

const generator = new ReportGenerator({}, {});

const taskData = {
  task: {
    subtasks: [
      { type: "web_search", description: "第一轮搜索" },
      { type: "file_operation", description: "分析技术文档" }
    ]
  },
  subtaskResults: [
    {
      subtaskId: "sub-001",
      title: "RAG 架构研究",
      result: {
        sources: [
          {
            sourceId: "S1",
            title: "RAG Architecture",
            url: "https://example.com/rag",
            score: 0.95
          },
          {
            sourceId: "S2",
            title: "Supplementary Source",
            url: null
          }
        ]
      }
    },
    {
      subtaskId: "sub-002",
      title: "Agent 技术研究",
      result: {
        sources: [
          {
            sourceId: "S1",
            title: "RAG Architecture",
            url: "https://example.com/rag",
            score: 0.95
          },
          {
            sourceId: "S2",
            title: "supplementary source"
          },
          {
            sourceId: "S3",
            title: "Agent Architecture",
            url: "https://example.com/agent"
          }
        ]
      }
    }
  ],
  context: {
    episodes: [
      {
        episode: {
          type: "research",
          summary: "历史研究经验"
        }
      }
    ]
  }
};

const report = await generator._generateSourcesSection(taskData);

const checks = [
  ["REAL SOURCE TITLE", report.includes("RAG Architecture")],
  ["URL DEDUPLICATION", report.split("https://example.com/rag").length - 1 === 1],
  ["URL WITHOUT DUPLICATES", report.includes("https://example.com/agent")],
  ["TITLE FALLBACK DEDUPLICATION", report.split("Supplementary Source").length - 1 === 1],
  ["FIRST SUBTASK REFERENCE", report.includes("S1 (RAG 架构研究)")],
  ["SECOND SUBTASK REFERENCE", report.includes("S1 (Agent 技术研究)")],
  ["MISSING URL HANDLED", report.includes("URL: Not provided")],
  ["SCORE PRESERVED", report.includes("Score: 0.95")],
  ["TECHNICAL DOCUMENTATION", report.includes("分析技术文档")],
  ["MEMORY REFERENCES", report.includes("research")]
];

for (const [name, passed] of checks) {
  console.log(`${name}: ${passed ? "PASSED" : "FAILED"}`);
  assert.ok(passed, `${name} failed`);
}

const emptyReport = await generator._generateSourcesSection({
  task: { subtasks: [] },
  subtaskResults: [],
  context: { episodes: [] }
});

assert.ok(
  emptyReport.includes("No real search result sources"),
  "Empty source fallback failed"
);

console.log("EMPTY SOURCES: PASSED");
console.log("\nALL REPORT SOURCES TESTS PASSED");
