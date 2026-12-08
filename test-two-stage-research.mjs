import { TaskManager } from './src/core/TaskManager.js';
import { ToolSystem } from './src/tools/ToolSystem.js';

let llmCallCount = 0;
let tavilyCallCount = 0;
let synthesisPrompt = '';

const mockLLM = {
  generate: async (prompt, options) => {
    llmCallCount++;

    if (llmCallCount === 1) {
      return { content: JSON.stringify({ action: 'sufficient', reason: 'The search evidence directly addresses the request.' }) };
    }

    if (llmCallCount === 2) {
      synthesisPrompt = prompt;
      return {
        content: 'RAG Agent 通常结合检索模块、上下文构建和大语言模型生成模块。'
      };
    }

    return {
      content: JSON.stringify({
        claims: [{
          claim: 'RAG Agent combines retrieval and generation.',
          sourceIds: ['S1'],
          status: 'supported',
          reason: 'The supplied source directly describes the architecture.'
        }]
      })
    };
  }
};

const tools = new ToolSystem({ tavilyApiKey: '' });

tools.tavilyClient = {
  search: async (query, options) => {
    tavilyCallCount++;

    return {
      success: true,
      type: 'search',
      query,
      results: [
        {
          title: 'RAG Agent Architecture',
          url: 'https://example.com/rag',
          content: 'RAG Agent combines retrieval, context construction and LLM generation.'
        }
      ],
      metadata: { resultCount: 1 }
    };
  }
};

const manager = new TaskManager({}, mockLLM, tools);

const task = {
  id: 'integration-test-001',
  type: 'web_search',
  description: '调研 RAG Agent 的系统架构',
  progress: 0
};

const result = await manager._executeWebSearchTask(task, {});

console.log('========== TWO-STAGE RESEARCH TEST ==========');
console.log('LLM CALL COUNT:', llmCallCount);
console.log('TAVILY CALL COUNT:', tavilyCallCount);
console.log('SEARCH SUCCEEDED:', result.searchSucceeded);
console.log('RESULT COUNT:', result.data?.results?.length);
console.log('SYNTHESIS RECEIVED SEARCH TITLE:',
  synthesisPrompt.includes('RAG Agent Architecture'));
console.log('FINAL ANSWER:', result.answer);
console.log('TASK PROGRESS:', task.progress);

if (
  llmCallCount !== 3 ||
  tavilyCallCount !== 1 ||
  result.searchSucceeded !== true ||
  result.data?.results?.length !== 1 ||
  !synthesisPrompt.includes('RAG Agent Architecture') ||
  !result.answer ||
  task.progress !== 100
) {
  throw new Error('Two-stage research test failed.');
}

console.log('TWO-STAGE RESEARCH TEST PASSED');
