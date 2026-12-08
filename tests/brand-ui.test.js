import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [dashboardHtml, chatHtml, dashboardCss, chatCss] = await Promise.all([
  readFile(new URL('../src/ui/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/ui/chat.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/ui/style.css', import.meta.url), 'utf8'),
  readFile(new URL('../src/ui/chat.css', import.meta.url), 'utf8')
]);

test('dashboard and chat use the Zhiyan research brand', () => {
  assert.match(dashboardHtml, /<title>知研｜自主研究工作台<\/title>/);
  assert.match(chatHtml, /<title>知研｜对话研究工作台<\/title>/);
  assert.equal((dashboardHtml.match(/知研/g) || []).length >= 2, true);
  assert.equal((chatHtml.match(/知研/g) || []).length >= 2, true);
});

test('dashboard presents a research-focused hero and direct workspace navigation', () => {
  assert.match(dashboardHtml, /把复杂问题，[\s\S]*?拆解成有来源的答案/);
  assert.match(dashboardHtml, /href="chat\.html"/);
  assert.match(dashboardHtml, /id="research-form"/);
  assert.match(dashboardHtml, /id="projects-list"/);
});

test('dashboard and chat share the new responsive visual tokens', () => {
  for (const css of [dashboardCss, chatCss]) {
    assert.match(css, /--brand-ink:\s*#16233d/i);
    assert.match(css, /--brand-primary:\s*#3156d8/i);
    assert.match(css, /@media\s*\(max-width:\s*760px\)/i);
  }
  assert.match(dashboardCss, /\.hero-panel\s*\{/);
  assert.match(chatCss, /\.chat-header/);
});
