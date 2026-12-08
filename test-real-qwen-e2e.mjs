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

// 只模拟外部搜索结果，LLM 不做 Mock
let tavilyCallCount = 0;

agent.tools.tavilyClient = {
  async search(query, options) {
    tavilyCallCount++;
    console.log('\n[Mock Tavily] Search executed:', query);

    return {
      success: true,
      query,
      results: [
        {
          title: 'RAG Agent Architecture Overview',
          url: 'https://example.com/mock-rag-architecture',
          content: 'RAG Agent architecture includes LLM reasoning, retrieval, tool execution, and memory modules.'
        }
      ],
      metadata: {
        resultCount: 1
      }
    };
  }
};

try {
  const goal = '调研 RAG Agent 系统架构的核心模块';

  // 创建一个确定类型的子任务，避免本次测试受到任务规划输出波动的影响
  const taskPlan = await agent.taskManager._createTaskStructure(
    goal,
    [{
      title: 'Research RAG Agent architecture',
      type: 'web_search',
      description: goal,
      dependencies: [],
      priority: 'high'
    }],
    {}
  );

  const task = taskPlan.subtasks[0];

  console.log('\n========== REAL QWEN END-TO-END TEST ==========');
  console.log('TASK ID:', task.id);
  console.log('LLM PROVIDER: LM Studio');
  console.log('LLM MODEL: qwen/qwen3-8b');

  const result = await agent.taskManager.executeTask(task.id, {
    goal
  });

  console.log('\n========== VERIFICATION ==========');
  console.log('TAVILY CALL COUNT:', tavilyCallCount);
  console.log('TASK STATUS:', task.status);
  console.log('TASK PROGRESS:', task.progress);
  console.log('SEARCH SUCCEEDED:', result.searchSucceeded);
  console.log('DECISION ACTION:', result.decision?.action);
  console.log('GENERATED QUERY:', result.query);
  console.log('RESULT SAVED:', Boolean(task.results));
  console.log('\nFINAL ANSWER:\n', result.answer);

  if (
    tavilyCallCount !== 1 ||
    task.status !== 'completed' ||
    result.searchSucceeded !== true ||
    !result.answer
  ) {
    throw new Error('Real Qwen end-to-end verification failed.');
  }

  console.log('\nREAL QWEN END-TO-END TEST PASSED');
} catch (error) {
  console.error('\nTEST FAILED:', error.message);
  process.exitCode = 1;
}
