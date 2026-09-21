/**
 * Service Form Modal Component
 * 
 * Modal dialog for creating and editing services.
 * Provides a comprehensive form interface with validation and status indicators.
 * 
 * Features:
 * - Create new services
 * - Edit existing services
 * - Real-time form validation
 * - Validation status indicators
 * - Error message display
 * - Loading states during submission
 * - Service preview before saving
 * - History access for edits
 * - Tab-based form organization
 * - Required field indicators
 * 
 * Modal Sections:
 * - Service Details: Title, description, category
 * - Pricing & Features: Price, features list
 * - Contact Information: Email, phone, address
 * - Media: Images and attachments
 * - Settings: Visibility, metadata
 * 
 * Props:
 * - show: Modal visibility toggle
 * - onClose: Close modal callback
 * - editMode: Boolean indicating edit or create mode
 * - currentService: Service object for editing
 * - formData: Current form values
 * - onViewHistory: Callback to view version history
 * - onSubmit: Form submission callback
 * - loading: Loading state object
 * - categories: Available service categories
 * - errors: Field error messages
 * - formHandlers: Form change handlers
 * - currentUser: User authentication info
 * 
 * @component
 * @version 1.0.0
 * @author Gikonyo Mwema
 * 
 * @param {Object} props - Component props
 * @param {boolean} props.show - Modal visibility
 * @param {Function} props.onClose - Close callback
 * @param {boolean} props.editMode - Edit mode flag
 * @param {Object} props.currentService - Service being edited
 * @param {Object} props.formData - Current form values
 * @param {Function} props.onSubmit - Submit callback
 * @returns {JSX.Element} Service form modal dialog
 * 
 * @example
 * ```jsx
 * <ServiceFormModal 
 *   show={showForm}
 *   editMode={isEditing}
 *   formData={serviceData}
 *   onSubmit={handleSubmit}
 * />
 * ```
 */

import { Modal, Button, Badge } from 'flowbite-react';
import PropTypes from 'prop-types';
import { HiOutlineClock } from 'react-icons/hi';
import { useEffect, useState } from 'react';
import ServiceFormTabs from "../ServiceForm/ServiceFormTabs";

const ServiceFormModal = ({
  show, 
  onClose, 
  editMode, 
  currentService, 
  formData,
  onViewHistory,
  onSubmit, 
  loading = {},
  categories = [], 
  errors = {}, 
  formHandlers,
  currentUser
}) => {
  const [validationStatus, setValidationStatus] = useState({
    isValid: false,
    errors: []
  });

  // Validation effect
  useEffect(() => {
    const validateForm = () => {
      const errors = [];
      if (!formData.title?.trim()) errors.push('Title is required');
      // All other fields are now optional
      
      setValidationStatus({
        isValid: errors.length === 0,
        errors
      });
    };
    
    validateForm();
  }, [formData]);

  const { setFormData } = formHandlers || {};

  const handleSaveDraft = (e) => {
    e.preventDefault();
    onSubmit({ 
      ...formData, 
      isPublished: false 
    });
  };

  const handlePublish = (e) => {
    e.preventDefault();
    onSubmit({ 
      ...formData, 
      isPublished: true 
    });
  };

  return (
    <Modal show={show} onClose={onClose} size="7xl" className="service-form-modal dark:bg-gray-900">
      <Modal.Header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <span className="text-gray-900 dark:text-white">
          {editMode ? `Edit ${currentService?.title}` : 'Create New Service'}
        </span>
        {editMode && (
          <Badge color="gray" className="ml-2">
            {currentService?.isPublished ? 'Published' : 'Draft'}
          </Badge>
        )}
      </Modal.Header>
      
      <Modal.Body className="max-h-[80vh] overflow-y-auto bg-white dark:bg-gray-800">
        {editMode && (
          <div className="flex justify-end mb-4">
            <Button 
              color="light" 
              className="dark:bg-gray-700 dark:text-white dark:hover:bg-gray-600"
              onClick={(e) => {
                e.preventDefault();
                onViewHistory();
              }}
              disabled={loading.operation}
            >
              <HiOutlineClock className="mr-2" /> Version History
            </Button>
          </div>
        )}

        <ServiceFormTabs
          formData={formData}
          handleChange={formHandlers.handleChange}
          setFormData={setFormData}
          handleProcessStepChange={formHandlers.handleProcessStepChange}
          addProcessStep={formHandlers.addProcessStep}
          removeProcessStep={formHandlers.removeProcessStep}
          handleExampleChange={formHandlers.handleExampleChange}
          addExample={formHandlers.addExample}
          removeExample={formHandlers.removeExample}
          handleProjectTypeChange={formHandlers.handleProjectTypeChange}
          addProjectType={formHandlers.addProjectType}
          removeProjectType={formHandlers.removeProjectType}
          handleBenefitChange={formHandlers.handleBenefitChange}
          addBenefit={formHandlers.addBenefit}
          removeBenefit={formHandlers.removeBenefit}
          handleFeatureChange={formHandlers.handleFeatureChange}
          addFeature={formHandlers.addFeature}
          removeFeature={formHandlers.removeFeature}
          errors={errors}
          loading={Boolean(loading.operation)}
          categories={categories}
          currentUser={currentUser}
        />
      </Modal.Body>

      <Modal.Footer className="flex justify-end gap-3 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700">
        <Button 
          className="bg-gray-400 hover:bg-gray-500 text-white border-0"
          onClick={onClose}
          disabled={loading.operation}
        >
          Cancel
        </Button>
        <Button
          className="bg-brand-yellow hover:bg-brand-yellow/90 text-gray-900 border-0"
          onClick={handleSaveDraft}
          disabled={loading.operation || !formData.title}
        >
          Save Draft
        </Button>
        <Button
          className="bg-brand-green hover:bg-brand-green/90 text-white border-0"
          onClick={handlePublish}
          disabled={loading.operation || !validationStatus.isValid}
        >
          {editMode ? 'Update Service' : 'Publish Service'}
        </Button>
      </Modal.Footer>
    </Modal>
  );
};

ServiceFormModal.propTypes = {
  show: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  editMode: PropTypes.bool,
  currentService: PropTypes.object,
  formData: PropTypes.object.isRequired,
  onViewHistory: PropTypes.func,
  onSubmit: PropTypes.func.isRequired,
  loading: PropTypes.object,
  categories: PropTypes.array,
  errors: PropTypes.object,
  formHandlers: PropTypes.object,
  currentUser: PropTypes.object,
};

export default ServiceFormModal;