import { Link, useRouteError } from 'react-router';

export function NotFound() {
  const error = useRouteError() as any;
  const is404 = !error || error?.status === 404;

  return (
    <div className="min-h-screen flex items-center justify-center bg-raised">
      <div className="text-center max-w-md px-6 py-12">
        <p className="text-6xl font-bold text-subtle mb-4">{is404 ? '404' : 'Oops'}</p>
        <h1 className="text-2xl font-semibold text-ink mb-2">
          {is404 ? 'Page not found' : 'Something went wrong'}
        </h1>
        <p className="text-muted mb-8">
          {is404
            ? "We couldn't find the page you were looking for."
            : error?.message || 'An unexpected error occurred.'}
        </p>
        <Link
          to="/"
          className="inline-flex items-center px-5 py-2.5 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-hover"
        >
          Go to Home
        </Link>
      </div>
    </div>
  );
}
