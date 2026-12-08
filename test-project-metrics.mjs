import { AutonomousAgent } from './src/core/AutonomousAgent.js';

const agent = new AutonomousAgent({
  workDirectory: './test_workspace',
  autoCleanup: false
});

const cases = [
  {
    name: 'ALL SUCCESS',
    tasks: [
      { success: true },
      { success: true }
    ],
    expected: 'completed'
  },
  {
    name: 'PARTIAL',
    tasks: [
      { success: true },
      { success: false }
    ],
    expected: 'partial'
  },
  {
    name: 'ALL FAILED',
    tasks: [
      { success: false },
      { success: false }
    ],
    expected: 'failed'
  }
];

try {
  for (const testCase of cases) {
    const projectId = `test-${testCase.name}`;

    agent.activeProjects.set(projectId, {
      id: projectId,
      goal: 'Test project status',
      status: 'active',
      startTime: Date.now()
    });

    await agent._completeProject(
      projectId,
      testCase.tasks,
      { report: 'Mock report' }
    );

    const project = agent.completedProjects.get(projectId);

    console.log('\nCASE:', testCase.name);
    console.log('EXPECTED:', testCase.expected);
    console.log('ACTUAL:', project.status);
    console.log('PROJECT SUCCESS:', project.success);
    console.log(
      'STATUS ASSERTION:',
      project.status === testCase.expected ? 'PASS' : 'FAIL'
    );
  }

  console.log('\n========== FINAL METRICS ==========');
  console.log('TASKS COMPLETED:', agent.metrics.tasksCompleted);
  console.log('TASKS FAILED:', agent.metrics.tasksFailed);

  console.log('\n========== METRIC ASSERTIONS ==========');
  console.log(
    'COMPLETED COUNT:',
    agent.metrics.tasksCompleted === 3 ? 'PASS' : 'FAIL'
  );
  console.log(
    'FAILED COUNT:',
    agent.metrics.tasksFailed === 3 ? 'PASS' : 'FAIL'
  );

} catch (error) {
  console.error('TEST ERROR:', error);
  console.error(error.stack);
  process.exitCode = 1;
} finally {
  await agent.shutdown();
}
