import { AutonomousAgent } from './src/core/AutonomousAgent.js';

const agent = new AutonomousAgent({
  workDirectory: './agent_workspace',
  llmConfig: {
    defaultProvider: 'lmstudio',
    fallback: false,
    lmStudio: {
      baseUrl: 'http://localhost:1234',
      model: 'qwen/qwen3-8b',
      timeout: 120000
    }
  }
});

// 使用 Mock Tavily，避免真实外部网络请求
agent.tools.tavilyClient = {
  async search(query) {
    console.log('\n[Mock Tavily] Received query:', query);

    return {
      success: true,
      query,
      results: [
        {
          title: 'RAG Agent Architecture Overview',
          url: 'https://example.com/rag-agent-architecture',
          content: 'A RAG Agent typically includes an LLM reasoning module, a retrieval module, a tool execution layer, and a memory component.'
        }
      ],
      metadata: { resultCount: 1 }
    };
  }
};

const task = {
  id: 'real-model-test',
  description: '调研 RAG Agent 的系统架构与核心模块',
  progress: 0
};

try {
  console.log('========== REAL QWEN TWO-STAGE TEST ==========');

  const result = await agent.taskManager._executeWebSearchTask(task, {});

  console.log('\n========== TEST RESULT ==========');
  console.log('DECISION:', JSON.stringify(result.decision, null, 2));
  console.log('SEARCH SUCCEEDED:', result.searchSucceeded);
  console.log('SEARCH QUERY:', result.query);
  console.log('FINAL ANSWER:\n', result.answer);
  console.log('TASK PROGRESS:', task.progress);

  if (result.searchSucceeded && result.answer) {
    console.log('\nREAL MODEL TWO-STAGE TEST PASSED');
  } else {
    console.log('\nREAL MODEL TWO-STAGE TEST FAILED');
  }
} catch (error) {
  console.error('\nTEST ERROR:', error);
  process.exitCode = 1;
}
