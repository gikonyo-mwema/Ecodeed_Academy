/**
 * ResetPassword — choose a new password from the emailed link.
 *
 * The link is /reset-password?uid=…&token=… (see backend
 * users/tasks.py). Submits POST /api/v1/auth/password/reset/confirm/.
 * After a reset, every existing session is signed out.
 *
 * @component
 */
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Button, Label, TextInput } from 'flowbite-react';
import { apiFetch } from '../utils/api';

const MIN_LENGTH = 8;

export default function ResetPassword() {
  const [params] = useSearchParams();
  const uid = params.get('uid') || '';
  const token = params.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (password.length < MIN_LENGTH) {
      setError(`Use at least ${MIN_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError('The two passwords don’t match.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/api/v1/auth/password/reset/confirm/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid, token, new_password: password }),
      });
      setDone(true);
    } catch (err) {
      setError(err.message || 'Your password could not be reset. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const linkMissing = !uid || !token;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-brand-blue">
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="bg-white dark:bg-gray-800 p-8 rounded-lg shadow-md flex flex-col gap-4">
          <h1 className="text-2xl font-bold text-gray-800 dark:text-white">Choose a new password</h1>

          {done ? (
            <>
              <Alert color="success">Your password has been reset. Sign in with your new password.</Alert>
              <Link to="/sign-in" className="text-brand-green font-medium hover:underline">Go to sign in</Link>
            </>
          ) : linkMissing ? (
            <>
              <p className="text-gray-600 dark:text-gray-300">
                This reset link is incomplete. Open the link from your email again, or request a new one.
              </p>
              <Link to="/forgot-password" className="text-brand-green font-medium hover:underline">
                Request a new link
              </Link>
            </>
          ) : (
            <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
              <div>
                <Label htmlFor="new-password" value="New password" className="mb-2 block" />
                <TextInput
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(null); }}
                  helperText={`At least ${MIN_LENGTH} characters, not only numbers.`}
                  required
                />
              </div>
              <div>
                <Label htmlFor="confirm-password" value="Confirm new password" className="mb-2 block" />
                <TextInput
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => { setConfirm(e.target.value); setError(null); }}
                  required
                />
              </div>
              <Button
                type="submit"
                disabled={submitting || !password || !confirm}
                isProcessing={submitting}
                className="bg-brand-green hover:!bg-brand-yellow hover:!text-brand-blue text-white"
              >
                Reset password
              </Button>
              {error && (
                <Alert color="failure">
                  {error}
                  {/expired|invalid/i.test(error) && (
                    <>
                      {' '}
                      <Link to="/forgot-password" className="font-medium underline">Request a new link</Link>.
                    </>
                  )}
                </Alert>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
