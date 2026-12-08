import assert from 'node:assert/strict';
import { TaskManager } from './src/core/TaskManager.js';

async function runCase(name, reviewResponse, expectedStatus) {
  const reviewResponses = Array.isArray(reviewResponse) ? reviewResponse : [reviewResponse];
  const llmResponses = [
    {
      content: JSON.stringify({
        action: 'web_search',
        query: 'RAG Agent architecture',
        reason: 'External evidence is required'
      })
    },
    {
      content: JSON.stringify({
        action: 'sufficient',
        reason: 'The evidence is sufficient'
      })
    },
    {
      content: 'RAG Agent includes retrieval and generation modules.'
    },
    ...reviewResponses.map(content => ({ content }))
  ];

  let llmCallCount = 0;

  const llmClient = {
    async generate() {
      const response = llmResponses[llmCallCount];
      llmCallCount++;
      return response;
    }
  };

  const toolSystem = {
    tavilyClient: {},
    async executeTool() {
      return {
        success: true,
        results: [{
          title: 'RAG Agent Architecture',
          url: 'https://example.com/rag',
          content: 'RAG Agent uses retrieval and generation modules.'
        }]
      };
    }
  };

  const manager = new TaskManager({}, llmClient, toolSystem);

  const task = {
    id: name,
    title: 'RAG Agent research',
    description: '?? RAG Agent ????',
    progress: 0
  };

  const result = await manager._executeWebSearchTask(task, {
    maxResults: 1
  });

  assert.equal(
    result.citationReview.overallStatus,
    expectedStatus,
    name + ': unexpected overall status'
  );

  assert.equal(task.progress, 100);

  console.log(name + ': ' + result.citationReview.overallStatus + ' - PASSED');
}

try {
  console.log('========== CITATION OVERALL STATUS TEST ==========');

  await runCase(
    'All supported',
    JSON.stringify({
      claims: [{
        claim: 'Retrieval is a RAG module',
        sourceIds: ['S1'],
        status: 'supported',
        reason: 'Direct evidence'
      }]
    }),
    'all_supported'
  );

  await runCase(
    'Needs review',
    JSON.stringify({
      claims: [{
        claim: 'A broader effectiveness claim',
        sourceIds: ['S1'],
        status: 'unsupported',
        reason: 'Evidence does not support this claim'
      }]
    }),
    'needs_review'
  );

  await runCase(
    'Invalid references',
    JSON.stringify({
      claims: [{
        claim: 'A claim with an invalid source',
        sourceIds: ['S999'],
        status: 'supported',
        reason: 'Invalid source ID'
      }]
    }),
    'invalid_references'
  );

  await runCase(
    'Verification failed',
    'This is not valid JSON',
    'verification_failed'
  );

  await runCase(
    'Citation review retries malformed JSON',
    [
      'This response was not valid JSON.',
      JSON.stringify({
        claims: [{
          claim: 'Retrieval is a RAG module',
          sourceIds: ['S1'],
          status: 'supported',
          reason: 'Direct evidence'
        }]
      })
    ],
    'all_supported'
  );

  await runCase(
    'Citation review with no claims needs review',
    JSON.stringify({ claims: [] }),
    'needs_review'
  );

  await runCase(
    'Citation review parses escaped quotes in JSON',
    JSON.stringify({
      claims: [{
        claim: 'A claim containing "quoted } brace" text',
        sourceIds: ['S1'],
        status: 'supported',
        reason: 'Direct evidence'
      }]
    }),
    'all_supported'
  );

  console.log('ALL CITATION OVERALL STATUS TESTS PASSED');
} catch (error) {
  console.error('TEST FAILED:', error);
  process.exitCode = 1;
}
