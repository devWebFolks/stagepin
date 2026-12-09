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

// ---- Sessions (M1) ----

/** Claims carried by widget JWTs. Signed HS256 by the API; the widget only reads `kind`. */
export type WidgetTokenClaims =
  | { kind: 'member'; sub: string; pid: string; exp: number; iat: number }
  | { kind: 'guest'; sub: string; pid: string; rlid: string; exp: number; iat: number };

export const ReviewTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const GuestSessionRequestSchema = z.object({
  projectKey: ProjectKeySchema,
  reviewToken: ReviewTokenSchema,
});
export type GuestSessionResponse = { token: string; guestId: string };

export const GuestMeRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(60),
  email: z.email().max(320).optional(),
});
export type GuestMeResponse = { guestId: string; displayName: string; email: string | null };

export const MemberTokenRequestSchema = z.object({
  projectKey: ProjectKeySchema,
  origin: z.url().max(2000),
});
export type MemberTokenResponse = { token: string; expiresAt: string };

// ---- Dashboard auth ----

/** Relative dashboard path to return to after sign-in. */
export const NextPathSchema = z
  .string()
  .max(2000)
  .regex(/^\/(?!\/)/, 'Must be a relative path');

export const MagicLinkRequestSchema = z.object({
  email: z.email().max(320),
  next: NextPathSchema.optional(),
});

export type MeResponse = {
  user: { id: string; email: string };
  workspace: { id: string; name: string };
};

// ---- Projects and review links ----

/** Exact hostname, no scheme, port, path or wildcard. */
export const HostnameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/, 'Use a bare hostname such as acme.webflow.io');

export const AllowedHostsSchema = z.array(HostnameSchema).max(50);

export const CreateProjectSchema = z.object({
  name: z.string().trim().min(1).max(120),
  allowedHosts: AllowedHostsSchema.default([]),
});

export const UpdateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    allowedHosts: AllowedHostsSchema.optional(),
    archived: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export type ProjectDTO = {
  id: string;
  name: string;
  publicKey: string;
  allowedHosts: string[];
  archivedAt: string | null;
  openComments: number;
  createdAt: string;
};
export type ProjectsResponse = { projects: ProjectDTO[] };
export type ProjectResponse = { project: ProjectDTO };

export const InstallCheckRequestSchema = z.object({ url: z.url().max(2000) });
export type InstallCheckResponse = { installed: boolean; reason?: string };

export const CreateReviewLinkSchema = z.object({
  label: z.string().trim().min(1).max(120),
  targetUrl: z.url().max(2000),
});
export const UpdateReviewLinkSchema = z.object({ revoked: z.literal(true) });

export type ReviewLinkGuestDTO = { id: string; displayName: string | null; createdAt: string };
export type ReviewLinkDTO = {
  id: string;
  label: string;
  createdAt: string;
  revokedAt: string | null;
  guests: ReviewLinkGuestDTO[];
};
export type ReviewLinksResponse = { links: ReviewLinkDTO[] };
/** The raw token and full URL are returned once, at creation. */
export type CreateReviewLinkResponse = { link: ReviewLinkDTO; token: string; url: string };
