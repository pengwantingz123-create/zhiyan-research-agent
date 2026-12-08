import assert from "node:assert/strict";
import { ReportGenerator } from "./src/core/ReportGenerator.js";

const taskId = "integration-report-001";

const planTask = {
  id: taskId,
  goal: "验证 Tiny Agent 完整研究报告生成链路",
  status: "completed",
  startTime: Date.now() - 5000,
  endTime: Date.now(),
  plan: [
    { description: "执行真实搜索、证据分析和报告生成" }
  ],
  subtasks: [
    {
      id: "sub-001",
      title: "RAG 架构研究",
      type: "web_search",
      description: "搜索 RAG Agent 核心架构"
    }
  ]
};

const subtaskResult = {
  answer: "RAG Agent 通过检索、上下文构建和生成模块协同完成任务。",
  sources: [
    {
      sourceId: "S1",
      title: "RAG Architecture Documentation",
      url: "https://example.com/rag-architecture",
      score: 0.96
    }
  ],
  citationReview: {
    status: "completed",
    overallStatus: "all_supported",
    claims: [
      {
        claim: "RAG Agent 包含检索与生成环节",
        status: "supported",
        sourceIds: ["S1"],
        reason: "来源支持该论断"
      }
    ]
  }
};

const memorySystem = {
  getShortTerm(key) {
    return key === `task_${taskId}` ? planTask : null;
  },

  getLongTerm(key) {
    if (key === "completed_task_sub-001") {
      return {
        task: { status: "completed" },
        result: subtaskResult
      };
    }

    return null;
  },

  retrieveContext() {
    return {
      episodes: [],
      longTerm: []
    };
  },

  setShortTerm() {},
  setLongTerm() {}
};

const savedFiles = [];

const toolSystem = {
  async writeFile(path, content) {
    savedFiles.push({ path, content });
    return { success: true };
  }
};

const generator = new ReportGenerator(memorySystem, toolSystem);

const result = await generator.generateResearchReport(taskId, {
  title: "Tiny Agent Integration Test Report"
});

assert.equal(result.success, true, "Report generation failed");

const report = result.report;

const requiredSections = [
  "executiveSummary",
  "methodology",
  "findings",
  "analysis",
  "sources",
  "citationReview",
  "recommendations",
  "appendices"
];

for (const section of requiredSections) {
  assert.ok(
    result.sections.includes(section),
    `Missing generated section: ${section}`
  );
  console.log(`SECTION ${section}: PASSED`);
}

const contentChecks = [
  ["SUBTASK ANSWER", report.includes("RAG Agent 通过检索")],
  ["SOURCE TITLE", report.includes("RAG Architecture Documentation")],
  ["SOURCE URL", report.includes("https://example.com/rag-architecture")],
  ["CITATION REVIEW STATUS", report.includes("all_supported")],
  ["CITATION CLAIM", report.includes("RAG Agent 包含检索与生成环节")],
  ["RESEARCH FINDINGS", report.includes("# 研究发现 Research Findings")],
  ["SOURCES SECTION", report.includes("# 来源与参考资料 Sources and References")],
  ["EVIDENCE REVIEW SECTION", report.includes("# 证据质量复核 Evidence Quality Review")]
];

for (const [name, passed] of contentChecks) {
  console.log(`${name}: ${passed ? "PASSED" : "FAILED"}`);
  assert.ok(passed, `${name} failed`);
}

assert.equal(savedFiles.length, 1, "Expected exactly one file write");

assert.equal(
  savedFiles[0].content,
  report,
  "Saved content differs from returned report"
);

assert.ok(
  savedFiles[0].path.includes("report_" + taskId),
  "Unexpected report file path"
);

console.log("FILE WRITE: PASSED");
console.log("SAVED CONTENT MATCH: PASSED");
console.log("REPORT WORD COUNT:", result.metadata.wordCount);
console.log("\nALL REPORT INTEGRATION TESTS PASSED");
