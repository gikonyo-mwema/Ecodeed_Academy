/**
 * PaymentModal Component — Paystack payment processing for course enrollment
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PURPOSE
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * Displays a modal for processing course payments via Paystack. Handles payment
 * initialization, verification, and enrollment creation on successful transaction.
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * FEATURES
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * 1. **Email Input**
 *    - Pre-populated from currentUser.email
 *    - Editable for different payment email
 *    - Validation required before payment
 *
 * 2. **Payment Processing**
 *    - Paystack inline popup integration
 *    - Multiple payment channels: Card, Mobile Money, Bank Transfer
 *    - User selects payment method in Paystack UI
 *    - Currency: KES (Kenyan Shilling)
 *    - Amount in kobo (multiply price by 100)
 *
 * 3. **Payment Verification**
 *    - Backend verification via POST /api/v1/payments/verify
 *    - Reference number from Paystack transaction
 *    - Token-authenticated request
 *    - Creates enrollment on success
 *
 * 4. **State Management**
 *    - Email input state
 *    - Loading state during payment
 *    - Success/error feedback messages
 *    - Auto-dismiss after 2 seconds on success
 *
 * 5. **Error Handling**
 *    - Email validation
 *    - Payment cancellation handling
 *    - API error messages
 *    - User-friendly error display
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PROPS
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * - course: object { id, slug, title, price, ... }
 *   Required for payment amount and metadata
 *
 * - show: boolean
 *   Controls modal visibility
 *
 * - onClose: function(success: boolean) → Dismiss modal
 *   Callback when modal should close
 *   success = true if payment succeeded
 *
 * - user: object { email, id, ... }
 *   Current user for email pre-fill and user context
 *
 * - onSuccess: function() → Payment verification succeeded
 *   Called after successful payment verification
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PAYMENT FLOW
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * 1. User enters/confirms email
 * 2. Click \"Pay\" button → Paystack popup opens
 * 3. User selects payment method (Card/Mobile Money/Bank)
 * 4. User completes payment in Paystack UI
 * 5. Popup success, popup close and a 5 s poll all confirm the same reference
 * 6. Backend POST /api/v1/payments/verify with reference (202 = not paid yet)
 * 7. On verification success:
 *    - Show success message (2 sec)
 *    - Call onSuccess callback
 *    - Close modal with success=true
 * 8. On error → Display error message
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * API INTEGRATION
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * **Paystack Integration:**
 *   - PaystackPop.newTransaction() for popup
 *   - Configuration: key, email, amount (kobo), currency, channels, metadata
 *   - Callbacks: onPaymentSuccess, onPaymentClose
 *
 * **Backend Endpoints:**
 *   POST /api/v1/payments/verify
 *     Body: { reference: string (Paystack reference) }
 *     Response: { success: boolean, enrollment: {...}, message: string }
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * @component
 * @version 2.0.0
 * @author Gikonyo Mwema
 * @example
 *   const [showPayment, setShowPayment] = useState(false);
 *   const [course, setCourse] = useState({...});
 *
 *   <PaymentModal
 *     course={course}
 *     show={showPayment}
 *     onClose={(success) => {
 *       setShowPayment(false);
 *       if (success) navigate('/dashboard');
 *     }}
 *     user={currentUser}
 *     onSuccess={() => dispatch(refreshUser())}
 *   />
 */
import { useEffect, useRef, useState } from 'react';
import { Modal, Button, TextInput, Alert, Spinner } from 'flowbite-react';
import PaystackPop from '@paystack/inline-js';
import { apiFetch } from '../../utils/api';

const POLL_INTERVAL_MS = 5000;
const POLL_LIMIT_MS = 15 * 60 * 1000;
const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The reference of an unconfirmed payment is kept in the browser so a reload or
// closed tab can still be matched to the charge.
const readPending = (key) => {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return saved && Date.now() - saved.startedAt < PENDING_MAX_AGE_MS ? saved.reference : null;
  } catch {
    return null;
  }
};
const savePending = (key, reference) => {
  try {
    localStorage.setItem(key, JSON.stringify({ reference, startedAt: Date.now() }));
  } catch { /* storage unavailable: the webhook still enrolls the student */ }
};
const clearPending = (key) => {
  try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
};

/** true = paid and enrolled, false = Paystack has not confirmed it yet; throws otherwise. */
const checkPayment = async (reference) => {
  const result = await apiFetch('/api/v1/payments/verify', {
    method: 'POST',
    body: JSON.stringify({ reference }),
  });
  return !result?.pending;
};

export default function PaymentModal({ course, show, onClose, user, onSuccess }) {
  const [email, setEmail] = useState(user?.email || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const [paymentReference, setPaymentReference] = useState(null);
  const successRedirectTimer = useRef(null);
  const popupRef = useRef(null);
  const attemptRef = useRef(null); // { reference, done, paid } of the latest payment
  const latest = useRef({});
  latest.current = { show, onClose, onSuccess };

  const courseId = course?.id || course?._id;
  const userId = user?.id || user?._id;
  const pendingKey = `pendingPayment:${userId}:${courseId}`;

  useEffect(() => () => {
    clearTimeout(successRedirectTimer.current);
    attemptRef.current = null; // stops polling
  }, []);

  // Runs once per attempt, whichever of popup callback / polling / reload confirms first.
  const finishAttempt = (attempt) => {
    if (attempt.done) return;
    attempt.done = true;
    clearPending(pendingKey);
    popupRef.current?.cancelTransaction(); // closes the Paystack popup if it is still open
    setPaymentReference(null);
    setError(null);
    setLoading(false);
    latest.current.onSuccess?.();
    if (!latest.current.show) return;
    setSuccess(true);
    successRedirectTimer.current = setTimeout(() => {
      latest.current.onClose(true);
      resetModal();
    }, 1200);
  };

  // Enrollment must not depend on the popup reporting back: it can stay on its
  // own screen after an M-Pesa charge, or be closed before it says "success".
  const pollAttempt = async (attempt) => {
    const deadline = Date.now() + POLL_LIMIT_MS;
    while (Date.now() < deadline) {
      await wait(POLL_INTERVAL_MS);
      if (attempt.done || attemptRef.current !== attempt) return;
      try {
        if (await checkPayment(attempt.reference)) {
          if (attemptRef.current === attempt) finishAttempt(attempt);
          return;
        }
      } catch (err) {
        // 400 before payment only means Paystack does not know the reference yet.
        if ([403, 404, 409].includes(err.status) || (err.status === 400 && attempt.paid)) return;
      }
    }
  };

  // Pick up a payment that was still unconfirmed when the page was last closed.
  useEffect(() => {
    if (!courseId || !userId) return undefined;
    const reference = readPending(pendingKey);
    if (!reference) return undefined;
    let ignore = false;
    checkPayment(reference)
      .then((paid) => { if (paid && !ignore) finishAttempt({ reference }); })
      .catch(() => { /* checked again before any new payment */ });
    return () => { ignore = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, userId]);

  const openCourse = () => {
    clearTimeout(successRedirectTimer.current);
    onClose(true);
    resetModal();
  };

  // `paid`: Paystack told the browser the charge succeeded.
  const confirmAttempt = async (attempt, paid) => {
    if (!attempt || attempt.done || attemptRef.current !== attempt) return;
    attempt.paid = attempt.paid || paid;
    setPaymentReference(attempt.reference);
    setError(null);
    setLoading(true);

    let failure = null;
    for (let tries = 0; tries < 3 && !attempt.done; tries += 1) {
      if (tries) await wait(2000);
      try {
        failure = null;
        if (await checkPayment(attempt.reference)) {
          finishAttempt(attempt);
          return;
        }
      } catch (err) {
        failure = err;
      }
    }
    if (attempt.done || attemptRef.current !== attempt) return;

    setLoading(false);
    setError(
      attempt.paid
        ? `${failure?.message || 'We could not confirm your payment yet.'} Payment reference: ${attempt.reference}. ` +
          'Do not pay again. Use "Check payment", or contact support with this reference.'
        : 'Paystack has not confirmed a payment. If you approved the M-Pesa prompt or were charged, ' +
          `do not pay again: we are still checking and will enroll you automatically. Reference: ${attempt.reference}.`
    );
  };

  const handlePayment = async () => {
    setError(null);

    // Validate email and amount
    if (!email || !email.includes('@')) {
      setError('Please enter a valid email address');
      return;
    }

    const price = parseFloat(course?.price);
    if (isNaN(price) || price <= 0) {
      setError('Invalid course price. Please contact support.');
      return;
    }

    setLoading(true);

    // Never charge twice: settle any earlier unconfirmed payment first.
    const previous = attemptRef.current?.reference || readPending(pendingKey);
    if (previous) {
      try {
        if (await checkPayment(previous)) {
          finishAttempt(
            attemptRef.current?.reference === previous ? attemptRef.current : { reference: previous }
          );
          return;
        }
      } catch (err) {
        if (err.status !== 400) {
          setError(`We could not check your earlier payment (${previous}). Please try again in a moment.`);
          setLoading(false);
          return;
        }
      }
    }

    const attempt = { reference: `COURSE-${String(courseId).slice(-6)}-${Date.now()}`, done: false, paid: false };
    attemptRef.current = attempt;
    setPaymentReference(null);

    try {
      // One instance per page: each PaystackPop adds its own iframe and listeners.
      popupRef.current = popupRef.current || new PaystackPop();
      savePending(pendingKey, attempt.reference);
      popupRef.current.newTransaction({
        key: import.meta.env.VITE_PAYSTACK_PUBLIC_KEY,
        email: email,
        amount: Math.round(price * 100), // Paystack uses the currency subunit (cents)
        currency: 'KES',
        metadata: {
          // backend expects the Django PK which is exposed as `id`
          courseId,
          userId,
          courseTitle: course?.title,
        },
        reference: attempt.reference,
        onSuccess: () => confirmAttempt(attempt, true),
        // Also fires when the student closes the popup after paying.
        onCancel: () => confirmAttempt(attempt, false),
        onError: (err) => {
          attempt.done = true;
          clearPending(pendingKey);
          popupRef.current?.cancelTransaction();
          setLoading(false);
          setError(err?.message || 'Paystack could not start this payment. Please try again.');
        },
      });
      pollAttempt(attempt);
    } catch (err) {
      console.error('Paystack initialization error:', err);
      attempt.done = true;
      clearPending(pendingKey);
      setError('Failed to initialize payment. Please try again.');
      setLoading(false);
    }
  };

  const resetModal = () => {
    setError(null);
    setSuccess(false);
  };

  return (
    <Modal show={show} onClose={() => !loading && onClose(false)} size="md">
      <Modal.Header>
        {success ? 'Payment Successful!' : `Enroll in ${course?.title}`}
      </Modal.Header>
      
      <Modal.Body>
        {success ? (
          <div className="text-center py-4">
            <svg className="mx-auto h-12 w-12 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            <h3 className="text-lg font-medium text-gray-900 mt-3">Payment Confirmed!</h3>
            <p className="mt-1 text-sm text-gray-500">
              You now have full access to the course.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Course Name */}
            <div>
              <label htmlFor="payment-course" className="block text-sm font-medium text-gray-700 mb-1">
                Course
              </label>
              <TextInput
                id="payment-course"
                value={course?.title || ''}
                disabled
                className="font-semibold"
              />
            </div>

            {/* Course Price */}
            <div>
              <label htmlFor="payment-price" className="block text-sm font-medium text-gray-700 mb-1">
                Price
              </label>
              <TextInput
                id="payment-price"
                value={`KES ${course?.price?.toLocaleString() || '0'}`}
                disabled
                className="font-semibold"
              />
            </div>

            {/* Email Address */}
            <div>
              <label htmlFor="payment-email" className="block text-sm font-medium text-gray-700 mb-1">
                Email Address
              </label>
              <TextInput
                id="payment-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="your@email.com"
                aria-describedby="payment-email-hint"
                required
              />
              <p id="payment-email-hint" className="mt-1 text-xs text-gray-500">
                Payment receipt will be sent to this email
              </p>
            </div>

            {error && (
              <Alert color="failure" className="mt-2">
                {error}
              </Alert>
            )}
          </div>
        )}
      </Modal.Body>

      <Modal.Footer>
        {!success && (
          <>
            <Button
              color="gray"
              onClick={() => onClose(false)}
              disabled={loading}
            >
              Cancel
            </Button>
            {paymentReference && (
              <Button
                color="blue"
                onClick={() => confirmAttempt(attemptRef.current, false)}
                disabled={loading}
              >
                {loading ? (
                  <>
                    <Spinner size="sm" />
                    <span className="ml-2">Verifying payment...</span>
                  </>
                ) : (
                  'Check payment'
                )}
              </Button>
            )}
            {!(paymentReference && attemptRef.current?.paid) && (
              <Button
                color="none"
                className="bg-gradient-to-r from-brand-green to-brand-yellow hover:from-brand-green/90 hover:to-brand-yellow/90 text-white border-0 focus:ring-4 focus:ring-brand-green/25 ml-2"
                onClick={handlePayment}
                disabled={loading}
              >
                {loading ? (
                  <>
                    <Spinner size="sm" />
                    <span className="ml-2">Processing...</span>
                  </>
                ) : (
                  `${paymentReference ? 'Pay again:' : 'Pay'} KES ${course?.price?.toLocaleString() || '0'}`
                )}
              </Button>
            )}
          </>
        )}
        {success && (
          <Button
            color="success"
            onClick={openCourse}
            className="w-full"
          >
            Access Course
          </Button>
        )}
      </Modal.Footer>
    </Modal>
  );
};
