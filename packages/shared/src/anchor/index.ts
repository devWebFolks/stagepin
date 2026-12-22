export type { Anchor, AnchorAttrs, ResolveResult, ResolveStatus, ResolveMethod } from './types';
export { buildSelector, stableClasses, isStableId } from './selector';
export { captureAnchor, type CapturePoint } from './capture';
export {
  resolveAnchor,
  candidateSearch,
  selectorClasses,
  isRenderedElement,
  showsSameContent,
  TEXT_MATCH_THRESHOLD,
  CANDIDATE_MIN_SCORE,
  CANDIDATE_MIN_LEAD,
  type ResolveOptions,
  type ScoredCandidate,
} from './resolve';
export { textSimilarity, levenshtein, collapseWhitespace, elementText } from './text';
export { cssEscape } from './css';
