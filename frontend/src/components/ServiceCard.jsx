/**
 * ServiceCard Component — Individual service display card with icon and details
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PURPOSE
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * Renders a single service card with animated entrance, icon, title, description,
 * features list, and call-to-action link. Supports both emoji and SVG icon formats.
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * FEATURES
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * 1. **Icon Rendering**
 *    - Emoji icons (primary, Unicode regex-validated)
 *    - Legacy SVG icon fallback (EIA, audit, policy, climate)
 *    - Graceful fallback to generic box icon
 *    - Responsive sizing and styling
 *
 * 2. **Visual Design**
 *    - Framer Motion animations (entrance, hover)
 *    - Gradient top border (blue to green)
 *    - Hover shadow elevation
 *    - Icon background with gradient
 *    - Smooth transitions (500ms)
 *    - Y-axis lift on hover (-5px)
 *
 * 3. **Content Sections**
 *    - Service title (prominent heading)
 *    - Brief description text
 *    - Features list (up to 5 items)
 *    - Price/rate information (optional)
 *    - \"Learn More\" CTA link
 *
 * 4. **Theme Support**
 *    - Dark mode aware colors
 *    - Brand color consistency (blue, green, yellow)
 *    - Text color adaptation
 *
 * 5. **Responsive**
 *    - Grid-friendly container
 *    - Full height flex layout
 *    - Mobile-optimized touch targets
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PROPS
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * - service: object
 *   - id: unique identifier
 *   - title: service name
 *   - description: short description
 *   - icon: emoji string or legacy icon filename
 *   - features: Array<string> (feature list)
 *   - price: string (rate or pricing info)
 *   - slug: URL slug for detail page
 *
 * - className: string (optional, additional CSS classes)
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * HELPER FUNCTIONS
 * ═══════════════════════════════════════════════════════════════════════════════════
 *
 * getIconComponent(iconName: string): ReactNode
 *   Returns the appropriate icon component based on format:
 *   - Emoji regex test for Unicode emoji characters
 *   - Legacy SVG mapping for old icon filenames
 *   - Default box icon fallback
 *
 * @component
 * @version 2.0.0
 * @author Gikonyo Mwema
 * @example
 *   <ServiceCard service={serviceObj} className=\"col-span-1\" />
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  FiClipboard,
  FiFileText,
  FiShield,
  FiZap,
  FiBox,
} from 'react-icons/fi';

export default function ServiceCard({ service, className = '' }) {
  const getIconComponent = (iconName) => {
    const iconClass = 'w-8 h-8 text-brand-blue dark:text-brand-green';
    
    // Handle emoji icons (new format from admin dashboard)
    if (iconName && /[\u{1F600}-\u{1F64F}]|[\u{1F300}-\u{1F5FF}]|[\u{1F680}-\u{1F6FF}]|[\u{1F1E0}-\u{1F1FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]/u.test(iconName)) {
      return (
        <span 
          className="text-4xl leading-none" 
          style={{ 
            fontFamily: '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Segoe UI Symbol", "Android Emoji", "EmojiSymbols", sans-serif',
            textRendering: 'optimizeLegibility'
          }}
        >
          {iconName}
        </span>
      );
    }
    
    // Handle legacy icon names (fallback for old data)
    switch (iconName) {
      case 'eia-icon.svg':
        return <FiClipboard className={iconClass} />;
      case 'audit-icon.svg':
        return <FiFileText className={iconClass} />;
      case 'policy-icon.svg':
        return <FiShield className={iconClass} />;
      case 'climate-icon.svg':
        return <FiZap className={iconClass} />;
      default:
        return <FiBox className={iconClass} />;
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      whileHover={{ y: -3 }}
      className={`group relative bg-white dark:bg-gray-800 rounded-xl shadow-md hover:shadow-xl overflow-hidden transition-all duration-300 h-full flex flex-col ${className}`}
    >
      {/* Gradient header line */}
      <div className="h-1 bg-gradient-to-r from-brand-blue to-brand-green"></div>
      
      {/* Icon area - compact with colored background */}
      <div className="relative h-32 bg-gradient-to-br from-brand-blue/5 to-brand-green/5 dark:from-brand-blue/20 dark:to-brand-green/20 flex items-center justify-center overflow-hidden">
        {service.image ? (
          <img
            src={service.image}
            alt={`${service.title} thumbnail`}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="w-16 h-16 flex items-center justify-center rounded-lg bg-brand-blue/10 dark:bg-brand-blue/30 group-hover:from-brand-blue/20 group-hover:to-brand-green/20 transition-all duration-300">
            {getIconComponent(service.icon)}
          </div>
        )}
      </div>

      {/* Content section */}
      <div className="p-4 flex flex-col flex-1">
        {/* Title - full visibility */}
        <h3 className="text-base font-bold text-gray-900 dark:text-white mb-2 line-clamp-2 group-hover:text-brand-blue dark:group-hover:text-brand-green transition-colors duration-300">
          {service.title}
        </h3>
        
        {/* Category badge if available */}
        {service.category && (
          <div className="mb-2">
            <span className="inline-block px-2.5 py-1 text-xs font-medium rounded-full bg-brand-blue/10 dark:bg-brand-blue/30 text-brand-blue dark:text-brand-green">
              {service.category}
            </span>
          </div>
        )}
        
        {/* Brief description - max 2 lines */}
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-3 line-clamp-2 flex-1">
          {service.shortDescription}
        </p>

        {/* Learn more button with arrow */}
        <Link
          to={`/services/${service.slug || service._id}`}
          className="inline-flex items-center px-3 py-2 text-sm font-medium rounded-lg bg-brand-blue text-white hover:bg-brand-green focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-yellow hover:shadow-lg transform hover:-translate-y-0.5 transition-all duration-300 w-fit"
          aria-label={`Learn more about ${service.title}`}
        >
          Learn more →
        </Link>
      </div>
    </motion.div>
  );
}
