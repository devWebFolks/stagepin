// Screen and voice recordings: the way to review-record.js, which holds all of it.
import type { CommentDTO } from '@stagepin/shared/schemas';
import { loadSibling } from './lazy';
import type { Recorder } from './record-page';

export const loadRecorder = () => loadSibling<Recorder>('review-record.js', '__stagepinRecord');

/** While a recording is made the page belongs to the person and the widget's own keys are off. */
export const isRecording = (host: Element) => host.hasAttribute('recording');

/** The app on screen when a recording is posted. It may not be the one that started it: a new path has a new one. */
export const posted: { show: (comment: CommentDTO) => void } = { show: () => undefined };
