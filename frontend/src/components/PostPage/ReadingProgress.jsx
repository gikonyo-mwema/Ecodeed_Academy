/**
 * ReadingProgress — top progress bar plus a "back to top" button.
 *
 * Kept in its own component so the scroll state re-renders only this,
 * not the whole article.
 *
 * @component
 */
import { useEffect, useState } from 'react';
import { FiArrowUp } from 'react-icons/fi';

export default function ReadingProgress() {
  const [progress, setProgress] = useState(0);
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    let ticking = false;
    const handleScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const { scrollTop, scrollHeight, clientHeight } = document.documentElement;
        setProgress(scrollHeight <= clientHeight ? 0 : (scrollTop / (scrollHeight - clientHeight)) * 100);
        setShowBackToTop(scrollTop > 400);
        ticking = false;
      });
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <>
      <div
        className="fixed top-0 left-0 h-1 bg-teal-500 z-50 transition-[width] duration-150"
        style={{ width: `${progress}%` }}
        role="progressbar"
        aria-valuenow={Math.round(progress)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Reading progress"
      />
      {showBackToTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed bottom-8 right-8 p-3 bg-teal-500 text-white rounded-full shadow-lg hover:bg-teal-600 focus-visible:ring-2 focus-visible:ring-teal-400 transition-colors z-40"
          aria-label="Scroll back to top"
        >
          <FiArrowUp size={20} />
        </button>
      )}
    </>
  );
}
