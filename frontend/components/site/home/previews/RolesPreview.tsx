import { Bookmark, Globe, MapPin } from "lucide-react";

import { PreviewFrame } from "@/components/site/home/previews/PreviewFrame";
import { cn } from "@/lib/utils";

// Made-up roles, the way the job board lists one collected from an employer's own careers site.
const ROLES: { title: string; company: string; place: string; fresh: string; saved?: boolean }[] = [
  { title: "Electrical Apprentice", company: "Lone Star Electric", place: "Fort Worth, TX", fresh: "1 day ago", saved: true },
  { title: "Firefighter Trainee", company: "City of Arlington", place: "Arlington, TX", fresh: "2 days ago" },
  { title: "Staff Accountant", company: "Bluebonnet Foods", place: "Dallas, TX", fresh: "3 days ago" },
];

/** Personal, step one: roles from employer career sites, each saying where it came from. */
export function RolesPreview() {
  return (
    <PreviewFrame
      label="The job board: three roles collected from employers' own careers sites, each with its place, how new it is and where it came from, one of them saved"
      tabs={["Jobs", "Saved", "Alerts"]}
      active="Jobs"
    >
      <p className="text-[1.1em] font-semibold tracking-[-0.01em]">Roles for you</p>
      <ul className="mt-[0.6em] flex flex-col gap-[0.45em]">
        {ROLES.map(({ title, company, place, fresh, saved }) => (
          <li key={title} className="flex items-start gap-[0.7em] rounded-[10px] border border-border bg-surface px-[0.8em] py-[0.6em]">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.98em] font-semibold">{title}</span>
              <span className="mt-[0.15em] flex items-center gap-[0.35em] text-[0.84em] text-stone">
                {company}
                <span aria-hidden>·</span>
                <MapPin className="size-[0.95em] shrink-0" strokeWidth={2} />
                <span className="truncate">{place}</span>
              </span>
              <span className="mt-[0.4em] flex items-center gap-[0.5em]">
                <span className="inline-flex items-center gap-[0.3em] rounded-full bg-success/10 px-[0.55em] py-[0.15em] text-[0.78em] font-medium text-success">
                  <Globe className="size-[0.9em]" strokeWidth={2} />
                  Careers site
                </span>
                <span className="text-[0.78em] text-faint">{fresh}</span>
              </span>
            </span>
            <Bookmark className={cn("mt-[0.1em] size-[1.1em] shrink-0", saved ? "fill-accent text-accent" : "text-faint")} strokeWidth={2} />
          </li>
        ))}
      </ul>
    </PreviewFrame>
  );
}
