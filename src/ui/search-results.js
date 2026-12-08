function getSafeHttpUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

export function collectSearchResults(project) {
  const tasks = Array.isArray(project?.results?.implementation)
    ? project.results.implementation
    : [];
  const resultsBySource = new Map();

  for (const task of tasks) {
    const taskResult = task?.result || {};
    const candidates = Array.isArray(taskResult.data?.results)
      ? taskResult.data.results
      : Array.isArray(taskResult.sources)
        ? taskResult.sources
        : [];
    const query = typeof taskResult.query === 'string'
      ? taskResult.query.trim()
      : Array.isArray(taskResult.queries)
        ? taskResult.queries.filter(Boolean).join(', ')
        : '';
    const taskTitle = String(task.title || taskResult.subject || 'Research task');

    for (const source of candidates) {
      if (!source || typeof source !== 'object') continue;

      const url = getSafeHttpUrl(source.url || source.link);
      const title = String(source.title || source.name || url || 'Untitled source');
      const content = String(
        source.content || source.snippet || source.description || source.raw_content || ''
      ).trim();
      const key = url || `${taskTitle}\u0000${query}\u0000${title}`;
      const existing = resultsBySource.get(key);

      if (existing) {
        if (query && !existing.queries.includes(query)) existing.queries.push(query);
        if (!existing.taskTitles.includes(taskTitle)) existing.taskTitles.push(taskTitle);
        if (!existing.content && content) existing.content = content;
        continue;
      }

      resultsBySource.set(key, {
        title,
        url,
        content,
        score: Number.isFinite(Number(source.score)) ? Number(source.score) : null,
        queries: query ? [query] : [],
        taskTitles: [taskTitle]
      });
    }
  }

  return [...resultsBySource.values()];
}

export function renderSearchResultsHtml(project, escapeHtml = value => String(value)) {
  const searchResults = collectSearchResults(project);
  return `
    <div class="detail-section search-results-section">
      <h4>搜索结果 Search Results <span class="search-result-count">${searchResults.length}</span></h4>
      ${searchResults.length > 0 ? `
        <div class="search-results-list">
          ${searchResults.map(result => {
            const taskLabels = result.taskTitles.map(item => escapeHtml(item)).join(', ');
            const queryLabels = result.queries.map(item => escapeHtml(item)).join(' · ');
            const snippet = result.content.length > 480
              ? `${result.content.slice(0, 480)}…`
              : result.content;
            const score = result.score === null ? '' : `Score ${result.score.toFixed(2)}`;
            const titleMarkup = result.url
              ? `<a href="${escapeHtml(result.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(result.title)}</a>`
              : `<strong>${escapeHtml(result.title)}</strong>`;

            return `
              <article class="search-result-card">
                <div class="search-result-meta">
                    <span>任务 Task：${taskLabels}</span>
                    ${score ? `<span>相关度 Relevance：${score.replace('Score ', '')}</span>` : ''}
                </div>
                <h5>${titleMarkup}</h5>
                ${result.url ? `<div class="search-result-url">来源 Source：${escapeHtml(result.url)}</div>` : ''}
                ${queryLabels ? `<div class="search-result-query">检索词 Search query：${queryLabels}</div>` : ''}
                ${snippet ? `<p class="search-result-snippet"><span>网页摘要 Original excerpt：</span>${escapeHtml(snippet)}</p>` : ''}
              </article>
            `;
          }).join('')}
        </div>
      ` : '<p class="empty-search-results">该项目没有记录到网页搜索结果。 No web search results were recorded.</p>'}
    </div>
  `;
}
