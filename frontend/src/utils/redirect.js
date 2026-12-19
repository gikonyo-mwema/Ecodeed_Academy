/**
 * Where to send the user after sign-in / sign-up.
 *
 * Sources, in order: `?redirect=/path` (course page "Enroll" button) and
 * `location.state.from` (set by PrivateRoute / OnlyAdminPrivateRoute).
 * Only same-site paths are accepted, so the parameter cannot be used to
 * bounce users to another website after they log in.
 *
 * @param {import('react-router-dom').Location} location
 * @returns {string} A path beginning with "/" (defaults to "/")
 */
export function getPostAuthRedirect(location) {
  const fromQuery = new URLSearchParams(location?.search || '').get('redirect');
  const from = location?.state?.from;
  const fromState = from ? `${from.pathname || ''}${from.search || ''}` : null;
  const target = fromQuery || fromState;

  if (
    !target ||
    !target.startsWith('/') ||
    target.startsWith('//') ||
    target.startsWith('/\\') ||
    /^\/sign-(in|up)\b/.test(target)
  ) {
    return '/';
  }
  return target;
}

/** Carry the pending redirect across the sign-in ⇄ sign-up links. */
export function withRedirect(path, location) {
  const target = getPostAuthRedirect(location);
  return target === '/' ? path : `${path}?redirect=${encodeURIComponent(target)}`;
}
