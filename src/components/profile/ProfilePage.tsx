"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, Globe, Pencil } from "lucide-react";
import type { Director } from "@/shared/domain";
import type { ProfileDto, ProfileUpdate } from "@/shared/api";
import { SECTION_TOKEN } from "@/shared/sections";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/api/errors";
import { useSession } from "@/lib/auth/session";
import { formatBytes, formatDate, formatDuration } from "@/lib/utils/format";
import { Dot } from "@/components/shell/PageHeader";
import { FormError, FormField } from "@/components/shell/FormField";
import { ActivityList, NoActivity } from "@/components/library/LibraryPage";
import { formatProgramDate, piecesFor, plural } from "@/components/library/format";
import { LoadError, Skeleton } from "@/components/library/states";
import { useResource } from "@/components/library/useResource";
import { ROLES } from "@/components/auth/AuthForm";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input, Select, Textarea } from "@/components/ui/Field";
import { Tooltip } from "@/components/ui/Tooltip";
import { toast } from "@/components/ui/toast";
import { normalizeWebsite, websiteHref, websiteLabel } from "./website";

const SHOWN_PROGRAMS = 5;
const SHOWN_ACTIVITY = 10;

export function ProfilePage() {
  const user = useSession((s) => s.user);
  const status = useSession((s) => s.status);
  const [editOpen, setEditOpen] = useState(false);

  const projects = useResource(() => api.listProjects());
  const programs = useResource(() => api.listPrograms());
  const activity = useResource(() => api.listActivity());
  const usage = useResource(() => api.getUsage());

  const byId = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p])), [projects.data]);
  const titles = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p.title])), [projects.data]);
  const exportsTotal = projects.data?.reduce((n, p) => n + p.exports, 0);

  return (
    <div className="space-y-10">
      {user ? <Hero user={user} onEdit={() => setEditOpen(true)} /> : status === "loading" ? <HeroSkeleton /> : <SignedOutHero />}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-6 border-y border-line py-6 sm:grid-cols-4 fade-up fade-up-1">
        <Stat label="Scores" value={projects.data?.length} failed={Boolean(projects.error)} />
        <Stat label="Programs" value={programs.data?.length} failed={Boolean(programs.error)} />
        <Stat label="Exports" value={exportsTotal} failed={Boolean(projects.error)} />
        <Stat label="Storage" value={usage.data ? formatBytes(usage.data.totalBytes) : undefined} failed={Boolean(usage.error)} />
      </dl>

      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-2 fade-up fade-up-2">
        <section aria-labelledby="profile-programs">
          <div className="mb-2 flex h-6 items-center justify-between">
            <h2 id="profile-programs" className={listLabel}>
              Programs
            </h2>
            <Tooltip label="All programs" side="left">
              <Link href="/programs" aria-label="All programs" className="press focus-round -mr-1 grid h-6 w-6 place-items-center rounded-full text-ink-3 hover:bg-paper-3 hover:text-ink">
                <ArrowRight size={13} aria-hidden />
              </Link>
            </Tooltip>
          </div>
          {programs.error && !programs.data ? (
            <LoadError variant="inline" error={programs.error} message={programs.errorText} onRetry={programs.reload} />
          ) : !programs.data ? (
            <ListSkeleton />
          ) : programs.data.length === 0 ? (
            <p className="text-[13px] text-ink-3">No programs yet.</p>
          ) : (
            <ul className="-mx-2.5">
              {programs.data.slice(0, SHOWN_PROGRAMS).map((pr) => {
                const pieces = piecesFor(pr.projectIds, byId);
                const total = pieces.reduce((n, p) => n + p.durationSec, 0);
                return (
                  <li key={pr.id}>
                    <Link href={`/programs/${pr.id}`} className="press flex items-center gap-3 rounded-[var(--radius-sm)] px-2.5 py-2 hover:bg-paper-3">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: SECTION_TOKEN[pr.color] }} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-serif text-[15px] leading-snug text-ink">{pr.name}</span>
                        <span className="block text-xs text-ink-3 tnum">
                          {formatProgramDate(pr.date)} · {plural(pr.projectIds.length, "piece")}
                          {pieces.length > 0 && ` · ${formatDuration(total)}`}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="profile-activity">
          <h2 id="profile-activity" className={`${listLabel} mb-3 flex h-6 items-center`}>
            Recent activity
          </h2>
          {activity.error && !activity.data ? (
            <LoadError variant="inline" error={activity.error} message={activity.errorText} onRetry={activity.reload} />
          ) : !activity.data ? (
            <ListSkeleton />
          ) : activity.data.length === 0 ? (
            <NoActivity />
          ) : (
            <ActivityList items={activity.data.slice(0, SHOWN_ACTIVITY)} titles={titles} />
          )}
        </section>
      </div>

      {editOpen && user && <EditProfileDialog user={user} onClose={() => setEditOpen(false)} />}
    </div>
  );
}

/** A quiet label over a list; the lists sit on the page, not in cards. */
const listLabel = "text-[13px] font-medium text-ink-3";

/* ------------------------------------------------------------------ */
/* Hero                                                                */
/* ------------------------------------------------------------------ */

function Hero({ user, onEdit }: { user: ProfileDto; onEdit: () => void }) {
  const facts = (
    [
      ["role", user.role],
      ["ensemble", user.ensemble],
      ["location", user.location],
    ] as const
  ).filter(([, v]) => Boolean(v));
  return (
    <section className="fade-up flex flex-col gap-5 sm:flex-row sm:items-center">
      <Avatar initials={user.initials} size="xl" className="shrink-0" />
      <div className="min-w-0">
        {/* the person's name is this page's one heading; it is not music, so it is not in the serif */}
        <div className="flex items-center gap-1.5">
          <h1 className="min-w-0 text-2xl font-medium tracking-tight text-ink">{user.name}</h1>
          <Tooltip label="Edit profile" side="right">
            <Button variant="ghost" size="icon-sm" aria-label="Edit profile" onClick={onEdit}>
              <Pencil size={14} aria-hidden />
            </Button>
          </Tooltip>
        </div>
        {facts.length > 0 && (
          <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-ink-3">
            {facts.map(([kind, value], i) => (
              <span key={kind} className="inline-flex items-center gap-2.5">
                {i > 0 && <Dot />}
                {value}
              </span>
            ))}
          </p>
        )}
        {user.bio && <p className="mt-3 max-w-xl text-sm leading-relaxed text-ink-2">{user.bio}</p>}
        <p className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-ink-3">
          {user.website && (
            <>
              <a href={websiteHref(user.website)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-ink-2 underline-offset-4 hover:text-ink hover:underline">
                <Globe size={13} aria-hidden />
                {websiteLabel(user.website)}
              </a>
              <Dot />
            </>
          )}
          <span>@{user.handle}</span>
          <Dot />
          <span>Joined {formatDate(user.joinedAt)}</span>
        </p>
      </div>
    </section>
  );
}

function HeroSkeleton() {
  return (
    <section className="fade-up flex flex-col gap-5 sm:flex-row sm:items-center" aria-busy="true" aria-label="Loading profile">
      <Skeleton className="h-24 w-24 shrink-0 rounded-full" />
      <div className="space-y-2.5">
        <Skeleton className="h-8 w-56 max-w-full" />
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
    </section>
  );
}

function SignedOutHero() {
  return (
    <section className="fade-up flex flex-col items-start gap-4">
      <h1 className="sr-only">Profile</h1>
      <p className="text-sm text-ink-3">Sign in to see your profile.</p>
      <Button href="/sign-in?next=%2Fprofile" variant="primary" size="sm">
        Sign in
      </Button>
    </section>
  );
}

function Stat({ label, value, failed }: { label: string; value: number | string | undefined; failed: boolean }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="mt-1.5 text-[13px] text-ink-3">{label}</dt>
      <dd className="text-[1.75rem] leading-none tracking-[-0.02em] text-ink tnum">
        {value !== undefined ? (
          value
        ) : failed ? (
          <span className="text-ink-4" title="Could not load">
            –
          </span>
        ) : (
          <Skeleton className="h-7 w-14" />
        )}
      </dd>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-3.5" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Edit                                                                */
/* ------------------------------------------------------------------ */

function EditProfileDialog({ user, onClose }: { user: ProfileDto; onClose: () => void }) {
  const updateProfile = useSession((s) => s.updateProfile);
  const [form, setForm] = useState({
    name: user.name,
    role: user.role,
    ensemble: user.ensemble,
    location: user.location,
    website: user.website ?? "",
    bio: user.bio,
  });
  const [errors, setErrors] = useState<{ name?: string; website?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (k in errors) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const name = form.name.trim();
    const website = normalizeWebsite(form.website);
    const found: typeof errors = {};
    if (!name) found.name = "Enter your name.";
    if (website === false) found.website = "Enter a web address, like https://yourensemble.org.";
    setErrors(found);
    if (found.name || found.website) return;

    const patch: ProfileUpdate = {
      name,
      role: form.role,
      ensemble: form.ensemble.trim(),
      location: form.location.trim(),
      bio: form.bio.trim(),
      website: website || null,
    };
    setBusy(true);
    setError(null);
    try {
      await updateProfile(patch);
      toast.success("Profile updated");
      onClose();
    } catch (err) {
      setError(errorMessage(err, "Could not save the profile."));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Edit profile"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" type="submit" form="edit-profile-form" loading={busy}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="edit-profile-form" onSubmit={submit} className="space-y-4" noValidate>
        <FormField label="Name" error={errors.name}>
          {(p) => <Input {...p} value={form.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" maxLength={100} />}
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Role">
            {(p) => (
              <Select {...p} value={form.role} onChange={(e) => set("role", e.target.value as Director["role"])}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
          <FormField label="Ensemble">
            {(p) => <Input {...p} value={form.ensemble} onChange={(e) => set("ensemble", e.target.value)} autoComplete="organization" maxLength={120} />}
          </FormField>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Location">
            {(p) => <Input {...p} value={form.location} onChange={(e) => set("location", e.target.value)} maxLength={120} />}
          </FormField>
          <FormField label="Website" error={errors.website}>
            {(p) => <Input {...p} type="url" inputMode="url" value={form.website} onChange={(e) => set("website", e.target.value)} placeholder="https://yourensemble.org" maxLength={200} />}
          </FormField>
        </div>
        <FormField label="Bio">
          {(p) => <Textarea {...p} value={form.bio} onChange={(e) => set("bio", e.target.value)} rows={3} maxLength={1000} />}
        </FormField>
        <FormError>{error}</FormError>
      </form>
    </Dialog>
  );
}
