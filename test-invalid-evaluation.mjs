import assert from 'node:assert/strict';
import { TaskManager } from './src/core/TaskManager.js';

let llmCallCount = 0;
let searchCallCount = 0;
let synthesisPrompt = '';

const llmClient = {
  async generate(prompt) {
    llmCallCount++;

    if (llmCallCount === 1) {
      return {
        content: '{"action":"web_search","query":"RAG Agent architecture","reason":"research"}'
      };
    }

    if (llmCallCount === 2) {
      return {
        content: '这不是合法的 JSON，无法判断资料是否充分。'
      };
    }

    if (llmCallCount === 3) {
      synthesisPrompt = prompt;
      return {
        content: '?????????RAG Agent ??????????????????????'
      };
    }

    if (llmCallCount === 4) {
      return {
        content: JSON.stringify({
          claims: [{
            claim: 'RAG Agent ??????????',
            sourceIds: ['S1'],
            status: 'supported',
            reason: '?????????????????'
          }]
        })
      };
    }

    throw new Error('Unexpected LLM call: ' + llmCallCount);
  }
};

const toolSystem = {
  tavilyClient: {},
  async executeTool(toolName, parameters) {
    searchCallCount++;

    return {
      success: true,
      query: parameters.query,
      results: [{
        title: 'RAG Architecture',
        url: 'https://example.com/rag',
        content: 'RAG consists of retrieval and generation modules.'
      }]
    };
  }
};

const manager = new TaskManager({}, llmClient, toolSystem);

const task = {
  title: 'RAG Agent research',
  description: '调研 RAG Agent 架构',
  progress: 0
};

const result = await manager._executeWebSearchTask(task, {
  maxResults: 3
});

assert.equal(result.evaluation.action, 'evaluation_failed');
assert.equal(searchCallCount, 1);
assert.equal(llmCallCount, 4);
assert.equal(result.citationReview.status, "completed");
assert.equal(result.citationReview.overallStatus, "all_supported");
assert.equal(result.searchSucceeded, true);
assert.equal(result.data.results.length, 1);
assert.ok(synthesisPrompt.includes('evaluation_failed'));
assert.ok(synthesisPrompt.includes('evidence sufficiency was not verified'));
assert.equal(task.progress, 100);

console.log('\n========== INVALID EVALUATION TEST ==========');
console.log('EVALUATION ACTION:', result.evaluation.action);
console.log('SEARCH CALL COUNT:', searchCallCount);
console.log('LLM CALL COUNT:', llmCallCount);
console.log('SYNTHESIS RECEIVED FAILURE STATUS:', synthesisPrompt.includes('evaluation_failed'));
console.log('TASK PROGRESS:', task.progress);
console.log('\nINVALID EVALUATION TEST PASSED');
