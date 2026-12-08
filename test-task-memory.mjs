import { MemorySystem } from './src/memory/MemorySystem.js';
import { TaskManager } from './src/core/TaskManager.js';

const memory = new MemorySystem({ llmClient: null });
const manager = new TaskManager(memory, {}, null);

try {
  // 测试成功任务
  const successTask = {
    id: 'memory-success-test',
    goal: '测试成功任务记忆',
    type: 'research',
    status: 'running',
    startTime: Date.now() - 1000,
    errors: []
  };

  manager.activeTasks.set(successTask.id, successTask);
  await manager._completeTask(successTask.id, {
    answer: 'Mock successful result'
  });

  // 测试失败任务
  const failedTask = {
    id: 'memory-failure-test',
    goal: '测试失败任务记忆',
    type: 'web_search',
    status: 'running',
    startTime: Date.now() - 1000,
    errors: []
  };

  manager.activeTasks.set(failedTask.id, failedTask);
  await manager._failTask(
    failedTask.id,
    new Error('Mock search failure')
  );

  const episodes = Array.from(memory.episodicMemory.values());

  const successEpisode = episodes.find(
    e => e.taskId === successTask.id
  );

  const failureEpisode = episodes.find(
    e => e.taskId === failedTask.id
  );

  console.log('\n========== SUCCESS MEMORY ==========');
  console.log('FOUND:', !!successEpisode);
  console.log('SUCCESS:', successEpisode?.success);
  console.log('KEY MOMENTS:', successEpisode?.keyMoments);

  console.log('\n========== FAILURE MEMORY ==========');
  console.log('FOUND:', !!failureEpisode);
  console.log('SUCCESS:', failureEpisode?.success);
  console.log('ERRORS:', failureEpisode?.errors?.length);
  console.log('KEY MOMENTS:', failureEpisode?.keyMoments);

  console.log('\n========== ASSERTIONS ==========');
  console.log(
    'SUCCESS EPISODE:',
    successEpisode?.success === true &&
    successEpisode?.keyMoments.includes('task_completion')
      ? 'PASS' : 'FAIL'
  );
  console.log(
    'FAILURE EPISODE:',
    failureEpisode?.success === false &&
    failureEpisode?.keyMoments.includes('error_occurred')
      ? 'PASS' : 'FAIL'
  );
  console.log(
    'ERROR MESSAGE:',
    failureEpisode?.errors?.[0]?.message === 'Mock search failure'
      ? 'PASS' : 'FAIL'
  );

} catch (error) {
  console.error('TEST ERROR:', error);
  console.error(error.stack);
  process.exitCode = 1;
}
