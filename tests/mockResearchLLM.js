export function mockResearchLLM(agent, { evaluationAction = 'sufficient' } = {}) {
  agent.llmClient.generate = async (prompt) => {
    if (prompt.includes('Decide whether external search is needed')) {
      return { content: JSON.stringify({ action: 'web_search', query: 'RAG Agent architecture', reason: 'Gather evidence for the task.' }) };
    }
    if (prompt.includes('research quality evaluator')) {
      return evaluationAction === 'search_more'
        ? { content: JSON.stringify({ action: 'search_more', query: 'RAG Agent evaluation and memory', reason: 'A second angle is needed.' }) }
        : { content: JSON.stringify({ action: 'sufficient', reason: 'The evidence covers the request.' }) };
    }
    if (prompt.includes('evidence verification reviewer')) {
      return {
        content: JSON.stringify({
          claims: [{
            claim: 'The retrieved source supports the answer.',
            sourceIds: ['S1'],
            status: 'supported',
            reason: 'The mock source contains the relevant evidence.'
          }]
        })
      };
    }
    return { content: 'RAG systems retrieve supporting evidence before the model generates an answer.' };
  };
}
