// Business dates and times are shown in Asia/Dubai (blueprint §10); timestamps are stored in UTC.
const dateTime = new Intl.DateTimeFormat("en-AE", { timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short" });

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
