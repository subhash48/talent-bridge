import { redirect } from "next/navigation";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// The old employer sign-up. Small businesses now sign up at /signup/business; recruiting teams (?mode=full) are set up
// by Hirvello after a demo, so their old link leads to the page that explains that.
export default async function EmployerSignupRedirect({ searchParams }: Props) {
  const params = await searchParams;
  redirect(params.mode === "full" ? "/onboarding/recruiter" : "/signup/business");
}
