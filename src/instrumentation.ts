import type { Instrumentation } from "next";
import { errorLogLine } from "@/lib/error-log";

// Server errors go to the hosting logs as one JSON line each. Plug a monitoring service in here later.
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  console.error(errorLogLine(err, request, context));
};
