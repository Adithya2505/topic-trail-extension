import { runAgent, safeLog } from './lib/agent.js';
import { formatDuration } from './lib/recommend.js';

export function mountAgent(context) {
  const el = id => document.getElementById(id);
  const form = el('agent');
  let controller, transcript;
  const status = el('agent-status');
  const trace = el('trace');
  const output = el('agent-output');
  function append(parent, tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  }
  function record(event) {
    transcript.push(event);
    if (event.turn) status.textContent = 'Gemini • Turn ' + event.turn + ' • ' + event.historyLength + ' messages';
    if (event.call) {
      const row = append(trace, 'details', '');
      append(row, 'summary', event.call.name);
      append(row, 'pre', JSON.stringify(event.call.args, null, 2));
      if (event.call.args?.purpose) append(trace, 'p', event.call.args.purpose);
    }
    if (event.result) {
      const r = event.result;
      const row = append(trace, 'details', '');
      append(row, 'summary', r.error || (r.name ? 'Saved • ' + r.name : r.duration ?
        r.duration + (r.fits ? ' • Fits' : ' • Over budget') : r.videos.length + ' videos'));
      append(row, 'pre', JSON.stringify(r, null, 2));
      if (r.name) {
        append(output, 'strong', r.name + ' • ' + r.duration);
        for (const v of r.videos) {
          const link = append(output, 'a', formatDuration(v.seconds) + '  ' + v.title);
          link.href = 'https://www.youtube.com/watch?v=' + v.id;
          link.target = '_blank';
          link.rel = 'noreferrer';
        }
      }
    }
    if (event.feedback) append(trace, 'p', event.feedback);
  }
  el('agent-demo').onclick = () => {
    el('agent-source').value = 'sample';
    el('minutes').value = 45;
    el('goal').value = 'Rank the chapters, check the full series first, then keep the longest consecutive prefix that fits.';
  };
  el('agent-stop').onclick = () => controller?.abort();
  el('clear-data').addEventListener('click', () => { controller?.abort(); el('agent-key').value = ''; });
  form.onsubmit = async event => {
    event.preventDefault();
    if (controller) return;
    controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);
    const key = el('agent-key').value;
    const sample = el('agent-source').value === 'sample';
    transcript = [];
    trace.replaceChildren();
    output.replaceChildren();
    el('agent-inputs').disabled = true;
    el('agent-stop').hidden = false;
    el('export-log').hidden = true;
    let youtubeKey;
    try {
      const ctx = context(sample);
      youtubeKey = ctx.youtubeKey;
      if (!sample && !youtubeKey) throw Error('Connect YouTube in Settings or choose the sample catalog.');
      const answer = await runAgent({ ...ctx, sample, signal, key, model: el('agent-model').value,
        goal: el('goal').value.trim(), minutes: Number(el('minutes').value), onEvent: record });
      append(output, 'p', answer.text);
      status.textContent = answer.saved ? 'Saved locally in Playlists' : 'No playlist saved';
    } catch (e) {
      status.textContent = signal.aborted ? 'Run stopped. Any completed save is in Playlists.' : e.message;
      record({ stopped: status.textContent });
    } finally {
      const json = safeLog(transcript, key, youtubeKey);
      el('export-log').onclick = () => {
        const a = document.createElement('a');
        a.download = 'topictrail-' + Date.now() + '.json';
        a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      };
      el('export-log').hidden = false;
      el('agent-inputs').disabled = false;
      el('agent-stop').hidden = true;
      controller = null;
    }
  };
}
