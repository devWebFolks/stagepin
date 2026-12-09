export type { Anchor, AnchorAttrs, ResolveResult, ResolveStatus, ResolveMethod } from './types';
export { buildSelector, stableClasses, isStableId } from './selector';
export { captureAnchor, type CapturePoint } from './capture';
export { resolveAnchor, isRenderedElement, TEXT_MATCH_THRESHOLD, type ResolveOptions } from './resolve';
export { textSimilarity, levenshtein, collapseWhitespace, elementText } from './text';
export { cssEscape } from './css';
