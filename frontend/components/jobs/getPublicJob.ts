import "server-only";

import { cache } from "react";
import { getCareerJob, getCareerSiteJob } from "@/services/careers";

// Metadata and the page share the same read for this request, without caching a closed role across requests. A job
// is Hirvello's own or one collected from an employer's careers site; their ids never collide (both are UUIDs).
export const getPublicJob = cache(async (id: string) => (await getCareerJob(id, "native")) ?? (await getCareerSiteJob(id)));
