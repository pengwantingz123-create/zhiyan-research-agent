import assert from 'node:assert/strict';
import { ReportGenerator } from './src/core/ReportGenerator.js';

const generator = Object.create(ReportGenerator.prototype);

const failedResult = {
  success: false,
  answer: '???????????',
  sources: [
    {
      sourceId: 'S1',
      title: 'RAG Architecture',
      url: 'https://example.com/rag'
    }
  ]
};

generator.memorySystem = {
  getShortTerm(key) {
    if (key === 'task_parent-001') {
      return {
        id: 'parent-001',
        goal: 'Test failed subtask report collection',
        subtasks: [
          {
            id: 'subtask-001',
            title: 'Failed research subtask',
            status: 'running'
          }
        ]
      };
    }
    return null;
  },

  getLongTerm(key) {
    if (key === 'failed_task_subtask-001') {
      return {
        task: { status: 'failed' },
        result: failedResult
      };
    }
    return null;
  },

  retrieveContext() {
    return { episodes: [], longTerm: [] };
  }
};

const data = await generator._gatherTaskData('parent-001');

assert.equal(data.subtaskResults.length, 1);
assert.equal(data.subtaskResults[0].status, 'failed');
assert.equal(data.subtaskResults[0].result.answer, '???????????');
assert.equal(data.subtaskResults[0].result.sources[0].sourceId, 'S1');

console.log('FAILED SUBTASK DISCOVERY: PASSED');
console.log('FAILED STATUS PRESERVATION: PASSED');
console.log('FAILED RESULT ANSWER PRESERVATION: PASSED');
console.log('SOURCE PRESERVATION: PASSED');
console.log('REPORT FAILED SUBTASK COLLECTION TEST PASSED');
