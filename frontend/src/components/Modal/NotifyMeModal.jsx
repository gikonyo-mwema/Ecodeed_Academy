/**
 * NotifyMe Modal Component — Lead Capture for Interested Students
 * 
 * Captures email and phone for students who are interested but not ready to enroll.
 * Minimal friction: 2-field form, no signup required, fast submission.
 * Used to build sales pipeline and notify users of price drops/early bird offers.
 */

import { useState } from 'react';
import { Modal, Button, TextInput, Spinner, Alert } from 'flowbite-react';
import { HiOutlineExclamationCircle, HiOutlineCheckCircle } from 'react-icons/hi';
import { apiFetch } from '../../utils/api';

export default function NotifyMeModal({ isOpen, onClose, course }) {
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    // Validation
    if (!email.trim()) {
      setError('Email is required');
      return;
    }
    if (!phone.trim()) {
      setError('Phone number is required');
      return;
    }
    if (!marketingConsent) {
      setError('Please agree to receive course updates and promotional email');
      return;
    }

    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setError('Please enter a valid email address');
      return;
    }

    // Phone validation (at least 10 digits)
    const phoneRegex = /^\d{10,}$/;
    const phoneDigits = phone.replace(/\D/g, '');
    if (!phoneRegex.test(phoneDigits)) {
      setError('Please enter a valid phone number (at least 10 digits)');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const payload = {
        email: email.trim(),
        phone: phone.trim(),
        course_id: course.id,
        course_slug: course.slug,
        course_title: course.title,
        marketing_consent: true,
      };

      await apiFetch('/api/v1/leads/', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setSuccess(true);
      // Reset form
      setEmail('');
      setPhone('');
      setMarketingConsent(false);

      // Close modal after 2 seconds
      setTimeout(() => {
        onClose();
        setSuccess(false);
      }, 2000);
    } catch (err) {
      setError(err.message || 'An error occurred. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    // Reset form
    setEmail('');
    setPhone('');
    setMarketingConsent(false);
    setError(null);
    setSuccess(false);
    onClose();
  };

  return (
    <Modal show={isOpen} onClose={handleClose} size="md">
      <Modal.Header className="border-b border-gray-200 dark:border-gray-700">
        <span className="text-lg font-bold text-gray-900 dark:text-white">
          Interested? We'll Keep You Posted!
        </span>
      </Modal.Header>

      <Modal.Body className="p-6">
        {success ? (
          <div className="text-center py-6">
            <div className="flex justify-center mb-4">
              <div className="p-3 rounded-full bg-green-100 dark:bg-green-900/30">
                <HiOutlineCheckCircle className="w-8 h-8 text-green-600 dark:text-green-400" />
              </div>
            </div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">
              You're All Set!
            </h3>
            <p className="text-gray-600 dark:text-gray-300">
              We'll notify you about price drops, early-bird discounts, and course updates.
            </p>
          </div>
        ) : (
          <>
            <div className="mb-6 p-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg border border-blue-100 dark:border-blue-800">
              <h4 className="font-semibold text-gray-900 dark:text-white mb-2">
                Get notified when:
              </h4>
              <ul className="space-y-1 text-sm text-gray-700 dark:text-gray-300">
                <li className="flex items-center">
                  <span className="text-blue-600 dark:text-blue-400 mr-2">✓</span>
                  Price drops
                </li>
                <li className="flex items-center">
                  <span className="text-blue-600 dark:text-blue-400 mr-2">✓</span>
                  Early-bird discounts available
                </li>
                <li className="flex items-center">
                  <span className="text-blue-600 dark:text-blue-400 mr-2">✓</span>
                  Course updates and new content
                </li>
              </ul>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <Alert color="failure" icon={HiOutlineExclamationCircle}>
                  <span>{error}</span>
                </Alert>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-900 dark:text-white mb-2">
                  Email Address <span className="text-red-500">*</span>
                </label>
                <TextInput
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={loading}
                  required
                />
              </div>

              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={marketingConsent}
                  onChange={(e) => setMarketingConsent(e.target.checked)}
                  disabled={loading}
                  required
                  className="mt-1"
                />
                <span>
                  I agree to receive course updates, offers, and other promotional
                  emails. I can unsubscribe at any time.
                </span>
              </label>

              <div>
                <label className="block text-sm font-medium text-gray-900 dark:text-white mb-2">
                  Phone Number <span className="text-red-500">*</span>
                </label>
                <TextInput
                  type="tel"
                  placeholder="+254 7XX XXX XXX"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  disabled={loading}
                  required
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Our sales team will reach out with special offers
                </p>
              </div>

              <div className="flex gap-3 pt-4">
                <Button
                  color="light"
                  onClick={handleClose}
                  disabled={loading}
                  className="flex-1"
                >
                  Not Now
                </Button>
                <Button
                  color="info"
                  onClick={handleSubmit}
                  disabled={loading}
                  className="flex-1 !bg-brand-green hover:!bg-brand-green/90 !text-white"
                >
                  {loading ? (
                    <>
                      <Spinner size="sm" className="mr-2" />
                      Saving...
                    </>
                  ) : (
                    'Notify Me'
                  )}
                </Button>
              </div>
            </form>
          </>
        )}
      </Modal.Body>
    </Modal>
  );
}
