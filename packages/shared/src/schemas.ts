import type { ProjectRole } from './roles';
import { z } from 'zod';
// By package name: the test server runs this file as it is, and Node needs a full path otherwise.
import type { Plan } from '@stagepin/shared/plans';
import { extensionOf, isFileType, MAX_ATTACHMENTS, type FileDTO } from '@stagepin/shared/attachments';
import { MAX_IMAGE_LINKS } from '@stagepin/shared/image-links';
import { MAX_MENTIONS } from '@stagepin/shared/mentions';
import { MAX_MOMENTS, RECORDING_MAX_BYTES, RECORDING_MAX_SECONDS, type VideoDTO } from '@stagepin/shared/recordings';
import { SITE_INDEX_MAX_BYTES, SITE_PACK_MAX_BYTES } from '@stagepin/shared/site-pack';
import { normalizeHost, splitSite, type SiteOrigins } from '@stagepin/shared/site';
import type { Anchor } from './anchor/types';
import type { Context } from './context';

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

// ---- Context (section 6.6) ----

const dim = z.number().int().min(0).max(100_000);

export const ContextSchema = z.object({
  viewport: z.object({ w: dim, h: dim }),
  screen: z.object({ w: dim, h: dim }),
  dpr: z.number().min(0).max(16),
  scroll: z.object({ x: z.number(), y: z.number() }),
  userAgent: z.string().max(1000),
  browser: z.object({ name: z.string().max(60), version: z.string().max(60) }).optional(),
  os: z.object({ name: z.string().max(60), version: z.string().max(60).optional() }).optional(),
  deviceType: z.enum(['desktop', 'tablet', 'mobile']),
  deviceModel: z.string().max(100).optional(),
  touch: z.boolean(),
  language: z.string().max(60),
  breakpoint: z.enum(['desktop', 'tablet', 'mobile-landscape', 'mobile-portrait']),
});

type ContextFromSchema = z.infer<typeof ContextSchema>;
const _contextSchemaMatchesType: (c: ContextFromSchema) => Context = (c) => c;
const _contextTypeMatchesSchema: (c: Context) => ContextFromSchema = (c) => c;
void _contextSchemaMatchesType;
void _contextTypeMatchesSchema;

// ---- Errors (section 5) ----

export const ERROR_CODES = [
  'host_not_allowed',
  'link_revoked',
  'unauthorized',
  'forbidden',
  'validation',
  'rate_limited',
  'quota_exceeded',
  /** A guest gave the email of someone on the team: they sign in instead. */
  'team_email',
  /** A guest gave an email someone already comments under: a code was sent to it, to be sent along. */
  'email_code',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export type ApiError = { error: { code: ErrorCode; message: string } };

// ---- Widget routes ----

export const ProjectKeySchema = z.string().regex(/^proj_[A-Za-z0-9]{16}$/);

export const BootRequestSchema = z.object({
  projectKey: ProjectKeySchema,
  /** The page the widget starts on, so a site with a path prefix stays off its host's other paths. */
  pageUrl: z.string().url().max(4000).optional(),
  /** Started by the Chrome extension, not by the code on the site. */
  extension: z.boolean().optional(),
});
export type BootRequest = z.infer<typeof BootRequestSchema>;
export type BootResponse = {
  enabled: boolean;
  projectName?: string;
  /** False when the project owner turned the automatic screenshot off. Absent from an older API, where it is on. */
  autoScreenshot?: boolean;
  /** The site has no picture yet: a signed-in widget takes a screenshot for the site card. */
  needsPreview?: boolean;
  /** The team has connected an account for videos, so people can record their screen. Absent from an older API. */
  recording?: boolean;
};

export const ListCommentsQuerySchema = z.object({
  projectKey: ProjectKeySchema,
  path: z.string().startsWith('/').max(2000).optional(),
});

/** R2 object key returned by POST /uploads: `<projectId>/<uuid>.<ext>`. */
export const SCREENSHOT_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|webp)$/;
export const SCREENSHOT_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const;
/** The same for a file: its ending is one of those `isFileType` knows. */
const FILE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.[a-z0-9]+$/;
export type UploadResponse = { screenshotPath: string };

/** The pictures to give links for, by the paths of their own routes. */
export const ImageLinksRequestSchema = z.object({ paths: z.array(z.string().max(200)).min(1).max(MAX_IMAGE_LINKS) });

export const UpdateCommentSchema = z
  .object({
    body: z.string().trim().min(1).max(5000).optional(),
    status: z.enum(['open', 'resolved']).optional(),
    /** Members only: marks an open thread as in work. */
    inReview: z.boolean().optional(),
    // Attaches a screenshot after creation (the automatic screenshot shows the comment's
    // own numbered pin, and the number only exists once the comment does).
    screenshotPath: z.string().regex(SCREENSHOT_PATH).optional(),
  })
  .refine((v) => v.body !== undefined || v.status !== undefined || v.inReview !== undefined || v.screenshotPath !== undefined, {
    message: 'Nothing to update',
  });

/** An uploaded file and the name to save it under. */
const NewFileSchema = z
  .object({
    path: z.string().regex(FILE_PATH),
    // Nothing that acts on a disk or turns the name around on screen.
    name: z.string().max(255).transform((name) => name.replace(/[\p{Cc}\p{Cf}\\/:*?"<>|]/gu, '_').trim()),
  })
  .refine(({ path, name }) => isFileType(extensionOf(path)) && extensionOf(name) === extensionOf(path), {
    message: 'The name does not fit the file',
    path: ['name'],
  });

/** Asks for a place in the team's video account. The file itself goes straight there. */
export const StartRecordingSchema = z.object({
  projectKey: ProjectKeySchema,
  size: z.number().int().min(1).max(RECORDING_MAX_BYTES, 'The recording is too large'),
  // A little over: the recorder stops on a timer.
  seconds: z.number().min(0).max(RECORDING_MAX_SECONDS + 10).transform(Math.round),
  voice: z.boolean(),
  /** Absent from an older recorder. */
  type: z.enum(['video/webm', 'video/mp4']).default('video/webm'),
});
/** How the browser sends the file: in Google's resumable PUTs, or with the tus protocol. */
export type UploadWay = 'put' | 'tus';
export type StartRecordingResponse = {
  id: string;
  uploadUrl: string;
  via: UploadWay;
  /** The sound is wanted by itself as well, for the transcript. */
  sendVoice: boolean;
};

const MomentSchema = z.object({
  at: z.number().min(0).max(RECORDING_MAX_SECONDS + 10),
  kind: z.enum(['page', 'click', 'point']),
  path: z.string().max(2000),
  tag: z.string().max(64).optional(),
  text: z.string().max(120).optional(),
  selector: z.string().max(2000).optional(),
});

export const CreateCommentSchema = z
  .object({
    projectKey: ProjectKeySchema,
    pageUrl: z.url().max(4000),
    /** May be empty only with a recording: what was said becomes the text. */
    body: z.string().trim().max(5000),
    parentId: z.uuid().optional(),
    anchor: AnchorSchema.optional(),
    context: ContextSchema.optional(),
    screenshotPath: z.string().regex(SCREENSHOT_PATH).optional(),
    /** Images the author added. */
    imagePaths: z.array(z.string().regex(SCREENSHOT_PATH)).max(MAX_ATTACHMENTS, `A comment can have up to ${MAX_ATTACHMENTS} files`).optional(),
    /** Files the author added, shown by their names. They count with the images. */
    files: z.array(NewFileSchema).max(MAX_ATTACHMENTS, `A comment can have up to ${MAX_ATTACHMENTS} files`).optional(),
    /** Ids from GET /people of those pinged with "@Name" in the body. */
    mentions: z.array(z.uuid()).max(MAX_MENTIONS, `A comment can mention up to ${MAX_MENTIONS} people`).optional(),
    /** A recording this person has uploaded, and what was on screen in it. */
    recordingId: z.uuid().optional(),
    moments: z.array(MomentSchema).max(MAX_MOMENTS).optional(),
  })
  .refine((v) => v.body.length > 0 || v.recordingId !== undefined, { message: 'Write a comment', path: ['body'] })
  .refine((v) => v.recordingId === undefined || v.parentId === undefined, { message: 'A reply cannot have a recording', path: ['recordingId'] })
  .refine((v) => {
    const paths = [...(v.imagePaths ?? []), ...(v.files ?? []).map((f) => f.path), ...(v.screenshotPath ? [v.screenshotPath] : [])];
    return new Set(paths).size === paths.length;
  }, { message: 'Each file can be attached once', path: ['imagePaths'] })
  .refine((v) => (v.imagePaths?.length ?? 0) + (v.files?.length ?? 0) <= MAX_ATTACHMENTS, {
    message: `A comment can have up to ${MAX_ATTACHMENTS} files`,
    path: ['files'],
  })
  .refine((v) => (v.parentId ? v.anchor === undefined : v.anchor !== undefined), {
    message: 'Root comments need an anchor; replies must not have one',
    path: ['anchor'],
  });
export type CreateCommentRequest = z.infer<typeof CreateCommentSchema>;

// ---- Comment DTO returned by the API ----

export type CommentStatus = 'open' | 'resolved';

export type AuthorKind = 'member' | 'guest';

/** Someone pinged in a text, under the name that stands in it after the @. */
export type MentionDTO = { name: string; isYou: boolean };

export type CommentReplyDTO = {
  id: string;
  parentId: string;
  authorName: string;
  authorKind: AuthorKind;
  /** Avatar path under the API base (`/v1/avatars/...`), or null for guests and members without one. */
  authorAvatar: string | null;
  body: string;
  /** Images the author added and people they mentioned. Absent from an older API. */
  imageCount?: number;
  files?: FileDTO[];
  mentions?: MentionDTO[];
  createdAt: string;
  /** True when the caller wrote it. */
  mine: boolean;
};

export type ResolvedByDTO = {
  name: string;
  /** Avatar path under the API base, or null without one. */
  avatar: string | null;
};

/** The member who marked an open thread as in work, and when. People see "In work"; the API's name for it is older. */
export type InReviewDTO = ResolvedByDTO & { at: string };

export type CommentDTO = {
  id: string;
  number: number;
  pageUrl: string;
  pagePath: string;
  authorName: string;
  authorKind: AuthorKind;
  /** Avatar path under the API base (`/v1/avatars/...`), or null for guests and members without one. */
  authorAvatar: string | null;
  body: string;
  status: CommentStatus;
  resolvedAt: string | null;
  /** Who resolved it; null while open, or for threads resolved before this was recorded. */
  resolvedBy: ResolvedByDTO | null;
  /** Set while the team works on an open thread; absent from an older API. */
  inReview?: InReviewDTO | null;
  anchor: Anchor;
  context: Context | null;
  hasScreenshot: boolean;
  /** The recording it was left with. Absent from an older API. */
  video?: VideoDTO | null;
  /** Images the reviewer added, without the automatic screenshot. Absent from an older API. */
  imageCount?: number;
  files?: FileDTO[];
  mentions?: MentionDTO[];
  createdAt: string;
  mine: boolean;
  /** Someone else wrote in the thread since the caller last opened it. Absent from an older API. */
  unread?: boolean;
  /** How many replies that is, once the comment itself has been read. */
  newReplies?: number;
  replies: CommentReplyDTO[];
};

/** `unreadElsewhere`: unread threads on the site's other pages. Absent from an older API. */
export type ListCommentsResponse = { comments: CommentDTO[]; unreadElsewhere?: number };
/** Marks one thread as read up to its message from `until`, or every thread of the site as it is now. */
export const MarkReadSchema = z.union([z.object({ id: z.uuid(), until: z.iso.datetime() }), z.object({ all: z.literal(true) })]);
export type MarkReadInput = z.infer<typeof MarkReadSchema>;
export type PageCount = { pagePath: string; pageUrl: string; open: number; total: number };
/** `path` omitted: counts per page plus every root comment across pages. */
export type ListPagesResponse = { pages: PageCount[]; comments: CommentDTO[] };
export type CreateCommentResponse = { comment: CommentDTO };
/** `reopened`: a guest's reply has opened the resolved thread again. Absent from an older API. */
export type CreateReplyResponse = { reply: CommentReplyDTO; reopened?: boolean };
export type UpdateCommentResponse = { comment: CommentDTO } | { reply: CommentReplyDTO };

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
/** The review token to put into a shareable comment link; null when none can be given. */
export type ShareTokenResponse = { reviewToken: string | null };
/** Label of the project's one review link, made when it is first needed and kept from then on. */
export const PROJECT_LINK_LABEL = 'Project link';
/** Older projects also have a link with this label, made by the widget. It works, but the project link goes first. */
export const COMMENT_LINKS_LABEL = 'Comment links';

/**
 * A client's name and email. The email identifies the client within the workspace (one
 * profile across browsers and devices); it is optional only for widgets cached from
 * before it was asked for.
 */
export const GuestMeRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(60),
  email: z.string().trim().toLowerCase().max(320).pipe(z.email()).optional(),
  /** From the email, after an `email_code` answer. */
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6 digits from the email').optional(),
});
export type GuestMeResponse = { guestId: string; displayName: string; email: string | null };

export const MemberTokenRequestSchema = z.object({
  projectKey: ProjectKeySchema,
  origin: z.url().max(2000),
});
export type MemberTokenResponse = {
  token: string;
  expiresAt: string;
  /** The member's profile, so the widget can show their name and avatar at once. */
  displayName?: string;
  avatarUrl?: string | null;
};

/** The site's link, opened in the dashboard by anyone, signed in or not. `to` is the page to open. */
export const OpenLinkRequestSchema = z.object({
  reviewToken: ReviewTokenSchema,
  // As long as a comment's pageUrl can be, with room for its #hash.
  to: z.string().max(4100).optional(),
});
/** Where to go next: the site, with what the widget needs to let this person in. */
export type OpenLinkResponse = { url: string };

/** The widget swaps the code from the address for the member's session. */
export const SiteCodeRequestSchema = z.object({
  projectKey: ProjectKeySchema,
  code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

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

export const LoginCodeSchema = z.object({
  email: z.email().max(320),
  code: z.string().regex(/^\d{6}$/),
});

/** The token from the link in the sign-in email. */
export const VerifyLinkSchema = z.object({ token: z.string().min(1).max(200) });

export const PasswordLoginSchema = z.object({
  email: z.email().max(320),
  password: z.string().min(1).max(200),
});

export type PasswordLoginResponse = { session: string };

/** Which sign-in methods the API has switched on. */
export type AuthProvidersResponse = { google: boolean; password: boolean };

export type MeResponse = {
  /** `avatarUrl` is a path under the API base (`/v1/avatars/...`). */
  user: { id: string; email: string; displayName?: string | null; avatarUrl?: string | null };
  workspace: { id: string; name: string };
};

/** Profile update from the dashboard. A null avatar removes it. */
export const AVATAR_MAX_LENGTH = 200_000;
export const UpdateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(80).nullable().optional(),
  avatar: z
    .string()
    .max(AVATAR_MAX_LENGTH)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'Must be a PNG, JPEG or WebP data URL')
    .nullable()
    .optional(),
});
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

// ---- Projects and review links ----

// Site addresses live in site.ts, which the extension uses without zod.
export { normalizeHost, siteAddress, siteMatchesUrl, siteOrigins, sitesIncludeHost, sitesMatchUrl, splitSite, withoutPageSlash, type SiteOrigins } from '@stagepin/shared/site';

const HOST_PATTERN = '(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*';
// Path segments: URL-safe characters except *, so a wildcard is never read as a literal path.
const PATH_PATTERN = "(?:/[A-Za-z0-9._~%!$&'()+,;=:@-]+)*";

/** A hostname with an optional path prefix; no scheme, port, query or wildcard. */
export const HostnameSchema = z
  .string()
  .transform(normalizeHost)
  .pipe(
    z
      .string()
      .min(1, 'Enter a site address such as acme.webflow.io')
      .max(500)
      .refine((v) => splitSite(v).host.length <= 253, 'That host name is too long')
      .regex(
        new RegExp(`^${HOST_PATTERN}${PATH_PATTERN}$`),
        'Enter a site address such as acme.webflow.io or user.github.io/site (no wildcards)',
      )
      .refine((v) => splitSite(v).host.includes('.') || splitSite(v).host === 'localhost', 'Enter the whole address, such as acme.webflow.io'),
  );

export const AllowedHostsSchema = z.array(HostnameSchema).max(50);

export const CreateProjectSchema = z.object({
  name: z.string().trim().min(1).max(120),
  allowedHosts: AllowedHostsSchema.default([]),
  /** The site comes as an archive: it gets an address of ours, and `allowedHosts` does not count. */
  hosted: z.boolean().optional(),
});

/** A site's files, packed by the dashboard (see site-pack.ts), about to be sent to the storage. */
export const StartUploadSchema = z
  .object({
    fileName: z.string().trim().min(1).max(255),
    size: z.number().int().min(1).max(SITE_PACK_MAX_BYTES, `A site can take up to ${SITE_PACK_MAX_BYTES / 1024 / 1024} MB`),
    indexStart: z.number().int().min(0),
  })
  .refine((v) => v.indexStart < v.size, { message: 'Must be inside the file', path: ['indexStart'] })
  .refine((v) => v.size - v.indexStart <= SITE_INDEX_MAX_BYTES, { message: 'The names of the files take too much room', path: ['indexStart'] });
export type StartUploadInput = z.infer<typeof StartUploadSchema>;
export type StartUploadResponse = { id: string; uploadUrl: string };

export const UpdateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    allowedHosts: AllowedHostsSchema.optional(),
    archived: z.boolean().optional(),
    autoScreenshot: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

/** A site nobody has used for this long goes to the archive by itself. */
export const AUTO_ARCHIVE_DAYS = 30;
/** An archived site is deleted after this long, with its comments and files. */
export const ARCHIVE_KEPT_DAYS = 90;

export type ProjectDTO = {
  id: string;
  name: string;
  publicKey: string;
  allowedHosts: string[];
  /** Where a host opens when that is not https on the usual port, for siteAddress(). Absent from an older API. */
  origins?: SiteOrigins;
  /** The plan of the site's owner, which holds for everyone on the site. Absent from an older API. */
  plan?: Plan;
  /** Uploaded as an archive and shown at an address of ours. Absent from an older API. */
  hosted?: boolean;
  /** The archive people see now; null until the first one has arrived. */
  upload?: { fileName: string; uploadedAt: string } | null;
  archivedAt: string | null;
  /** Archived by the daily job, not by the owner. Absent from an older API. */
  autoArchived?: boolean;
  /** Comments get a screenshot of the reviewer's screen. Absent from an older API, where it is on. */
  autoScreenshot?: boolean;
  openComments: number;
  /** Threads with something the caller has not read. Absent from an older API. */
  unread?: number;
  /** When the widget last started on a staging host; null until it is installed. */
  widgetSeenAt: string | null;
  /** Newest comment or reply by anyone, and by a guest. */
  lastCommentAt: string | null;
  lastGuestCommentAt: string | null;
  /** The site's own sharing picture (og:image), read when the install is checked or the widget first runs. */
  previewImageUrl?: string | null;
  /** Names the one screenshot the widget took of the top of the home page; load it from /projects/:id/preview/:shot. */
  previewShot?: string | null;
  /** The review token of the site's one link, for siteLink(). Null while archived or without an address. */
  linkToken?: string | null;
  createdAt: string;
  /** 'owner': a project of the caller's workspace. The others: the caller was invited into it. */
  role: ProjectRole;
  /** Display name of the workspace owner, shown on projects shared with the caller. */
  ownerName: string;
};
/** `hosting`: this API can take a site as an archive. */
/** `plan` is the caller's own. Absent from an older API, which has no limits. */
export type ProjectsResponse = { projects: ProjectDTO[]; hosting?: boolean; plan?: Plan };
export type ProjectResponse = { project: ProjectDTO };

export type PlanInfo = {
  name: Plan;
  /** When Unlimited was opened; null on Free. */
  since: string | null;
  /** A request for Unlimited that waits for an answer. */
  requestedAt: string | null;
  /** The team of the active sites with its owner and open invites, each counted once: what the limit goes by. */
  people: number;
};
export type PlanResponse = { plan: PlanInfo };
export const RequestPlanSchema = z.object({ note: z.string().trim().max(500).optional() });
/** The token from the link in the email that asks to approve. */
export const PlanTokenSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
export type PlanRequestDTO = {
  name: string;
  email: string;
  note: string;
  requestedAt: string;
  approvedAt: string | null;
  sites: number;
  people: number;
  comments: number;
};

/** What the caller's own sites use, archived ones included. Sizes are in bytes. */
export type UsageResponse = {
  activeSites: number;
  archivedSites: number;
  /** Uploaded as a .zip and hosted by us. */
  uploadedSites: number;
  /** The owner and everyone invited to any of the sites, each counted once. */
  teamMembers: number;
  pendingInvites: number;
  /** People without an account who gave a name. */
  guests: number;
  comments: number;
  replies: number;
  /** Comments and replies of the last 30 days. */
  recentComments: number;
  /** Pages that have a comment. */
  pages: number;
  attachments: number;
  screenshots: number;
  commentBytes: number;
  siteBytes: number;
  slackSites: number;
  agentKeys: number;
};

export const InstallCheckRequestSchema = z.object({ url: z.url().max(2000) });
export type InstallCheckResponse = { installed: boolean; reason?: string };

export const CreateReviewLinkSchema = z.object({
  label: z.string().trim().min(1).max(120),
  targetUrl: z.url().max(2000),
});
export const UpdateReviewLinkSchema = z.object({ revoked: z.literal(true) });

export type ReviewLinkGuestDTO = {
  id: string;
  displayName: string | null;
  /** The client profile this guest belongs to, by email; null when no email was given. */
  clientId?: string | null;
  email?: string | null;
  createdAt: string;
  /** Comments and replies this guest wrote, not deleted. Absent from an older API. */
  comments?: number;
};
export type ReviewLinkDTO = {
  id: string;
  label: string;
  createdAt: string;
  revokedAt: string | null;
  /** Full link to share; null when revoked or created before links were stored. */
  url: string | null;
  guests: ReviewLinkGuestDTO[];
};
export type ReviewLinksResponse = { links: ReviewLinkDTO[] };
/** The raw token is returned at creation; the URL can be read again from the list. */
export type CreateReviewLinkResponse = { link: ReviewLinkDTO; token: string; url: string };

// ---- Viewers ----

/** Someone who has the staging site open, or had it open before. */
export type ViewerDTO = {
  id: string;
  /** Null for a client who has not given a name yet; listed only while online. */
  name: string | null;
  avatarUrl: string | null;
  isMember: boolean;
  isYou: boolean;
  online: boolean;
  seenAt: string;
};
export type ViewersResponse = { viewers: ViewerDTO[] };

// ---- People to mention ----

/** Someone who can be pinged with @: the project's team, and clients who gave an email. */
export type PersonDTO = {
  id: string;
  name: string;
  avatarUrl: string | null;
  isMember: boolean;
  isYou: boolean;
};
export type PeopleResponse = { people: PersonDTO[] };

// ---- Dashboard comments table ----

export type ProjectCommentRow = {
  id: string;
  number: number;
  pageUrl: string;
  pagePath: string;
  authorName: string;
  /** Avatar path under the API base; absent from an API deployed before profiles. */
  authorAvatar?: string | null;
  /** A client author's email (team only). Absent from an API deployed before client profiles. */
  authorEmail?: string | null;
  /** The comment's text. Absent from an API deployed before the dashboard showed it. */
  body?: string;
  status: CommentStatus;
  /** Absent from an API deployed before "resolved by" was shown. */
  resolvedAt?: string | null;
  resolvedBy?: ResolvedByDTO | null;
  inReview?: InReviewDTO | null;
  viewport: { w: number; h: number } | null;
  /** Display labels from the stored context, such as `Chrome 131.0.6778.86`, `macOS 15.1`, `iPhone (mobile)`. */
  browser: string | null;
  os: string | null;
  device: string | null;
  /** The kind of screen the comment is about, for the icon. Absent from an older API. */
  screen?: 'desktop' | 'tablet' | 'mobile' | null;
  replies: number;
  hasScreenshot: boolean;
  /** Images the reviewer added, without the automatic screenshot. Absent from an older API. */
  imageCount?: number;
  /** Other files the reviewer added. Absent from an older API. */
  fileCount?: number;
  /** How long its recording is, when it has one. */
  videoSeconds?: number | null;
  createdAt: string;
  /** As in CommentDTO. Absent from an older API. */
  unread?: boolean;
  newReplies?: number;
};
/** Dashboard: one thread with its replies, for the comment sheet. */
export type ProjectThreadResponse = { comment: CommentDTO };
/** Dashboard: resolve or reopen a root comment, or mark it as in work. */
export const UpdateProjectCommentSchema = z
  .object({ status: z.enum(['open', 'resolved']).optional(), inReview: z.boolean().optional() })
  .refine((v) => v.status !== undefined || v.inReview !== undefined, { message: 'Nothing to update' });
const CommentIdsSchema = z.array(z.uuid()).min(1).max(200);
/** The same change for several comments. */
export const UpdateProjectCommentsSchema = z
  .object({
    ids: CommentIdsSchema,
    status: z.enum(['open', 'resolved']).optional(),
    inReview: z.boolean().optional(),
  })
  .refine((v) => v.status !== undefined || v.inReview !== undefined, { message: 'Nothing to update' });
/** Dashboard: root comments to delete for good, with their replies. */
export const DeleteProjectCommentsSchema = z.object({ ids: CommentIdsSchema });
export type UpdateProjectCommentInput = z.infer<typeof UpdateProjectCommentSchema>;

/** Dashboard: root comments to hand to an AI agent as one text. */
export const ExportCommentsSchema = z.object({ ids: z.array(z.uuid()).min(1).max(500, 'Up to 500 comments fit in one text. Pick a page first.') });
export type ExportCommentsResponse = { markdown: string; count: number };
/** An AI agent the caller let read the site's open comments. */
export type AgentDTO = { id: string; name: string; createdAt: string; lastUsedAt: string | null };
export type AgentsResponse = { agents: AgentDTO[] };

/** What an agent that signs in asks for, as it came in the address of the dashboard's page. */
export const AgentAccessSchema = z.object({
  clientId: z.string().min(1).max(8000),
  redirectUri: z.string().min(1).max(500),
  codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  state: z.string().max(2000).optional(),
  resource: z.string().max(500).optional(),
});
export type AgentAccessInput = z.infer<typeof AgentAccessSchema>;
/** `host` is the website the answer goes to; null when that is an app on this computer. */
export type AgentRequestDTO = { agent: string; site: string; host: string | null; cancelUrl: string };
export type AgentAllowedResponse = { url: string };

export type ProjectCommentsResponse = { comments: ProjectCommentRow[] };

/** Slack Incoming Webhook URLs only: anything else would let the API post to arbitrary hosts. */
export const SlackWebhookUrlSchema = z
  .string()
  .trim()
  .max(500)
  .regex(/^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+$/, 'Paste a Slack Incoming Webhook URL (https://hooks.slack.com/services/…)');
export const ConnectSlackSchema = z.object({ webhookUrl: SlackWebhookUrlSchema });
/** What a service sends back after "Connect": a one-time code and our own signed state. */
export const ConnectOAuthSchema = z.object({ code: z.string().min(1).max(500), state: z.string().min(1).max(2000) });
/** Where the browser goes to allow it, and in Slack to pick a channel. */
export type AuthorizeResponse = { url: string };
/** One connected notification channel; the secret itself never leaves the API. */
export type NotificationChannelDTO = { connected: boolean; hint: string | null; connectedAt: string | null };
export type SlackChannelDTO = NotificationChannelDTO & {
  /** The Slack channel, e.g. `#design`. Null for a webhook pasted by hand: Slack does not say where it posts. */
  channel: string | null;
  /** The Slack workspace's name, when Slack told us. */
  team: string | null;
  /** True when the server has the Slack app's keys; otherwise people paste a webhook. */
  oneClick: boolean;
};
/** Dashboard: notification settings of a project. More channels (email, ...) are added here later. */
export type ProjectNotificationsResponse = { slack: SlackChannelDTO };

/** Where recordings can be kept. */
export const VideoKindSchema = z.enum(['drive', 'vimeo']);
export type VideoKind = z.infer<typeof VideoKindSchema>;
/** The account recordings go to. One for all sites of the workspace, so only its owner changes it. */
export type VideoAccountDTO = {
  /** The server has the keys of our Google app; without them there is nothing to connect. */
  available: boolean;
  /** Null while nothing is connected: then nobody can record. */
  kind: VideoKind | null;
  account: string | null;
  connectedAt: string | null;
};

// ---- Team: project members and invite links ----

/** Invite tokens have the same shape as review tokens (32 random bytes, base64url). */
export const InviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export type ProjectMemberDTO = {
  userId: string;
  name: string;
  email: string;
  /** Avatar path under the API base, or null without one. */
  avatarUrl: string | null;
  role: ProjectRole;
  /** When they joined the project; for the owner, when the project was created. */
  joinedAt: string;
  /** True for the caller. */
  me: boolean;
};

/** An invite is sent to one address, and only the account with that address can accept it. */
export const CreateInviteSchema = z.object({
  email: z.string().trim().toLowerCase().max(320).pipe(z.email('Enter a valid email')),
});

/** Changes what an invited person may do. The owner stays the owner. */
export const UpdateMemberSchema = z.object({ role: z.enum(['full', 'member']) });

export type ProjectInviteDTO = {
  id: string;
  /** Who it was sent to, the only one who can use it. */
  email: string;
  /** The link to send; it works once. Null in the widget's lists, where the staging site could read it. */
  url: string | null;
  createdAt: string;
  expiresAt: string;
};

/** Invites not used yet: all of them for who manages the site, the ones they sent for a member. */
export type ProjectTeamResponse = {
  members: ProjectMemberDTO[];
  invites: ProjectInviteDTO[];
  /** People from the caller's own other sites who are not on this one. Absent in the widget. */
  suggestions?: { name: string; email: string }[];
};
/** `emailed` is false when the mail could not be sent, so the link has to be passed on by hand. */
export type CreateInviteResponse = { invite: ProjectInviteDTO; team: ProjectTeamResponse; emailed: boolean };

/** What the invite page shows before joining. */
export type InvitePreviewResponse = {
  projectName: string;
  /** Whose invite it is, partly hidden: whoever reads it may be a stranger. */
  email: string;
  /** Whether the signed-in account is the invited one; null when signed out. */
  forMe: boolean | null;
  inviterName: string;
  inviterAvatar: string | null;
  status: 'valid' | 'expired' | 'used' | 'revoked';
};
export type AcceptInviteResponse = { projectId: string };
