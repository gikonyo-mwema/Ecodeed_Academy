/**
 * Sticky Floating Enroll Button Bar Component
 * 
 * Appears when user scrolls past hero section. Provides always-visible CTA with:
 * - Course title (truncated)
 * - Price display
 * - Dual action buttons: "Enroll Now" + "Notify Me"
 * 
 * Auto-hides when price card comes into viewport (avoids duplicate CTAs).
 * Mobile-optimized with adjusted spacing and font sizes.
 */

import { useEffect, useState } from 'react';
import { Button } from 'flowbite-react';
import { HiOutlineArrowRight, HiOutlineBell, HiOutlineCheckCircle } from 'react-icons/hi';

export default function StickyEnrollBar({ 
  course, 
  isVisible, 
  onEnroll, 
  onNotify, 
  isEnrolled,
  processing,
  isUpcoming = false,
}) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    setShow(isVisible);
  }, [isVisible]);

  if (!show || isEnrolled) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-brand-yellow/30 bg-[#102c2a] text-white shadow-[0_-10px_30px_rgba(16,44,42,0.18)] transition-all duration-300 ease-out">
      <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6 sm:py-3.5 lg:px-8">
        <div className="flex items-center justify-between gap-4">
          {/* Left: Course info */}
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-yellow text-[#102c2a] sm:flex">
              <HiOutlineCheckCircle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand-yellow">Ready when you are</p>
              <p className="truncate text-sm font-bold text-white sm:text-base">
                {course?.title}
              </p>
            </div>
          </div>

          {/* Middle: Price */}
          <div className="hidden items-center sm:flex">
            {!course?.isFree ? (
              <div className="text-right">
                <p className="text-lg font-bold text-white">
                  KES {Number(course?.price || 0).toLocaleString()}
                </p>
                <p className="text-xs text-white/55">one-time</p>
              </div>
            ) : (
              <div className="border-l border-white/20 pl-5">
                <span className="text-sm font-bold text-brand-yellow">Free course</span>
                <span className="mt-0.5 block text-xs text-white/55">No payment needed</span>
              </div>
            )}
          </div>

          {/* Right: one clear action — Notify for upcoming cohorts, Enroll otherwise */}
          <div className="flex w-auto shrink-0 gap-2 sm:w-auto">
            {isUpcoming ? (
              <Button
                size="sm"
                color="none"
                onClick={onNotify}
                className="flex items-center justify-center gap-2 !bg-brand-yellow !text-[#102c2a] hover:!bg-brand-yellow/90 !font-bold !shadow-md"
              >
                <HiOutlineBell className="w-4 h-4" />
                <span>Notify me</span>
              </Button>
            ) : (
              <Button
                size="sm"
                color="none"
                onClick={onEnroll}
                disabled={processing}
                className="flex items-center justify-center gap-2 !bg-brand-yellow !text-[#102c2a] hover:!bg-brand-yellow/90 !font-bold !shadow-md sm:flex-none"
              >
                <span>{course?.isFree ? 'Start learning' : 'Enroll now'}</span>
                <HiOutlineArrowRight className="hidden h-4 w-4 sm:block" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
