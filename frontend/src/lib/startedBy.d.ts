/** The run's header and report: "Ana Rao, from the dashboard", "Schedule", "CI", "Batch"; null when the run does not say. */
export declare function startedByWords(trigger: string | null | undefined, name?: string | null): string | null;
/** An option of the "Started by" filter: "A person, from the dashboard", "A schedule", "CI (a pipeline)". */
export declare function startedByFilter(trigger: string | null | undefined): string;
