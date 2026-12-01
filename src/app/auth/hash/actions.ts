"use server";

import { finishRegistration } from "@/domains/org/register";

/** After a session was set from an email link: create a confirmed founder's company (no-op for everyone else). */
export async function finishRegistrationAction(): Promise<string | null> {
  return finishRegistration();
}
