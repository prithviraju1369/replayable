// Could this pattern take very long on some text? Said of any pattern that repeats a
// group, refers back to one, or is long: a stored pattern is judged in the browser of
// EVERYONE who opens the test, with no time limit, and one such pattern would freeze the
// page. Patterns made by marking are never of this kind.
export const slowPattern = (pattern: string) => pattern.length > 200 || /\)\s*[+*{?]/.test(pattern) || /\\[1-9]/.test(pattern) || /[+*}]\s*[+*{]/.test(pattern);
