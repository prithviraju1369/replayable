export declare function onAnotherPage(r: {
    status: string;
    action_type?: string;
    url?: string | null;
    page_url?: string | null;
}): boolean;
/**
 * Whether the run page has a picture box for this step: not for one that did not look at the page and
 * has no picture ("Only if STATUS is 201" compares a remembered value), where an empty box would only
 * say that there is none.
 */
export declare function pictureBoxFor(r: {
    visual_comparison?: {
        kind?: string;
        when?: string;
    } | null;
}, hasPicture: boolean): boolean;
