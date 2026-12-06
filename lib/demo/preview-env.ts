export const NOMA_DEMO_BRANCH = "preview/noma-demo-catalog-20261206";

type DemoEnv = { VERCEL_ENV?: string; VERCEL_GIT_COMMIT_REF?: string; NODE_ENV?: string; NOMA_LOCAL_DEMO?: string };

export function isNomaDemo(env: DemoEnv = process.env): boolean {
  if (env.VERCEL_ENV === "production") return false;
  return (env.VERCEL_ENV === "preview" && (!env.VERCEL_GIT_COMMIT_REF || env.VERCEL_GIT_COMMIT_REF === NOMA_DEMO_BRANCH)) ||
    (!env.VERCEL_ENV && env.NODE_ENV !== "production" && env.NOMA_LOCAL_DEMO === "1");
}
