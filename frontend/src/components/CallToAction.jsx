/**
 * CallToAction Component — Flexible CTA sections with newsletter, buttons, and messaging
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PURPOSE
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * Renders customizable call-to-action sections for converting users. Supports
 * multiple CTA types (blog, service, course) with optional newsletter signup,
 * buttons, messaging, and icon displays.
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * FEATURES
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * 1. **CTA Types**
 *    - Blog: Post-related CTAs
 *    - Service: Service promotion CTAs
 *    - Course: Course enrollment CTAs
 *    - Custom: Fully configurable text and buttons
 *
 * 2. **Newsletter Integration**
 *    - Optional newsletter signup form
 *    - Email validation
 *    - API submission to /api/v1/messages/newsletter/subscribe
 *    - Success/error states with feedback messages
 *    - Auto-clear after 5-8 seconds
 *
 * 3. **Visual Elements**
 *    - Gradient backgrounds (theme-aware)
 *    - Icon display (optional context icons)
 *    - Primary and secondary buttons
 *    - Responsive layout (2 columns → 1 column on mobile)
 *    - Dark mode support
 *
 * 4. **Button Handling**
 *    - Primary button with arrow icon
 *    - Secondary button (outline style)
 *    - Custom navigation or onClick handlers
 *    - Disabled states
 *
 * 5. **State Management**
 *    - Email input state
 *    - Newsletter status (subscribing, success, error)
 *    - Auto-dismiss notifications
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PROPS
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * - type: 'blog' | 'service' | 'course' (determines default messaging)
 * - title: string (section headline)
 * - subtitle: string (supporting text)
 * - primaryButtonText: string (main CTA button label)
 * - secondaryButtonText: string (secondary button label)
 * - serviceName: string (service name for context)
 * - showNewsletter: boolean (default: false, show email signup)
 * - className: string (additional CSS classes)
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * API INTEGRATION
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * **Endpoints:**
 *   POST /api/v1/messages/newsletter/subscribe
 *     Body: { email: string }
 *     Response: { success: boolean, message: string }
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * STATE & BEHAVIOR
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * Local state:
 * - email: string (user email input)
 * - newsletterStatus: '' | 'subscribing' | 'success' | 'error'
 *
 * Newsletter flow:
 *   1. User enters email
 *   2. Click Subscribe → status = 'subscribing'
 *   3. API call to /api/v1/messages/newsletter/subscribe
 *   4. On success: status = 'success', email cleared, message shown
 *   5. On error: status = 'error', message shown
 *   6. Auto-dismiss after 5-8 seconds
 *
 * @component
 * @version 2.0.0
 * @author Gikonyo Mwema
 * @example
 *   // Service-related CTA with newsletter
 *   <CallToAction
 *     type=\"service\"
 *     serviceName=\"Environmental Audit\"
 *     showNewsletter={true}
 *     primaryButtonText=\"Get Started\"
 *   />
 *
 *   // Course enrollment CTA
 *   <CallToAction
 *     type=\"course\"
 *     title=\"Ready to Learn?\"
 *     primaryButtonText=\"Enroll Now\"
 *   />
 */

import React, { useState } from 'react';
import { Button } from 'flowbite-react';
import { Link } from 'react-router-dom';
import { 
  FiArrowRight, 
  FiCalendar, 
  FiMail, 
  FiCheckCircle,
  FiBookOpen,
  FiUsers,
  FiStar
} from 'react-icons/fi';

/**
 * CallToAction Component
 * Displays contextual call-to-action content with optional newsletter signup
 * 
 * @param {Object} props - Component props
 * @param {string} props.type - CTA type (blog, course, service, newsletter)
 * @param {string} props.title - Main headline
 * @param {string} props.subtitle - Supporting description
 * @param {string} props.primaryButtonText - Primary button label
 * @param {string} props.secondaryButtonText - Secondary button label
 * @param {string} props.serviceName - Service identifier
 * @param {boolean} props.showNewsletter - Show newsletter form
 * @param {string} props.className - Additional classes
 * @returns {JSX.Element} The call-to-action component
 */
function CallToAction({ 
  type = 'blog', 
  title, 
  subtitle, 
  primaryButtonText, 
  secondaryButtonText, 
  serviceName,
  showNewsletter = false,
  className = '' 
}) {
  const [email, setEmail] = useState('');
  const [newsletterStatus, setNewsletterStatus] = useState('');
  const [newsletterMessage, setNewsletterMessage] = useState('');

  // Handle newsletter signup
  const handleNewsletterSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;

    setNewsletterStatus('subscribing');
    setNewsletterMessage('');
    
    try {
      const response = await fetch('/api/v1/messages/newsletter/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({ email: email.trim() }),
      });

      const result = await response.json().catch(() => ({}));

      if (response.ok) {
        setNewsletterStatus('success');
        setNewsletterMessage(result.message || 'Please check your email to confirm your subscription.');
        setEmail('');
        setTimeout(() => setNewsletterStatus(''), 8000);
      } else {
        setNewsletterStatus('error');
        setNewsletterMessage(result.message || 'We could not subscribe you right now. Please try again.');
        setTimeout(() => setNewsletterStatus(''), 5000);
      }
    } catch (error) {
      console.error('Newsletter subscription error:', error);
      setNewsletterStatus('error');
      setNewsletterMessage('We could not subscribe you right now. Please try again.');
      setTimeout(() => setNewsletterStatus(''), 5000);
    }
  };

  // Different CTA configurations based on type
  const getCtaConfig = () => {
    switch (type) {
      case 'service':
        return {
          title: title || `Ready to get started with ${serviceName}?`,
          subtitle: subtitle || 'Contact us today to discuss how we can help with your specific needs.',
          primaryText: primaryButtonText || 'Schedule Consultation',
          secondaryText: secondaryButtonText || 'Get Quote',
          icon: <FiUsers className="text-2xl" />
        };
      
      case 'newsletter':
        return {
          title: title || 'Stay informed. Stay ahead.',
          subtitle: subtitle || 'Join our newsletter for industry insights and exclusive offers.',
          showNewsletterOnly: true,
          icon: <FiMail className="text-2xl" />
        };
      
      case 'services':
        return {
          title: title || 'Looking for Professional Environmental Services?',
          subtitle: subtitle || 'Discover our comprehensive environmental consulting and audit services tailored to your needs.',
          primaryText: primaryButtonText || 'Explore Services',
          secondaryText: secondaryButtonText || 'Learn More',
          icon: <FiStar className="text-2xl" />
        };
      
      case 'blog':
      default:
        return {
          title: title || 'Need Environmental Consulting Services?',
          subtitle: subtitle || 'Explore our comprehensive environmental impact assessment and audit services.',
          primaryText: primaryButtonText || 'View Services',
          secondaryText: secondaryButtonText || 'Contact Us',
          icon: <FiBookOpen className="text-2xl" />
        };
    }
  };

  const config = getCtaConfig();

  // Service CTA
  if (type === 'service') {
    return (
      <section className={`relative overflow-hidden rounded-2xl shadow-xl ${className}`}>
        <div className="absolute inset-0 bg-gradient-to-r from-brand-green to-brand-yellow z-0"></div>
        <div className="absolute right-0 top-0 w-1/3 h-full opacity-10">
          <div className="pattern-dots pattern-brand-blue pattern-opacity-20 pattern-size-4 w-full h-full"></div>
        </div>
        
        <div className="relative z-10 p-6 md:p-8 text-white text-center">
          <div className="flex flex-col items-center">
            <div className="bg-brand-yellow p-3 rounded-full mb-4">
              {config.icon}
            </div>
            <div className="max-w-2xl">
              <h2 className="text-xl md:text-2xl font-bold mb-2">{config.title}</h2>
              <p className="mb-6 opacity-90 text-sm md:text-base">{config.subtitle}</p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <Link
                  to="/services"
                  className="inline-flex items-center justify-center px-5 py-3 bg-brand-yellow text-brand-blue rounded-full hover:bg-brand-yellow/90 transition-colors duration-300 font-semibold shadow-md"
                >
                  <FiCalendar className="mr-2" />
                  {config.primaryText}
                </Link>
                {config.secondaryText && (
                  <Link
                    to="/contact"
                    className="inline-flex items-center justify-center px-5 py-3 border-2 border-white/30 text-white rounded-full hover:bg-white/10 transition-all duration-300 font-medium"
                  >
                    <FiArrowRight className="mr-2" />
                    {config.secondaryText}
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // Newsletter CTA
  if (type === 'newsletter') {
    return (
      <section className={`relative overflow-hidden rounded-2xl bg-brand-blue shadow-xl ${className}`}>
        <div className="absolute -right-20 -top-24 h-64 w-64 rounded-full border-[28px] border-brand-green/20" />
        <div className="absolute -bottom-32 left-1/3 h-64 w-64 rounded-full border-[28px] border-brand-yellow/10" />

        <div className="relative grid gap-8 p-6 md:grid-cols-[1fr_1.15fr] md:items-center md:p-10 lg:gap-14">
          <div className="text-white">
            <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-yellow text-brand-blue shadow-lg shadow-black/10">
              {config.icon}
            </div>
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-brand-yellow">Ecodeed Academy</p>
            <h2 className="max-w-md text-2xl font-bold leading-tight md:text-4xl">{config.title}</h2>
            <p className="mt-4 max-w-lg text-sm leading-6 text-white/70 md:text-base">{config.subtitle}</p>
            <ul className="mt-6 grid gap-3 text-sm text-white/85 sm:grid-cols-3 md:grid-cols-1">
              <li className="flex items-center gap-2"><FiCheckCircle className="flex-shrink-0 text-brand-yellow" /> Industry insights</li>
              <li className="flex items-center gap-2"><FiCheckCircle className="flex-shrink-0 text-brand-yellow" /> Exclusive offers</li>
              <li className="flex items-center gap-2"><FiCheckCircle className="flex-shrink-0 text-brand-yellow" /> New service updates</li>
            </ul>
          </div>

          <div className="rounded-xl bg-white p-5 shadow-2xl dark:bg-gray-800 md:p-7">
            <div className="mb-5">
              <h3 className="text-lg font-bold text-brand-blue dark:text-white">Get the latest updates</h3>
              <p className="mt-1 text-sm leading-5 text-gray-500 dark:text-gray-300">One useful email at a time. No noise, unsubscribe whenever you like.</p>
            </div>
            <form onSubmit={handleNewsletterSubmit} className="space-y-3">
              <label htmlFor="newsletter-email" className="sr-only">Email address</label>
              <div className="relative">
                <FiMail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-300" />
                <input
                  id="newsletter-email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  disabled={newsletterStatus === 'subscribing'}
                  className="w-full rounded-lg border border-gray-200 bg-gray-50 py-3 pl-11 pr-4 text-sm text-brand-blue placeholder:text-gray-400 outline-none transition focus:border-brand-green focus:bg-white focus:ring-2 focus:ring-brand-green/20 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder:text-gray-300 dark:focus:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
              <button
                type="submit"
                disabled={newsletterStatus === 'subscribing' || newsletterStatus === 'success'}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand-green px-4 py-3 text-sm font-bold text-white transition hover:bg-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-green/30 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {newsletterStatus === 'subscribing' ? (
                  <><div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> Subscribing...</>
                ) : newsletterStatus === 'success' ? (
                  <><FiCheckCircle className="text-lg" /> Confirmation sent</>
                ) : (
                  <>Subscribe to updates <FiArrowRight /></>
                )}
              </button>
            </form>
            {newsletterMessage && (
              <p className={`mt-3 text-center text-xs leading-5 ${newsletterStatus === 'error' ? 'text-red-600 dark:text-red-300' : 'text-brand-green dark:text-green-300'}`}>
                {newsletterMessage}
              </p>
            )}
          </div>
        </div>
      </section>
    );
  }

  // Services CTA
  if (type === 'services') {
    return (
      <div className={`rounded-2xl p-6 bg-gradient-to-r from-brand-green/5 to-brand-yellow/5 shadow-md text-center ${className}`}>
        <div className="flex flex-col items-center">
          <div className="bg-gradient-to-r from-brand-green to-brand-yellow p-3 rounded-full text-white mb-4">
            {config.icon}
          </div>
          
          <div className="max-w-2xl">
            <h2 className="text-xl font-bold text-brand-blue dark:text-white mb-2">
              {config.title}
            </h2>
            <p className="text-brand-blue/80 dark:text-brand-green/80 text-sm mb-6">
              {config.subtitle}
            </p>
            
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link 
                to="/services" 
                className="flex items-center justify-center gap-2 bg-gradient-to-r from-brand-green to-brand-yellow hover:from-brand-green/90 hover:to-brand-yellow/90 text-white font-medium py-3 px-6 rounded-full transition-all shadow-md hover:shadow-lg"
              >
                {config.primaryText}
                <FiArrowRight className="text-sm" />
              </Link>
              
              {config.secondaryText && (
                <Link 
                  to="/contact" 
                  className="flex items-center justify-center gap-2 border border-brand-blue text-brand-blue dark:text-brand-green dark:border-brand-green hover:bg-brand-blue/5 font-medium py-3 px-6 rounded-full transition-all"
                >
                  {config.secondaryText}
                  <FiMail className="text-sm" />
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Newsletter signup for services types */}
        {showNewsletter && (
          <div className="mt-6 pt-5 border-t border-brand-blue/20 dark:border-brand-green/20">
            <div className="flex flex-col items-center gap-3">
              <div className="text-center">
                <p className="text-sm text-brand-blue dark:text-brand-green font-medium">
                  Stay updated with our latest services:
                </p>
              </div>
              <form onSubmit={handleNewsletterSubmit} className="flex flex-col sm:flex-row gap-2 w-full max-w-md">
                <div className="relative flex-1">
                  <input
                    type="email"
                    placeholder="Your email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="w-full px-4 py-2 text-sm rounded-full border border-brand-blue/30 dark:border-brand-green/30 bg-white dark:bg-brand-blue/10 focus:outline-none focus:ring-2 focus:ring-brand-yellow"
                  />
                  <FiMail className="absolute right-3 top-2.5 text-brand-blue/40 dark:text-brand-green/40 text-sm" />
                </div>
                <button
                  type="submit"
                  disabled={newsletterStatus === 'subscribing'}
                  className="px-4 py-2 text-sm bg-gradient-to-r from-brand-green to-brand-yellow hover:from-brand-green/90 hover:to-brand-yellow/90 text-white rounded-full transition-all whitespace-nowrap shadow-md hover:shadow-lg"
                >
                  {newsletterStatus === 'subscribing' ? 'Subscribing...' : 'Subscribe'}
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Blog CTA (default)
  return (
    <div className={`rounded-2xl p-6 bg-gradient-to-r from-brand-green/5 to-brand-yellow/5 shadow-md text-center ${className}`}>
      <div className="flex flex-col items-center">
        <div className="bg-gradient-to-r from-brand-green to-brand-yellow p-3 rounded-full text-white mb-4">
          {config.icon}
        </div>
        
        <div className="max-w-2xl">
          <h2 className="text-xl font-bold text-brand-blue dark:text-white mb-2">
            {config.title}
          </h2>
          <p className="text-brand-blue/80 dark:text-brand-green/80 text-sm mb-6">
            {config.subtitle}
          </p>
          
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link 
              to="/services" 
              className="flex items-center justify-center gap-2 bg-gradient-to-r from-brand-green to-brand-yellow hover:from-brand-green/90 hover:to-brand-yellow/90 text-white font-medium py-3 px-6 rounded-full transition-all shadow-md hover:shadow-lg"
            >
              {config.primaryText}
              <FiArrowRight className="text-sm" />
            </Link>
            
            {config.secondaryText && (
              <Link 
                to="/contact" 
                className="flex items-center justify-center gap-2 border border-brand-blue text-brand-blue dark:text-brand-green dark:border-brand-green hover:bg-brand-blue/5 font-medium py-3 px-6 rounded-full transition-all"
              >
                {config.secondaryText}
                <FiMail className="text-sm" />
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Newsletter signup for blog types */}
      {showNewsletter && (
        <div className="mt-6 pt-5 border-t border-brand-blue/20 dark:border-brand-green/20">
          <div className="flex flex-col items-center gap-3">
            <div className="text-center">
              <p className="text-sm text-brand-blue dark:text-brand-green font-medium">
                Stay updated with our latest services:
              </p>
            </div>
            <form onSubmit={handleNewsletterSubmit} className="flex flex-col sm:flex-row gap-2 w-full max-w-md">
              <div className="relative flex-1">
                <input
                  type="email"
                  placeholder="Your email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full px-4 py-2 text-sm rounded-full border border-brand-blue/30 dark:border-brand-green/30 bg-white dark:bg-brand-blue/10 focus:outline-none focus:ring-2 focus:ring-brand-yellow"
                />
                <FiMail className="absolute right-3 top-2.5 text-brand-blue/40 dark:text-brand-green/40 text-sm" />
              </div>
              <button
                type="submit"
                disabled={newsletterStatus === 'subscribing'}
                className="px-4 py-2 text-sm bg-gradient-to-r from-brand-green to-brand-yellow hover:from-brand-green/90 hover:to-brand-yellow/90 text-white rounded-full transition-all whitespace-nowrap shadow-md hover:shadow-lg"
              >
                {newsletterStatus === 'subscribing' ? 'Subscribing...' : 'Subscribe'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default CallToAction;