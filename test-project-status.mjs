import { AutonomousAgent } from './src/core/AutonomousAgent.js';
import { mockResearchLLM } from './tests/mockResearchLLM.js';

const agent = new AutonomousAgent({
  workDirectory: './test_workspace',
  autoCleanup: false,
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

mockResearchLLM(agent);

let toolCalls = 0;

try {
  // 固定两个子任务，专注验证项目状态汇总。
  agent.taskManager.decomposeTask = async (goal) => {
    const subtasks = [
      {
        id: 'status-test-1',
        title: 'Research RAG latest developments',
        description: '调研 RAG 最新发展',
        type: 'web_search',
        status: 'pending',
        progress: 0,
        errors: [],
        dependencies: []
      },
      {
        id: 'status-test-2',
        title: 'Research RAG latest applications',
        description: '调研 RAG 最新应用',
        type: 'web_search',
        status: 'pending',
        progress: 0,
        errors: [],
        dependencies: []
      }
    ];

    for (const task of subtasks) {
      agent.taskManager.activeTasks.set(task.id, task);
    }

    return {
      id: 'status-test-plan',
      goal,
      subtasks
    };
  };

  // Mock 搜索：第一次成功，第二次失败。
  agent.tools.executeTool = async (name, params) => {
    toolCalls++;

    console.log('TOOL CALL:', toolCalls, name, params.query);

    if (toolCalls === 1) {
      return {
        success: true,
        results: [{
          title: 'Mock RAG Source',
          url: 'https://example.com/rag',
          snippet: 'Mock research evidence'
        }],
        count: 1
      };
    }

    return {
      success: false,
      error: 'Mock search failure',
      count: 0
    };
  };

  // 屏蔽报告生成，避免干扰本次状态测试。
  agent.reportGenerator.generateResearchReport = async () => ({
    success: true,
    report: 'Mock report',
    metadata: {}
  });

  const result = await agent.startResearch(
    '调研 RAG 最新发展',
    {
      forceSoloAgent: true,
      allowMultiAgent: false
    }
  );

  const project = agent.completedProjects.get(result.projectId);

  console.log('\n========== FINAL RESULT ==========');
  console.log('PROJECT SUCCESS:', result.success);
  console.log('PROJECT STATUS:', result.status);
  console.log('SAVED PROJECT STATUS:', project?.status);
  console.log('SAVED PROJECT SUCCESS:', project?.success);
  console.log('TOOL CALLS:', toolCalls);

  console.log('\n========== SUBTASK RESULTS ==========');
  for (const task of result.results.implementation) {
    console.log(task.title, '=>', task.success);
  }

  console.log('\n========== ASSERTIONS ==========');
  console.log('PARTIAL STATUS:',
    result.status === 'partial' ? 'PASS' : 'FAIL');
  console.log('PROJECT SUCCESS:',
    result.success === false ? 'PASS' : 'FAIL');
  console.log('SAVED STATUS:',
    project?.status === 'partial' ? 'PASS' : 'FAIL');
  console.log('TOOL CALLS:',
    toolCalls === 2 ? 'PASS' : 'FAIL');

} catch (error) {
  console.error('TEST ERROR:', error);
  console.error(error.stack);
  process.exitCode = 1;
} finally {
  await agent.shutdown();
}
