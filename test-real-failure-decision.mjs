import { LLMClient } from './src/llm/LLMClient.js';

const llm = new LLMClient({
  defaultProvider: 'lmstudio',
  fallback: false,
  lmStudio: {
    baseUrl: 'http://localhost:1234',
    model: 'qwen/qwen3-8b',
    timeout: 120000
  }
});

const task = '调研 RAG 技术的最新发展，分析当前主流技术方案及其优缺点。';

const basePrompt = `
/no_think
You are an AI research agent.

Task: ${task}

Decide whether external search is needed.

Return exactly one JSON object:
{"action":"web_search","query":"search keywords","reason":"reason"}
or
{"action":"final_answer","reason":"reason"}

Do not include Markdown or any other text.
`;

const failurePrompt = `
/no_think
You are an AI research agent.

Task: ${task}

Additional context:
{
  "relevantFailureExperiences": [
    {
      "goal": "调研 RAG 技术最新发展",
      "errors": [{"message":"Search service unavailable"}],
      "results": {"error":"External search service unavailable"}
    }
  ]
}

Historical failure experience instructions:
1. Review relevantFailureExperiences before making a decision.
2. Identify whether previous failures reveal a problem with the search strategy or execution environment.
3. Avoid repeating a search strategy that previously failed for the same reason.
4. If previous failures were caused by unavailable search services, do not claim that external search succeeded.
5. Choose a reasonable alternative query or return final_answer if external search is not appropriate.
6. Do not blindly follow historical failures when they are irrelevant to the current task.

Decide whether external search is needed.

Return exactly one JSON object:
{"action":"web_search","query":"search keywords","reason":"reason"}
or
{"action":"final_answer","reason":"reason"}

Do not include Markdown or any other text.
`;

async function runExperiment(name, prompt) {
  console.log('\n========== ' + name + ' ==========');

  const response = await llm.generate(prompt, {
    temperature: 0.1,
    maxTokens: 800
  });

  console.log('MODEL RESPONSE:');
  console.log(response.content);
}

await runExperiment('EXPERIMENT A: NO FAILURE MEMORY', basePrompt);
await runExperiment('EXPERIMENT B: WITH FAILURE MEMORY', failurePrompt);
