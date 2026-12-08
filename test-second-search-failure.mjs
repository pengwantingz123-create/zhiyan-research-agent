import assert from 'node:assert/strict';
import { TaskManager } from './src/core/TaskManager.js';

let llmCallCount = 0;
let searchCallCount = 0;

const llmClient = {
  async generate() {
    llmCallCount++;

    const responses = [
      {
        content: '{"action":"web_search","query":"RAG Agent architecture","reason":"research"}'
      },
      {
        content: '{"action":"search_more","query":"RAG Agent advanced mechanisms","reason":"more details needed"}'
      },
      {
        content: '基于第一轮检索结果，RAG Agent 主要由检索和生成模块组成。'
      }
    ];

    return responses[llmCallCount - 1];
  }
};

const toolSystem = {
  tavilyClient: {},
  async executeTool(toolName, parameters) {
    searchCallCount++;

    if (searchCallCount === 1) {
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

    return {
      success: false,
      query: parameters.query,
      results: [],
      error: 'Simulated second search failure'
    };
  }
};

const manager = new TaskManager({}, llmClient, toolSystem);

const task = {
  title: 'RAG Agent research',
  description: '调研 RAG Agent 架构',
  progress: 0
};

const result = await manager._executeWebSearchTask(task, { maxResults: 3 });

assert.equal(searchCallCount, 2);
assert.equal(result.searchSucceeded, true);
assert.equal(result.data.results.length, 1);
assert.equal(result.searchRounds.length, 2);
assert.equal(result.searchRounds[0].success, true);
assert.equal(result.searchRounds[1].success, false);
assert.equal(task.progress, 100);
assert.ok(result.answer);

console.log('\n========== SECOND SEARCH FAILURE TEST ==========');
console.log('LLM CALL COUNT:', llmCallCount);
console.log('SEARCH CALL COUNT:', searchCallCount);
console.log('FIRST SEARCH SUCCEEDED:', result.searchRounds[0].success);
console.log('SECOND SEARCH SUCCEEDED:', result.searchRounds[1].success);
console.log('RETAINED EVIDENCE COUNT:', result.data.results.length);
console.log('TASK PROGRESS:', task.progress);
console.log('\nSECOND SEARCH FAILURE TEST PASSED');
