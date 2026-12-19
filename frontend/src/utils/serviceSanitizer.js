/**
 * Service Payload Sanitizer — Normalizes and validates service data before API submission.
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PURPOSE
 * ═══════════════════════════════════════════════════════════════════════════════════
 * Cleans and normalizes service payload objects before sending to backend API.
 * Handles string trimming, empty array/field filtering, URL formatting, and
 * field name normalization. Ensures data consistency across form inputs.
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * SANITIZATION OPERATIONS
 * ═══════════════════════════════════════════════════════════════════════════════════
 * 1. String Trimming: Remove leading/trailing whitespace from all string fields
 * 2. Empty Array Filtering: Remove empty strings and falsy values from arrays
 * 3. Field Normalization: Map 'fullDescription' → 'description' for consistency
 * 4. Step Mapping: Normalize 'step' → 'title' in processSteps array
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * PAYLOAD STRUCTURE
 * ═══════════════════════════════════════════════════════════════════════════════════
 * Expected input/output structure:
 * {
 *   title: string,
 *   description: string,  // or fullDescription (normalized to description)
 *   projectTypes: string[],
 *   benefits: { title, description }[],
 *   features: { title, description }[],
 *   processSteps: { title, description, order }[]
 * }
 *
 * ═══════════════════════════════════════════════════════════════════════════════════
 * USAGE EXAMPLES
 * ═══════════════════════════════════════════════════════════════════════════════════
 * import { sanitizeServicePayload } from '@/utils/serviceSanitizer';
 * const formData = { title: '  Service  ', projectTypes: ['', 'Industrial'] };
 * const clean = sanitizeServicePayload(formData);
 * // Result: { title: 'Service', projectTypes: ['Industrial'] }
 *
 * @module ServiceSanitizer
 * @version 1.0.0
 * @author Gikonyo Mwema
 */

// Normalizes and sanitizes service payloads before sending to the API
export function sanitizeServicePayload(payload) {
  // Always keep a copy to avoid mutating caller unexpectedly
  payload = { ...payload };

  // Trim all string fields
  for (const key in payload) {
    if (typeof payload[key] === 'string') {
      payload[key] = payload[key].trim();
    }
  }

  // Filter out empty arrays and empty string elements
  if (Array.isArray(payload.projectTypes)) {
    payload.projectTypes = payload.projectTypes.filter(type => type && type.trim());
  }
  if (Array.isArray(payload.benefits)) {
    payload.benefits = payload.benefits.filter(benefit => benefit && (benefit.title || benefit.description));
  }
  if (Array.isArray(payload.features)) {
    payload.features = payload.features.filter(feature => feature && (feature.title || feature.description));
  }
  if (Array.isArray(payload.processSteps)) {
    // Map step -> title for consistency
    payload.processSteps = payload.processSteps
      .filter(step => step && (step.title || step.step || step.description))
      .map(step => ({
        title: step.title || step.step || '',
        description: step.description || '',
        order: step.order || 0
      }));
  }

  // Normalize description vs fullDescription (backend accepts either, prefers description)
  if (!payload.description && payload.fullDescription) {
    payload.description = payload.fullDescription;
    delete payload.fullDescription;
  }

  return payload;
}
