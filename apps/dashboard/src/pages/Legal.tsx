import type { ReactNode } from 'react';
import { ArrowLeftIcon } from 'lucide-react';
import { BRAND, LEGAL } from '@stagepin/shared/brand';
import { ARCHIVE_KEPT_DAYS, AUTO_ARCHIVE_DAYS } from '@stagepin/shared/schemas';
import { AppLink } from '@/components/auth-parts';
import { Logo } from '@/components/logo';
import { Separator } from '@/components/ui/separator';

/** A long text page that anyone can open, signed in or not. */
function LegalShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:px-6">
          <AppLink to="/" className="rounded-md">
            <Logo />
          </AppLink>
          <AppLink to="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            Back to {BRAND.name}
          </AppLink>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
        <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated {LEGAL.updated}</p>
        <Separator className="my-8" />
        <div className="flex max-w-prose flex-col gap-4 text-base leading-7 text-pretty [&_a]:font-medium [&_a]:text-primary [&_a]:underline-offset-4 hover:[&_a]:underline [&_h2]:mt-6 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-tight [&_li]:mt-1 [&_ul]:list-disc [&_ul]:pl-6">
          {children}
        </div>
        <Separator className="my-10" />
        <p className="text-sm text-muted-foreground">
          Questions? Write to <a href={`mailto:${LEGAL.contact}`} className="font-medium text-foreground underline underline-offset-4">{LEGAL.contact}</a>.
        </p>
      </main>
    </div>
  );
}

const mail = <a href={`mailto:${LEGAL.contact}`}>{LEGAL.contact}</a>;

export function TermsPage() {
  return (
    <LegalShell title="Terms of service">
      <p>
        {BRAND.name} is run by {LEGAL.operator}. It lets a team pin comments right on the pages of a website they are building
        and invite anyone else, a client or a colleague, to do the same through a link. By creating an account or leaving a comment you agree to these terms.
      </p>
      <h2>Your account</h2>
      <p>
        You sign in with Google or with a code we send to your email. Keep access to that email safe: anyone who can read it can
        sign in as you. You are responsible for the sites you add and for the people you invite to them.
      </p>
      <h2>Your content</h2>
      <p>
        Comments, screenshots, images and site addresses you add stay yours. You give us the right to store, process and show them
        only to run {BRAND.name} for you and the people you share a site with. Do not add content you have no right to share, and
        do not install the review script on sites you do not control.
      </p>
      <h2>Acceptable use</h2>
      <ul>
        <li>No attempts to break, overload or get around the limits of the service.</li>
        <li>No spam, malware or unlawful content in comments or uploads.</li>
        <li>No access to sites you were not invited to.</li>
      </ul>
      <p>We may suspend an account that breaks these rules.</p>
      <h2>Availability</h2>
      <p>
        {BRAND.name} is provided as it is. We work to keep it running and your data safe, but we cannot
        promise it will always be available or free of errors. To the extent the law allows, we are not liable for indirect
        losses or for content that users add.
      </p>
      <h2>Leaving, and changes to these terms</h2>
      <p>
        You can stop using {BRAND.name} at any time and ask us to delete your account at {mail}. We may change these terms; when
        a change matters, we will say so in the app or by email before it applies.
      </p>
    </LegalShell>
  );
}

export function PrivacyPage() {
  return (
    <LegalShell title="Privacy policy">
      <p>
        This policy explains what {LEGAL.operator} collects when you use {BRAND.name}, why, and what you can do about it. We
        collect only what the product needs and never sell personal data.
      </p>
      <h2>What we collect</h2>
      <ul>
        <li>Account details: your email address, and the name and picture you add. From Google we take only your email address. If you ask for the Unlimited plan, also the note you write.</li>
        <li>Content: comments, replies, mentions, images and files you add, with the page address, browser, device, language and screen size.</li>
        <li>
          Screenshots: each new comment comes with a picture of what its author saw on the page, unless the site's owner turned
          this off.
        </li>
        <li>Recordings: your screen, and your voice or the page's sound if you turn them on, only when you start a recording in a comment and allow it in the browser.</li>
        <li>Uploaded sites: the files of a site you upload as a .zip. Anyone who has its address can open it.</li>
        <li>Guests: the name and email of people who comment through a share link. Only the site's team sees that email.</li>
        <li>Visits: when you last had a site open with the widget. Everyone on that site sees it next to your name.</li>
        <li>Security records: the IP address of sign-in requests, and a scrambled form of a guest's IP address, kept for up to two days to limit abuse.</li>
      </ul>
      <h2>Why we use it</h2>
      <p>
        To sign you in, show comments to the people you work with, send sign-in codes, invites, mentions and news of
        comments by email, and keep the service safe. We do not use your data for advertising, and we run no analytics or tracking cookies.
      </p>
      <h2>Who processes it for us</h2>
      <ul>
        <li>Supabase: the database, the API and the storage of all files, uploaded sites included.</li>
        <li>Resend: delivery of our emails.</li>
        <li>Google: sign-in, only if you choose Continue with Google.</li>
        <li>
          Google Drive: screen and voice recordings left in comments, only if the site's owner connects their Drive. We see only the files {BRAND.name} has made there, use them only to show the recordings, and anyone who has a recording's link can watch it.
        </li>
        <li>Groq: the voice of a recording, to write down what was said. We do not keep the sound itself.</li>
        <li>Vercel: hosting of this dashboard, of the review script and of the sites uploaded to {BRAND.name}.</li>
        <li>GitHub Pages: our old address, which sends you to this one and still gives the review script to sites that load it from there.</li>
        <li>Slack: new comments with their author's name, and the email too for a guest, only if the site's team connects a channel.</li>
      </ul>
      <h2>How long we keep it</h2>
      <p>
        Account data stays while your account exists. Resolved comments, with their replies, screenshots, images and files, are deleted
        365 days after they were resolved, and so is a recording. A site nobody uses for {AUTO_ARCHIVE_DAYS} days is archived, and an archived site is deleted
        with all its comments and files, an uploaded site included, after {ARCHIVE_KEPT_DAYS} days, or at once when its owner deletes it there. Sign-in codes and links expire after 15 minutes and work only once.
      </p>
      <h2>Storage in your browser</h2>
      <p>
        The dashboard keeps your session in your browser's local storage and remembers whether the sidebar is folded in a
        cookie. On the sites you review, the widget keeps your session, name and email in local storage. All of this is there to
        make the app work; nothing is shared with third parties.
      </p>
      <h2>Your rights</h2>
      <p>
        You can see, correct, export or delete your data, and object to how we use it. Write to {mail} and we will answer within
        30 days. You can also complain to your data protection authority.
      </p>
    </LegalShell>
  );
}

/** An address the dashboard does not know. */
export function NotFoundPage() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 text-center">
      <p className="text-sm font-medium text-primary">404</p>
      <h1 className="text-3xl font-semibold tracking-tight">Page not found</h1>
      <p className="max-w-sm text-pretty text-muted-foreground">The address may be mistyped, or the page has moved.</p>
      <AppLink
        to="/"
        className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        <ArrowLeftIcon className="size-4" aria-hidden="true" />
        Back to sites
      </AppLink>
    </div>
  );
}
