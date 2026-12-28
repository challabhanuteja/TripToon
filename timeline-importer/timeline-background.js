// Reads Timeline files in the background, so the page never freezes, even with ten years of travel.
// Same as readTimeline in timeline-read.js. Browsers that can't do this read the file on the page.

import { readTimeline as readHere, TimelineError } from './timeline-read.js';

const WORKER_URL = new URL('./timeline-worker.js', import.meta.url);

/** @returns {Promise<History>} rejects with a TimelineError when nothing useful is found */
export async function readTimeline(files) {
  files = files instanceof Blob ? [files] : [...files];
  const answer = await inWorker(files);
  if (!answer) return readHere(files);
  if (answer.error) throw new TimelineError(answer.error.code, answer.error.message);
  return answer.history;
}

// Resolves with nothing when the worker can't start or breaks in an unexpected way.
function inWorker(files) {
  return new Promise((resolve) => {
    let worker;
    const finish = (answer) => {
      worker?.terminate();
      resolve(answer);
    };
    try {
      worker = new Worker(WORKER_URL, { type: 'module' });
      worker.onmessage = (e) => finish(e.data);
      worker.onerror = worker.onmessageerror = (e) => {
        e.preventDefault?.();
        finish(null);
      };
      worker.postMessage(files);
    } catch {
      finish(null);
    }
  });
}
