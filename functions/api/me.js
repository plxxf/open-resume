import { json, getUser } from "../../server/lib.js";
import { getAccess, passFrom } from "../../server/billing.js";
import { publicAccess } from "../../server/access-view.js";

// Who is here and what they can do: run AI, export AI-tailored resumes.
export const onRequestGet = async ({ request, env }) => {
  const user = await getUser(request, env);
  const access = env.AIRESUME_KV
    ? await getAccess(env, user, passFrom(request))
    : { kind: user ? "free" : "none", canRun: false, canExport: false, runsLeft: 0 };
  return json({
    user: user ? { email: user.email, name: user.name, picture: user.picture } : null,
    access: publicAccess(access),
  });
};
