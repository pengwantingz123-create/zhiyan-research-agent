import assert from "node:assert/strict";
import { ReportGenerator } from "./src/core/ReportGenerator.js";

const generator = new ReportGenerator({}, {});

const taskData = {
  task: {
    goal: "验证研究报告是否完整整合任务结果"
  },
  results: {
    data: "主任务结果内容"
  },
  subtaskResults: [
    {
      subtaskId: "subtask-001",
      title: "工具调用机制研究",
      result: {
        answer: "第一项子任务的研究答案。"
      }
    },
    {
      subtaskId: "subtask-002",
      title: "证据评估机制研究",
      result: {
        answer: "第二项子任务的研究答案。"
      }
    },
    {
      subtaskId: "subtask-003",
      title: "空答案测试",
      result: {
        answer: "   "
      }
    }
  ],
  context: {
    longTerm: [
      {
        value: "长期记忆中的研究洞察"
      }
    ]
  },
  episodes: [
    {
      summary: {
        keyTopics: ["工具执行", "结果反馈"]
      }
    }
  ]
};

const report = await generator._generateFindingsSection(taskData);

const checks = [
  ["PRIMARY RESULTS", report.includes("主任务结果内容")],
  ["FIRST SUBTASK ANSWER", report.includes("第一项子任务的研究答案。")],
  ["SECOND SUBTASK ANSWER", report.includes("第二项子任务的研究答案。")],
  ["SUBTASK TITLE", report.includes("工具调用机制研究")],
  ["EMPTY ANSWER EXCLUDED", !report.includes("空答案测试")],
  ["LONG-TERM MEMORY", report.includes("长期记忆中的研究洞察")],
  ["TASK EPISODES", report.includes("工具执行, 结果反馈")],
  ["RESEARCH GOAL", report.includes("验证研究报告是否完整整合任务结果")]
];

for (const [name, passed] of checks) {
  console.log(`${name}: ${passed ? "PASSED" : "FAILED"}`);
  assert.ok(passed, `${name} failed`);
}

console.log("\nALL REPORT FINDINGS TESTS PASSED");
