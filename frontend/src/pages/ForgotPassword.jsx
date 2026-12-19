/**
 * ForgotPassword — request a password-reset email.
 *
 * POST /api/v1/auth/password/reset/ {email}. The API answers the same way
 * whether or not the email has an account, so this page always shows the
 * same confirmation.
 *
 * @component
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Label, TextInput } from 'flowbite-react';
import { apiFetch } from '../utils/api';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState(null);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError('Enter a valid email address.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/api/v1/auth/password/reset/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: value }),
      });
      setSentTo(value);
    } catch (err) {
      setError(err.message || 'We could not send the email. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-brand-blue">
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="bg-white dark:bg-gray-800 p-8 rounded-lg shadow-md">
          <h1 className="text-2xl font-bold text-gray-800 dark:text-white mb-2">Reset your password</h1>

          {sentTo ? (
            <div className="flex flex-col gap-4">
              <p className="text-gray-600 dark:text-gray-300">
                If an account exists for <strong className="break-all">{sentTo}</strong>, we&apos;ve sent a
                link to reset its password. The link expires in 2 hours.
              </p>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Nothing arrived? Check your spam folder, or{' '}
                <button
                  type="button"
                  className="text-brand-green font-medium hover:underline"
                  onClick={() => setSentTo(null)}
                >
                  try a different email
                </button>
                . If you usually sign in with Google, use &quot;Continue with Google&quot; instead.
              </p>
              <Link to="/sign-in" className="text-sm text-brand-green font-medium hover:underline">
                Back to sign in
              </Link>
            </div>
          ) : (
            <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
              <p className="text-gray-600 dark:text-gray-300 text-sm">
                Enter the email you signed up with and we&apos;ll email you a link to choose a new password.
              </p>
              <div>
                <Label htmlFor="email" value="Email" className="mb-2 block" />
                <TextInput
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="your@email.com"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(null); }}
                  required
                />
              </div>
              <Button
                type="submit"
                disabled={submitting || !email.trim()}
                isProcessing={submitting}
                className="bg-brand-green hover:!bg-brand-yellow hover:!text-brand-blue text-white"
              >
                Email me a reset link
              </Button>
              {error && <Alert color="failure">{error}</Alert>}
              <Link to="/sign-in" className="text-sm text-center text-brand-green font-medium hover:underline">
                Back to sign in
              </Link>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
