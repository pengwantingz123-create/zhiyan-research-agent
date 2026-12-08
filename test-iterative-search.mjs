import assert from 'node:assert/strict';
import { TaskManager } from './src/core/TaskManager.js';

function createHarness(evaluationAction) {
  let llmCallCount = 0;
  let toolCallCount = 0;

  const llmResponses = [
    {
      content: JSON.stringify({
        action: 'web_search',
        query: 'RAG Agent architecture core modules',
        reason: 'Research requires external evidence'
      })
    },
    {
      content: JSON.stringify(
        evaluationAction === 'search_more'
          ? {
              action: 'search_more',
              query: 'RAG Agent evaluation reranking memory mechanisms',
              reason: 'The first results lack evaluation and reranking details'
            }
          : {
              action: 'sufficient',
              reason: 'The first results cover the requested topic'
            }
      )
    },
    {
      content: '根据检索结果，RAG Agent 包含检索、生成、工具调用和记忆等模块。'
    },
    {
      content: JSON.stringify({
        claims: [{
          claim: "RAG Agent architecture modules",
          sourceIds: ["S1"],
          status: "supported",
          reason: "Mock evidence supports this claim."
        }]
      })
    }
  ];

  const llmClient = {
    async generate(prompt) {
      llmCallCount++;
      return llmResponses[llmCallCount - 1];
    }
  };

  const toolSystem = {
    tavilyClient: {},
    async executeTool(toolName, parameters) {
      toolCallCount++;

      console.log(
        `[Mock Search ${toolCallCount}]`,
        toolName,
        parameters.query
      );

      return {
        success: true,
        query: parameters.query,
        results: toolCallCount === 2
          ? [
              {
                title: 'Duplicate Result',
                url: 'https://example.com/result-1',
                content: 'Duplicate evidence'
              },
              {
                title: 'New Search Result',
                url: 'https://example.com/result-2',
                content: 'New evidence from search round 2'
              }
            ]
          : [{
              title: 'Mock Search Result 1',
              url: 'https://example.com/result-1',
              content: 'Mock evidence for search round 1'
            }]
      };
    }
  };

  const manager = new TaskManager({}, llmClient, toolSystem);

  return {
    manager,
    getLlmCallCount: () => llmCallCount,
    getToolCallCount: () => toolCallCount
  };
}

async function runScenario(evaluationAction, expectedSearchCount) {
  const harness = createHarness(evaluationAction);

  const task = {
    id: `test-${evaluationAction}`,
    title: 'RAG Agent research',
    description: '调研 RAG Agent 系统架构的核心模块',
    progress: 0
  };

  const result = await harness.manager._executeWebSearchTask(task, {
    maxResults: 3
  });

  assert.equal(harness.getToolCallCount(), expectedSearchCount);
  assert.equal(result.searchSucceeded, true);
  assert.equal(task.progress, 100);
  assert.ok(result.answer);
  assert.equal(result.citationReview.status, "completed");
  assert.equal(result.citationReview.overallStatus, "all_supported");
  assert.ok(result.citationReview.claims.length > 0);
  assert.equal(result.citationReview.claims[0].status, "supported");
  assert.equal(harness.getLlmCallCount(), 4);
  assert.equal(result.data.results.length, expectedSearchCount);
  assert.equal(result.searchRounds.length, expectedSearchCount);

  console.log('\nScenario:', evaluationAction);
  console.log('LLM CALL COUNT:', harness.getLlmCallCount());
  console.log('SEARCH CALL COUNT:', harness.getToolCallCount());
  console.log('RESULT COUNT:', result.data.results.length);
  console.log('TASK PROGRESS:', task.progress);
  console.log('TEST PASSED');
}

try {
  console.log('========== ITERATIVE SEARCH TEST ==========');

  await runScenario('sufficient', 1);
  await runScenario('search_more', 2);

  console.log('\nALL ITERATIVE SEARCH TESTS PASSED');
} catch (error) {
  console.error('\nTEST FAILED:', error);
  process.exitCode = 1;
}

