import { generatePlan, MODELS } from './lib/ai.js';
const $ = id => document.getElementById(id);
const form = document.createElement('form');
form.id = 'ai-form';
form.innerHTML = `<h2>Build a learning trail with Gemini</h2><p>Use the topic and level selected above. Your topic goes to Google. Streaming JSON is provisional until validated.</p><label for="ai-key">Gemini API key (this session only)</label><input id="ai-key" type="password" autocomplete="off" required><label for="ai-model">Model</label><select id="ai-model">${MODELS.map(m => `<option>${m}</option>`).join('')}</select><button class="primary small" id="ai-run">Generate learning plan</button> <button type="button" id="ai-cancel" class="text-button" disabled>Cancel</button><p id="ai-status" role="status" aria-live="polite"></p><pre id="ai-stream" aria-label="Provisional streamed JSON"></pre><div id="ai-plan"></div>`;
document.querySelector('main').append(form);
let controller;
$('ai-cancel').onclick = () => controller?.abort();
form.addEventListener('submit', async event => {
  event.preventDefault(); controller = new AbortController();
  $('ai-run').disabled = true; $('ai-cancel').disabled = false; $('ai-plan').replaceChildren(); $('ai-stream').textContent = '';
  const timeout = setTimeout(() => controller.abort(), 90000);
  try {
    const result = await generatePlan({ topic: $('topic').value.trim(), level: document.querySelector('input[name="level"]:checked').value, key: $('ai-key').value, model: $('ai-model').value, signal: controller.signal,
      onAttempt: n => { $('ai-status').textContent = n === 1 ? 'Streaming — awaiting validation…' : 'Validation failed. Retrying once with the error…'; $('ai-stream').textContent = ''; },
      onChunk: text => { $('ai-stream').textContent = text; }
    });
    $('ai-status').textContent = `Validated ✓ · ${result.attempts.length} attempt(s) · ${(result.latencyMs / 1000).toFixed(2)}s · first text ${(result.firstTokenMs / 1000).toFixed(2)}s`;
    const summary = document.createElement('p'); summary.textContent = result.data.summary; $('ai-plan').append(summary);
    for (const step of result.data.steps) {
      const card = document.createElement('article'); const title = document.createElement('h3'); title.textContent = step.title;
      const goal = document.createElement('p'); goal.textContent = step.goal;
      const link = document.createElement('a'); link.textContent = `Find videos: ${step.searchQuery}`; link.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(step.searchQuery)}`; link.target = '_blank'; link.rel = 'noreferrer'; card.append(title, goal, link); $('ai-plan').append(card);
    }
  } catch (e) { $('ai-status').textContent = e.name === 'AbortError' ? 'Generation cancelled or timed out.' : e.message; }
  finally { clearTimeout(timeout); $('ai-run').disabled = false; $('ai-cancel').disabled = true; controller = null; }
});
