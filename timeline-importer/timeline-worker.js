// The background half of timeline-background.js.
import { readTimeline, TimelineError } from './timeline-read.js';

onmessage = async (e) => {
  try {
    postMessage({ history: await readTimeline(e.data) });
  } catch (error) {
    // Error classes are lost on the way to the page, so send the parts.
    postMessage(error instanceof TimelineError ? { error: { code: error.code, message: error.message } } : null);
  }
};
