import { z } from 'zod';
import type { Anchor } from './anchor/types';

// ---- Anchor (section 6.4) ----

const shortText = z.string().max(2000);

export const AnchorSchema = z.object({
  reviewId: shortText.optional(),
  selector: z.string().min(1).max(2000),
  tag: z.string().min(1).max(64),
  text: z.string().max(120),
  attrs: z.object({
    id: shortText.optional(),
    href: shortText.optional(),
    src: shortText.optional(),
    alt: shortText.optional(),
    name: shortText.optional(),
    ariaLabel: shortText.optional(),
  }),
  section: z
    .object({ selector: z.string().min(1).max(2000), heading: z.string().max(120).optional() })
    .optional(),
  listItem: z
    .object({
      selector: z.string().min(1).max(2000),
      index: z.number().int().min(0),
      text: z.string().max(120),
    })
    .optional(),
  offset: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }),
  fallback: z.object({
    pageX: z.number(),
    pageY: z.number(),
    docWidth: z.number().min(0),
    docHeight: z.number().min(0),
  }),
});

// Compile-time check that the schema and the hand-written type stay in sync.
type AnchorFromSchema = z.infer<typeof AnchorSchema>;
const _anchorSchemaMatchesType: (a: AnchorFromSchema) => Anchor = (a) => a;
const _anchorTypeMatchesSchema: (a: Anchor) => AnchorFromSchema = (a) => a;
void _anchorSchemaMatchesType;
void _anchorTypeMatchesSchema;

// ---- Errors (section 5) ----

export const ERROR_CODES = [
  'host_not_allowed',
  'link_revoked',
  'unauthorized',
  'forbidden',
  'validation',
  'rate_limited',
  'quota_exceeded',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export type ApiError = { error: { code: ErrorCode; message: string } };

// ---- Widget routes ----

export const ProjectKeySchema = z.string().regex(/^proj_[A-Za-z0-9]{16}$/);

export const BootRequestSchema = z.object({ projectKey: ProjectKeySchema });
export type BootRequest = z.infer<typeof BootRequestSchema>;
export type BootResponse = { enabled: boolean; projectName?: string };

export const ListCommentsQuerySchema = z.object({
  projectKey: ProjectKeySchema,
  path: z.string().startsWith('/').max(2000).optional(),
});

export const CreateCommentSchema = z
  .object({
    projectKey: ProjectKeySchema,
    pageUrl: z.url().max(4000),
    body: z.string().trim().min(1).max(5000),
    parentId: z.uuid().optional(),
    anchor: AnchorSchema.optional(),
  })
  .refine((v) => (v.parentId ? v.anchor === undefined : v.anchor !== undefined), {
    message: 'Root comments need an anchor; replies must not have one',
    path: ['anchor'],
  });
export type CreateCommentRequest = z.infer<typeof CreateCommentSchema>;

// ---- Comment DTO returned by the API ----

export type CommentStatus = 'open' | 'resolved';

export type CommentReplyDTO = {
  id: string;
  parentId: string;
  authorName: string;
  body: string;
  createdAt: string;
};

export type CommentDTO = {
  id: string;
  number: number;
  pageUrl: string;
  pagePath: string;
  authorName: string;
  body: string;
  status: CommentStatus;
  anchor: Anchor;
  createdAt: string;
  replies: CommentReplyDTO[];
};

export type ListCommentsResponse = { comments: CommentDTO[] };
export type PageCount = { pagePath: string; pageUrl: string; open: number; total: number };
export type ListPagesResponse = { pages: PageCount[] };
export type CreateCommentResponse = { comment: CommentDTO };
